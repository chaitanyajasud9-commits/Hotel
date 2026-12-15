import sql from 'mssql';
import { config } from './config';

const windowsAuth = config.DB_AUTH_MODE === 'windows';
const sqlDriver: typeof sql = windowsAuth ? require('mssql/msnodesqlv8') : sql;
const odbcValue = (value: string) => `{${value.replace(/}/g, '}}')}}`;
const configuredInstance = config.DB_INSTANCE?.toLowerCase();
const serverAlreadyIncludesInstance = configuredInstance &&
  config.DB_SERVER.toLowerCase().endsWith(`\\${configuredInstance}`);
const serverName = config.DB_INSTANCE
  ? serverAlreadyIncludesInstance ? config.DB_SERVER : `${config.DB_SERVER}\\${config.DB_INSTANCE}`
  : config.DB_SERVER.includes('\\') ? config.DB_SERVER : `${config.DB_SERVER},${config.DB_PORT}`;

const poolConfig = {
  server: config.DB_SERVER,
  port: config.DB_INSTANCE ? undefined : config.DB_PORT,
  database: config.DB_NAME,
  ...(windowsAuth ? {
    connectionString: [
      `Driver=${odbcValue('ODBC Driver 17 for SQL Server')}`,
      `Server=${odbcValue(serverName)}`,
      `Database=${odbcValue(config.DB_NAME)}`,
      'Trusted_Connection=Yes',
      `Encrypt=${config.DB_ENCRYPT === 'true' ? 'Yes' : 'No'}`,
      `TrustServerCertificate=${config.DB_TRUST_CERT === 'true' ? 'Yes' : 'No'}`,
    ].join(';'),
  } : {
    user: config.DB_USER,
    password: config.DB_PASSWORD,
  }),
  options: {
    instanceName: config.DB_INSTANCE || undefined,
    encrypt: config.DB_ENCRYPT === 'true',
    trustServerCertificate: config.DB_TRUST_CERT === 'true',
    trustedConnection: windowsAuth,
  },
  pool: { max: 15, min: 0, idleTimeoutMillis: 30000 },
};

const pool = new sqlDriver.ConnectionPool(poolConfig);

export const db = pool;
export const connectDatabase = () => pool.connect();
export { sqlDriver as sql };
