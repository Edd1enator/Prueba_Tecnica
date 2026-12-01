import 'dotenv/config';
import * as sql from 'mssql';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Crea la base de datos si no existe. Reintenta mientras SQL Server termina de arrancar. */
async function main() {
  const dbName = process.env.DB_NAME ?? 'ActivitiesDb';
  const config: sql.config = {
    server: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 1433),
    user: process.env.DB_USER ?? 'sa',
    password: process.env.DB_PASSWORD,
    database: 'master',
    options: { encrypt: false, trustServerCertificate: true },
  };

  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      const pool = await new sql.ConnectionPool(config).connect();
      await pool
        .request()
        .input('db', sql.NVarChar, dbName)
        .query(
          `IF DB_ID(@db) IS NULL EXEC('CREATE DATABASE [' + @db + ']')`,
        );
      await pool.close();
      console.log(`Base de datos "${dbName}" lista.`);
      return;
    } catch (error) {
      console.log(
        `SQL Server no responde (intento ${attempt}/30): ${(error as Error).message}`,
      );
      await sleep(2000);
    }
  }
  throw new Error('No fue posible conectar con SQL Server.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
