import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config, isProduction } from '../config';
import type { AuthUser } from '../types';

export const ACCESS_COOKIE = 'restaurant_access';
export const REFRESH_COOKIE = 'restaurant_refresh';
export const CSRF_COOKIE = 'restaurant_csrf';

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function makeOpaqueToken(): string {
  return randomBytes(48).toString('base64url');
}

export function createAccessToken(user: AuthUser): string {
  return jwt.sign(
    { sub: user.userId, tenantId: user.tenantId, roles: user.roles, email: user.email, fullName: user.fullName },
    config.JWT_ACCESS_SECRET,
    { expiresIn: config.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'], issuer: 'restaurant-saas' },
  );
}

const commonCookieOptions = {
  secure: isProduction || config.COOKIE_SECURE === 'true',
  sameSite: 'lax' as const,
  domain: config.COOKIE_DOMAIN || undefined,
  path: '/',
};

export const accessCookieOptions = { ...commonCookieOptions, httpOnly: true };
export const refreshCookieOptions = {
  ...commonCookieOptions,
  httpOnly: true,
  maxAge: config.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000,
};
export const csrfCookieOptions = { ...commonCookieOptions, httpOnly: false, maxAge: refreshCookieOptions.maxAge };

export function clearSessionCookies(res: import('express').Response): void {
  const options = {
    secure: commonCookieOptions.secure,
    sameSite: commonCookieOptions.sameSite,
    domain: commonCookieOptions.domain,
    path: commonCookieOptions.path,
  };
  res.clearCookie(ACCESS_COOKIE, options);
  res.clearCookie(REFRESH_COOKIE, options);
  res.clearCookie(CSRF_COOKIE, options);
}
