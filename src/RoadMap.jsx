import React, { useEffect, useState } from 'react';
import MapViewport from './MapViewport.jsx';

const width = 960;
const height = 560;
const padding = 36;

export default function RoadMap() {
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
    <section aria-labelledby="map-heading">
      <h2 id="map-heading">道路地図</h2>
      {error && <p role="status">{error}</p>}
      {vehicleError && <p role="status">車両位置の更新を待っています。</p>}
      {!error && !map && <p role="status">読み込み中…</p>}
      {map && <MapDrawing {...map} />}
    </section>
  );
}

function MapDrawing({ junctions, roads, vehicles = [] }) {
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
      label={`仮想道路、車両${markers.length}台`}
      overlay={(view) => {
        const iconScale = view.scale ** 0.2;
        return markers.map((vehicle) => {
          const x = view.x + vehicle.x * view.scale;
          const y = view.y + vehicle.y * view.scale;
          return (
            <g className="map-vehicle" key={vehicle.id} transform={`translate(${x} ${y})`}>
              <title>{vehicle.code}</title>
              <image href={`${import.meta.env.BASE_URL}icons/car-top-view.svg`}
                x="-9" y="-16" width="18" height="32"
                transform={`rotate(${vehicle.heading}) scale(${iconScale})`} />
              <text x={21 * iconScale} y="4">{vehicle.code}</text>
            </g>
          );
        });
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
