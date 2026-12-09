import express from 'express';
import pg from 'pg';
import { startDemoVehicles } from './vehicle-motion.js';
import { createAccounts } from './accounts.js';
import { tripEstimate } from './trip-estimate.js';
import { registerDispatchRoutes } from './dispatch.js';
import { registerTripActions } from './trip-actions.js';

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

const { router: accounts, requireAccount } = createAccounts(pool);
app.use('/api', accounts);
app.post('/api/trip-estimate', requireAccount, tripEstimate(pool));
registerDispatchRoutes(app, pool, requireAccount);
registerTripActions(app, pool, requireAccount);

async function readVehicles(user) {
  const { rows } = await pool.query(`
    SELECT v.id, CASE WHEN $1::text <> 'passenger' OR ride.assigned THEN v.code END AS code,
           p.road_id, p.position::double precision AS position,
           p.direction, p.state, ST_X(p.point) AS x, ST_Y(p.point) AS y
    FROM ozago.vehicle_positions AS p
    JOIN ozago.vehicles AS v ON v.id = p.vehicle_id
    JOIN ozago.roads AS r ON r.id = p.road_id
    LEFT JOIN LATERAL (
      SELECT true AS assigned
      FROM ozago.dispatch_offers AS o
      JOIN ozago.ride_requests AS request ON request.id = o.request_id
      WHERE $1::text = 'passenger' AND o.vehicle_id = v.id AND o.state = 'accepted'
        AND request.passenger_id = $2 AND request.state = 'assigned'
      LIMIT 1
    ) AS ride ON true
    WHERE v.enabled AND r.retired_at IS NULL
        AND ($1::text <> 'passenger' OR p.state IN ('offline', 'available') OR ride.assigned)
        AND ($1::text <> 'driver' OR EXISTS (
          SELECT 1 FROM ozago.driver_assignments AS a
          WHERE a.vehicle_id = v.id AND a.driver_id = $2 AND a.ended_at IS NULL
        ))
    ORDER BY v.id
  `, [user.role, user.id]);
  return rows;
}

app.get('/api/vehicles', requireAccount, async (_request, response) => {
  response.set('Cache-Control', 'no-store');
  try {
    response.json({ vehicles: await readVehicles(response.locals.user) });
  } catch (error) {
    console.error('Vehicle query failed:', error.code || error.name);
    response.status(503).json({ message: '車両位置を取得できませんでした。' });
  }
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

app.get('/api/map', requireAccount, async (_request, response) => {
  response.set('Cache-Control', 'no-store');
  try {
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
    response.json({ ...map, vehicles: await readVehicles(response.locals.user) });
  } catch (error) {
    console.error('Map query failed:', error.code || error.name);
    response.status(503).json({ message: '道路データを取得できませんでした。' });
  }
});

app.use('/api', (error, _request, response, _next) => {
  if (error.status === 400 || error.status === 413) {
    return response.status(error.status).json({ message: 'リクエストの形式を確認してください。' });
  }
  console.error('API request failed:', error.code || error.name);
  response.status(503).json({ message: 'APIの処理に失敗しました。' });
});

const port = Number(process.env.API_PORT || 3001);
const server = app.listen(port, '127.0.0.1', () => {
  console.log(`ozaGO API: http://127.0.0.1:${port}`);
  server.once('close', startDemoVehicles(pool));
});
