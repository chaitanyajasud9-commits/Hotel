import { Router } from 'express';
import { z } from 'zod';
import { db, sql } from '../db';
import { authenticate, requireCsrf, requireRoles, resolveBranch } from '../middleware/auth';
import { getPageLabels, parseLocalePage } from '../services/localizationService';
import { assignAvailableWaiter } from '../services/waiterAssignment';

export const customerRouter = Router();

const orderSchema = z.object({
  tableId: z.string().guid().nullable().optional(),
  orderType: z.enum(['DineIn', 'Takeaway']).default('DineIn'),
  notes: z.string().max(500).optional(),
  items: z.array(z.object({
    menuItemId: z.string().guid(),
    quantity: z.number().int().min(1).max(1000),
    notes: z.string().max(300).optional(),
  })).min(1).max(50),
});
const feedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
});

type CustomerOrderInput = z.infer<typeof orderSchema>;
interface BranchScope { tenantId: string; dataSpace: string }

async function createOrder(input: CustomerOrderInput, branch: BranchScope, userId: string | null) {
  const transaction = new sql.Transaction(db);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    if (input.tableId) {
      const table = await new sql.Request(transaction)
        .input('tableId', sql.UniqueIdentifier, input.tableId)
        .input('tenantId', sql.UniqueIdentifier, branch.tenantId)
        .input('dataSpace', sql.UniqueIdentifier, branch.dataSpace)
        .query(`SELECT TableId FROM dbo.RestaurantTables WITH (UPDLOCK)
                WHERE TableId = @tableId AND TenantId = @tenantId AND DataSpace = @dataSpace
                  AND Status IN (N'Available', N'Occupied')`);
      if (!table.recordset[0]) throw Object.assign(new Error('Selected table is not available'), { status: 400 });
    }
    const waiterId = input.tableId
      ? await assignAvailableWaiter(transaction, branch.tenantId, branch.dataSpace, input.tableId)
      : null;
    const itemIds = [...new Set(input.items.map((item) => item.menuItemId))];
    const menuRequest = new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, branch.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, branch.dataSpace);
    itemIds.forEach((id, index) => menuRequest.input(`item${index}`, sql.UniqueIdentifier, id));
    const menu = await menuRequest.query(`SELECT m.MenuItemId,
        CAST(m.Price * (1 - COALESCE(o.DiscountPercent, 0) / 100.0) AS DECIMAL(18,2)) AS Price
      FROM dbo.MenuItems m
      OUTER APPLY (SELECT MAX(mo.DiscountPercent) AS DiscountPercent
        FROM dbo.MenuOffers mo WHERE mo.MenuItemId = m.MenuItemId AND mo.TenantId = m.TenantId
          AND mo.DataSpace = m.DataSpace AND mo.IsActive = 1
          AND mo.StartsAt <= SYSUTCDATETIME() AND mo.EndsAt > SYSUTCDATETIME()) o
      WHERE m.TenantId = @tenantId AND m.DataSpace = @dataSpace AND m.IsAvailable = 1
      AND m.MenuItemId IN (${itemIds.map((_, index) => `@item${index}`).join(',')})`);
    if (menu.recordset.length !== itemIds.length) throw Object.assign(new Error('A selected menu item is unavailable'), { status: 400 });
    const priceById = new Map(menu.recordset.map((item: { MenuItemId: string; Price: number }) => [item.MenuItemId, item.Price]));
    const orderResult = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, branch.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, branch.dataSpace)
      .input('tableId', sql.UniqueIdentifier, input.tableId ?? null)
      .input('createdBy', sql.UniqueIdentifier, userId)
      .input('createdByTenantId', sql.UniqueIdentifier, userId ? branch.tenantId : null)
      .input('createdByDataSpace', sql.UniqueIdentifier, userId ? branch.dataSpace : null)
      .input('waiterId', sql.UniqueIdentifier, waiterId)
      .input('orderType', sql.NVarChar(20), input.orderType)
      .input('notes', sql.NVarChar(500), input.notes ?? null)
      .query(`INSERT dbo.Orders(TenantId, DataSpace, TableId, CreatedBy, CreatedByTenantId, CreatedByDataSpace,
                                WaiterId, OrderType, Notes)
              OUTPUT INSERTED.OrderId AS id, INSERTED.OrderNumber AS orderNumber,
                     INSERTED.CreatedAt AS createdAt, INSERTED.UpdatedAt AS updatedAt
              VALUES (@tenantId, @dataSpace, @tableId, @createdBy, @createdByTenantId, @createdByDataSpace,
                      @waiterId, @orderType, @notes)`);
    const order = orderResult.recordset[0];
    for (const item of input.items) {
      await new sql.Request(transaction)
        .input('tenantId', sql.UniqueIdentifier, branch.tenantId)
        .input('dataSpace', sql.UniqueIdentifier, branch.dataSpace)
        .input('orderId', sql.UniqueIdentifier, order.id)
        .input('menuItemId', sql.UniqueIdentifier, item.menuItemId)
        .input('quantity', sql.Int, item.quantity)
        .input('unitPrice', sql.Decimal(18, 2), priceById.get(item.menuItemId))
        .input('notes', sql.NVarChar(300), item.notes ?? null)
        .query(`INSERT dbo.OrderItems(TenantId, DataSpace, OrderId, MenuItemId, Quantity, UnitPrice, Notes)
                VALUES (@tenantId, @dataSpace, @orderId, @menuItemId, @quantity, @unitPrice, @notes)`);
    }
    if (input.tableId) {
      await new sql.Request(transaction)
        .input('tableId', sql.UniqueIdentifier, input.tableId)
        .input('tenantId', sql.UniqueIdentifier, branch.tenantId)
        .input('dataSpace', sql.UniqueIdentifier, branch.dataSpace)
        .query(`UPDATE dbo.RestaurantTables SET Status = N'Occupied'
                WHERE TableId = @tableId AND TenantId = @tenantId AND DataSpace = @dataSpace`);
    }
    await transaction.commit();
    return order;
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    throw error;
  }
}

customerRouter.get('/public/:dataSpace/localization/:locale/:page', async (req, res, next) => {
  const branchId = z.string().guid().safeParse(req.params.dataSpace);
  const parsed = parseLocalePage(req.params.locale, req.params.page);
  if (!branchId.success || !parsed) { res.status(400).json({ error: 'Invalid restaurant location, locale, or page' }); return; }
  try {
    const branch = await db.request().input('dataSpace', sql.UniqueIdentifier, branchId.data)
      .query('SELECT TOP 1 TenantId AS tenantId, DataSpace AS dataSpace FROM dbo.Branches WHERE DataSpace = @dataSpace AND IsActive = 1');
    if (!branch.recordset[0]) { res.status(404).json({ error: 'Restaurant location not found' }); return; }
    res.setHeader('Cache-Control', 'no-store');
    res.json(await getPageLabels(branch.recordset[0].tenantId, branch.recordset[0].dataSpace, parsed.locale, parsed.page));
  } catch (error) { next(error); }
});

customerRouter.get('/public/:dataSpace/menu', async (req, res, next) => {
  const parsed = z.string().guid().safeParse(req.params.dataSpace);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid restaurant location' }); return; }
  try {
    const branch = await db.request().input('dataSpace', sql.UniqueIdentifier, parsed.data)
      .query('SELECT TOP 1 DataSpace FROM dbo.Branches WHERE DataSpace = @dataSpace AND IsActive = 1');
    if (!branch.recordset[0]) { res.status(404).json({ error: 'Restaurant location not found' }); return; }
    const result = await db.request().input('dataSpace', sql.UniqueIdentifier, parsed.data)
      .query(`SELECT c.CategoryId AS categoryId, c.Name AS category,
                     m.MenuItemId AS id, m.Name AS name, m.Description AS description,
                     CAST(m.Price * (1 - COALESCE(o.DiscountPercent, 0) / 100.0) AS DECIMAL(18,2)) AS price,
                     m.Price AS originalPrice, o.DiscountPercent AS discountPercent, m.ImageUrl AS imageUrl
              FROM dbo.Branches b
              INNER JOIN dbo.MenuCategories c ON c.TenantId = b.TenantId AND c.DataSpace = b.DataSpace AND c.IsActive = 1
              INNER JOIN dbo.MenuItems m ON m.TenantId = c.TenantId AND m.DataSpace = c.DataSpace
                AND m.CategoryId = c.CategoryId AND m.IsAvailable = 1
              OUTER APPLY (SELECT MAX(mo.DiscountPercent) AS DiscountPercent
                FROM dbo.MenuOffers mo WHERE mo.MenuItemId = m.MenuItemId AND mo.TenantId = m.TenantId
                  AND mo.DataSpace = m.DataSpace AND mo.IsActive = 1
                  AND mo.StartsAt <= SYSUTCDATETIME() AND mo.EndsAt > SYSUTCDATETIME()) o
              WHERE b.DataSpace = @dataSpace AND b.IsActive = 1
              ORDER BY c.SortOrder, c.Name, m.Name`);
    res.json(result.recordset);
  } catch (error) { next(error); }
});

customerRouter.get('/public/:dataSpace/theme', async (req, res, next) => {
  const parsed = z.string().guid().safeParse(req.params.dataSpace);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid restaurant location' }); return; }
  try {
    const result = await db.request().input('dataSpace', sql.UniqueIdentifier, parsed.data)
      .query(`SELECT s.ThemeName AS themeName, s.ThemePrimary AS themePrimary,
                     s.ThemeAccent AS themeAccent, s.ThemeBackground AS themeBackground
              FROM dbo.Branches b
              INNER JOIN dbo.RestaurantSettings s
                ON s.TenantId = b.TenantId AND s.DataSpace = b.DataSpace
              WHERE b.DataSpace = @dataSpace AND b.IsActive = 1`);
    if (!result.recordset[0]) { res.status(404).json({ error: 'Restaurant location not found' }); return; }
    res.setHeader('Cache-Control', 'no-store');
    res.json(result.recordset[0]);
  } catch (error) { next(error); }
});

customerRouter.get('/public/:dataSpace/orders/:orderId/status', async (req, res, next) => {
  const dataSpace = z.string().guid().safeParse(req.params.dataSpace);
  const orderId = z.string().guid().safeParse(req.params.orderId);
  if (!dataSpace.success || !orderId.success) { res.status(400).json({ error: 'Invalid restaurant location or order' }); return; }
  try {
    const result = await db.request()
      .input('dataSpace', sql.UniqueIdentifier, dataSpace.data)
      .input('orderId', sql.UniqueIdentifier, orderId.data)
      .query(`SELECT TOP 1 o.OrderId AS id, o.OrderNumber AS orderNumber, o.Status AS status,
                     o.CreatedAt AS createdAt, o.UpdatedAt AS updatedAt
              FROM dbo.Orders o
              INNER JOIN dbo.Branches b ON b.TenantId = o.TenantId AND b.DataSpace = o.DataSpace
              WHERE b.DataSpace = @dataSpace AND b.IsActive = 1 AND o.OrderId = @orderId`);
    if (!result.recordset[0]) { res.status(404).json({ error: 'Order not found' }); return; }
    res.setHeader('Cache-Control', 'no-store');
    res.json(result.recordset[0]);
  } catch (error) { next(error); }
});

customerRouter.get('/public/:dataSpace/orders/:orderId', async (req, res, next) => {
  const dataSpace = z.string().guid().safeParse(req.params.dataSpace);
  const orderId = z.string().guid().safeParse(req.params.orderId);
  if (!dataSpace.success || !orderId.success) { res.status(400).json({ error: 'Invalid restaurant location or order' }); return; }
  try {
    const scope = await db.request()
      .input('dataSpace', sql.UniqueIdentifier, dataSpace.data)
      .input('orderId', sql.UniqueIdentifier, orderId.data)
      .query(`SELECT TOP 1 o.TenantId AS tenantId, o.DataSpace AS dataSpace,
                     o.OrderId AS id, o.OrderNumber AS orderNumber, o.Status AS status,
                     o.OrderType AS orderType, o.Notes AS notes, o.CreatedAt AS createdAt,
                     o.UpdatedAt AS updatedAt, t.TableNumber AS tableNumber,
                     COALESCE(SUM(i.Quantity * i.UnitPrice), 0) AS total
              FROM dbo.Orders o
              INNER JOIN dbo.Branches b ON b.TenantId = o.TenantId AND b.DataSpace = o.DataSpace
              LEFT JOIN dbo.RestaurantTables t ON t.TableId = o.TableId AND t.TenantId = o.TenantId AND t.DataSpace = o.DataSpace
              LEFT JOIN dbo.OrderItems i ON i.OrderId = o.OrderId AND i.TenantId = o.TenantId AND i.DataSpace = o.DataSpace
              WHERE b.DataSpace = @dataSpace AND b.IsActive = 1 AND o.OrderId = @orderId AND o.CreatedBy IS NULL
              GROUP BY o.TenantId, o.DataSpace, o.OrderId, o.OrderNumber, o.Status, o.OrderType,
                       o.Notes, o.CreatedAt, o.UpdatedAt, t.TableNumber`);
    const order = scope.recordset[0];
    if (!order) { res.status(404).json({ error: 'Order not found' }); return; }
    const items = await db.request()
      .input('tenantId', sql.UniqueIdentifier, order.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, order.dataSpace)
      .input('orderId', sql.UniqueIdentifier, order.id)
      .query(`SELECT m.Name AS itemName, i.Quantity AS quantity, i.UnitPrice AS unitPrice,
                     i.Notes AS itemNotes
              FROM dbo.OrderItems i
              INNER JOIN dbo.MenuItems m ON m.MenuItemId = i.MenuItemId
                AND m.TenantId = i.TenantId AND m.DataSpace = i.DataSpace
              WHERE i.OrderId = @orderId AND i.TenantId = @tenantId AND i.DataSpace = @dataSpace
              ORDER BY m.Name`);
    const feedback = await db.request()
      .input('tenantId', sql.UniqueIdentifier, order.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, order.dataSpace)
      .input('orderId', sql.UniqueIdentifier, order.id)
      .query(`SELECT Rating AS rating, Comment AS comment, CreatedAt AS createdAt
              FROM dbo.OrderFeedback
              WHERE OrderId = @orderId AND TenantId = @tenantId AND DataSpace = @dataSpace`);
    const { tenantId: _tenantId, dataSpace: _dataSpace, ...publicOrder } = order;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ...publicOrder, items: items.recordset, feedback: feedback.recordset[0] ?? null });
  } catch (error) { next(error); }
});

customerRouter.post('/public/:dataSpace/orders/:orderId/feedback', async (req, res, next) => {
  const dataSpace = z.string().guid().safeParse(req.params.dataSpace);
  const orderId = z.string().guid().safeParse(req.params.orderId);
  const parsed = feedbackSchema.safeParse(req.body);
  if (!dataSpace.success || !orderId.success || !parsed.success) {
    res.status(400).json({ error: 'Provide a valid restaurant, order, rating, and feedback comment' });
    return;
  }
  const transaction = new sql.Transaction(db);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const order = await new sql.Request(transaction)
      .input('dataSpace', sql.UniqueIdentifier, dataSpace.data)
      .input('orderId', sql.UniqueIdentifier, orderId.data)
      .query(`SELECT TOP 1 o.TenantId AS tenantId, o.DataSpace AS dataSpace, o.Status AS status
              FROM dbo.Orders o WITH (UPDLOCK, HOLDLOCK)
              INNER JOIN dbo.Branches b ON b.TenantId = o.TenantId AND b.DataSpace = o.DataSpace
              WHERE b.DataSpace = @dataSpace AND b.IsActive = 1
                AND o.OrderId = @orderId AND o.CreatedBy IS NULL`);
    if (!order.recordset[0]) {
      await transaction.rollback();
      res.status(404).json({ error: 'Guest order not found' });
      return;
    }
    if (!['Served', 'Completed'].includes(order.recordset[0].status)) {
      await transaction.rollback();
      res.status(409).json({ error: 'Feedback is available after the order has been served' });
      return;
    }
    const existing = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, order.recordset[0].tenantId)
      .input('dataSpace', sql.UniqueIdentifier, order.recordset[0].dataSpace)
      .input('orderId', sql.UniqueIdentifier, orderId.data)
      .query(`SELECT Rating AS rating, Comment AS comment, CreatedAt AS createdAt
              FROM dbo.OrderFeedback WITH (UPDLOCK, HOLDLOCK)
              WHERE OrderId = @orderId AND TenantId = @tenantId AND DataSpace = @dataSpace`);
    if (existing.recordset[0]) {
      await transaction.rollback();
      res.status(409).json({ error: 'Feedback has already been submitted' });
      return;
    }
    const result = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, order.recordset[0].tenantId)
      .input('dataSpace', sql.UniqueIdentifier, order.recordset[0].dataSpace)
      .input('orderId', sql.UniqueIdentifier, orderId.data)
      .input('rating', sql.TinyInt, parsed.data.rating)
      .input('comment', sql.NVarChar(1000), parsed.data.comment?.trim() || null)
      .query(`INSERT dbo.OrderFeedback(TenantId, DataSpace, OrderId, Rating, Comment)
              OUTPUT INSERTED.Rating AS rating, INSERTED.Comment AS comment, INSERTED.CreatedAt AS createdAt
              VALUES (@tenantId, @dataSpace, @orderId, @rating, @comment)`);
    await transaction.commit();
    res.status(201).json(result.recordset[0]);
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    next(error);
  }
});

customerRouter.post('/public/:dataSpace/orders', async (req, res, next) => {
  const parsed = orderSchema.safeParse(req.body);
  const branchId = z.string().guid().safeParse(req.params.dataSpace);
  if (!parsed.success || !branchId.success) {
    res.status(400).json({ error: 'Invalid restaurant location or order', details: parsed.success ? undefined : parsed.error.flatten().fieldErrors });
    return;
  }
  try {
    const branchResult = await db.request().input('dataSpace', sql.UniqueIdentifier, branchId.data)
      .query(`SELECT TOP 1 TenantId AS tenantId, DataSpace AS dataSpace
              FROM dbo.Branches WHERE DataSpace = @dataSpace AND IsActive = 1`);
    const branch = branchResult.recordset[0] as BranchScope | undefined;
    if (!branch) { res.status(404).json({ error: 'Restaurant location not found' }); return; }
    const order = await createOrder(parsed.data, branch, null);
    req.app.get('io').to(`branch:${branch.dataSpace}`).emit('order:created', { ...order, status: 'Pending' });
    res.status(201).json({ ...order, status: 'Pending' });
  } catch (error) { next(error); }
});

customerRouter.use(authenticate, requireRoles('Customer'), requireCsrf, resolveBranch);

customerRouter.get('/orders', async (req, res, next) => {
  try {
    const result = await db.request()
      .input('userId', sql.UniqueIdentifier, req.user!.userId)
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .query(`SELECT o.OrderId AS id, o.OrderNumber AS orderNumber, o.Status AS status,
                     o.OrderType AS orderType, o.CreatedAt AS createdAt, t.TableNumber AS tableNumber,
                     COALESCE(SUM(i.Quantity * i.UnitPrice), 0) AS total
              FROM dbo.Orders o
              LEFT JOIN dbo.RestaurantTables t ON t.TableId = o.TableId AND t.TenantId = o.TenantId AND t.DataSpace = o.DataSpace
              LEFT JOIN dbo.OrderItems i ON i.OrderId = o.OrderId AND i.TenantId = o.TenantId AND i.DataSpace = o.DataSpace
              WHERE o.CreatedBy = @userId AND o.TenantId = @tenantId AND o.DataSpace = @dataSpace
              GROUP BY o.OrderId, o.OrderNumber, o.Status, o.OrderType, o.CreatedAt, t.TableNumber
              ORDER BY o.CreatedAt DESC`);
    res.json(result.recordset);
  } catch (error) { next(error); }
});

customerRouter.post('/orders', async (req, res, next) => {
  const parsed = orderSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid order', details: parsed.error.flatten().fieldErrors }); return; }
  try {
    const order = await createOrder(parsed.data, req.branch!, req.user!.userId);
    req.app.get('io').to(`branch:${req.branch!.dataSpace}`).emit('order:created', { ...order, status: 'Pending' });
    res.status(201).json({ ...order, status: 'Pending' });
  } catch (error) { next(error); }
});
