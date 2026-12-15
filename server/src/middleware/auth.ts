import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config';
import { db, sql } from '../db';
import { ACCESS_COOKIE, CSRF_COOKIE } from '../security/tokens';
import type { AppRole, AuthUser } from '../types';

interface AccessClaims extends jwt.JwtPayload {
  tenantId: string | null;
  roles: AppRole[];
  email: string;
  fullName: string;
}

export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = req.cookies?.[ACCESS_COOKIE] ?? (req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7)
    : undefined);
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  try {
    const claims = jwt.verify(token, config.JWT_ACCESS_SECRET, { issuer: 'restaurant-saas' }) as AccessClaims;
    const result = await db.request().input('userId', sql.UniqueIdentifier, claims.sub)
      .query(`SELECT u.UserId, u.TenantId, u.Email, u.FullName, u.IsActive, t.Status AS tenantStatus, r.Name AS role
              FROM dbo.Users u
              LEFT JOIN dbo.Tenants t ON t.TenantId = u.TenantId
              LEFT JOIN dbo.UserRoles ur ON ur.UserId = u.UserId
              LEFT JOIN dbo.Roles r ON r.RoleId = ur.RoleId
              WHERE u.UserId = @userId`);
    if (!result.recordset[0]?.IsActive || !result.recordset[0]?.role) {
      res.status(401).json({ error: 'Account is inactive' });
      return;
    }
    if (result.recordset[0].tenantStatus && result.recordset[0].tenantStatus !== 'Active' &&
        !result.recordset.some((row: { role: string }) => row.role === 'SuperAdmin')) {
      res.status(403).json({ error: 'This restaurant account is suspended' });
      return;
    }
    req.user = {
      userId: result.recordset[0].UserId,
      tenantId: result.recordset[0].TenantId,
      email: result.recordset[0].Email,
      fullName: result.recordset[0].FullName,
      roles: result.recordset.reduce((roles: AppRole[], row: { role: string | null }) => {
        const role = row.role as AppRole | null;
        if (role && !roles.includes(role)) roles.push(role);
        return roles;
      }, []),
    };
    next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.TokenExpiredError) {
      res.status(401).json({ error: 'Invalid or expired session' });
      return;
    }
    next(error);
  }
}

export function requireRoles(...roles: AppRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.some((role) => req.user?.roles.includes(role))) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }
    next();
  };
}

export function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  const cookieToken = req.cookies?.[CSRF_COOKIE] as string | undefined;
  const headerToken = req.header('x-csrf-token');
  if (!cookieToken || !headerToken || cookieToken.length !== headerToken.length ||
      !Buffer.from(cookieToken).equals(Buffer.from(headerToken))) {
    res.status(403).json({ error: 'CSRF validation failed' });
    return;
  }
  next();
}

export async function resolveBranch(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const requestedDataSpace = req.header('x-branch-id');
  if (!requestedDataSpace) {
    res.status(400).json({ error: 'Select a restaurant branch' });
    return;
  }
  if (!z.string().guid().safeParse(requestedDataSpace).success) {
    res.status(400).json({ error: 'Invalid restaurant branch' });
    return;
  }
  try {
    const request = db.request()
      .input('userId', sql.UniqueIdentifier, req.user.userId)
      .input('dataSpace', sql.UniqueIdentifier, requestedDataSpace);
    const isSuperAdmin = req.user.roles.includes('SuperAdmin');
    if (isSuperAdmin) {
      const branchResult = await request.query(
        'SELECT TOP 1 TenantId AS tenantId, DataSpace AS dataSpace, Name AS name FROM dbo.Branches WHERE DataSpace = @dataSpace AND IsActive = 1',
      );
      if (!branchResult.recordset[0]) {
        res.status(404).json({ error: 'Branch not found' });
        return;
      }
      req.branch = branchResult.recordset[0];
    } else {
      if (!req.user.tenantId) {
        res.status(403).json({ error: 'Account has no tenant' });
        return;
      }
      request.input('tenantId', sql.UniqueIdentifier, req.user.tenantId);
      const branchResult = await request.query(
        `SELECT TOP 1 b.TenantId AS tenantId, b.DataSpace AS dataSpace, b.Name AS name
         FROM dbo.Branches b
         INNER JOIN dbo.UserBranches ub ON ub.TenantId = b.TenantId AND ub.DataSpace = b.DataSpace
         WHERE ub.UserId = @userId AND b.TenantId = @tenantId AND b.DataSpace = @dataSpace
           AND b.IsActive = 1`,
      );
      if (!branchResult.recordset[0]) {
        res.status(403).json({ error: 'You do not have access to this branch' });
        return;
      }
      req.branch = branchResult.recordset[0];
    }
    next();
  } catch (error) {
    next(error);
  }
}
