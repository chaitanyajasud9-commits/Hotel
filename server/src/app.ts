import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import path from 'node:path';
import { config, isProduction } from './config';
import { authRouter, platformAuthRouter } from './routes/auth';
import { branchRouter, platformRouter } from './routes/branches';
import { customerRouter } from './routes/customer';
import { restaurantRouter } from './routes/restaurant';
import { logger } from './logger';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', isProduction ? 1 : false);
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: false,
}));
app.use(cors({ origin: config.CLIENT_ORIGIN, credentials: true, methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'], allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'X-Branch-Id', 'Authorization'] }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());
app.use('/uploads', express.static(path.resolve(config.UPLOAD_DIR), { dotfiles: 'deny', index: false, maxAge: '7d' }));

app.get('/api/health', async (_req, res, next) => {
  try {
    const { db } = await import('./db');
    await db.request().query('SELECT 1 AS healthy');
    res.json({ status: 'ok' });
  } catch (error) { next(error); }
});

app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use('/api/auth', authRouter);
app.use('/api/branches', branchRouter);
app.use('/api/platform/auth', platformAuthRouter);
app.use('/api/platform', platformRouter);
app.use('/api/restaurant', restaurantRouter);
app.use('/api/customer', customerRouter);

const openApiDocument = {
  openapi: '3.0.3',
  info: { title: 'Restaurant SaaS API', version: '1.0.0', description: 'Multi-tenant restaurant operations API. Use HttpOnly session cookies and X-CSRF-Token for mutations.' },
  servers: [{ url: '/api' }],
  tags: [{ name: 'Authentication' }, { name: 'Branches' }, { name: 'Restaurant operations' }, { name: 'Platform administration' }],
  paths: {
    '/auth/register': { post: { tags: ['Authentication'], summary: 'Register a restaurant owner and first branch' } },
    '/auth/login': { post: { tags: ['Authentication'], summary: 'Sign in and issue session cookies' } },
    '/auth/refresh': { post: { tags: ['Authentication'], summary: 'Rotate refresh token' } },
    '/auth/me': { get: { tags: ['Authentication'], summary: 'Current user and accessible branches' } },
    '/branches': { get: { tags: ['Branches'], summary: 'List authorized branches' }, post: { tags: ['Branches'], summary: 'Create a branch (owner only)' } },
    '/restaurant/dashboard': { get: { tags: ['Restaurant operations'], summary: 'Branch dashboard' } },
    '/restaurant/localization/{locale}/{page}': {
      get: { tags: ['Restaurant operations'], summary: 'Read localized labels for the selected branch' },
      put: { tags: ['Restaurant operations'], summary: 'Update branch-specific labels (owner or manager)' },
    },
    '/restaurant/menu': { get: { tags: ['Restaurant operations'], summary: 'List branch menu' }, post: { tags: ['Restaurant operations'], summary: 'Create menu item' } },
    '/restaurant/orders': { get: { tags: ['Restaurant operations'], summary: 'List open branch orders' }, post: { tags: ['Restaurant operations'], summary: 'Create an order' } },
    '/restaurant/orders/history': { get: { tags: ['Restaurant operations'], summary: 'List completed and cancelled orders with waiter attribution' } },
    '/restaurant/orders/{id}': { get: { tags: ['Restaurant operations'], summary: 'Read complete details for a branch order' } },
    '/customer/public/{dataSpace}/menu': { get: { tags: ['Restaurant operations'], summary: 'Public digital menu for a branch' } },
    '/customer/public/{dataSpace}/theme': { get: { tags: ['Restaurant operations'], summary: 'Public storefront theme for a branch' } },
    '/customer/public/{dataSpace}/localization/{locale}/{page}': { get: { tags: ['Restaurant operations'], summary: 'Read public customer-page labels for a branch' } },
    '/customer/public/{dataSpace}/orders': { post: { tags: ['Restaurant operations'], summary: 'Place a guest order without customer authentication' } },
    '/customer/public/{dataSpace}/orders/{orderId}/status': { get: { tags: ['Restaurant operations'], summary: 'Read the status of a guest order' } },
    '/customer/public/{dataSpace}/orders/{orderId}': { get: { tags: ['Restaurant operations'], summary: 'Read items and details for a guest order' } },
    '/customer/public/{dataSpace}/orders/{orderId}/feedback': { post: { tags: ['Restaurant operations'], summary: 'Submit a rating and feedback for a served guest order' } },
    '/customer/orders': { post: { tags: ['Restaurant operations'], summary: 'Place an authenticated customer order' } },
    '/platform/tenants': {
      get: { tags: ['Platform administration'], summary: 'List all tenants (SuperAdmin)' },
      post: { tags: ['Platform administration'], summary: 'Create a restaurant and its owner (SuperAdmin)' },
    },
    '/platform/tenants/{tenantId}/admins': { post: { tags: ['Platform administration'], summary: 'Create a restaurant admin account (SuperAdmin)' } },
    '/branches/{dataSpace}/staff': { post: { tags: ['Branches'], summary: 'Invite a waiter or cook to a restaurant workspace' } },
  },
};
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiDocument));

if (isProduction) {
  const clientBuild = path.resolve(__dirname, '../../client/dist');
  app.use(express.static(clientBuild, { index: false, maxAge: '1h' }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) { next(); return; }
    res.sendFile(path.join(clientBuild, 'index.html'), (error) => { if (error) next(error); });
  });
}
app.use((_req, res) => res.status(404).json({ error: 'Route not found' }));
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const err = error as Error & { status?: number; statusCode?: number; code?: string; number?: number };
  logger.error('Request failed', { message: err.message, stack: err.stack });
  const sqlConflict = err.number === 2601 || err.number === 2627;
  const sqlBadReference = err.number === 547 || err.number === 8169;
  const status = err.status ?? err.statusCode ??
    (err.code === 'LIMIT_FILE_SIZE' ? 413 : sqlConflict ? 409 : sqlBadReference ? 400 : undefined);
  if (status && status >= 400 && status < 500) {
    const message = status === 413 ? 'Uploaded file exceeds the 5 MB limit'
      : sqlConflict ? 'A record with these details already exists'
      : sqlBadReference ? 'A referenced record is invalid or belongs to another branch'
      : err.message;
    res.status(status).json({ error: message });
    return;
  }
  res.status(500).json({ error: 'An unexpected server error occurred' });
});
