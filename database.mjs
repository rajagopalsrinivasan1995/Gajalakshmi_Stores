import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function sqliteQueries(connection) {
  return {
    exec: (sql) => connection.exec(sql),
    one: (sql, ...values) => connection.prepare(sql).get(...values),
    all: (sql, ...values) => connection.prepare(sql).all(...values),
    run: (sql, ...values) => connection.prepare(sql).run(...values)
  };
}

function postgresQueries(connection) {
  const query = (sql, values) => {
    let index = 0;
    return connection.query(sql.replace(/\?/g, () => `$${++index}`), values);
  };
  return {
    exec: (sql) => connection.query(sql),
    one: async (sql, ...values) => (await query(sql, values)).rows[0],
    all: async (sql, ...values) => (await query(sql, values)).rows,
    run: async (sql, ...values) => ({ changes: (await query(sql, values)).rowCount })
  };
}

async function inTransaction(queries, begin, work) {
  await queries.exec(begin);
  try {
    const result = await work(queries);
    await queries.exec('COMMIT');
    return result;
  } catch (error) {
    try { await queries.exec('ROLLBACK'); }
    catch {}
    throw error;
  }
}

function openSqlite(path) {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
  const connection = new DatabaseSync(path);
  connection.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
  const queries = sqliteQueries(connection);
  // Serialize operations while an async transaction is using the SQLite connection.
  let queue = Promise.resolve();
  function runExclusive(work) {
    const result = queue.then(work);
    queue = result.catch(() => {});
    return result;
  }
  return {
    postgres: false,
    one: (sql, ...values) => runExclusive(() => queries.one(sql, ...values)),
    all: (sql, ...values) => runExclusive(() => queries.all(sql, ...values)),
    run: (sql, ...values) => runExclusive(() => queries.run(sql, ...values)),
    transaction: (work) => runExclusive(() => inTransaction(queries, 'BEGIN IMMEDIATE', work)),
    close: () => runExclusive(() => connection.close())
  };
}

async function openPostgres(databaseUrl) {
  const { default: pg } = await import('pg');
  const connectionString = new URL(databaseUrl);
  for (const option of ['ssl', 'sslmode', 'sslcert', 'sslkey', 'sslrootcert']) connectionString.searchParams.delete(option);
  const supabaseHost = /^(?:db\.[a-z0-9-]+\.supabase\.co|[a-z0-9-]+\.pooler\.supabase\.com)$/.test(connectionString.hostname);
  const ca = process.env.DATABASE_SSL_CA ||
    (supabaseHost ? await readFile(new URL('./supabase/prod-ca-2021.crt', import.meta.url), 'utf8') : undefined);
  const pool = new pg.Pool({
    connectionString: connectionString.toString(),
    ssl: { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    max: 5,
    connectionTimeoutMillis: 8_000,
    types: {
      getTypeParser(oid, format) {
        return oid === 20 && format !== 'binary' ? Number : pg.types.getTypeParser(oid, format);
      }
    }
  });
  pool.on('error', () => console.error('An idle PostgreSQL connection was closed.'));
  return {
    postgres: true,
    ...postgresQueries(pool),
    async transaction(work) {
      const client = await pool.connect();
      try { return await inTransaction(postgresQueries(client), 'BEGIN', work); }
      finally { client.release(); }
    },
    close: () => pool.end()
  };
}

export const openDatabase = (localPath) => process.env.DATABASE_URL ? openPostgres(process.env.DATABASE_URL) : openSqlite(localPath);
