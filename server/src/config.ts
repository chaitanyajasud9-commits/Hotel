import dotenv from 'dotenv';
import path from 'node:path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_ORIGIN: z.string().url().default('https://hotels.cspstart.store'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL: z.string().regex(/^\d+(s|m|h|d)$/).default('15m'),
  REFRESH_TOKEN_DAYS: z.coerce.number().int().positive().default(30),
  COOKIE_SECURE: z.string().default('false'),
  COOKIE_DOMAIN: z.string().optional(),
  TRIAL_DAYS: z.coerce.number().int().min(0).default(14),
  SUPERADMIN_EMAIL: z.string().email().optional().or(z.literal('')),
  SUPERADMIN_PASSWORD: z.string().min(12).optional().or(z.literal('')),
  DB_SERVER: z.string().default('localhost'),
  DB_INSTANCE: z.string().optional(),
  DB_PORT: z.coerce.number().int().positive().default(1433),
  DB_NAME: z.string().default('RestaurantSaaS'),
  DB_AUTH_MODE: z.enum(['sql', 'windows']).default('sql'),
  DB_USER: z.string().default('sa'),
  DB_PASSWORD: z.string().default(''),
  DB_ENCRYPT: z.string().default('false'),
  DB_TRUST_CERT: z.string().default('true'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  UPLOAD_DIR: z.string().default('uploads'),
});

export const config = schema.parse(process.env);
export const isProduction = config.NODE_ENV === 'production';
if (isProduction && (config.JWT_ACCESS_SECRET.startsWith('replace-') ||
    (config.DB_AUTH_MODE === 'sql' && !config.DB_PASSWORD))) {
  throw new Error('Production requires a generated JWT_ACCESS_SECRET and valid database credentials');
}
