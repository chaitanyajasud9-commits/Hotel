import { Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import nodemailer from 'nodemailer';
import { db, sql } from '../db';
import { config, isProduction } from '../config';
import { logger } from '../logger';
import rateLimit from 'express-rate-limit';
import { authenticate, requireCsrf } from '../middleware/auth';
import {
  ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE, accessCookieOptions, createAccessToken,
  clearSessionCookies, csrfCookieOptions, hashToken, makeOpaqueToken, refreshCookieOptions,
} from '../security/tokens';
import { getUser, issueRefreshToken, registerOwner, rotateRefreshToken } from '../services/authService';

export const authRouter = Router();
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});
const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(320),
  mobile: z.string().trim().min(5).max(32),
  password: z.string().min(12).max(128).regex(/[a-z]/).regex(/[A-Z]/).regex(/[0-9]/),
  businessName: z.string().trim().min(2).max(160),
});
const setRefreshCookies = (res: import('express').Response, refreshToken: string, user: import('../types').AuthUser) => {
  const csrf = makeOpaqueToken();
  res.cookie(ACCESS_COOKIE, createAccessToken(user), accessCookieOptions);
  res.cookie(REFRESH_COOKIE, refreshToken, refreshCookieOptions);
  res.cookie(CSRF_COOKIE, csrf, csrfCookieOptions);
};
export { setRefreshCookies };

authRouter.post('/register', loginLimiter, async (req, res, next) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid registration details', details: parsed.error.flatten().fieldErrors });
    return;
  }
  try {
    const user = await registerOwner(parsed.data);
    const refreshToken = await issueRefreshToken(user.userId);
    setRefreshCookies(res, refreshToken, user);
    res.status(201).json({ user });
  } catch (error) {
    if (error instanceof Error && (error as { number?: number }).number === 2627) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }
    next(error);
  }
});

authRouter.post('/customer/register', loginLimiter, async (req, res, next) => {
  const parsed = z.object({
    dataSpace: z.string().guid(),
    fullName: z.string().trim().min(2).max(160),
    email: z.string().trim().email().max(320),
    password: z.string().min(12).max(128).regex(/[a-z]/).regex(/[A-Z]/).regex(/[0-9]/),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid customer registration', details: parsed.error.flatten().fieldErrors });
    return;
  }
  const transaction = new sql.Transaction(db);
  try {
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    await transaction.begin();
    const branchResult = await new sql.Request(transaction)
      .input('dataSpace', sql.UniqueIdentifier, parsed.data.dataSpace)
      .query('SELECT TenantId FROM dbo.Branches WHERE DataSpace = @dataSpace AND IsActive = 1');
    const branch = branchResult.recordset[0];
    if (!branch) {
      await transaction.rollback();
      res.status(404).json({ error: 'Restaurant location not found' });
      return;
    }
    const userResult = await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, branch.TenantId)
      .input('fullName', sql.NVarChar(160), parsed.data.fullName)
      .input('email', sql.NVarChar(320), parsed.data.email.toLowerCase())
      .input('passwordHash', sql.NVarChar(100), passwordHash)
      .query(`INSERT dbo.Users(TenantId, FullName, Email, PasswordHash)
              OUTPUT INSERTED.UserId VALUES (@tenantId, @fullName, @email, @passwordHash)`);
    const userId = userResult.recordset[0].UserId;
    const roleResult = await new sql.Request(transaction)
      .query(`SELECT RoleId FROM dbo.Roles WHERE Name = N'Customer'`);
    await new sql.Request(transaction)
      .input('userId', sql.UniqueIdentifier, userId)
      .input('roleId', sql.Int, roleResult.recordset[0].RoleId)
      .query('INSERT dbo.UserRoles(UserId, RoleId) VALUES (@userId, @roleId)');
    await new sql.Request(transaction)
      .input('userId', sql.UniqueIdentifier, userId)
      .input('tenantId', sql.UniqueIdentifier, branch.TenantId)
      .input('dataSpace', sql.UniqueIdentifier, parsed.data.dataSpace)
      .query('INSERT dbo.UserBranches(UserId, TenantId, DataSpace) VALUES (@userId, @tenantId, @dataSpace)');
    await transaction.commit();
    const user = await getUser(userId);
    setRefreshCookies(res, await issueRefreshToken(userId), user);
    res.status(201).json({ user });
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    if (error instanceof Error && (error as { number?: number }).number === 2627) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }
    next(error);
  }
});

authRouter.post('/login', loginLimiter, async (req, res, next) => {
  const parsed = z.object({ email: z.string().email().max(320), password: z.string().min(1).max(128) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Email and password are required' });
    return;
  }
  try {
    const account = await db.request().input('email', sql.NVarChar(320), parsed.data.email.toLowerCase())
      .query('SELECT UserId, PasswordHash, IsActive FROM dbo.Users WHERE Email = @email');
    const row = account.recordset[0];
    if (!row || !row.IsActive || !(await bcrypt.compare(parsed.data.password, row.PasswordHash))) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }
    const user = await getUser(row.UserId);
    const refreshToken = await issueRefreshToken(user.userId);
    setRefreshCookies(res, refreshToken, user);
    res.json({ user });
  } catch (error) {
    next(error);
  }
});

export const platformAuthRouter = Router();
platformAuthRouter.post('/login', loginLimiter, async (req, res, next) => {
  const parsed = z.object({ email: z.string().email().max(320), password: z.string().min(1).max(128) }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Email and password are required' }); return; }
  try {
    const account = await db.request().input('email', sql.NVarChar(320), parsed.data.email.toLowerCase())
      .query('SELECT UserId, PasswordHash, IsActive FROM dbo.Users WHERE Email = @email');
    const row = account.recordset[0];
    if (!row || !row.IsActive || !(await bcrypt.compare(parsed.data.password, row.PasswordHash))) {
      res.status(401).json({ error: 'Invalid administrative credentials' });
      return;
    }
    const user = await getUser(row.UserId);
    if (!user.roles.includes('SuperAdmin')) {
      res.status(403).json({ error: 'This account is not authorized for platform administration' });
      return;
    }
    setRefreshCookies(res, await issueRefreshToken(user.userId), user);
    res.json({ user });
  } catch (error) { next(error); }
});

authRouter.post('/refresh', requireCsrf, async (req, res, next) => {
  const token = req.cookies?.[REFRESH_COOKIE] as string | undefined;
  if (!token) {
    res.status(401).json({ error: 'Refresh session is missing' });
    return;
  }
  try {
    const result = await rotateRefreshToken(token);
    setRefreshCookies(res, result.refreshToken, result.user);
    res.json({ user: result.user });
  } catch (error) {
    if (error instanceof Error && error.message === 'Invalid refresh token') {
      clearSessionCookies(res);
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }
    next(error);
  }
});

authRouter.post('/logout', requireCsrf, async (req, res, next) => {
  const token = req.cookies?.[REFRESH_COOKIE] as string | undefined;
  try {
    if (token) {
      await db.request().input('tokenHash', sql.Char(64), hashToken(token))
        .query('UPDATE dbo.RefreshTokens SET RevokedAt = COALESCE(RevokedAt, SYSUTCDATETIME()) WHERE TokenHash = @tokenHash');
    }
    clearSessionCookies(res);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

authRouter.get('/me', authenticate, async (req, res, next) => {
  try {
    const user = await getUser(req.user!.userId);
    const branches = user.tenantId ? (await db.request().input('userId', sql.UniqueIdentifier, user.userId)
      .query(`SELECT b.DataSpace AS id, b.Name AS name, b.TenantId AS tenantId
              FROM dbo.Branches b INNER JOIN dbo.UserBranches ub
                ON ub.TenantId = b.TenantId AND ub.DataSpace = b.DataSpace
              WHERE ub.UserId = @userId AND b.IsActive = 1 ORDER BY b.Name`)).recordset : [];
    res.json({ user, branches });
  } catch (error) {
    next(error);
  }
});

authRouter.post('/change-password', authenticate, requireCsrf, async (req, res, next) => {
  const parsed = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(12).max(128).regex(/[a-z]/).regex(/[A-Z]/).regex(/[0-9]/),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Password must be at least 12 characters with upper, lower, and numeric characters' });
    return;
  }
  try {
    const result = await db.request().input('userId', sql.UniqueIdentifier, req.user!.userId)
      .query('SELECT PasswordHash FROM dbo.Users WHERE UserId = @userId');
    if (!(await bcrypt.compare(parsed.data.currentPassword, result.recordset[0].PasswordHash))) {
      res.status(400).json({ error: 'Current password is incorrect' });
      return;
    }
    const passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);
    await db.request().input('userId', sql.UniqueIdentifier, req.user!.userId)
      .input('passwordHash', sql.NVarChar(100), passwordHash)
      .query('UPDATE dbo.Users SET PasswordHash = @passwordHash, UpdatedAt = SYSUTCDATETIME() WHERE UserId = @userId');
    await db.request().input('userId', sql.UniqueIdentifier, req.user!.userId)
      .query('UPDATE dbo.RefreshTokens SET RevokedAt = COALESCE(RevokedAt, SYSUTCDATETIME()) WHERE UserId = @userId');
    clearSessionCookies(res);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

authRouter.post('/forgot-password', loginLimiter, async (req, res, next) => {
  const parsed = z.object({ email: z.string().email().max(320) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'A valid email is required' });
    return;
  }
  try {
    const userResult = await db.request().input('email', sql.NVarChar(320), parsed.data.email.toLowerCase())
      .query('SELECT UserId, Email FROM dbo.Users WHERE Email = @email AND IsActive = 1');
    const account = userResult.recordset[0];
    if (account) {
      const token = makeOpaqueToken();
      await db.request().input('userId', sql.UniqueIdentifier, account.UserId)
        .query('UPDATE dbo.PasswordResetTokens SET UsedAt = SYSUTCDATETIME() WHERE UserId = @userId AND UsedAt IS NULL');
      await db.request()
        .input('userId', sql.UniqueIdentifier, account.UserId)
        .input('tokenHash', sql.Char(64), hashToken(token))
        .input('expiresAt', sql.DateTime2, new Date(Date.now() + 30 * 60 * 1000))
        .query('INSERT dbo.PasswordResetTokens(UserId, TokenHash, ExpiresAt) VALUES (@userId, @tokenHash, @expiresAt)');
      const resetUrl = `${config.CLIENT_ORIGIN}/reset-password?token=${encodeURIComponent(token)}`;
      if (config.SMTP_HOST && config.SMTP_FROM) {
        const transporter = nodemailer.createTransport({
          host: config.SMTP_HOST,
          port: config.SMTP_PORT,
          secure: config.SMTP_PORT === 465,
          auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
        });
        try {
          await transporter.sendMail({
            from: config.SMTP_FROM,
            to: account.Email,
            subject: 'Reset your Restaurant OS password',
            text: `Use this link within 30 minutes to reset your password: ${resetUrl}`,
          });
        } catch (error) {
          logger.error('Password reset email could not be delivered', { userId: account.UserId, message: error instanceof Error ? error.message : 'unknown' });
        }
      } else if (!isProduction) {
        logger.info('Password reset requested', { email: account.Email, resetUrl });
      } else {
        logger.error('Password reset email could not be delivered because SMTP is not configured', { userId: account.UserId });
      }
    }
    res.json({ message: 'If that account exists, password reset instructions have been sent.' });
  } catch (error) {
    next(error);
  }
});

authRouter.post('/reset-password', loginLimiter, async (req, res, next) => {
  const parsed = z.object({
    token: z.string().min(40).max(200),
    password: z.string().min(12).max(128).regex(/[a-z]/).regex(/[A-Z]/).regex(/[0-9]/),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid reset request or password requirements not met' });
    return;
  }
  const transaction = new sql.Transaction(db);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const tokenResult = await new sql.Request(transaction)
      .input('tokenHash', sql.Char(64), hashToken(parsed.data.token))
      .query(`SELECT ResetTokenId, UserId FROM dbo.PasswordResetTokens WITH (UPDLOCK, ROWLOCK)
              WHERE TokenHash = @tokenHash AND UsedAt IS NULL AND ExpiresAt > SYSUTCDATETIME()`);
    const token = tokenResult.recordset[0];
    if (!token) {
      await transaction.rollback();
      res.status(400).json({ error: 'Reset link is invalid or expired' });
      return;
    }
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    await new sql.Request(transaction).input('userId', sql.UniqueIdentifier, token.UserId)
      .input('passwordHash', sql.NVarChar(100), passwordHash)
      .query('UPDATE dbo.Users SET PasswordHash = @passwordHash, UpdatedAt = SYSUTCDATETIME() WHERE UserId = @userId');
    await new sql.Request(transaction).input('tokenId', sql.UniqueIdentifier, token.ResetTokenId)
      .query('UPDATE dbo.PasswordResetTokens SET UsedAt = SYSUTCDATETIME() WHERE ResetTokenId = @tokenId');
    await new sql.Request(transaction).input('userId', sql.UniqueIdentifier, token.UserId)
      .query('UPDATE dbo.RefreshTokens SET RevokedAt = COALESCE(RevokedAt, SYSUTCDATETIME()) WHERE UserId = @userId');
    await transaction.commit();
    res.status(204).end();
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    next(error);
  }
});
