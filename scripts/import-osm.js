import { readFile } from 'node:fs/promises';
import pg from 'pg';

const bounds = { south: 35.6575, west: 139.6286, north: 35.6665, east: 139.6398 };
const roadClasses = new Set([
  'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential',
  'living_street', 'service', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link',
]);

async function loadExtract(path) {
  if (path) return JSON.parse(await readFile(path, 'utf8'));

  const bbox = [bounds.west, bounds.south, bounds.east, bounds.north].join(',');
  const endpoint = process.env.OSM_OVERPASS_URL;
  const options = { signal: AbortSignal.timeout(60000) };
  if (endpoint) {
    const query = await readFile(new URL('./campus.overpassql', import.meta.url), 'utf8');
    options.method = 'POST';
    options.body = new URLSearchParams({ data: query });
  }
  const response = await fetch(endpoint || `https://api.openstreetmap.org/api/0.6/map.json?bbox=${bbox}`, options);
  if (!response.ok) throw new Error(`OSM API HTTP ${response.status}`);
  return response.json();
}

function buildGraph(extract) {
  if (extract.remark || !Array.isArray(extract.elements)) {
    throw new Error(extract.remark || extract.error || 'Invalid Overpass response');
  }
  const nodes = new Map();
  const usedNodes = new Map();
  const roads = [];

  for (const element of extract.elements) {
    if (element.type === 'node') nodes.set(element.id, element);
  }
  for (const way of extract.elements) {
    if (way.type !== 'way' || !roadClasses.has(way.tags?.highway)) continue;
    for (let index = 1; index < way.nodes.length; index++) {
      const start = nodes.get(way.nodes[index - 1]);
      const end = nodes.get(way.nodes[index]);
      if (!start || !end) throw new Error(`Missing node for way ${way.id}`);
      if ([start, end].some(({ lat, lon }) => (
        lat < bounds.south || lat > bounds.north || lon < bounds.west || lon > bounds.east
      ))) continue;
      if (start.lon === end.lon && start.lat === end.lat) continue;

      for (const { id, lon, lat } of [start, end]) {
        usedNodes.set(id, { id, lon, lat });
      }
      roads.push({
        id: `${way.id}:${index}`,
        way_id: way.id,
        start_id: start.id,
        end_id: end.id,
        tags: way.tags,
      });
    }
  }

  if (!roads.length) throw new Error('The extract contains no roads');
  return { nodes: [...usedNodes.values()], roads };
}

const extract = await loadExtract(process.argv[2]);
const { nodes, roads } = buildGraph(extract);
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL
    || 'postgresql://ozago:ozago_local@127.0.0.1:55433/ozago',
  connectionTimeoutMillis: 5000,
});

try {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('ozago_osm.campus_map'))");
    await client.query(`
      CREATE SCHEMA IF NOT EXISTS ozago_osm;
      CREATE TABLE IF NOT EXISTS ozago_osm.campus_map (
        id integer PRIMARY KEY CHECK (id = 1),
        imported_at timestamptz NOT NULL,
        osm_timestamp timestamptz,
        bounds jsonb NOT NULL,
        junctions jsonb NOT NULL,
        roads jsonb NOT NULL
      );
    `);
    await client.query(`
      WITH nodes AS MATERIALIZED (
        SELECT id, ST_Transform(ST_SetSRID(ST_MakePoint(lon, lat), 4326), 32654) AS point
        FROM jsonb_to_recordset($1::jsonb) AS n(id bigint, lon double precision, lat double precision)
      ), segments AS (
        SELECT r.*, ST_Distance(a.point, b.point) AS length_m
        FROM jsonb_to_recordset($2::jsonb)
             AS r(id text, way_id bigint, start_id bigint, end_id bigint, tags jsonb)
        JOIN nodes AS a ON a.id = r.start_id
        JOIN nodes AS b ON b.id = r.end_id
      )
      INSERT INTO ozago_osm.campus_map (id, imported_at, osm_timestamp, bounds, junctions, roads)
      SELECT 1, now(), $3, $4,
             (SELECT jsonb_agg(jsonb_build_object('id', id, 'x', ST_X(point), 'y', ST_Y(point)) ORDER BY id) FROM nodes),
             (SELECT jsonb_agg(segments ORDER BY id) FROM segments)
      ON CONFLICT (id) DO UPDATE SET imported_at = EXCLUDED.imported_at,
        osm_timestamp = EXCLUDED.osm_timestamp, bounds = EXCLUDED.bounds,
        junctions = EXCLUDED.junctions, roads = EXCLUDED.roads
    `, [JSON.stringify(nodes), JSON.stringify(roads), extract.osm3s?.timestamp_osm_base ?? null,
      JSON.stringify(bounds)]);
    await client.query('COMMIT');
    console.log(`OSM: ${nodes.length} nodes, ${roads.length} road segments imported`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
