import bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import { db, sql } from '../db';
import { config } from '../config';
import { hashToken } from '../security/tokens';
import type { AppRole, AuthUser } from '../types';

export const userQuery = `
  SELECT u.UserId AS userId, u.TenantId AS tenantId, u.Email AS email, u.FullName AS fullName,
         r.Name AS role
  FROM dbo.Users u
  INNER JOIN dbo.UserRoles ur ON ur.UserId = u.UserId
  INNER JOIN dbo.Roles r ON r.RoleId = ur.RoleId
  WHERE u.UserId = @userId AND u.IsActive = 1`;

export async function getUser(userId: string): Promise<AuthUser> {
  const result = await db.request().input('userId', sql.UniqueIdentifier, userId).query(userQuery);
  if (!result.recordset.length) throw new Error('Account has no active role');
  const first = result.recordset[0];
  return {
    userId: first.userId,
    tenantId: first.tenantId,
    email: first.email,
    fullName: first.fullName,
    roles: result.recordset.reduce((roles: AppRole[], row: { role: string }) => {
      const role = row.role as AppRole;
      if (!roles.includes(role)) roles.push(role);
      return roles;
    }, []),
  };
}

export async function issueRefreshToken(userId: string): Promise<string> {
  const rawToken = randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + config.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000);
  await db.request()
    .input('userId', sql.UniqueIdentifier, userId)
    .input('tokenHash', sql.Char(64), hashToken(rawToken))
    .input('expiresAt', sql.DateTime2, expiresAt)
    .query('INSERT dbo.RefreshTokens(UserId, TokenHash, ExpiresAt) VALUES (@userId, @tokenHash, @expiresAt)');
  return rawToken;
}

export async function rotateRefreshToken(rawToken: string): Promise<{ user: AuthUser; refreshToken: string }> {
  const transaction = new sql.Transaction(db);
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    const found = await new sql.Request(transaction).input('tokenHash', sql.Char(64), hashToken(rawToken))
      .query(`SELECT RefreshTokenId, UserId, ExpiresAt, RevokedAt
              FROM dbo.RefreshTokens WITH (UPDLOCK, ROWLOCK) WHERE TokenHash = @tokenHash`);
    const token = found.recordset[0];
    if (!token || token.RevokedAt || new Date(token.ExpiresAt).getTime() <= Date.now()) {
      if (token) {
        await new sql.Request(transaction).input('userId', sql.UniqueIdentifier, token.UserId)
          .query('UPDATE dbo.RefreshTokens SET RevokedAt = COALESCE(RevokedAt, SYSUTCDATETIME()) WHERE UserId = @userId');
      }
      await transaction.commit();
      throw new Error('Invalid refresh token');
    }
    const replacement = randomBytes(48).toString('base64url');
    const replacementId = (await new sql.Request(transaction)
      .input('userId', sql.UniqueIdentifier, token.UserId)
      .input('tokenHash', sql.Char(64), hashToken(replacement))
      .input('expiresAt', sql.DateTime2, new Date(Date.now() + config.REFRESH_TOKEN_DAYS * 86400000))
      .query(`INSERT dbo.RefreshTokens(UserId, TokenHash, ExpiresAt)
              OUTPUT INSERTED.RefreshTokenId VALUES (@userId, @tokenHash, @expiresAt)`)).recordset[0].RefreshTokenId;
    await new sql.Request(transaction)
      .input('tokenId', sql.UniqueIdentifier, token.RefreshTokenId)
      .input('replacementId', sql.UniqueIdentifier, replacementId)
      .query('UPDATE dbo.RefreshTokens SET RevokedAt = SYSUTCDATETIME(), ReplacedByTokenId = @replacementId WHERE RefreshTokenId = @tokenId');
    await transaction.commit();
    return { user: await getUser(token.UserId), refreshToken: replacement };
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    throw error;
  }
}

export async function registerOwner(input: {
  fullName: string; email: string; mobile: string; password: string; businessName: string;
}): Promise<AuthUser> {
  const passwordHash = await bcrypt.hash(input.password, 12);
  const trialEndsAt = config.TRIAL_DAYS > 0 ? new Date(Date.now() + config.TRIAL_DAYS * 86400000) : null;
  const transaction = new sql.Transaction(db);
  await transaction.begin();
  try {
    const tenantId = (await new sql.Request(transaction)
      .input('businessName', sql.NVarChar(160), input.businessName)
      .input('trialEndsAt', sql.DateTime2, trialEndsAt)
      .query(`INSERT dbo.Tenants(BusinessName, TrialEndsAt) OUTPUT INSERTED.TenantId
              VALUES (@businessName, @trialEndsAt)`)).recordset[0].TenantId;
    const userId = (await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, tenantId)
      .input('fullName', sql.NVarChar(160), input.fullName)
      .input('email', sql.NVarChar(320), input.email.toLowerCase())
      .input('mobile', sql.NVarChar(32), input.mobile)
      .input('passwordHash', sql.NVarChar(100), passwordHash)
      .query(`INSERT dbo.Users(TenantId, FullName, Email, Mobile, PasswordHash)
              OUTPUT INSERTED.UserId VALUES (@tenantId, @fullName, @email, @mobile, @passwordHash)`)).recordset[0].UserId;
    const role = await new sql.Request(transaction).query(
      `SELECT RoleId FROM dbo.Roles WHERE Name = N'RestaurantOwner'`,
    );
    await new sql.Request(transaction)
      .input('userId', sql.UniqueIdentifier, userId)
      .input('roleId', sql.Int, role.recordset[0].RoleId)
      .query('INSERT dbo.UserRoles(UserId, RoleId) VALUES (@userId, @roleId)');
    const branch = (await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, tenantId)
      .input('businessName', sql.NVarChar(160), input.businessName)
      .query(`INSERT dbo.Branches(TenantId, Name)
              OUTPUT INSERTED.DataSpace VALUES (@tenantId, @businessName)`)).recordset[0];
    await new sql.Request(transaction)
      .input('userId', sql.UniqueIdentifier, userId)
      .input('tenantId', sql.UniqueIdentifier, tenantId)
      .input('dataSpace', sql.UniqueIdentifier, branch.DataSpace)
      .query('INSERT dbo.UserBranches(UserId, TenantId, DataSpace) VALUES (@userId, @tenantId, @dataSpace)');
    await new sql.Request(transaction)
      .input('tenantId', sql.UniqueIdentifier, tenantId)
      .input('dataSpace', sql.UniqueIdentifier, branch.DataSpace)
      .query('INSERT dbo.RestaurantSettings(TenantId, DataSpace) VALUES (@tenantId, @dataSpace)');
    const plan = await new sql.Request(transaction).query(
      `SELECT TOP 1 PlanId FROM dbo.SubscriptionPlans WHERE Name = N'Starter' AND IsActive = 1`,
    );
    if (plan.recordset[0]) {
      await new sql.Request(transaction)
        .input('tenantId', sql.UniqueIdentifier, tenantId)
        .input('planId', sql.Int, plan.recordset[0].PlanId)
        .input('endsAt', sql.DateTime2, trialEndsAt)
        .input('status', sql.NVarChar(20), config.TRIAL_DAYS > 0 ? 'Trial' : 'Active')
        .query(`INSERT dbo.Subscriptions(TenantId, PlanId, Status, EndsAt)
                VALUES (@tenantId, @planId, @status, @endsAt)`);
    }
    await transaction.commit();
    return getUser(userId);
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export async function bootstrapSuperAdmin(): Promise<void> {
  if (!config.SUPERADMIN_EMAIL && !config.SUPERADMIN_PASSWORD) return;
  if (!config.SUPERADMIN_EMAIL || !config.SUPERADMIN_PASSWORD) {
    throw new Error('Set both SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD to provision SuperAdmin');
  }
  const email = config.SUPERADMIN_EMAIL.toLowerCase();
  const passwordHash = await bcrypt.hash(config.SUPERADMIN_PASSWORD, 12);
  const transaction = new sql.Transaction(db);
  await transaction.begin();
  try {
    let user = await new sql.Request(transaction).input('email', sql.NVarChar(320), email)
      .query('SELECT UserId FROM dbo.Users WHERE Email = @email');
    let userId = user.recordset[0]?.UserId;
    if (!userId) {
      user = await new sql.Request(transaction)
        .input('email', sql.NVarChar(320), email)
        .input('passwordHash', sql.NVarChar(100), passwordHash)
        .query(`INSERT dbo.Users(FullName, Email, PasswordHash)
                OUTPUT INSERTED.UserId VALUES (N'SaaS Administrator', @email, @passwordHash)`);
      userId = user.recordset[0].UserId;
    } else {
      await new sql.Request(transaction)
        .input('userId', sql.UniqueIdentifier, userId)
        .input('passwordHash', sql.NVarChar(100), passwordHash)
        .query('UPDATE dbo.Users SET PasswordHash = @passwordHash, IsActive = 1 WHERE UserId = @userId');
    }
    const role = await new sql.Request(transaction).query(`SELECT RoleId FROM dbo.Roles WHERE Name = N'SuperAdmin'`);
    await new sql.Request(transaction).input('userId', sql.UniqueIdentifier, userId)
      .input('roleId', sql.Int, role.recordset[0].RoleId)
      .query(`IF NOT EXISTS (SELECT 1 FROM dbo.UserRoles WHERE UserId = @userId AND RoleId = @roleId)
              INSERT dbo.UserRoles(UserId, RoleId) VALUES (@userId, @roleId)`);
    await transaction.commit();
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

