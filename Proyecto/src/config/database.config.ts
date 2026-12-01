import { DataSourceOptions } from 'typeorm';
import { entities } from '../database/entities';

/** Opciones de conexión compartidas por la app, las migraciones y el seed. */
export const buildDbOptions = (
  env: NodeJS.ProcessEnv = process.env,
): DataSourceOptions => ({
  type: 'mssql',
  host: env.DB_HOST ?? 'localhost',
  port: Number(env.DB_PORT ?? 1433),
  username: env.DB_USER ?? 'sa',
  password: env.DB_PASSWORD,
  database: env.DB_NAME ?? 'ActivitiesDb',
  entities,
  migrations: [__dirname + '/../database/migrations/*.{ts,js}'],
  synchronize: false,
  options: { encrypt: false, trustServerCertificate: true },
});
