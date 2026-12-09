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

app.get('/api/map', async (request, response) => {
  response.set('Cache-Control', 'no-store');
  try {
    if (request.query.source === 'osm') {
      const { rows: [relation] } = await pool.query(
        "SELECT to_regclass('ozago_osm.campus_map') IS NOT NULL AS imported",
      );
      if (relation.imported) {
        const { rows: [campus] } = await pool.query(
          "SELECT 'osm' AS source, junctions, roads FROM ozago_osm.campus_map WHERE id = 1",
        );
        if (campus) return response.json(campus);
      }
      return response.status(404).json({ message: 'OSM道路データが未登録です。' });
    }

    const { rows: [map] } = await pool.query(`
      SELECT
        (SELECT COALESCE(json_agg(j ORDER BY j.id), '[]'::json)
         FROM (
           SELECT id, code, ST_X(point) AS x, ST_Y(point) AS y
           FROM ozago.junctions AS j
           WHERE EXISTS (
             SELECT 1 FROM ozago.roads AS r
             WHERE r.retired_at IS NULL AND (r.start_id = j.id OR r.end_id = j.id)
           )
         ) AS j) AS junctions,
        (SELECT COALESCE(json_agg(r ORDER BY r.id), '[]'::json)
         FROM (
           SELECT g.id, g.start_id, g.end_id, g.length_m,
                  COALESCE(to_jsonb(r)->>'road_kind', 'local') AS road_kind
           FROM ozago.road_geometry AS g
           JOIN ozago.roads AS r ON r.id = g.id
           WHERE g.retired_at IS NULL
         ) AS r) AS roads
    `);
    response.json({ source: 'demo', ...map });
  } catch (error) {
    console.error('Map query failed:', error.code || error.name);
    response.status(503).json({ message: '道路データを取得できませんでした。' });
  }
});

const port = Number(process.env.API_PORT || 3001);
app.listen(port, '127.0.0.1', () => {
  console.log(`ozaGO API: http://127.0.0.1:${port}`);
});
