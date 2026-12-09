export function normalizePoint(value) {
  if (!Number.isSafeInteger(value?.roadId) || !Number.isFinite(value.position)) return null;
  const steps = Math.round(value.position * 100);
  if (steps < 0 || steps > 100 || Math.abs(value.position - steps / 100) > 1e-9) return null;
  return { roadId: value.roadId, position: steps / 100 };
}

export function findTripRoute(roads, start, finish, direction) {
  const roadsById = new Map(roads.map((road) => [road.id, road]));
  const startRoad = roadsById.get(start.roadId);
  const finishRoad = roadsById.get(finish.roadId);
  if (!startRoad || !finishRoad) return null;

  const graph = new Map();
  function add(from, to, road, startPosition, endPosition) {
    const edge = {
      to,
      roadId: road.id,
      startPosition,
      endPosition,
      distance: Math.abs(endPosition - startPosition) * road.length_m,
    };
    if (!graph.has(from)) graph.set(from, []);
    graph.get(from).push(edge);
  }
  for (const road of roads) {
    add(road.start_id, road.end_id, road, 0, 1);
    add(road.end_id, road.start_id, road, 1, 0);
  }

  const origin = Symbol('origin');
  const destination = Symbol('destination');
  if (direction !== 1 || start.position === 0) add(origin, startRoad.start_id, startRoad, start.position, 0);
  if (direction !== -1 || start.position === 1) add(origin, startRoad.end_id, startRoad, start.position, 1);
  add(finishRoad.start_id, destination, finishRoad, 0, finish.position);
  add(finishRoad.end_id, destination, finishRoad, 1, finish.position);
  const onEndpoint = start.position === 0 || start.position === 1;
  if (start.roadId === finish.roadId
    && (!direction || onEndpoint || direction * (finish.position - start.position) >= 0)) {
    add(origin, destination, startRoad, start.position, finish.position);
  }

  const distances = new Map([[origin, 0]]);
  const previous = new Map();
  const pending = new Set([origin]);
  while (pending.size) {
    let current;
    for (const node of pending) {
      if (current === undefined || distances.get(node) < distances.get(current)) current = node;
    }
    if (current === destination) {
      const segments = [];
      while (current !== origin) {
        const { from, edge } = previous.get(current);
        if (edge.distance > 0) {
          const { roadId, startPosition, endPosition } = edge;
          segments.push({ roadId, startPosition, endPosition });
        }
        current = from;
      }
      return { distanceMeters: distances.get(destination), segments: segments.reverse() };
    }
    pending.delete(current);
    for (const edge of graph.get(current) ?? []) {
      const distance = distances.get(current) + edge.distance;
      if (distance >= (distances.get(edge.to) ?? Infinity)) continue;
      distances.set(edge.to, distance);
      previous.set(edge.to, { from: current, edge });
      pending.add(edge.to);
    }
  }
  return null;
}

export async function loadRoadGraph(client) {
  const { rows } = await client.query(`
    SELECT id, start_id, end_id, length_m FROM ozago.road_geometry
    WHERE retired_at IS NULL AND length_m > 0 ORDER BY id
  `);
  return rows;
}

export async function readCurrentFare(client, distanceMeters) {
  const { rows: [fare] } = await client.query(`
    SELECT id AS "fareRuleId",
           round(base_yen + yen_per_km * $1::numeric / 1000)::integer AS "fareYen"
    FROM ozago.fare_rules
    WHERE effective_at <= clock_timestamp()
    ORDER BY effective_at DESC LIMIT 1
  `, [distanceMeters.toFixed(8)]);
  return fare;
}

export function tripEstimate(pool) {
  return async (request, response) => {
    if (response.locals.user.role !== 'passenger') {
      return response.status(403).json({ message: '乗客のみ見積もりを利用できます。' });
    }
    const pickup = normalizePoint(request.body?.pickup);
    const destination = normalizePoint(request.body?.destination);
    if (!pickup || !destination) {
      return response.status(400).json({ message: '乗車地点と目的地を道路上から選んでください。' });
    }

    const roads = await loadRoadGraph(pool);
    const route = findTripRoute(roads, pickup, destination);
    if (!route) {
      return response.status(422).json({ message: '選んだ地点をつなぐ道路がありません。' });
    }
    if (route.distanceMeters === 0) {
      return response.status(422).json({ message: '乗車地点と目的地は別の場所を選んでください。' });
    }

    const fare = await readCurrentFare(pool, route.distanceMeters);
    if (!fare) {
      return response.status(503).json({ message: '有効な料金設定がありません。' });
    }
    response.json({ ...route, ...fare });
  };
}
