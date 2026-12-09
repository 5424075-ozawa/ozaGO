export function advanceTrip(segments, roadsById, travelled, distance, target, currentDirection) {
  const legs = [];
  let length = 0;
  for (const segment of segments) {
    const road = roadsById.get(segment.roadId);
    if (!road) return null;
    const meters = Math.abs(segment.endPosition - segment.startPosition) * road.length_m;
    if (meters <= 0) continue;
    length += meters;
    legs.push({ ...segment, road, meters });
  }

  const nextDistance = Math.min(length, travelled + distance);
  if (nextDistance >= length - 1e-7) {
    const last = legs.at(-1);
    const direction = last?.roadId === target.roadId
      ? Math.sign(last.endPosition - last.startPosition)
      : target.position === 0 ? -1 : target.position === 1 ? 1 : currentDirection;
    return { ...target, direction, travelled: length, arrived: true };
  }

  let offset = nextDistance;
  for (const leg of legs) {
    if (offset < leg.meters) {
      const direction = Math.sign(leg.endPosition - leg.startPosition);
      return {
        roadId: leg.roadId,
        direction,
        position: leg.startPosition + direction * offset / leg.road.length_m,
        travelled: nextDistance,
        arrived: false,
      };
    }
    offset -= leg.meters;
  }
  return null;
}

export async function moveTrips(client, roads, trips) {
  const roadsById = new Map(roads.map((road) => [road.id, road]));
  for (const trip of trips) {
    const pickup = trip.state === 'pickup';
    const segments = pickup ? trip.pickup_segments : trip.occupied_segments;
    const target = pickup
      ? { roadId: trip.pickup_road_id, position: trip.pickup_position }
      : { roadId: trip.destination_road_id, position: trip.destination_position };
    const distance = trip.seconds * trip.time_factor * trip.speed_kmh / 3.6;
    const next = advanceTrip(segments, roadsById, pickup ? trip.pickup_m : trip.occupied_m,
      distance, target, trip.direction);
    if (!next || !roadsById.has(next.roadId)) continue;

    await client.query(`
      UPDATE ozago.vehicle_positions SET road_id = $1, position = $2, direction = $3
      WHERE vehicle_id = $4
    `, [next.roadId, next.position, next.direction, trip.vehicle_id]);
    await client.query(`
      UPDATE ozago.trips
      SET state = CASE WHEN $2 THEN CASE WHEN $3 THEN 'at_pickup' ELSE 'at_destination' END ELSE state END,
          pickup_m = CASE WHEN $3 THEN $1 ELSE pickup_m END,
          occupied_m = CASE WHEN $3 THEN occupied_m ELSE $1 END,
          pickup_arrived_virtual_at = CASE WHEN $2 AND $3 THEN $4 ELSE pickup_arrived_virtual_at END,
          destination_arrived_virtual_at = CASE WHEN $2 AND NOT $3 THEN $4 ELSE destination_arrived_virtual_at END
      WHERE id = $5
    `, [next.travelled, next.arrived, pickup, trip.current_virtual_at, trip.id]);
  }
}
