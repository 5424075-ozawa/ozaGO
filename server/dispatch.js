import { findTripRoute, loadRoadGraph, normalizePoint, readCurrentFare } from './trip-estimate.js';

export async function lockDispatchWrites(client) {
  await client.query('SELECT ozago.lock_writes()');
}

export async function expireOffers(client) {
  const { rows } = await client.query(`
    UPDATE ozago.dispatch_offers
    SET state = 'expired', resolved_at = clock_timestamp()
    WHERE state = 'pending' AND expires_at <= clock_timestamp()
    RETURNING request_id
  `);
  for (const { request_id } of rows) await offerAgain(client, request_id);
}

function routePoints(start, segments) {
  const points = [
    { road_id: start.roadId, fraction: start.position },
    ...segments.map((segment) => ({ road_id: segment.roadId, fraction: segment.endPosition })),
  ];
  if (points.length === 1) points.push(points[0]);
  return points;
}

async function selectCandidate(client, request, run, roads, pickup) {
  for (let radius = run.step_m; radius <= run.max_m; radius += run.step_m) {
    const { rows: [attempt] } = await client.query(`
      INSERT INTO ozago.dispatch_attempts (request_id, radius_m) VALUES ($1, $2) RETURNING id
    `, [request.id, radius]);

    const { rows: nearby } = await client.query(`
      WITH pickup AS (
        SELECT ST_LineInterpolatePoint(line, $2) AS point
        FROM ozago.road_geometry WHERE id = $1
      )
      SELECT p.vehicle_id, a.id AS assignment_id, p.road_id,
             p.position::double precision, p.direction,
             ST_Distance(p.point, pickup.point) AS straight_m
      FROM ozago.vehicle_positions AS p
      JOIN ozago.vehicles AS v ON v.id = p.vehicle_id AND v.enabled
      JOIN ozago.driver_assignments AS a ON a.vehicle_id = v.id AND a.ended_at IS NULL
      JOIN ozago.users AS u ON u.id = a.driver_id AND u.enabled AND u.role = 'driver'
      JOIN ozago.roads AS r ON r.id = p.road_id AND r.retired_at IS NULL
      CROSS JOIN pickup
      WHERE p.state = 'available' AND ST_DWithin(p.point, pickup.point, $3)
        AND NOT EXISTS (
          SELECT 1 FROM ozago.dispatch_offers AS o
          WHERE o.vehicle_id = v.id
            AND (o.state = 'pending' OR (o.request_id = $4 AND o.state IN ('rejected', 'expired')))
        )
      ORDER BY p.vehicle_id
    `, [pickup.roadId, pickup.position, radius, request.id]);

    const candidates = nearby.flatMap((candidate) => {
      const start = { roadId: candidate.road_id, position: candidate.position };
      const shortest = findTripRoute(roads, start, pickup);
      const directed = findTripRoute(roads, start, pickup, candidate.direction);
      if (!shortest || !directed) return [];
      return [{
        ...candidate,
        shortest_m: shortest.distanceMeters,
        directed_m: directed.distanceMeters,
        eta_seconds: directed.distanceMeters * 3.6 / Number(run.speed_kmh),
        points: routePoints(start, directed.segments),
      }];
    });
    if (!candidates.length) continue;

    const { rows: [winner] } = await client.query(`
      WITH ranked AS (
        SELECT c.*, ozago.dispatch_score(p, c.shortest_m, c.directed_m, c.eta_seconds) AS score
        FROM jsonb_to_recordset($1::jsonb) AS c(
          vehicle_id integer, assignment_id integer, road_id integer, position numeric,
          direction smallint, straight_m numeric, shortest_m numeric, directed_m numeric,
          eta_seconds numeric, points jsonb
        )
        JOIN ozago.dispatch_policies AS p ON p.id = $2
      ), recorded AS (
        INSERT INTO ozago.dispatch_candidates (
          attempt_id, assignment_id, road_id, position, direction, straight_m, shortest_m,
          directed_m, eta_seconds, score, rank, route
        )
        SELECT $3, assignment_id, road_id, position, direction, straight_m, shortest_m,
               directed_m, eta_seconds, score,
               row_number() OVER (ORDER BY score, eta_seconds, directed_m, vehicle_id),
               (SELECT ST_MakeLine(ST_LineInterpolatePoint(g.line, (point->>'fraction')::double precision)
                       ORDER BY ordinal)
                FROM jsonb_array_elements(ranked.points) WITH ORDINALITY AS route(point, ordinal)
                JOIN ozago.road_geometry AS g ON g.id = (point->>'road_id')::integer)
        FROM ranked
        RETURNING id, assignment_id, rank
      )
      SELECT recorded.id, a.vehicle_id
      FROM recorded JOIN ozago.driver_assignments AS a ON a.id = recorded.assignment_id
      WHERE recorded.rank = 1
    `, [JSON.stringify(candidates), run.policy_id, attempt.id]);
    return winner;
  }
  return null;
}

async function makeOffer(client, ride, run, roads, pickup) {
  const winner = run ? await selectCandidate(client, ride, run, roads, pickup) : null;
  if (winner) {
    await client.query(`
      INSERT INTO ozago.dispatch_offers (candidate_id, request_id, vehicle_id, offered_at, expires_at)
      SELECT $1, $2, $3, sent_at, sent_at + interval '10 seconds'
      FROM (SELECT clock_timestamp() AS sent_at) AS sent
    `, [winner.id, ride.id, winner.vehicle_id]);
  }
  const state = winner ? 'offering' : 'failed';
  await client.query('UPDATE ozago.ride_requests SET state = $1 WHERE id = $2', [state, ride.id]);
  return state;
}

async function offerAgain(client, requestId) {
  const { rows: [ride] } = await client.query(`
    SELECT r.id, r.pickup_road_id, r.pickup_position::double precision,
           s.policy_id, s.speed_kmh, s.state, p.step_m, p.max_m
    FROM ozago.ride_requests AS r
    JOIN ozago.simulation_runs AS s ON s.id = r.run_id
    JOIN ozago.dispatch_policies AS p ON p.id = s.policy_id
    WHERE r.id = $1 AND r.state = 'offering'
  `, [requestId]);
  if (!ride) return;
  const running = ['running', 'draining'].includes(ride.state);
  await makeOffer(client, ride, running ? ride : null, running ? await loadRoadGraph(client) : [], {
    roadId: ride.pickup_road_id, position: ride.pickup_position,
  });
}

function isUuid(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export function registerDispatchRoutes(app, pool, requireAccount) {
  app.post('/api/ride-requests', requireAccount, async (request, response) => {
    const passenger = response.locals.user;
    if (passenger.role !== 'passenger') {
      return response.status(403).json({ message: '乗客のみ配車を依頼できます。' });
    }
    const pickup = normalizePoint(request.body?.pickup);
    const destination = normalizePoint(request.body?.destination);
    const { receiptToken, fareRuleId } = request.body ?? {};
    if (!pickup || !destination || !isUuid(receiptToken) || !Number.isInteger(fareRuleId)) {
      return response.status(400).json({ message: '乗車地点・目的地と見積もりを確認してください。' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await lockDispatchWrites(client);
      await expireOffers(client);

      const { rows: [existing] } = await client.query(`
        SELECT id, state FROM ozago.ride_requests WHERE passenger_id = $1 AND receipt_token = $2
      `, [passenger.id, receiptToken]);
      if (existing) {
        await client.query('COMMIT');
        return response.json({ request: existing });
      }

      const { rows: [active] } = await client.query(`
        SELECT id FROM ozago.ride_requests
        WHERE passenger_id = $1 AND state IN ('searching', 'offering', 'assigned')
      `, [passenger.id]);
      if (active) {
        await client.query('COMMIT');
        return response.status(409).json({ message: '進行中の配車依頼があります。' });
      }

      const { rows: [run] } = await client.query(`
        SELECT s.*, p.step_m, p.max_m,
               s.virtual_at + (clock_timestamp() - s.started_at) * s.time_factor::double precision AS "currentVirtualAt"
        FROM ozago.simulation_runs AS s JOIN ozago.dispatch_policies AS p ON p.id = s.policy_id
        WHERE s.mode = 'normal' AND s.state = 'running'
      `);
      if (!run) {
        await client.query('COMMIT');
        return response.status(409).json({ message: '配車を開始できる実行中のシミュレーションがありません。' });
      }

      const roads = await loadRoadGraph(client);
      const route = findTripRoute(roads, pickup, destination);
      if (!route || route.distanceMeters === 0) {
        await client.query('COMMIT');
        return response.status(422).json({ message: '走行できる別々の地点を選んでください。' });
      }
      const fare = await readCurrentFare(client, route.distanceMeters);
      if (!fare || fare.fareRuleId !== fareRuleId) {
        await client.query('COMMIT');
        return response.status(409).json({
          message: '料金が変更されました。見積もりを確認して再度依頼してください。',
          estimate: fare ? { ...route, ...fare } : null,
        });
      }

      const { rows: [ride] } = await client.query(`
        INSERT INTO ozago.ride_requests (
          passenger_id, run_id, fare_rule_id, receipt_token, pickup_road_id, pickup_position,
          destination_road_id, destination_position, estimate_m, requested_virtual_at
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        RETURNING id
      `, [passenger.id, run.id, fareRuleId, receiptToken, pickup.roadId, pickup.position,
        destination.roadId, destination.position, route.distanceMeters, run.currentVirtualAt]);

      const state = await makeOffer(client, ride, run, roads, pickup);
      await client.query('COMMIT');
      response.status(201).json({ request: { id: ride.id, state } });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  app.get('/api/ride-requests/latest', requireAccount, async (_request, response) => {
    const user = response.locals.user;
    if (user.role !== 'passenger') return response.sendStatus(403);
    const { rows: [ride] } = await pool.query(`
      SELECT r.id, r.state, v.code AS "vehicleCode", t.state AS "tripState",
             f.amount_yen AS "fareYen",
             jsonb_build_object('roadId', r.pickup_road_id, 'position', r.pickup_position) AS pickup,
             jsonb_build_object('roadId', r.destination_road_id, 'position', r.destination_position) AS destination,
             CASE WHEN t.state IN ('pickup', 'at_pickup') THEN t.pickup_segments
                  WHEN t.state IN ('occupied', 'at_destination') THEN t.occupied_segments END AS segments
      FROM ozago.ride_requests AS r
      LEFT JOIN ozago.dispatch_offers AS o ON o.request_id = r.id AND o.state = 'accepted'
      LEFT JOIN ozago.vehicles AS v ON v.id = o.vehicle_id
      LEFT JOIN ozago.trips AS t ON t.offer_id = o.id
      LEFT JOIN ozago.fares AS f ON f.trip_id = t.id
      WHERE r.passenger_id = $1 ORDER BY r.id DESC LIMIT 1
    `, [user.id]);
    response.json({ request: ride ?? null });
  });

  app.get('/api/driver/offer', requireAccount, async (_request, response) => {
    const user = response.locals.user;
    if (user.role !== 'driver') return response.sendStatus(403);
    const { rows: [offer] } = await pool.query(`
      SELECT o.id, o.expires_at AS "expiresAt",
             EXTRACT(epoch FROM (o.expires_at - clock_timestamp())) * 1000 AS "remainingMs"
      FROM ozago.dispatch_offers AS o
      JOIN ozago.dispatch_candidates AS c ON c.id = o.candidate_id
      JOIN ozago.driver_assignments AS a ON a.id = c.assignment_id AND a.ended_at IS NULL
      WHERE a.driver_id = $1 AND o.state = 'pending' AND o.expires_at > clock_timestamp()
    `, [user.id]);
    const { rows: [assignment] } = await pool.query(`
      SELECT t.id, t.state, v.code AS "vehicleCode",
             jsonb_build_object('roadId', r.pickup_road_id, 'position', r.pickup_position) AS pickup,
             jsonb_build_object('roadId', r.destination_road_id, 'position', r.destination_position) AS destination,
             CASE WHEN t.state IN ('pickup', 'at_pickup') THEN t.pickup_segments
                  ELSE t.occupied_segments END AS segments
      FROM ozago.trips AS t
      JOIN ozago.dispatch_offers AS o ON o.id = t.offer_id
      JOIN ozago.dispatch_candidates AS c ON c.id = o.candidate_id
      JOIN ozago.driver_assignments AS a ON a.id = c.assignment_id
      JOIN ozago.vehicles AS v ON v.id = o.vehicle_id
      JOIN ozago.ride_requests AS r ON r.id = o.request_id
      WHERE a.driver_id = $1 AND t.state IN ('pickup', 'at_pickup', 'occupied', 'at_destination')
      ORDER BY t.id DESC LIMIT 1
    `, [user.id]);
    response.json({ offer: offer ?? null, assignment: assignment ?? null });
  });

  app.post('/api/driver/offer/:id/answer', (_request, response, next) => {
    response.locals.receivedAt = new Date();
    next();
  }, requireAccount, async (request, response) => {
    const { user, receivedAt } = response.locals;
    if (user.role !== 'driver') {
      return response.status(403).json({ message: 'ドライバーのみ回答できます。' });
    }
    const offerId = Number(request.params.id);
    const answer = request.body?.answer;
    if (!Number.isInteger(offerId) || offerId < 1 || offerId > 2147483647
      || !['accepted', 'rejected'].includes(answer)) {
      return response.status(400).json({ message: 'オファーと回答を指定してください。' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await lockDispatchWrites(client);
      const { rows: [offer] } = await client.query(`
        SELECT o.state, o.vehicle_id, o.request_id, $3::timestamptz >= o.expires_at AS late,
               a.ended_at, v.enabled, p.road_id, p.position::double precision, p.direction,
               p.state AS vehicle_state, r.state AS request_state, s.state AS run_state,
               r.pickup_road_id, r.pickup_position::double precision,
               r.destination_road_id, r.destination_position::double precision,
               s.virtual_at + ($3::timestamptz - s.started_at) * s.time_factor::double precision AS virtual_at
        FROM ozago.dispatch_offers AS o
        JOIN ozago.dispatch_candidates AS c ON c.id = o.candidate_id
        JOIN ozago.driver_assignments AS a ON a.id = c.assignment_id
        JOIN ozago.vehicles AS v ON v.id = o.vehicle_id
        LEFT JOIN ozago.vehicle_positions AS p ON p.vehicle_id = v.id
        JOIN ozago.ride_requests AS r ON r.id = o.request_id
        JOIN ozago.simulation_runs AS s ON s.id = r.run_id
        WHERE o.id = $1 AND a.driver_id = $2
        FOR UPDATE OF o, r
      `, [offerId, user.id, receivedAt]);
      if (!offer) {
        await client.query('COMMIT');
        return response.status(404).json({ message: '担当のオファーが見つかりません。' });
      }
      if (offer.state !== 'pending') {
        await client.query('COMMIT');
        if (offer.state === answer) return response.json({ state: answer });
        return response.status(409).json({ message: 'このオファーの受付は終了しています。' });
      }

      let result = answer;
      if (offer.late) result = 'expired';
      else if (offer.ended_at || !offer.enabled || offer.vehicle_state !== 'available'
        || offer.request_state !== 'offering' || !['running', 'draining'].includes(offer.run_state)) {
        result = 'cancelled';
      }

      if (result === 'accepted') {
        const roads = await loadRoadGraph(client);
        const start = { roadId: offer.road_id, position: offer.position };
        const pickup = { roadId: offer.pickup_road_id, position: offer.pickup_position };
        const destination = { roadId: offer.destination_road_id, position: offer.destination_position };
        const pickupRoute = findTripRoute(roads, start, pickup, offer.direction);
        const occupiedRoute = findTripRoute(roads, pickup, destination);
        if (!pickupRoute || !occupiedRoute || occupiedRoute.distanceMeters === 0) {
          result = 'cancelled';
        } else {
          await client.query(`
            INSERT INTO ozago.trips (
              offer_id, pickup_route, occupied_route, pickup_segments, occupied_segments, assigned_virtual_at
            )
            VALUES ($1, ozago.route_line($2), ozago.route_line($3), $4, $5, $6)
          `, [offerId, JSON.stringify(routePoints(start, pickupRoute.segments)),
            JSON.stringify(routePoints(pickup, occupiedRoute.segments)),
            JSON.stringify(pickupRoute.segments), JSON.stringify(occupiedRoute.segments), offer.virtual_at]);
          await client.query("UPDATE ozago.vehicle_positions SET state = 'pickup' WHERE vehicle_id = $1", [offer.vehicle_id]);
          await client.query("UPDATE ozago.ride_requests SET state = 'assigned' WHERE id = $1", [offer.request_id]);
        }
      }

      await client.query(`
        UPDATE ozago.dispatch_offers SET state = $1, resolved_at = greatest($2, offered_at) WHERE id = $3
      `, [result, receivedAt, offerId]);
      if (result !== 'accepted') await offerAgain(client, offer.request_id);
      await client.query('COMMIT');
      if (result !== answer) {
        return response.status(409).json({ message: 'このオファーの受付は終了しています。' });
      }
      response.json({ state: result });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });
}
