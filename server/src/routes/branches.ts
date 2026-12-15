import { Router } from 'express';
import bcrypt from 'bcrypt';
import nodemailer from 'nodemailer';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { config, isProduction } from '../config';
import { db, sql } from '../db';
import { logger } from '../logger';
import { authenticate, requireCsrf, requireRoles } from '../middleware/auth';
import { hashToken } from '../security/tokens';

export const branchRouter = Router();
branchRouter.use(authenticate);
branchRouter.use((req, res, next) => {
  const dataSpace = req.params.dataSpace;
  if (dataSpace && !z.string().guid().safeParse(dataSpace).success) {
    res.status(400).json({ error: 'Invalid restaurant branch' });
    return;
  }
  next();
});

branchRouter.get('/', async (req, res, next) => {
  try {
    const request = db.request().input('userId', sql.UniqueIdentifier, req.user!.userId);
    if (req.user!.roles.includes('SuperAdmin')) {
      const result = await request.query(
        `SELECT b.DataSpace AS id, b.TenantId AS tenantId,
                CASE WHEN b.Name = t.BusinessName THEN t.BusinessName
                     ELSE CONCAT(t.BusinessName, N' — ', b.Name) END AS name
         FROM dbo.Branches b INNER JOIN dbo.Tenants t ON t.TenantId = b.TenantId
         WHERE b.IsActive = 1 ORDER BY t.BusinessName, b.Name`,
      );
      res.json(result.recordset);
      return;
    }
    const result = await request.query(`SELECT b.DataSpace AS id, b.TenantId AS tenantId, b.Name AS name
      FROM dbo.Branches b INNER JOIN dbo.UserBranches ub
        ON ub.TenantId = b.TenantId AND ub.DataSpace = b.DataSpace
      WHERE ub.UserId = @userId AND b.IsActive = 1 ORDER BY b.Name`);
    res.json(result.recordset);
  } catch (error) { next(error); }
});

branchRouter.post('/', requireCsrf, requireRoles('RestaurantOwner'), async (req, res, next) => {
  const parsed = z.object({
    name: z.string().trim().min(2).max(160),
    address: z.string().trim().max(400).optional(),
    phone: z.string().trim().max(32).optional(),
    currencyCode: z.string().length(3).default('INR'),
  }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid branch details' }); return; }
  const transaction = new sql.Transaction(db);
  try {
    if (!req.user!.tenantId) throw new Error('Restaurant owner has no tenant');
    await transaction.begin();
    const inserted = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.user!.tenantId)
      .input('name', sql.NVarChar(160), parsed.data.name)
      .input('address', sql.NVarChar(400), parsed.data.address ?? null)
      .input('phone', sql.NVarChar(32), parsed.data.phone ?? null)
      .input('currencyCode', sql.Char(3), parsed.data.currencyCode.toUpperCase())
      .query(`INSERT dbo.Branches(TenantId, Name, Address, Phone, CurrencyCode)
              OUTPUT INSERTED.DataSpace AS id, INSERTED.TenantId AS tenantId, INSERTED.Name AS name
              VALUES (@tenantId, @name, @address, @phone, @currencyCode)`);
    const branch = inserted.recordset[0];
    await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.user!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, branch.id)
      .query('INSERT dbo.RestaurantSettings(TenantId, DataSpace) VALUES (@tenantId, @dataSpace)');
    await new sql.Request(transaction)
      .input('userId', sql.UniqueIdentifier, req.user!.userId)
      .input('tenantId', sql.UniqueIdentifier, req.user!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, branch.id)
      .query('INSERT dbo.UserBranches(UserId, TenantId, DataSpace) VALUES (@userId, @tenantId, @dataSpace)');
    await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.user!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, branch.id)
      .query(`INSERT dbo.UserBranches(UserId, TenantId, DataSpace)
              SELECT u.UserId, @tenantId, @dataSpace
              FROM dbo.Users u
              INNER JOIN dbo.UserRoles ur ON ur.UserId = u.UserId
              INNER JOIN dbo.Roles r ON r.RoleId = ur.RoleId AND r.Name = N'RestaurantAdmin'
              WHERE u.TenantId = @tenantId AND u.IsActive = 1
                AND NOT EXISTS (
                  SELECT 1 FROM dbo.UserBranches ub
                  WHERE ub.UserId = u.UserId AND ub.TenantId = @tenantId AND ub.DataSpace = @dataSpace
                )`);
    await transaction.commit();
    res.status(201).json(branch);
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    next(error);
  }
});

branchRouter.post('/:dataSpace/staff', requireCsrf, requireRoles('RestaurantOwner', 'RestaurantAdmin'), async (req, res, next) => {
  const parsed = z.object({
    email: z.string().email().max(320),
    fullName: z.string().trim().min(2).max(160).optional(),
    role: z.enum(['Waiter', 'Cook']),
  }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'A valid email and staff role are required' }); return; }
  if (!req.user!.tenantId) { res.status(403).json({ error: 'Account has no tenant' }); return; }
  const transaction = new sql.Transaction(db);
  try {
    await transaction.begin();
    const branch = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.user!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.params.dataSpace)
      .query('SELECT DataSpace FROM dbo.Branches WHERE TenantId = @tenantId AND DataSpace = @dataSpace AND IsActive = 1');
    if (!branch.recordset[0]) {
      await transaction.rollback();
      res.status(404).json({ error: 'Branch not found' });
      return;
    }
    const userResult = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.user!.tenantId)
      .input('email', sql.NVarChar(320), parsed.data.email.toLowerCase())
      .query('SELECT UserId FROM dbo.Users WHERE TenantId = @tenantId AND Email = @email AND IsActive = 1');
    let userId = userResult.recordset[0]?.UserId;
    let setupUrl: string | undefined;
    if (!userId) {
      if (!parsed.data.fullName) {
        await transaction.rollback();
        res.status(400).json({ error: 'fullName is required when inviting a new team member' });
        return;
      }
      if (isProduction && (!config.SMTP_HOST || !config.SMTP_FROM)) {
        await transaction.rollback();
        res.status(503).json({ error: 'Configure SMTP before inviting a new team member' });
        return;
      }
      const emailExists = await new sql.Request(transaction).input('email', sql.NVarChar(320), parsed.data.email.toLowerCase())
        .query('SELECT UserId FROM dbo.Users WHERE Email = @email');
      if (emailExists.recordset[0]) {
        await transaction.rollback();
        res.status(409).json({ error: 'This email is already registered to another restaurant' });
        return;
      }
      const randomPassword = randomBytes(48).toString('base64url');
      const passwordHash = await bcrypt.hash(randomPassword, 12);
      const insertedUser = await new sql.Request(transaction)
        .input('tenantId', sql.UniqueIdentifier, req.user!.tenantId)
        .input('fullName', sql.NVarChar(160), parsed.data.fullName)
        .input('email', sql.NVarChar(320), parsed.data.email.toLowerCase())
        .input('passwordHash', sql.NVarChar(100), passwordHash)
        .query(`INSERT dbo.Users(TenantId, FullName, Email, PasswordHash)
                OUTPUT INSERTED.UserId VALUES (@tenantId, @fullName, @email, @passwordHash)`);
      userId = insertedUser.recordset[0].UserId;
      const resetToken = randomBytes(48).toString('base64url');
      await new sql.Request(transaction)
        .input('userId', sql.UniqueIdentifier, userId)
        .input('tokenHash', sql.Char(64), hashToken(resetToken))
        .input('expiresAt', sql.DateTime2, new Date(Date.now() + 24 * 60 * 60 * 1000))
        .query('INSERT dbo.PasswordResetTokens(UserId, TokenHash, ExpiresAt) VALUES (@userId, @tokenHash, @expiresAt)');
      setupUrl = `${config.CLIENT_ORIGIN}/reset-password?token=${encodeURIComponent(resetToken)}`;
    }
    const roleResult = await new sql.Request(transaction)
      .input('roleName', sql.NVarChar(40), parsed.data.role)
      .query('SELECT RoleId FROM dbo.Roles WHERE Name = @roleName');
    await new sql.Request(transaction)
      .input('userId', sql.UniqueIdentifier, userId)
      .input('tenantId', sql.UniqueIdentifier, req.user!.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, req.params.dataSpace)
      .query(`IF NOT EXISTS (SELECT 1 FROM dbo.UserBranches WHERE UserId = @userId AND TenantId = @tenantId AND DataSpace = @dataSpace)
              INSERT dbo.UserBranches(UserId, TenantId, DataSpace) VALUES (@userId, @tenantId, @dataSpace)`);
    await new sql.Request(transaction).input('userId', sql.UniqueIdentifier, userId)
      .input('roleId', sql.Int, roleResult.recordset[0].RoleId)
      .query(`IF NOT EXISTS (SELECT 1 FROM dbo.UserRoles WHERE UserId = @userId AND RoleId = @roleId)
              INSERT dbo.UserRoles(UserId, RoleId) VALUES (@userId, @roleId)`);
    await transaction.commit();
    let setupEmailSent = true;
    if (setupUrl) {
      if (config.SMTP_HOST && config.SMTP_FROM) {
        try {
          const transporter = nodemailer.createTransport({
            host: config.SMTP_HOST, port: config.SMTP_PORT, secure: config.SMTP_PORT === 465,
            auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
          });
          await transporter.sendMail({
            from: config.SMTP_FROM, to: parsed.data.email,
            subject: 'You have been invited to thyme.',
            text: `Your restaurant team has invited you. Set your password within 24 hours: ${setupUrl}`,
          });
        } catch (error) {
          setupEmailSent = false;
          logger.error('Team invitation email could not be delivered', { message: error instanceof Error ? error.message : 'unknown' });
        }
      } else {
        setupEmailSent = false;
        logger.info('Team invitation created', { email: parsed.data.email, setupUrl });
      }
    }
    res.status(201).json({ userId, email: parsed.data.email.toLowerCase(), role: parsed.data.role, setupEmailSent });
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    next(error);
  }
});

async function sendSetupEmail(email: string, setupUrl: string): Promise<boolean> {
  if (config.SMTP_HOST && config.SMTP_FROM) {
    try {
      const transporter = nodemailer.createTransport({
        host: config.SMTP_HOST, port: config.SMTP_PORT, secure: config.SMTP_PORT === 465,
        auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
      });
      await transporter.sendMail({
        from: config.SMTP_FROM, to: email,
        subject: 'You have been invited to thyme.',
        text: `Your restaurant team has invited you. Set your password within 24 hours: ${setupUrl}`,
      });
      return true;
    } catch (error) {
      logger.error('Team invitation email could not be delivered', { message: error instanceof Error ? error.message : 'unknown' });
      return false;
    }
  }
  logger.info('Team invitation created', { email, setupUrl });
  return false;
}

export const platformRouter = Router();
platformRouter.use(authenticate, requireRoles('SuperAdmin'), requireCsrf);
platformRouter.use((req, res, next) => {
  for (const value of Object.values(req.params)) {
    if (!z.string().guid().safeParse(value).success) {
      res.status(400).json({ error: 'Invalid resource identifier' });
      return;
    }
  }
  next();
});
platformRouter.get('/tenants', async (_req, res, next) => {
  try {
    const result = await db.request().query(`SELECT t.TenantId AS id, t.BusinessName AS businessName,
      t.Status AS status, t.TrialEndsAt AS trialEndsAt, t.CreatedAt AS createdAt,
      (SELECT COUNT(*) FROM dbo.Branches b WHERE b.TenantId = t.TenantId) AS branchCount,
      (SELECT COUNT(*) FROM dbo.Users u WHERE u.TenantId = t.TenantId) AS userCount
      FROM dbo.Tenants t ORDER BY t.CreatedAt DESC`);
    res.json(result.recordset);
  } catch (error) { next(error); }
});

platformRouter.post('/tenants', async (req, res, next) => {
  const parsed = z.object({
    businessName: z.string().trim().min(2).max(160),
    ownerFullName: z.string().trim().min(2).max(160),
    ownerEmail: z.string().trim().email().max(320).transform((email) => email.toLowerCase()),
    temporaryPassword: z.string().min(12).max(128).regex(/[a-z]/).regex(/[A-Z]/).regex(/[0-9]/),
    themeName: z.enum(['Thyme', 'Aurora', 'Glossy', 'Ocean', 'Sunset', 'Midnight', 'Sunrise', 'Custom']),
    themePrimary: z.string().regex(/^#[0-9a-fA-F]{6}$/).transform((value) => value.toUpperCase()),
    themeAccent: z.string().regex(/^#[0-9a-fA-F]{6}$/).transform((value) => value.toUpperCase()),
    themeBackground: z.string().regex(/^#[0-9a-fA-F]{6}$/).transform((value) => value.toUpperCase()),
  }).strict().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid restaurant, owner, password, and theme details' });
    return;
  }
  const transaction = new sql.Transaction(db);
  try {
    const passwordHash = await bcrypt.hash(parsed.data.temporaryPassword, 12);
    const trialEndsAt = config.TRIAL_DAYS > 0 ? new Date(Date.now() + config.TRIAL_DAYS * 86400000) : null;
    await transaction.begin();
    const existingOwner = await new sql.Request(transaction)
      .input('email', sql.NVarChar(320), parsed.data.ownerEmail)
      .query('SELECT UserId FROM dbo.Users WHERE Email = @email');
    if (existingOwner.recordset[0]) {
      await transaction.rollback();
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }
    const tenant = (await new sql.Request(transaction)
      .input('businessName', sql.NVarChar(160), parsed.data.businessName)
      .input('trialEndsAt', sql.DateTime2, trialEndsAt)
      .query(`INSERT dbo.Tenants(BusinessName, TrialEndsAt)
              OUTPUT INSERTED.TenantId AS id, INSERTED.BusinessName AS businessName,
                     INSERTED.Status AS status, INSERTED.CreatedAt AS createdAt
              VALUES (@businessName, @trialEndsAt)`)).recordset[0];
    const branch = (await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, tenant.id)
      .input('businessName', sql.NVarChar(160), parsed.data.businessName)
      .query(`INSERT dbo.Branches(TenantId, Name)
              OUTPUT INSERTED.DataSpace AS id VALUES (@tenantId, @businessName)`)).recordset[0];
    const owner = (await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, tenant.id)
      .input('fullName', sql.NVarChar(160), parsed.data.ownerFullName)
      .input('email', sql.NVarChar(320), parsed.data.ownerEmail)
      .input('passwordHash', sql.NVarChar(100), passwordHash)
      .query(`INSERT dbo.Users(TenantId, FullName, Email, PasswordHash)
              OUTPUT INSERTED.UserId AS id
              VALUES (@tenantId, @fullName, @email, @passwordHash)`)).recordset[0];
    const role = await new sql.Request(transaction)
      .query("SELECT RoleId FROM dbo.Roles WHERE Name = N'RestaurantOwner'");
    if (!role.recordset[0]) throw new Error('RestaurantOwner role is not configured');
    await new sql.Request(transaction)
      .input('userId', sql.UniqueIdentifier, owner.id)
      .input('roleId', sql.Int, role.recordset[0].RoleId)
      .query('INSERT dbo.UserRoles(UserId, RoleId) VALUES (@userId, @roleId)');
    await new sql.Request(transaction)
      .input('userId', sql.UniqueIdentifier, owner.id)
      .input('tenantId', sql.UniqueIdentifier, tenant.id)
      .input('dataSpace', sql.UniqueIdentifier, branch.id)
      .query('INSERT dbo.UserBranches(UserId, TenantId, DataSpace) VALUES (@userId, @tenantId, @dataSpace)');
    await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, tenant.id)
      .input('dataSpace', sql.UniqueIdentifier, branch.id)
      .input('themeName', sql.NVarChar(20), parsed.data.themeName)
      .input('themePrimary', sql.NVarChar(7), parsed.data.themePrimary)
      .input('themeAccent', sql.NVarChar(7), parsed.data.themeAccent)
      .input('themeBackground', sql.NVarChar(7), parsed.data.themeBackground)
      .query(`INSERT dbo.RestaurantSettings(TenantId, DataSpace, ThemeName, ThemePrimary, ThemeAccent, ThemeBackground)
              VALUES (@tenantId, @dataSpace, @themeName, @themePrimary, @themeAccent, @themeBackground)`);
    const plan = await new sql.Request(transaction)
      .query("SELECT TOP 1 PlanId FROM dbo.SubscriptionPlans WHERE Name = N'Starter' AND IsActive = 1");
    if (plan.recordset[0]) {
      await new sql.Request(transaction)
        .input('tenantId', sql.UniqueIdentifier, tenant.id)
        .input('planId', sql.Int, plan.recordset[0].PlanId)
        .input('endsAt', sql.DateTime2, trialEndsAt)
        .input('status', sql.NVarChar(20), config.TRIAL_DAYS > 0 ? 'Trial' : 'Active')
        .query(`INSERT dbo.Subscriptions(TenantId, PlanId, Status, EndsAt)
                VALUES (@tenantId, @planId, @status, @endsAt)`);
    }
    await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, tenant.id)
      .input('dataSpace', sql.UniqueIdentifier, branch.id)
      .input('userId', sql.UniqueIdentifier, req.user!.userId)
      .query(`INSERT dbo.AuditLogs(TenantId, DataSpace, UserId, Action, Entity, EntityId)
              VALUES (@tenantId, @dataSpace, @userId, N'Restaurant created by platform administrator',
                      N'Tenant', CONVERT(NVARCHAR(100), @tenantId))`);
    await transaction.commit();
    res.status(201).json({
      ...tenant,
      branchCount: 1,
      userCount: 1,
      ownerEmail: parsed.data.ownerEmail,
      branchId: branch.id,
    });
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    next(error);
  }
});

platformRouter.post('/tenants/:tenantId/admins', async (req, res, next) => {
  const parsed = z.object({
    email: z.string().trim().email().max(320).transform((email) => email.toLowerCase()),
    fullName: z.string().trim().min(2).max(160),
  }).strict().safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Provide a valid restaurant admin name and email' }); return; }
  if (isProduction && (!config.SMTP_HOST || !config.SMTP_FROM)) {
    res.status(503).json({ error: 'Configure SMTP before inviting a restaurant admin' });
    return;
  }
  const transaction = new sql.Transaction(db);
  let setupUrl = '';
  try {
    await transaction.begin();
    const tenant = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.params.tenantId)
      .query(`SELECT TenantId AS id FROM dbo.Tenants WHERE TenantId = @tenantId AND Status = N'Active'`);
    if (!tenant.recordset[0]) {
      await transaction.rollback();
      res.status(404).json({ error: 'Active restaurant not found' });
      return;
    }
    const branches = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.params.tenantId)
      .query(`SELECT DataSpace FROM dbo.Branches
              WHERE TenantId = @tenantId AND IsActive = 1`);
    if (!branches.recordset.length) {
      await transaction.rollback();
      res.status(409).json({ error: 'The restaurant has no active workspaces' });
      return;
    }
    const existing = await new sql.Request(transaction)
      .input('email', sql.NVarChar(320), parsed.data.email)
      .query('SELECT UserId FROM dbo.Users WHERE Email = @email');
    if (existing.recordset[0]) {
      await transaction.rollback();
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }
    const randomPassword = randomBytes(48).toString('base64url');
    const passwordHash = await bcrypt.hash(randomPassword, 12);
    const user = (await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.params.tenantId)
      .input('fullName', sql.NVarChar(160), parsed.data.fullName)
      .input('email', sql.NVarChar(320), parsed.data.email)
      .input('passwordHash', sql.NVarChar(100), passwordHash)
      .query(`INSERT dbo.Users(TenantId, FullName, Email, PasswordHash)
              OUTPUT INSERTED.UserId AS id
              VALUES (@tenantId, @fullName, @email, @passwordHash)`)).recordset[0];
    const role = await new sql.Request(transaction)
      .query("SELECT RoleId FROM dbo.Roles WHERE Name = N'RestaurantAdmin'");
    if (!role.recordset[0]) throw new Error('RestaurantAdmin role is not configured; rerun the database script');
    await new sql.Request(transaction)
      .input('userId', sql.UniqueIdentifier, user.id)
      .input('roleId', sql.Int, role.recordset[0].RoleId)
      .query('INSERT dbo.UserRoles(UserId, RoleId) VALUES (@userId, @roleId)');
    await new sql.Request(transaction)
      .input('userId', sql.UniqueIdentifier, user.id)
      .input('tenantId', sql.UniqueIdentifier, req.params.tenantId)
      .query(`INSERT dbo.UserBranches(UserId, TenantId, DataSpace)
              SELECT @userId, TenantId, DataSpace FROM dbo.Branches
              WHERE TenantId = @tenantId AND IsActive = 1`);
    const resetToken = randomBytes(48).toString('base64url');
    await new sql.Request(transaction)
      .input('userId', sql.UniqueIdentifier, user.id)
      .input('tokenHash', sql.Char(64), hashToken(resetToken))
      .input('expiresAt', sql.DateTime2, new Date(Date.now() + 24 * 60 * 60 * 1000))
      .query('INSERT dbo.PasswordResetTokens(UserId, TokenHash, ExpiresAt) VALUES (@userId, @tokenHash, @expiresAt)');
    await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.params.tenantId)
      .input('dataSpace', sql.UniqueIdentifier, branches.recordset[0].DataSpace)
      .input('userId', sql.UniqueIdentifier, req.user!.userId)
      .input('email', sql.NVarChar(320), parsed.data.email)
      .query(`INSERT dbo.AuditLogs(TenantId, DataSpace, UserId, Action, Entity, EntityId)
              VALUES (@tenantId, @dataSpace, @userId, N'Restaurant admin invited',
                      N'User', @email)`);
    await transaction.commit();
    setupUrl = `${config.CLIENT_ORIGIN}/reset-password?token=${encodeURIComponent(resetToken)}`;
    const setupEmailSent = await sendSetupEmail(parsed.data.email, setupUrl);
    res.status(201).json({
      userId: user.id,
      email: parsed.data.email,
      fullName: parsed.data.fullName,
      role: 'RestaurantAdmin',
      setupEmailSent,
    });
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    next(error);
  }
});

platformRouter.patch('/tenants/:tenantId/status', async (req, res, next) => {
  const parsed = z.object({ status: z.enum(['Active', 'Suspended', 'Cancelled']) }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Invalid tenant status' }); return; }
  const transaction = new sql.Transaction(db);
  try {
    await transaction.begin();
    const updated = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, req.params.tenantId)
      .input('status', sql.NVarChar(20), parsed.data.status)
      .query(`UPDATE dbo.Tenants SET Status = @status
              OUTPUT INSERTED.TenantId AS id, INSERTED.BusinessName AS businessName, INSERTED.Status AS status
              WHERE TenantId = @tenantId`);
    if (!updated.recordset[0]) {
      await transaction.rollback();
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }
    if (parsed.data.status !== 'Active') {
      await new sql.Request(transaction).input('tenantId', sql.UniqueIdentifier, req.params.tenantId)
        .query(`UPDATE dbo.Branches SET IsActive = 0 WHERE TenantId = @tenantId;
                UPDATE rt SET RevokedAt = COALESCE(rt.RevokedAt, SYSUTCDATETIME())
                FROM dbo.RefreshTokens rt INNER JOIN dbo.Users u ON u.UserId = rt.UserId
                WHERE u.TenantId = @tenantId;`);
    } else {
      await new sql.Request(transaction).input('tenantId', sql.UniqueIdentifier, req.params.tenantId)
        .query('UPDATE dbo.Branches SET IsActive = 1 WHERE TenantId = @tenantId');
    }
    await new sql.Request(transaction).input('tenantId', sql.UniqueIdentifier, req.params.tenantId)
      .input('userId', sql.UniqueIdentifier, req.user!.userId)
      .input('action', sql.NVarChar(100), `Tenant status changed to ${parsed.data.status}`)
      .query(`INSERT dbo.AuditLogs(TenantId, UserId, Action, Entity, EntityId)
              VALUES (@tenantId, @userId, @action, N'Tenant', CONVERT(NVARCHAR(100), @tenantId))`);
    await transaction.commit();
    if (parsed.data.status !== 'Active') {
      const io = req.app.get('io');
      for (const socket of io.sockets.sockets.values()) {
        if (socket.data.tenantId === req.params.tenantId) socket.disconnect(true);
      }
    }
    res.json(updated.recordset[0]);
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    next(error);
  }
});

platformRouter.patch('/users/:userId/active', async (req, res, next) => {
  const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'isActive must be a boolean' }); return; }
  try {
    const result = await db.request().input('userId', sql.UniqueIdentifier, req.params.userId)
      .input('isActive', sql.Bit, parsed.data.isActive)
      .query(`UPDATE dbo.Users SET IsActive = @isActive, UpdatedAt = SYSUTCDATETIME()
              OUTPUT INSERTED.UserId AS userId, INSERTED.IsActive AS isActive WHERE UserId = @userId`);
    if (!result.recordset[0]) { res.status(404).json({ error: 'User not found' }); return; }
    if (!parsed.data.isActive) {
      await db.request().input('userId', sql.UniqueIdentifier, req.params.userId)
        .query('UPDATE dbo.RefreshTokens SET RevokedAt = COALESCE(RevokedAt, SYSUTCDATETIME()) WHERE UserId = @userId');
    }
    res.json(result.recordset[0]);
  } catch (error) { next(error); }
});
