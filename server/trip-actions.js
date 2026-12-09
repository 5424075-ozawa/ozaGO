import { lockDispatchWrites } from './dispatch.js';

export function registerTripActions(app, pool, requireAccount) {
  app.post('/api/driver/trips/:id/:action', requireAccount, async (request, response) => {
    const user = response.locals.user;
    const { action } = request.params;
    if (action !== 'board' && action !== 'finish') return response.sendStatus(404);
    const finishing = action === 'finish';
    if (user.role !== 'driver') {
      return response.status(403).json({ message: 'ドライバーのみ乗降を確定できます。' });
    }
    const id = Number(request.params.id);
    if (!Number.isInteger(id) || id < 1 || id > 2147483647) {
      return response.status(400).json({ message: '運行を指定してください。' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await lockDispatchWrites(client);
      const { rows: [trip] } = await client.query(`
        SELECT t.state, p.state AS vehicle_state, p.vehicle_id, s.state AS run_state, r.id AS request_id,
               s.virtual_at + (clock_timestamp() - s.started_at) * s.time_factor::double precision AS current_virtual_at
        FROM ozago.trips AS t
        JOIN ozago.dispatch_offers AS o ON o.id = t.offer_id AND o.state = 'accepted'
        JOIN ozago.dispatch_candidates AS c ON c.id = o.candidate_id
        JOIN ozago.driver_assignments AS a ON a.id = c.assignment_id AND a.ended_at IS NULL
        JOIN ozago.vehicle_positions AS p ON p.vehicle_id = o.vehicle_id
        JOIN ozago.ride_requests AS r ON r.id = o.request_id
        JOIN ozago.simulation_runs AS s ON s.id = r.run_id
        WHERE t.id = $1 AND a.driver_id = $2
        FOR UPDATE OF t, p
      `, [id, user.id]);
      if (!trip) {
        await client.query('COMMIT');
        return response.status(404).json({ message: '担当の運行が見つかりません。' });
      }
      if (!finishing && ['occupied', 'at_destination', 'completed'].includes(trip.state)) {
        await client.query('COMMIT');
        return response.json({ state: trip.state });
      }
      if (finishing && trip.state === 'completed') {
        const { rows: [fare] } = await client.query(
          'SELECT amount_yen AS "fareYen" FROM ozago.fares WHERE trip_id = $1', [id],
        );
        await client.query('COMMIT');
        return response.json({ state: trip.state, ...fare });
      }

      const expectedTrip = finishing ? 'at_destination' : 'at_pickup';
      const expectedVehicle = finishing ? 'occupied' : 'pickup';
      if (trip.state !== expectedTrip || trip.vehicle_state !== expectedVehicle
        || !['running', 'draining'].includes(trip.run_state)) {
        await client.query('COMMIT');
        return response.status(409).json({
          message: finishing
            ? '目的地に到着してから降車を確定してください。'
            : '乗車地点に到着してから乗車を確定してください。',
        });
      }
      if (finishing) {
        const { rows: [fare] } = await client.query(`
          INSERT INTO ozago.fares (trip_id, amount_yen)
          SELECT t.id, round(f.base_yen + f.yen_per_km * t.occupied_m / 1000)::integer
          FROM ozago.trips AS t
          JOIN ozago.dispatch_offers AS o ON o.id = t.offer_id
          JOIN ozago.ride_requests AS r ON r.id = o.request_id
          JOIN ozago.fare_rules AS f ON f.id = r.fare_rule_id
          WHERE t.id = $1
          RETURNING amount_yen AS "fareYen"
        `, [id]);
        await client.query(`
          UPDATE ozago.trips SET state = 'completed', ended_virtual_at = $2 WHERE id = $1
        `, [id, trip.current_virtual_at]);
        await client.query("UPDATE ozago.ride_requests SET state = 'completed' WHERE id = $1", [trip.request_id]);
        await client.query("UPDATE ozago.vehicle_positions SET state = 'available' WHERE vehicle_id = $1", [trip.vehicle_id]);
        await client.query('COMMIT');
        return response.json({ state: 'completed', ...fare });
      }
      await client.query(`
        UPDATE ozago.trips SET state = 'occupied', boarded_virtual_at = $2 WHERE id = $1
      `, [id, trip.current_virtual_at]);
      await client.query("UPDATE ozago.vehicle_positions SET state = 'occupied' WHERE vehicle_id = $1", [trip.vehicle_id]);
      await client.query('COMMIT');
      response.json({ state: 'occupied' });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });
}
