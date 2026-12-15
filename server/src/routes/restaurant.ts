import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db, sql } from '../db';
import { config } from '../config';
import { authenticate, requireCsrf, requireRoles, resolveBranch } from '../middleware/auth';
import { getPageLabels, parseLocalePage, updatePageLabels } from '../services/localizationService';
import { assignAvailableWaiter, syncOccupiedTable } from '../services/waiterAssignment';
import type { AppRole } from '../types';

export const restaurantRouter = Router();
const managementRoles: AppRole[] = ['SuperAdmin', 'RestaurantOwner', 'RestaurantAdmin', 'RestaurantManager'];
const branchRoles: AppRole[] = [...managementRoles, 'Waiter', 'Cook', 'KitchenStaff'];
restaurantRouter.use(authenticate, requireRoles(...branchRoles), requireCsrf, resolveBranch);
restaurantRouter.use((req, res, next) => {
  for (const [key, value] of Object.entries(req.params)) {
    if (key === 'locale' || key === 'page') continue;
    if (!z.string().guid().safeParse(value).success) {
      res.status(400).json({ error: 'Invalid resource identifier' });
      return;
    }
  }
  next();
});

restaurantRouter.get('/localization/:locale/:page', async (req, res, next) => {
  const parsed = parseLocalePage(req.params.locale, req.params.page);
  if (!parsed) { res.status(400).json({ error: 'Unsupported locale or page' }); return; }
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await getPageLabels(req.branch!.tenantId, req.branch!.dataSpace, parsed.locale, parsed.page));
  } catch (error) { next(error); }
});

restaurantRouter.put('/localization/:locale/:page', requireRoles(...managementRoles), async (req, res, next) => {
  const parsed = parseLocalePage(req.params.locale, req.params.page);
  const body = z.object({
    labels: z.record(z.string().min(1).max(200), z.string().max(500).nullable()).refine((value) => Object.keys(value).length <= 500),
  }).strict().safeParse(req.body);
  if (!parsed || !body.success) { res.status(400).json({ error: 'Unsupported locale, page, or label data' }); return; }
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await updatePageLabels(req.branch!.tenantId, req.branch!.dataSpace, parsed.locale, parsed.page, body.data.labels));
  } catch (error) { next(error); }
});
const uploadDirectory = path.resolve(config.UPLOAD_DIR);
fs.mkdirSync(uploadDirectory, { recursive: true });
const imageUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, uploadDirectory),
    filename: (_req, file, callback) => {
      const extension = file.mimetype === 'image/jpeg' ? '.jpg' : file.mimetype === 'image/png' ? '.png' : '.webp';
      callback(null, `${randomUUID()}${extension}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
    if (!allowed.has(file.mimetype)) {
      callback(Object.assign(new Error('Only JPEG, PNG, and WebP images are allowed'), { status: 400 }));
      return;
    }
    callback(null, true);
  },
});

restaurantRouter.post('/uploads/images', requireRoles(...managementRoles), imageUpload.single('image'), (req, res) => {
  if (!req.file) { res.status(400).json({ error: 'An image file is required' }); return; }
  res.status(201).json({ url: `/uploads/${path.basename(req.file.filename)}` });
});

restaurantRouter.get('/dashboard', async (req, res, next) => {
  try {
    const result = await db.request()
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .execute('dbo.usp_GetBranchDashboard');
    const recent = await db.request()
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .query(`SELECT TOP 8 o.OrderId AS id, o.OrderNumber AS orderNumber, o.Status AS status,
                     o.OrderType AS orderType, o.CreatedAt AS createdAt, t.TableNumber AS tableNumber,
                     COALESCE(SUM(i.Quantity * i.UnitPrice), 0) AS total
              FROM dbo.Orders o
              LEFT JOIN dbo.RestaurantTables t ON t.TableId = o.TableId AND t.TenantId = o.TenantId AND t.DataSpace = o.DataSpace
              LEFT JOIN dbo.OrderItems i
                ON i.OrderId = o.OrderId AND i.TenantId = o.TenantId AND i.DataSpace = o.DataSpace
              WHERE o.TenantId = @tenantId AND o.DataSpace = @dataSpace
              GROUP BY o.OrderId, o.OrderNumber, o.Status, o.OrderType, o.CreatedAt, t.TableNumber
              ORDER BY o.CreatedAt DESC`);
    const metrics = result.recordset[0];
    const isServiceStaff = req.user!.roles.some((role) => ['Waiter', 'Cook'].includes(role));
    res.json({
      metrics: isServiceStaff ? { ...metrics, SalesToday: null } : metrics,
      recentOrders: recent.recordset,
    });
  } catch (error) {
    next(error);
  }
});

restaurantRouter.get('/settings', requireRoles(...managementRoles, 'KitchenStaff'), async (req, res, next) => {
  try {
    const result = await db.request().input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .query(`SELECT TaxRate AS taxRate, ServiceChargeRate AS serviceChargeRate,
                   ReceiptFooter AS receiptFooter, ThemeName AS themeName,
                   ThemePrimary AS themePrimary, ThemeAccent AS themeAccent,
                   ThemeBackground AS themeBackground, UpdatedAt AS updatedAt
              FROM dbo.RestaurantSettings WHERE TenantId = @tenantId AND DataSpace = @dataSpace`);
    if (!result.recordset[0]) { res.status(404).json({ error: 'Restaurant settings not found' }); return; }
    res.json(result.recordset[0]);
  } catch (error) { next(error); }
});

restaurantRouter.patch('/settings', requireRoles(...managementRoles), async (req, res, next) => {
  const parsed = z.object({
    taxRate: z.number().finite().min(0).max(100).optional(),
    serviceChargeRate: z.number().finite().min(0).max(100).optional(),
    receiptFooter: z.string().max(500).nullable().optional(),
    themeName: z.enum(['Thyme', 'Aurora', 'Glossy', 'Ocean', 'Sunset', 'Midnight', 'Sunrise', 'Custom']).optional(),
    themePrimary: z.string().regex(/^#[0-9a-fA-F]{6}$/).transform((value) => value.toUpperCase()).optional(),
    themeAccent: z.string().regex(/^#[0-9a-fA-F]{6}$/).transform((value) => value.toUpperCase()).optional(),
    themeBackground: z.string().regex(/^#[0-9a-fA-F]{6}$/).transform((value) => value.toUpperCase()).optional(),
  }).refine((value) => Object.keys(value).length > 0).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Provide at least one valid restaurant setting' }); return; }
  try {
    const result = await db.request()
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('taxRate', sql.Decimal(5, 2), parsed.data.taxRate ?? null)
      .input('hasTaxRate', sql.Bit, parsed.data.taxRate === undefined ? 0 : 1)
      .input('serviceChargeRate', sql.Decimal(5, 2), parsed.data.serviceChargeRate ?? null)
      .input('hasServiceChargeRate', sql.Bit, parsed.data.serviceChargeRate === undefined ? 0 : 1)
      .input('receiptFooter', sql.NVarChar(500), parsed.data.receiptFooter ?? null)
      .input('hasReceiptFooter', sql.Bit, parsed.data.receiptFooter === undefined ? 0 : 1)
      .input('themeName', sql.NVarChar(20), parsed.data.themeName ?? null)
      .input('hasThemeName', sql.Bit, parsed.data.themeName === undefined ? 0 : 1)
      .input('themePrimary', sql.NVarChar(7), parsed.data.themePrimary ?? null)
      .input('hasThemePrimary', sql.Bit, parsed.data.themePrimary === undefined ? 0 : 1)
      .input('themeAccent', sql.NVarChar(7), parsed.data.themeAccent ?? null)
      .input('hasThemeAccent', sql.Bit, parsed.data.themeAccent === undefined ? 0 : 1)
      .input('themeBackground', sql.NVarChar(7), parsed.data.themeBackground ?? null)
      .input('hasThemeBackground', sql.Bit, parsed.data.themeBackground === undefined ? 0 : 1)
      .query(`UPDATE dbo.RestaurantSettings
              SET TaxRate = CASE WHEN @hasTaxRate = 1 THEN @taxRate ELSE TaxRate END,
                  ServiceChargeRate = CASE WHEN @hasServiceChargeRate = 1 THEN @serviceChargeRate ELSE ServiceChargeRate END,
                  ReceiptFooter = CASE WHEN @hasReceiptFooter = 1 THEN @receiptFooter ELSE ReceiptFooter END,
                  ThemeName = CASE WHEN @hasThemeName = 1 THEN @themeName ELSE ThemeName END,
                  ThemePrimary = CASE WHEN @hasThemePrimary = 1 THEN @themePrimary ELSE ThemePrimary END,
                  ThemeAccent = CASE WHEN @hasThemeAccent = 1 THEN @themeAccent ELSE ThemeAccent END,
                  ThemeBackground = CASE WHEN @hasThemeBackground = 1 THEN @themeBackground ELSE ThemeBackground END,
                  UpdatedAt = SYSUTCDATETIME()
              OUTPUT INSERTED.TaxRate AS taxRate, INSERTED.ServiceChargeRate AS serviceChargeRate,
                INSERTED.ReceiptFooter AS receiptFooter, INSERTED.ThemeName AS themeName,
                INSERTED.ThemePrimary AS themePrimary, INSERTED.ThemeAccent AS themeAccent,
                INSERTED.ThemeBackground AS themeBackground, INSERTED.UpdatedAt AS updatedAt
              WHERE TenantId = @tenantId AND DataSpace = @dataSpace`);
    if (!result.recordset[0]) { res.status(404).json({ error: 'Restaurant settings not found' }); return; }
    res.json(result.recordset[0]);
  } catch (error) { next(error); }
});

restaurantRouter.get('/categories', async (req, res, next) => {
  try {
    const result = await db.request().input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .query(`SELECT CategoryId AS id, Name AS name, SortOrder AS sortOrder, IsActive AS isActive
              FROM dbo.MenuCategories WHERE TenantId = @tenantId AND DataSpace = @dataSpace
              ORDER BY SortOrder, Name`);
    res.json(result.recordset);
  } catch (error) { next(error); }
});

restaurantRouter.post('/categories', requireRoles(...managementRoles), async (req, res, next) => {
  const input = z.object({ name: z.string().trim().min(1).max(100) }).safeParse(req.body);
  if (!input.success) { res.status(400).json({ error: 'Category name is required' }); return; }
  try {
    const result = await db.request().input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('name', sql.NVarChar(100), input.data.name)
      .query(`INSERT dbo.MenuCategories(TenantId, DataSpace, Name)
              OUTPUT INSERTED.CategoryId AS id, INSERTED.Name AS name
              VALUES (@tenantId, @dataSpace, @name)`);
    res.status(201).json(result.recordset[0]);
  } catch (error) { next(error); }
});

restaurantRouter.get('/offers', async (req, res, next) => {
  try {
    const result = await db.request().input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .query(`SELECT o.OfferId AS id, o.Name AS name, o.DiscountPercent AS discountPercent,
                     o.StartsAt AS startsAt, o.EndsAt AS endsAt, o.IsActive AS isActive,
                     m.Name AS menuItem
              FROM dbo.MenuOffers o
              INNER JOIN dbo.MenuItems m ON m.MenuItemId = o.MenuItemId AND m.TenantId = o.TenantId AND m.DataSpace = o.DataSpace
              WHERE o.TenantId = @tenantId AND o.DataSpace = @dataSpace
                AND o.EndsAt > SYSUTCDATETIME() ORDER BY o.StartsAt DESC`);
    res.json(result.recordset);
  } catch (error) { next(error); }
});

restaurantRouter.post('/offers', requireRoles(...managementRoles), async (req, res, next) => {
  const parsed = z.object({
    menuItemId: z.string().guid(),
    name: z.string().trim().min(1).max(120),
    discountPercent: z.number().finite().gt(0).max(100),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
  }).safeParse(req.body);
  if (!parsed.success || new Date(parsed.data.endsAt).getTime() <= new Date(parsed.data.startsAt).getTime()) {
    res.status(400).json({ error: 'Provide a valid offer and an end date later than its start date' });
    return;
  }
  try {
    const result = await db.request()
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('menuItemId', sql.UniqueIdentifier, parsed.data.menuItemId)
      .input('name', sql.NVarChar(120), parsed.data.name)
      .input('discountPercent', sql.Decimal(5, 2), parsed.data.discountPercent)
      .input('startsAt', sql.DateTime2, new Date(parsed.data.startsAt))
      .input('endsAt', sql.DateTime2, new Date(parsed.data.endsAt))
      .query(`INSERT dbo.MenuOffers(TenantId, DataSpace, MenuItemId, Name, DiscountPercent, StartsAt, EndsAt)
              OUTPUT INSERTED.OfferId AS id, INSERTED.Name AS name, INSERTED.DiscountPercent AS discountPercent,
                INSERTED.StartsAt AS startsAt, INSERTED.EndsAt AS endsAt, INSERTED.IsActive AS isActive
              VALUES (@tenantId, @dataSpace, @menuItemId, @name, @discountPercent, @startsAt, @endsAt)`);
    res.status(201).json(result.recordset[0]);
  } catch (error) { next(error); }
});

restaurantRouter.patch('/offers/:id/active', requireRoles(...managementRoles), async (req, res, next) => {
  const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'isActive must be a boolean' }); return; }
  try {
    const result = await db.request()
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('isActive', sql.Bit, parsed.data.isActive)
      .query(`UPDATE dbo.MenuOffers SET IsActive = @isActive
              OUTPUT INSERTED.OfferId AS id, INSERTED.IsActive AS isActive
              WHERE OfferId = @id AND TenantId = @tenantId AND DataSpace = @dataSpace`);
    if (!result.recordset[0]) { res.status(404).json({ error: 'Offer not found' }); return; }
    res.json(result.recordset[0]);
  } catch (error) { next(error); }
});

restaurantRouter.get('/menu', async (req, res, next) => {
  try {
    const result = await db.request().input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .query(`SELECT m.MenuItemId AS id, m.Name AS name, m.Description AS description,
                     CAST(m.Price * (1 - COALESCE(o.DiscountPercent, 0) / 100.0) AS DECIMAL(18,2)) AS price,
                     m.Price AS originalPrice, o.DiscountPercent AS discountPercent,
                     m.ImageUrl AS imageUrl, m.IsAvailable AS isAvailable,
                     c.CategoryId AS categoryId, c.Name AS category
              FROM dbo.MenuItems m
              INNER JOIN dbo.MenuCategories c ON c.CategoryId = m.CategoryId AND c.TenantId = m.TenantId AND c.DataSpace = m.DataSpace
              OUTER APPLY (SELECT MAX(mo.DiscountPercent) AS DiscountPercent
                FROM dbo.MenuOffers mo WHERE mo.MenuItemId = m.MenuItemId AND mo.TenantId = m.TenantId
                  AND mo.DataSpace = m.DataSpace AND mo.IsActive = 1
                  AND mo.StartsAt <= SYSUTCDATETIME() AND mo.EndsAt > SYSUTCDATETIME()) o
              WHERE m.TenantId = @tenantId AND m.DataSpace = @dataSpace
              ORDER BY c.SortOrder, c.Name, m.Name`);
    res.json(result.recordset);
  } catch (error) { next(error); }
});

restaurantRouter.post('/menu', requireRoles(...managementRoles), async (req, res, next) => {
  const input = z.object({
    categoryId: z.string().guid(),
    name: z.string().trim().min(1).max(160),
    description: z.string().max(500).optional(),
    price: z.number().finite().min(0).max(1000000),
    imageUrl: z.string().max(500).optional(),
  }).safeParse(req.body);
  if (!input.success) { res.status(400).json({ error: 'Invalid menu item', details: input.error.flatten().fieldErrors }); return; }
  try {
    const result = await db.request().input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('categoryId', sql.UniqueIdentifier, input.data.categoryId)
      .input('name', sql.NVarChar(160), input.data.name)
      .input('description', sql.NVarChar(500), input.data.description ?? null)
      .input('price', sql.Decimal(18, 2), input.data.price)
      .input('imageUrl', sql.NVarChar(500), input.data.imageUrl ?? null)
      .query(`INSERT dbo.MenuItems(TenantId, DataSpace, CategoryId, Name, Description, Price, ImageUrl)
              OUTPUT INSERTED.MenuItemId AS id, INSERTED.Name AS name, INSERTED.Price AS price
              VALUES (@tenantId, @dataSpace, @categoryId, @name, @description, @price, @imageUrl)`);
    res.status(201).json(result.recordset[0]);
  } catch (error) { next(error); }
});

restaurantRouter.patch('/menu/:id/availability', requireRoles(...managementRoles), async (req, res, next) => {
  const input = z.object({ isAvailable: z.boolean() }).safeParse(req.body);
  if (!input.success) { res.status(400).json({ error: 'isAvailable must be a boolean' }); return; }
  try {
    const result = await db.request()
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('isAvailable', sql.Bit, input.data.isAvailable)
      .query(`UPDATE dbo.MenuItems SET IsAvailable = @isAvailable
              OUTPUT INSERTED.MenuItemId AS id, INSERTED.IsAvailable AS isAvailable
              WHERE MenuItemId = @id AND TenantId = @tenantId AND DataSpace = @dataSpace`);
    if (!result.recordset[0]) { res.status(404).json({ error: 'Menu item not found' }); return; }
    res.json(result.recordset[0]);
  } catch (error) { next(error); }
});

restaurantRouter.get('/tables', async (req, res, next) => {
  try {
    const result = await db.request().input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .query(`SELECT TableId AS id, TableNumber AS tableNumber, Capacity AS capacity, Status AS status
              FROM dbo.RestaurantTables WHERE TenantId = @tenantId AND DataSpace = @dataSpace
              ORDER BY TableNumber`);
    res.json(result.recordset);
  } catch (error) { next(error); }
});

restaurantRouter.post('/tables', requireRoles(...managementRoles), async (req, res, next) => {
  const input = z.object({ tableNumber: z.string().trim().min(1).max(20), capacity: z.number().int().min(1).max(100) }).safeParse(req.body);
  if (!input.success) { res.status(400).json({ error: 'Invalid table details' }); return; }
  try {
    const result = await db.request().input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('tableNumber', sql.NVarChar(20), input.data.tableNumber)
      .input('capacity', sql.Int, input.data.capacity)
      .query(`INSERT dbo.RestaurantTables(TenantId, DataSpace, TableNumber, Capacity)
              OUTPUT INSERTED.TableId AS id, INSERTED.TableNumber AS tableNumber, INSERTED.Capacity AS capacity
              VALUES (@tenantId, @dataSpace, @tableNumber, @capacity)`);
    res.status(201).json(result.recordset[0]);
  } catch (error) { next(error); }
});

restaurantRouter.get('/orders', async (req, res, next) => {
  try {
    const result = await db.request().input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .query(`SELECT o.OrderId AS id, o.OrderNumber AS orderNumber, o.Status AS status,
                     o.OrderType AS orderType, o.Notes AS notes, o.CreatedAt AS createdAt,
                     o.UpdatedAt AS updatedAt, o.WaiterId AS waiterId,
                     waiter.FullName AS waiterName, creator.FullName AS createdByName,
                     t.TableNumber AS tableNumber, i.MenuItemId AS menuItemId,
                     m.Name AS itemName, i.Quantity AS quantity, i.UnitPrice AS unitPrice,
                     i.Notes AS itemNotes
              FROM dbo.Orders o
              LEFT JOIN dbo.RestaurantTables t ON t.TableId = o.TableId AND t.TenantId = o.TenantId AND t.DataSpace = o.DataSpace
              LEFT JOIN dbo.Users waiter ON waiter.UserId = o.WaiterId
              LEFT JOIN dbo.Users creator ON creator.UserId = o.CreatedBy
              LEFT JOIN dbo.OrderItems i ON i.OrderId = o.OrderId AND i.TenantId = o.TenantId AND i.DataSpace = o.DataSpace
              LEFT JOIN dbo.MenuItems m ON m.MenuItemId = i.MenuItemId AND m.TenantId = i.TenantId AND m.DataSpace = i.DataSpace
              WHERE o.TenantId = @tenantId AND o.DataSpace = @dataSpace
                AND o.Status NOT IN (N'Completed', N'Cancelled')
              ORDER BY o.CreatedAt DESC`);
    res.json(result.recordset);
  } catch (error) { next(error); }
});

restaurantRouter.get('/orders/history', async (req, res, next) => {
  try {
    const result = await db.request()
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .query(`SELECT o.OrderId AS id, o.OrderNumber AS orderNumber, o.Status AS status,
                     o.OrderType AS orderType, o.Notes AS notes, o.CreatedAt AS createdAt,
                     o.UpdatedAt AS updatedAt, o.WaiterId AS waiterId,
                     waiter.FullName AS waiterName, creator.FullName AS createdByName,
                     t.TableNumber AS tableNumber, i.MenuItemId AS menuItemId,
                     m.Name AS itemName, i.Quantity AS quantity, i.UnitPrice AS unitPrice,
                     i.Notes AS itemNotes,
                     COALESCE(SUM(i.Quantity * i.UnitPrice) OVER
                       (PARTITION BY o.TenantId, o.DataSpace, o.OrderId), 0) AS total
              FROM dbo.Orders o
              LEFT JOIN dbo.RestaurantTables t ON t.TableId = o.TableId AND t.TenantId = o.TenantId AND t.DataSpace = o.DataSpace
              LEFT JOIN dbo.Users waiter ON waiter.UserId = o.WaiterId
              LEFT JOIN dbo.Users creator ON creator.UserId = o.CreatedBy
              LEFT JOIN dbo.OrderItems i ON i.OrderId = o.OrderId AND i.TenantId = o.TenantId AND i.DataSpace = o.DataSpace
              LEFT JOIN dbo.MenuItems m ON m.MenuItemId = i.MenuItemId AND m.TenantId = i.TenantId AND m.DataSpace = i.DataSpace
              WHERE o.TenantId = @tenantId AND o.DataSpace = @dataSpace
                AND o.Status IN (N'Completed', N'Cancelled')
              ORDER BY o.CreatedAt DESC, m.Name`);
    res.json(result.recordset);
  } catch (error) { next(error); }
});

restaurantRouter.get('/orders/:id', async (req, res, next) => {
  const orderId = z.string().guid().safeParse(req.params.id);
  if (!orderId.success) { res.status(400).json({ error: 'Invalid order id' }); return; }
  try {
    const result = await db.request()
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('orderId', sql.UniqueIdentifier, orderId.data)
      .query(`SELECT o.OrderId AS id, o.OrderNumber AS orderNumber, o.Status AS status,
                     o.OrderType AS orderType, o.Notes AS notes, o.CreatedAt AS createdAt,
                     o.UpdatedAt AS updatedAt, o.WaiterId AS waiterId,
                     waiter.FullName AS waiterName, creator.FullName AS createdByName,
                     t.TableNumber AS tableNumber, i.MenuItemId AS menuItemId,
                     m.Name AS itemName, i.Quantity AS quantity, i.UnitPrice AS unitPrice,
                     i.Notes AS itemNotes
              FROM dbo.Orders o
              LEFT JOIN dbo.RestaurantTables t ON t.TableId = o.TableId AND t.TenantId = o.TenantId AND t.DataSpace = o.DataSpace
              LEFT JOIN dbo.Users waiter ON waiter.UserId = o.WaiterId
              LEFT JOIN dbo.Users creator ON creator.UserId = o.CreatedBy
              LEFT JOIN dbo.OrderItems i ON i.OrderId = o.OrderId AND i.TenantId = o.TenantId AND i.DataSpace = o.DataSpace
              LEFT JOIN dbo.MenuItems m ON m.MenuItemId = i.MenuItemId AND m.TenantId = i.TenantId AND m.DataSpace = i.DataSpace
              WHERE o.OrderId = @orderId AND o.TenantId = @tenantId AND o.DataSpace = @dataSpace
              ORDER BY m.Name`);
    if (!result.recordset.length) { res.status(404).json({ error: 'Order not found' }); return; }
    res.json(result.recordset);
  } catch (error) { next(error); }
});

restaurantRouter.post('/orders', requireRoles(...managementRoles, 'Waiter', 'KitchenStaff'), async (req, res, next) => {
  const input = z.object({
    tableId: z.string().guid().nullable().optional(),
    orderType: z.enum(['DineIn', 'Takeaway', 'Delivery']).default('DineIn'),
    notes: z.string().max(500).optional(),
    items: z.array(z.object({ menuItemId: z.string().guid(), quantity: z.number().int().min(1).max(1000), notes: z.string().max(300).optional() })).min(1).max(100),
  }).safeParse(req.body);
  if (!input.success) { res.status(400).json({ error: 'Invalid order', details: input.error.flatten().fieldErrors }); return; }
  const transaction = new sql.Transaction(db);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    if (input.data.tableId) {
      const table = await new sql.Request(transaction)
        .input('tableId', sql.UniqueIdentifier, input.data.tableId)
        .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
        .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
        .query(`SELECT TableId FROM dbo.RestaurantTables WITH (UPDLOCK)
                WHERE TableId = @tableId AND TenantId = @tenantId AND DataSpace = @dataSpace AND Status = N'Available'`);
      if (!table.recordset[0]) throw Object.assign(new Error('Selected table is not available in this branch'), { status: 400 });
    }
    const waiterId = input.data.tableId
      ? await assignAvailableWaiter(transaction, req.branch!.tenantId, req.branch!.dataSpace, input.data.tableId)
      : null;
    const itemIds = [...new Set(input.data.items.map((item) => item.menuItemId))];
    const menuItems = new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace);
    for (let i = 0; i < itemIds.length; i++) {
      menuItems.input(`item${i}`, sql.UniqueIdentifier, itemIds[i]);
    }
    const validItems = await menuItems.query(`SELECT m.MenuItemId,
        CAST(m.Price * (1 - COALESCE(o.DiscountPercent, 0) / 100.0) AS DECIMAL(18,2)) AS Price
      FROM dbo.MenuItems m
      OUTER APPLY (SELECT MAX(mo.DiscountPercent) AS DiscountPercent
        FROM dbo.MenuOffers mo WHERE mo.MenuItemId = m.MenuItemId AND mo.TenantId = m.TenantId
          AND mo.DataSpace = m.DataSpace AND mo.IsActive = 1
          AND mo.StartsAt <= SYSUTCDATETIME() AND mo.EndsAt > SYSUTCDATETIME()) o
      WHERE m.TenantId = @tenantId AND m.DataSpace = @dataSpace AND m.IsAvailable = 1
        AND m.MenuItemId IN (${itemIds.map((_, i) => `@item${i}`).join(',')})`);
    if (validItems.recordset.length !== itemIds.length) throw Object.assign(new Error('One or more menu items are unavailable'), { status: 400 });
    const orderResult = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('tableId', sql.UniqueIdentifier, input.data.tableId ?? null)
      .input('createdBy', sql.UniqueIdentifier, req.user!.userId)
      .input('createdByTenantId', sql.UniqueIdentifier, req.user!.roles.includes('SuperAdmin') ? null : req.branch!.tenantId)
      .input('createdByDataSpace', sql.UniqueIdentifier, req.user!.roles.includes('SuperAdmin') ? null : req.branch!.dataSpace)
      .input('waiterId', sql.UniqueIdentifier, waiterId)
      .input('orderType', sql.NVarChar(20), input.data.orderType)
      .input('notes', sql.NVarChar(500), input.data.notes ?? null)
      .query(`INSERT dbo.Orders(TenantId, DataSpace, TableId, CreatedBy, CreatedByTenantId, CreatedByDataSpace,
                                WaiterId, OrderType, Notes)
              OUTPUT INSERTED.OrderId AS id, INSERTED.OrderNumber AS orderNumber,
                     INSERTED.CreatedAt AS createdAt, INSERTED.UpdatedAt AS updatedAt
              VALUES (@tenantId, @dataSpace, @tableId, @createdBy, @createdByTenantId, @createdByDataSpace,
                      @waiterId, @orderType, @notes)`);
    const order = orderResult.recordset[0];
    const priceById = new Map(validItems.recordset.map((item: { MenuItemId: string; Price: number }) => [item.MenuItemId, item.Price]));
    for (const item of input.data.items) {
      await new sql.Request(transaction)
        .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
        .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
        .input('orderId', sql.UniqueIdentifier, order.id)
        .input('menuItemId', sql.UniqueIdentifier, item.menuItemId)
        .input('quantity', sql.Int, item.quantity)
        .input('unitPrice', sql.Decimal(18, 2), priceById.get(item.menuItemId))
        .input('notes', sql.NVarChar(300), item.notes ?? null)
        .query(`INSERT dbo.OrderItems(TenantId, DataSpace, OrderId, MenuItemId, Quantity, UnitPrice, Notes)
                VALUES (@tenantId, @dataSpace, @orderId, @menuItemId, @quantity, @unitPrice, @notes)`);
    }
    if (input.data.tableId) {
      await new sql.Request(transaction)
        .input('tableId', sql.UniqueIdentifier, input.data.tableId)
        .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
        .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
        .query(`UPDATE dbo.RestaurantTables SET Status = N'Occupied'
                WHERE TableId = @tableId AND TenantId = @tenantId AND DataSpace = @dataSpace`);
    }
    await transaction.commit();
    req.app.get('io').to(`branch:${req.branch!.dataSpace}`).emit('order:created', { ...order, status: 'Pending' });
    res.status(201).json({ ...order, status: 'Pending' });
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    next(error);
  }
});

restaurantRouter.patch('/orders/:id/status', requireRoles(...managementRoles, 'Waiter', 'Cook', 'KitchenStaff'), async (req, res, next) => {
  const input = z.object({ status: z.enum(['Pending', 'Preparing', 'Ready', 'Served', 'Completed', 'Cancelled']) }).safeParse(req.body);
  if (!input.success) { res.status(400).json({ error: 'Invalid order status' }); return; }
  const transaction = new sql.Transaction(db);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const result = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('status', sql.NVarChar(20), input.data.status)
      .query(`UPDATE dbo.Orders SET Status = @status, UpdatedAt = SYSUTCDATETIME()
              OUTPUT INSERTED.OrderId AS id, INSERTED.Status AS status, INSERTED.TableId AS tableId
              WHERE OrderId = @id AND TenantId = @tenantId AND DataSpace = @dataSpace`);
    if (!result.recordset[0]) {
      await transaction.rollback();
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    const updatedOrder = result.recordset[0];
    if (updatedOrder.tableId && ['Completed', 'Cancelled'].includes(updatedOrder.status)) {
      await syncOccupiedTable(transaction, req.branch!.tenantId, req.branch!.dataSpace, updatedOrder.tableId);
    }
    await transaction.commit();
    req.app.get('io').to(`branch:${req.branch!.dataSpace}`).emit('order:updated', result.recordset[0]);
    res.json(result.recordset[0]);
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    next(error);
  }
});

restaurantRouter.post('/orders/:id/bill', requireRoles(...managementRoles), async (req, res, next) => {
  const transaction = new sql.Transaction(db);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const existing = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('orderId', sql.UniqueIdentifier, req.params.id)
      .query(`SELECT b.BillId AS id, b.OrderId AS orderId, b.Total AS total, b.Status AS status,
                     b.Total - COALESCE((SELECT SUM(p.Amount) FROM dbo.Payments p
                       WHERE p.BillId = b.BillId AND p.TenantId = b.TenantId AND p.DataSpace = b.DataSpace), 0) AS balance
              FROM dbo.Bills b WHERE b.OrderId = @orderId AND b.TenantId = @tenantId AND b.DataSpace = @dataSpace`);
    if (existing.recordset[0]) {
      await transaction.rollback();
      res.json(existing.recordset[0]);
      return;
    }
    const orderItems = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('orderId', sql.UniqueIdentifier, req.params.id)
      .query(`SELECT o.OrderId, o.TableId, i.MenuItemId, m.Name, i.Quantity, i.UnitPrice,
                     SUM(i.Quantity * i.UnitPrice) OVER() AS Subtotal,
                     s.TaxRate, s.ServiceChargeRate
              FROM dbo.Orders o
              INNER JOIN dbo.OrderItems i ON i.OrderId = o.OrderId AND i.TenantId = o.TenantId AND i.DataSpace = o.DataSpace
              INNER JOIN dbo.MenuItems m ON m.MenuItemId = i.MenuItemId AND m.TenantId = i.TenantId AND m.DataSpace = i.DataSpace
              INNER JOIN dbo.RestaurantSettings s ON s.TenantId = o.TenantId AND s.DataSpace = o.DataSpace
              WHERE o.OrderId = @orderId AND o.TenantId = @tenantId AND o.DataSpace = @dataSpace
                AND o.Status <> N'Cancelled'`);
    if (!orderItems.recordset.length) {
      await transaction.rollback();
      res.status(404).json({ error: 'Order not found or has no billable items' });
      return;
    }
    const { Subtotal, TaxRate, ServiceChargeRate } = orderItems.recordset[0];
    const taxAmount = Number(Subtotal) * Number(TaxRate) / 100;
    const serviceCharge = Number(Subtotal) * Number(ServiceChargeRate) / 100;
    const total = Number((Number(Subtotal) + taxAmount + serviceCharge).toFixed(2));
    const inserted = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('orderId', sql.UniqueIdentifier, req.params.id)
      .input('subtotal', sql.Decimal(18, 2), Number(Subtotal))
      .input('taxAmount', sql.Decimal(18, 2), taxAmount)
      .input('serviceCharge', sql.Decimal(18, 2), serviceCharge)
      .input('total', sql.Decimal(18, 2), total)
      .input('billStatus', sql.NVarChar(20), total === 0 ? 'Paid' : 'Unpaid')
      .query(`INSERT dbo.Bills(TenantId, DataSpace, OrderId, Subtotal, TaxAmount, ServiceCharge, Total, Status)
              OUTPUT INSERTED.BillId AS id, INSERTED.OrderId AS orderId, INSERTED.Total AS total, INSERTED.Status AS status
              VALUES (@tenantId, @dataSpace, @orderId, @subtotal, @taxAmount, @serviceCharge, @total, @billStatus)`);
    const bill = inserted.recordset[0];
    for (const item of orderItems.recordset) {
      await new sql.Request(transaction)
        .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
        .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
        .input('billId', sql.UniqueIdentifier, bill.id)
        .input('menuItemId', sql.UniqueIdentifier, item.MenuItemId)
        .input('name', sql.NVarChar(160), item.Name)
        .input('quantity', sql.Int, item.Quantity)
        .input('unitPrice', sql.Decimal(18, 2), item.UnitPrice)
        .query(`INSERT dbo.BillItems(TenantId, DataSpace, BillId, MenuItemId, Name, Quantity, UnitPrice)
                VALUES (@tenantId, @dataSpace, @billId, @menuItemId, @name, @quantity, @unitPrice)`);
    }
    if (total === 0) {
      await new sql.Request(transaction)
        .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
        .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
        .input('orderId', sql.UniqueIdentifier, req.params.id)
        .query(`UPDATE dbo.Orders SET Status = N'Completed', UpdatedAt = SYSUTCDATETIME()
                WHERE OrderId = @orderId AND TenantId = @tenantId AND DataSpace = @dataSpace`);
      if (orderItems.recordset[0].TableId) {
        await syncOccupiedTable(transaction, req.branch!.tenantId, req.branch!.dataSpace, orderItems.recordset[0].TableId);
      }
    }
    await transaction.commit();
    if (total === 0) req.app.get('io').to(`branch:${req.branch!.dataSpace}`).emit('order:updated', { id: orderItems.recordset[0].OrderId, status: 'Completed' });
    res.status(201).json({ ...bill, balance: total });
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    next(error);
  }
});

restaurantRouter.post('/bills/:billId/payments', requireRoles(...managementRoles), async (req, res, next) => {
  const parsed = z.object({
    amount: z.number().finite().positive().max(10000000),
    method: z.enum(['Cash', 'Card', 'Online', 'Other']),
    reference: z.string().max(120).optional(),
  }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid payment details' }); return; }
  const transaction = new sql.Transaction(db);
  try {
    await transaction.begin();
    const billResult = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('billId', sql.UniqueIdentifier, req.params.billId)
      .query(`SELECT b.BillId, b.OrderId, b.Total, b.Status, o.TableId
              FROM dbo.Bills b WITH (UPDLOCK, ROWLOCK)
              INNER JOIN dbo.Orders o ON o.OrderId = b.OrderId AND o.TenantId = b.TenantId AND o.DataSpace = b.DataSpace
              WHERE b.BillId = @billId AND b.TenantId = @tenantId AND b.DataSpace = @dataSpace`);
    const bill = billResult.recordset[0];
    if (!bill || bill.Status === 'Voided') {
      await transaction.rollback();
      res.status(404).json({ error: 'Bill not found or voided' });
      return;
    }
    const paidResult = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('billId', sql.UniqueIdentifier, req.params.billId)
      .query('SELECT COALESCE(SUM(Amount), 0) AS Paid FROM dbo.Payments WHERE BillId = @billId AND TenantId = @tenantId AND DataSpace = @dataSpace');
    const paid = Number(paidResult.recordset[0].Paid);
    const amount = Number(parsed.data.amount.toFixed(2));
    if (amount > Number(bill.Total) - paid + 0.001) {
      await transaction.rollback();
      res.status(400).json({ error: 'Payment exceeds the bill balance' });
      return;
    }
    const inserted = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('billId', sql.UniqueIdentifier, req.params.billId)
      .input('amount', sql.Decimal(18, 2), amount)
      .input('method', sql.NVarChar(20), parsed.data.method)
      .input('reference', sql.NVarChar(120), parsed.data.reference ?? null)
      .query(`INSERT dbo.Payments(TenantId, DataSpace, BillId, Amount, Method, Reference)
              OUTPUT INSERTED.PaymentId AS id, INSERTED.Amount AS amount, INSERTED.PaidAt AS paidAt
              VALUES (@tenantId, @dataSpace, @billId, @amount, @method, @reference)`);
    const isPaid = paid + amount >= Number(bill.Total) - 0.001;
    await new sql.Request(transaction).input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('billId', sql.UniqueIdentifier, req.params.billId)
      .input('status', sql.NVarChar(20), isPaid ? 'Paid' : 'PartiallyPaid')
      .query('UPDATE dbo.Bills SET Status = @status WHERE BillId = @billId AND TenantId = @tenantId AND DataSpace = @dataSpace');
    if (isPaid) {
      await new sql.Request(transaction).input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
        .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
        .input('billId', sql.UniqueIdentifier, req.params.billId)
        .query(`UPDATE o SET Status = N'Completed', UpdatedAt = SYSUTCDATETIME()
                FROM dbo.Orders o
                INNER JOIN dbo.Bills b ON b.OrderId = o.OrderId AND b.TenantId = o.TenantId AND b.DataSpace = o.DataSpace
                WHERE b.BillId = @billId AND o.TenantId = @tenantId AND o.DataSpace = @dataSpace`);
      if (bill.TableId) {
        await syncOccupiedTable(transaction, req.branch!.tenantId, req.branch!.dataSpace, bill.TableId);
      }
    }
    await transaction.commit();
    if (isPaid) req.app.get('io').to(`branch:${req.branch!.dataSpace}`).emit('order:updated', { id: bill.OrderId, status: 'Completed' });
    res.status(201).json({ ...inserted.recordset[0], billStatus: isPaid ? 'Paid' : 'PartiallyPaid' });
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    next(error);
  }
});

restaurantRouter.get('/inventory', requireRoles(...managementRoles, 'KitchenStaff'), async (req, res, next) => {
  try {
    const result = await db.request().input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .query(`SELECT InventoryId AS id, Name AS name, Unit AS unit, Quantity AS quantity,
                     ReorderLevel AS reorderLevel, UpdatedAt AS updatedAt
              FROM dbo.Inventory WHERE TenantId = @tenantId AND DataSpace = @dataSpace ORDER BY Name`);
    res.json(result.recordset);
  } catch (error) { next(error); }
});

restaurantRouter.post('/inventory', requireRoles(...managementRoles), async (req, res, next) => {
  const parsed = z.object({
    name: z.string().trim().min(1).max(160), unit: z.string().trim().min(1).max(30),
    quantity: z.number().finite().min(0), reorderLevel: z.number().finite().min(0),
  }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid inventory item' }); return; }
  try {
    const result = await db.request().input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('name', sql.NVarChar(160), parsed.data.name)
      .input('unit', sql.NVarChar(30), parsed.data.unit)
      .input('quantity', sql.Decimal(18, 2), parsed.data.quantity)
      .input('reorderLevel', sql.Decimal(18, 2), parsed.data.reorderLevel)
      .query(`INSERT dbo.Inventory(TenantId, DataSpace, Name, Unit, Quantity, ReorderLevel)
              OUTPUT INSERTED.InventoryId AS id, INSERTED.Name AS name, INSERTED.Quantity AS quantity,
                INSERTED.Unit AS unit, INSERTED.ReorderLevel AS reorderLevel
              VALUES (@tenantId, @dataSpace, @name, @unit, @quantity, @reorderLevel)`);
    res.status(201).json(result.recordset[0]);
  } catch (error) { next(error); }
});

restaurantRouter.patch('/inventory/:id', requireRoles(...managementRoles), async (req, res, next) => {
  const parsed = z.object({
    quantity: z.number().finite().min(0).optional(),
    reorderLevel: z.number().finite().min(0).optional(),
  }).refine((value) => Object.keys(value).length > 0).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Provide a non-negative stock quantity or reorder level' }); return; }
  try {
    const result = await db.request()
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('id', sql.UniqueIdentifier, req.params.id)
      .input('quantity', sql.Decimal(18, 2), parsed.data.quantity ?? null)
      .input('hasQuantity', sql.Bit, parsed.data.quantity === undefined ? 0 : 1)
      .input('reorderLevel', sql.Decimal(18, 2), parsed.data.reorderLevel ?? null)
      .input('hasReorderLevel', sql.Bit, parsed.data.reorderLevel === undefined ? 0 : 1)
      .query(`UPDATE dbo.Inventory
              SET Quantity = CASE WHEN @hasQuantity = 1 THEN @quantity ELSE Quantity END,
                  ReorderLevel = CASE WHEN @hasReorderLevel = 1 THEN @reorderLevel ELSE ReorderLevel END,
                  UpdatedAt = SYSUTCDATETIME()
              OUTPUT INSERTED.InventoryId AS id, INSERTED.Name AS name, INSERTED.Quantity AS quantity,
                INSERTED.Unit AS unit, INSERTED.ReorderLevel AS reorderLevel
              WHERE InventoryId = @id AND TenantId = @tenantId AND DataSpace = @dataSpace`);
    if (!result.recordset[0]) { res.status(404).json({ error: 'Inventory item not found' }); return; }
    res.json(result.recordset[0]);
  } catch (error) { next(error); }
});

restaurantRouter.get('/bills/:orderId/pdf', requireRoles(...managementRoles, 'KitchenStaff'), async (req, res, next) => {
  try {
    const result = await db.request()
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .input('orderId', sql.UniqueIdentifier, req.params.orderId)
      .query(`SELECT o.OrderNumber, o.CreatedAt, i.Quantity, i.UnitPrice, m.Name,
                     b.Subtotal, b.TaxAmount, b.ServiceCharge, b.Total,
                     s.TaxRate, s.ServiceChargeRate, s.ReceiptFooter
              FROM dbo.Orders o INNER JOIN dbo.OrderItems i
                ON i.OrderId = o.OrderId AND i.TenantId = o.TenantId AND i.DataSpace = o.DataSpace
              INNER JOIN dbo.MenuItems m ON m.MenuItemId = i.MenuItemId AND m.TenantId = i.TenantId AND m.DataSpace = i.DataSpace
              INNER JOIN dbo.RestaurantSettings s ON s.TenantId = o.TenantId AND s.DataSpace = o.DataSpace
              LEFT JOIN dbo.Bills b ON b.OrderId = o.OrderId AND b.TenantId = o.TenantId AND b.DataSpace = o.DataSpace
              WHERE o.OrderId = @orderId AND o.TenantId = @tenantId AND o.DataSpace = @dataSpace`);
    if (!result.recordset.length) { res.status(404).json({ error: 'Order not found' }); return; }
    const PDFDocument = (await import('pdfkit')).default;
    const doc = new PDFDocument({ margin: 48 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="bill-${result.recordset[0].OrderNumber}.pdf"`);
    doc.pipe(res);
    doc.fontSize(20).text('Restaurant bill');
    doc.moveDown().fontSize(11).text(`Order #${result.recordset[0].OrderNumber}`);
    doc.text(`Date: ${new Date(result.recordset[0].CreatedAt).toLocaleString()}`);
    doc.moveDown();
    const formatRupees = (value: number) => `INR ${new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)}`;
    let subtotal = 0;
    for (const item of result.recordset) {
      const total = Number(item.Quantity) * Number(item.UnitPrice);
      subtotal += total;
      doc.text(`${item.Name}  x${item.Quantity}  ${formatRupees(total)}`);
    }
    const bill = result.recordset[0];
    const subtotalAmount = Number(bill.Subtotal ?? subtotal);
    const taxAmount = Number(bill.TaxAmount ?? subtotalAmount * Number(bill.TaxRate) / 100);
    const serviceCharge = Number(bill.ServiceCharge ?? subtotalAmount * Number(bill.ServiceChargeRate) / 100);
    const total = Number(bill.Total ?? (subtotalAmount + taxAmount + serviceCharge));
    doc.moveDown().fontSize(11).text(`Subtotal: ${formatRupees(subtotalAmount)}`);
    doc.text(`Tax: ${formatRupees(taxAmount)}`);
    doc.text(`Service charge: ${formatRupees(serviceCharge)}`);
    doc.moveDown().fontSize(14).text(`Total: ${formatRupees(total)}`);
    if (bill.ReceiptFooter) doc.moveDown().fontSize(9).fillColor('#66736a').text(bill.ReceiptFooter, { align: 'center' });
    doc.end();
  } catch (error) { next(error); }
});

restaurantRouter.get('/tables/:id/qr', async (req, res, next) => {
  try {
    const result = await db.request().input('id', sql.UniqueIdentifier, req.params.id)
      .input('tenantId', sql.UniqueIdentifier, req.branch!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.branch!.dataSpace)
      .query('SELECT TableNumber FROM dbo.RestaurantTables WHERE TableId = @id AND TenantId = @tenantId AND DataSpace = @dataSpace');
    if (!result.recordset[0]) { res.status(404).json({ error: 'Table not found' }); return; }
    const QRCode = (await import('qrcode')).default;
    const orderUrl = new URL('/order', config.CLIENT_ORIGIN);
    orderUrl.searchParams.set('branch', req.branch!.dataSpace);
    orderUrl.searchParams.set('table', req.params.id);
    const dataUrl = await QRCode.toDataURL(orderUrl.toString());
    res.json({ tableNumber: result.recordset[0].TableNumber, dataUrl });
  } catch (error) { next(error); }
});
