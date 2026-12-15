import { createServer } from 'node:http';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { app } from './app';
import { config } from './config';
import { connectDatabase, db, sql } from './db';
import { logger } from './logger';
import { ACCESS_COOKIE } from './security/tokens';
import { bootstrapSuperAdmin } from './services/authService';

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: config.CLIENT_ORIGIN, credentials: true },
});
app.set('io', io);

io.use(async (socket, next) => {
  try {
    const cookieHeader = socket.handshake.headers.cookie ?? '';
    const cookies = Object.fromEntries(cookieHeader.split(';').map((part) => {
      const separator = part.indexOf('=');
      return separator < 0 ? ['', ''] : [part.slice(0, separator).trim(), decodeURIComponent(part.slice(separator + 1).trim())];
    }));
    const access = cookies[ACCESS_COOKIE];
    if (!access) { next(new Error('Authentication required')); return; }
    const claims = jwt.verify(access, config.JWT_ACCESS_SECRET, { issuer: 'restaurant-saas' }) as jwt.JwtPayload;
    const user = await db.request().input('userId', sql.UniqueIdentifier, claims.sub)
      .query(`SELECT u.IsActive, u.TenantId, r.Name AS role
              FROM dbo.Users u LEFT JOIN dbo.UserRoles ur ON ur.UserId = u.UserId
              LEFT JOIN dbo.Roles r ON r.RoleId = ur.RoleId WHERE u.UserId = @userId`);
    if (!user.recordset[0]?.IsActive) { next(new Error('Account is inactive')); return; }
    socket.data.userId = claims.sub;
    socket.data.roles = [...new Set(user.recordset.map((row: { role: string | null }) => row.role).filter(Boolean))];
    socket.data.tenantId = user.recordset[0].TenantId;
    next();
  } catch {
    next(new Error('Invalid or expired session'));
  }
});

io.on('connection', (socket) => {
  socket.on('branch:join', async (data: { dataSpace?: string }, acknowledge?: (result: { ok: boolean; error?: string }) => void) => {
    try {
      if (!data?.dataSpace) { acknowledge?.({ ok: false, error: 'Branch is required' }); return; }
      const request = db.request().input('dataSpace', sql.UniqueIdentifier, data.dataSpace);
      if (Array.isArray(socket.data.roles) && socket.data.roles.includes('SuperAdmin')) {
        const branch = await request.query('SELECT DataSpace FROM dbo.Branches WHERE DataSpace = @dataSpace AND IsActive = 1');
        if (!branch.recordset[0]) { acknowledge?.({ ok: false, error: 'Branch not found' }); return; }
      } else {
        const branch = await request.input('userId', sql.UniqueIdentifier, socket.data.userId)
          .input('tenantId', sql.UniqueIdentifier, socket.data.tenantId)
          .query(`SELECT b.DataSpace FROM dbo.Branches b INNER JOIN dbo.UserBranches ub
                    ON ub.TenantId = b.TenantId AND ub.DataSpace = b.DataSpace
                  WHERE ub.UserId = @userId AND b.TenantId = @tenantId
                    AND b.DataSpace = @dataSpace AND b.IsActive = 1`);
        if (!branch.recordset[0]) { acknowledge?.({ ok: false, error: 'Branch access denied' }); return; }
      }
      for (const room of socket.rooms) {
        if (room.startsWith('branch:')) socket.leave(room);
      }
      socket.join(`branch:${data.dataSpace}`);
      acknowledge?.({ ok: true });
    } catch (error) {
      logger.error('Socket branch authorization failed', { message: error instanceof Error ? error.message : 'unknown' });
      acknowledge?.({ ok: false, error: 'Unable to authorize branch' });
    }
  });
});

async function start(): Promise<void> {
  await connectDatabase();
  await bootstrapSuperAdmin();
  httpServer.listen(config.PORT, () => logger.info(`API listening on port ${config.PORT}`));
}

start().catch((error: unknown) => {
  logger.error('Application startup failed', { message: error instanceof Error ? error.message : 'unknown', stack: error instanceof Error ? error.stack : undefined });
  process.exitCode = 1;
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    io.close();
    void db.close().finally(() => process.exit(0));
  });
}
