import { expireOffers, lockDispatchWrites } from './dispatch.js';
import { moveTrips } from './trip-motion.js';
import { loadRoadGraph } from './trip-estimate.js';

const speedMetersPerSecond = 30 / 3.6;
const demoTimeScale = 8;
const tickMilliseconds = 500;

export function advanceVehicle(vehicle, roads, distance) {
  let road = roads.find(({ id }) => id === vehicle.road_id);
  if (!road) return null;
  let { position, direction } = vehicle;

  while (distance > 0) {
    const remaining = (direction === 1 ? 1 - position : position) * road.length_m;
    if (distance < remaining) {
      position += direction * distance / road.length_m;
      break;
    }

    distance -= remaining;
    const junction = direction === 1 ? road.end_id : road.start_id;
    const connected = roads.filter((candidate) => (
      candidate.id !== road.id && (candidate.start_id === junction || candidate.end_id === junction)
    ));

    // 行き止まりでだけ、来た道路に折り返す。
    road = connected[Math.floor(Math.random() * connected.length)] ?? road;
    direction = road.start_id === junction ? 1 : -1;
    position = direction === 1 ? 0 : 1;
  }

  return { roadId: road.id, position, direction };
}

export function startDemoVehicles(pool) {
  let timer;
  let stopped = false;

  async function tick() {
    try {
      await moveDemoVehicles(pool);
    } catch (error) {
      console.error('Demo vehicle update failed:', error.code || error.name);
    } finally {
      if (!stopped) timer = setTimeout(tick, tickMilliseconds);
    }
  }

  timer = setTimeout(tick, tickMilliseconds);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

async function moveDemoVehicles(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [ready] } = await client.query(
      `SELECT to_regclass('ozago.vehicle_positions') IS NOT NULL AS positions,
              to_regclass('ozago.dispatch_offers') IS NOT NULL AS dispatch,
              to_regclass('ozago.trips') IS NOT NULL AS trips`,
    );
    if (!ready.positions) {
      await client.query('COMMIT');
      return;
    }
    if (ready.dispatch) {
      await lockDispatchWrites(client);
      await expireOffers(client);
    }

    const { rows: vehicles } = await client.query(`
      SELECT p.vehicle_id, p.road_id, p.position::double precision, p.direction,
             LEAST(1, GREATEST(0, EXTRACT(epoch FROM clock_timestamp() - p.updated_at)))::double precision AS seconds
      FROM ozago.vehicle_positions AS p
      JOIN ozago.vehicles AS v ON v.id = p.vehicle_id
      WHERE v.enabled AND p.state IN ('offline', 'available')
      ORDER BY p.vehicle_id
      FOR UPDATE OF p SKIP LOCKED
    `);

    const trips = ready.trips ? (await client.query(`
      SELECT t.id, t.state, t.pickup_segments, t.occupied_segments,
             t.pickup_m::double precision, t.occupied_m::double precision,
             p.vehicle_id, p.direction,
             r.pickup_road_id, r.pickup_position::double precision,
             r.destination_road_id, r.destination_position::double precision,
             s.speed_kmh::double precision, s.time_factor::double precision,
             s.virtual_at + (clock_timestamp() - s.started_at) * s.time_factor::double precision AS current_virtual_at,
             LEAST(1, GREATEST(0, EXTRACT(epoch FROM clock_timestamp() - p.updated_at)))::double precision AS seconds
      FROM ozago.trips AS t
      JOIN ozago.dispatch_offers AS o ON o.id = t.offer_id AND o.state = 'accepted'
      JOIN ozago.vehicle_positions AS p ON p.vehicle_id = o.vehicle_id
      JOIN ozago.ride_requests AS r ON r.id = o.request_id AND r.state = 'assigned'
      JOIN ozago.simulation_runs AS s ON s.id = r.run_id AND s.state IN ('running', 'draining')
      WHERE (t.state = 'pickup' AND p.state = 'pickup') OR (t.state = 'occupied' AND p.state = 'occupied')
      ORDER BY p.vehicle_id
      FOR UPDATE OF t, p SKIP LOCKED
    `)).rows : [];

    if (vehicles.length || trips.length) {
      const roads = await loadRoadGraph(client);
      await moveTrips(client, roads, trips);
      for (const vehicle of vehicles) {
        const distance = vehicle.seconds * demoTimeScale * speedMetersPerSecond;
        const next = advanceVehicle(vehicle, roads, distance);
        if (!next) continue;
        await client.query(`
          UPDATE ozago.vehicle_positions
          SET road_id = $1, position = $2, direction = $3
          WHERE vehicle_id = $4
        `, [next.roadId, next.position, next.direction, vehicle.vehicle_id]);
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
