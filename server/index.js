import express from 'express';
import pg from 'pg';

const app = express();
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL
    || 'postgresql://ozago:ozago_local@127.0.0.1:55433/ozago',
  connectionTimeoutMillis: 3000,
  query_timeout: 3000,
});

pool.on('error', (error) => {
  console.error('PostgreSQL pool error:', error.code || error.name);
});

app.get('/api/health', async (_request, response) => {
  response.set('Cache-Control', 'no-store');
  try {
    const { rows: [database] } = await pool.query(
      "SELECT current_database() AS name, current_setting('server_version') AS postgres, postgis_lib_version() AS postgis",
    );
    response.json({ database });
  } catch (error) {
    console.error('PostgreSQL health check failed:', error.code || error.name);
    response.status(503).json({ message: 'PostgreSQLとの接続を確認できませんでした。' });
  }
});

const port = Number(process.env.API_PORT || 3001);
app.listen(port, '127.0.0.1', () => {
  console.log(`ozaGO API: http://127.0.0.1:${port}`);
});
