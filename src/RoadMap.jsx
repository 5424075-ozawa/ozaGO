import React, { useEffect, useState } from 'react';
import MapViewport from './MapViewport.jsx';
import { taxiSigns } from './taxi-sign.js';

const width = 960;
const height = 560;
const padding = 36;

export default function RoadMap({ showFleetSummary = false, trip, onRoadPick }) {
  const [map, setMap] = useState(null);
  const [error, setError] = useState('');
  const [vehicleError, setVehicleError] = useState(false);
  const mapReady = map !== null;

  useEffect(() => {
    const controller = new AbortController();
    setMap(null);
    setError('');
    fetch('/api/map', { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message);
        return data;
      })
      .then(setMap)
      .catch(() => {
        if (!controller.signal.aborted) {
          setError('道路データを取得できませんでした。');
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!mapReady) return;
    const controller = new AbortController();
    let timer;

    async function refreshVehicles() {
      try {
        const response = await fetch('/api/vehicles', { signal: controller.signal });
        if (!response.ok) throw new Error('Vehicle positions unavailable');
        const { vehicles } = await response.json();
        if (!controller.signal.aborted) {
          setMap((current) => ({ ...current, vehicles }));
          setVehicleError(false);
        }
      } catch {
        if (!controller.signal.aborted) setVehicleError(true);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refreshVehicles, 500);
      }
    }

    timer = setTimeout(refreshVehicles, 500);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [mapReady]);

  return (
    <section className="map-panel" aria-labelledby="map-heading">
      <div className="map-panel-header">
        <h2 id="map-heading">道路地図</h2>
        {showFleetSummary && map && (
          <div className="fleet-summary">
            <span>表示中 <strong>{map.vehicles.length}台</strong></span>
            <span>空車 <strong>{map.vehicles.filter(({ state }) => state === 'available').length}台</strong></span>
          </div>
        )}
      </div>
      {error && <p role="status">{error}</p>}
      {vehicleError && <p role="status">車両位置の更新を待っています。</p>}
      {!error && !map && <p role="status">読み込み中…</p>}
      {map && <MapDrawing {...map} trip={trip} onRoadPick={onRoadPick} />}
      {map && (
        <ul className="map-legend" aria-label="地図の凡例">
          <li><span className="legend-arterial" />幹線道路</li>
          <li><span className="legend-local" />生活道路</li>
          {trip?.segments?.length > 0 && <li><span className="legend-route" />走行ルート</li>}
          {['available', 'pickup', 'offline'].map((state) => (
            <li key={state}><span className="taxi-sign" data-state={state}>{taxiSigns[state]}</span></li>
          ))}
          <li><span className="legend-sign-off" />実車（消灯）</li>
        </ul>
      )}
    </section>
  );
}

function MapDrawing({ junctions, roads, vehicles = [], trip, onRoadPick }) {
  if (junctions.length === 0) return <p>交差点データがありません。</p>;

  const xs = junctions.map(({ x }) => x);
  const ys = junctions.map(({ y }) => y);
  const minX = Math.min(...xs);
  const maxY = Math.max(...ys);
  const spanX = Math.max(...xs) - minX;
  const spanY = maxY - Math.min(...ys);
  const scale = Math.min(
    (width - 2 * padding) / Math.max(spanX, 1),
    (height - 2 * padding) / Math.max(spanY, 1),
  );
  const left = (width - spanX * scale) / 2;
  const top = (height - spanY * scale) / 2;
  function project({ x, y }) {
    return { x: left + (x - minX) * scale, y: top + (maxY - y) * scale };
  }
  const positions = new Map(junctions.map((junction) => [junction.id, project(junction)]));
  const roadsById = new Map(roads.map((road) => [road.id, road]));
  function pointOnRoad(roadId, position) {
    const road = roadsById.get(roadId);
    if (!road) return null;
    const start = positions.get(road.start_id);
    const end = positions.get(road.end_id);
    return { x: start.x + (end.x - start.x) * position, y: start.y + (end.y - start.y) * position };
  }

  function pickRoad({ x, y, tolerance }) {
    let nearest = null;
    let shortest = tolerance;
    for (const road of roads) {
      const start = positions.get(road.start_id);
      const end = positions.get(road.end_id);
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const position = Math.min(1, Math.max(0, ((x - start.x) * dx + (y - start.y) * dy) / (dx * dx + dy * dy)));
      const distance = Math.hypot(x - (start.x + dx * position), y - (start.y + dy * position));
      if (distance < shortest) {
        shortest = distance;
        nearest = { roadId: road.id, position: Math.round(position * 100) / 100 };
      }
    }
    onRoadPick(nearest);
  }

  const selected = [
    { key: 'pickup', label: '乗', point: trip?.pickup },
    { key: 'destination', label: '降', point: trip?.destination },
  ];
  const routePath = trip?.segments?.flatMap(({ roadId, startPosition, endPosition }) => {
    const start = pointOnRoad(roadId, startPosition);
    const end = pointOnRoad(roadId, endPosition);
    return start && end ? [`M${start.x} ${start.y}L${end.x} ${end.y}`] : [];
  }).join('');
  const paths = { local: [], arterial: [] };
  for (const road of roads) {
    const start = positions.get(road.start_id);
    const end = positions.get(road.end_id);
    const kind = road.road_kind === 'arterial' ? 'arterial' : 'local';
    paths[kind].push(`M${start.x} ${start.y}L${end.x} ${end.y}`);
  }

  const markers = vehicles.flatMap((vehicle) => {
    const road = roadsById.get(vehicle.road_id);
    if (!road) return [];
    const start = positions.get(road.start_id);
    const end = positions.get(road.end_id);
    const dx = (end.x - start.x) * vehicle.direction;
    const dy = (end.y - start.y) * vehicle.direction;
    const heading = Math.atan2(dy, dx) * 180 / Math.PI + 90;
    return [{ ...vehicle, ...project(vehicle), heading }];
  });

  return (
    <MapViewport width={width} height={height}
      label={onRoadPick ? '道路地図。道路を選択' : `仮想道路、車両${markers.length}台`}
      onMapTap={onRoadPick ? pickRoad : undefined}
      overlay={(view) => {
        const iconScale = view.scale ** 0.2;
        return <>
          {selected.map(({ key, label, point }) => {
            const location = point && pointOnRoad(point.roadId, point.position);
            if (!location) return null;
            return (
              <g className={`trip-point trip-point-${key}`} key={key}
                transform={`translate(${view.x + location.x * view.scale} ${view.y + location.y * view.scale})`}>
                <circle r="10" />
                <text textAnchor="middle" y="4">{label}</text>
              </g>
            );
          })}
          {markers.map((vehicle) => {
            const x = view.x + vehicle.x * view.scale;
            const y = view.y + vehicle.y * view.scale;
            return (
              <g className="map-vehicle" data-state={vehicle.state} key={vehicle.id} transform={`translate(${x} ${y})`}>
                <title>{[vehicle.code, taxiSigns[vehicle.state]].filter(Boolean).join(' · ')}</title>
                <image href={`${import.meta.env.BASE_URL}icons/car-top-view.svg`}
                  x="-9" y="-16" width="18" height="32"
                  transform={`rotate(${vehicle.heading}) scale(${iconScale})`} />
                <g className="taxi-sign" data-state={vehicle.state}
                  transform={`translate(${17 * iconScale} -10)`}>
                  <rect width="32" height="16" rx="3" />
                  {vehicle.state !== 'occupied' && <text x="16" y="12" textAnchor="middle">{taxiSigns[vehicle.state]}</text>}
                </g>
                {vehicle.code && <text x={19 * iconScale} y="18">{vehicle.code}</text>}
              </g>
            );
          })}
        </>;
      }}>
      {(zoom) => {
        const local = paths.local.join('');
        const arterial = paths.arterial.join('');
        return (
          <g style={{ '--road-width-scale': zoom ** 0.6 }}>
            <path className="road-local-outline" d={local} />
            <path className="road-arterial-outline" d={arterial} />
            <path className="road-local" d={local} />
            <path className="road-arterial" d={arterial} />
            {routePath && <path className="trip-route" d={routePath} />}
            {zoom >= 2 && junctions.map(({ id }) => {
              const { x, y } = positions.get(id);
              return <circle key={id} cx={x} cy={y} r={2 / zoom} />;
            })}
          </g>
        );
      }}
    </MapViewport>
  );
}
