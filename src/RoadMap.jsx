import React, { useEffect, useState } from 'react';
import MapViewport from './MapViewport.jsx';

const width = 960;
const height = 560;
const padding = 36;

export default function RoadMap() {
  const [map, setMap] = useState(null);
  const [error, setError] = useState('');
  const source = new URLSearchParams(window.location.search).get('source');

  useEffect(() => {
    const controller = new AbortController();
    setMap(null);
    setError('');
    const path = source === 'osm' ? '/api/map?source=osm' : '/api/map';
    fetch(path, { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message);
        return data;
      })
      .then(setMap)
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(source === 'osm'
            ? '日本大学文理学部周辺の道路を読み込めませんでした。OSMの取り込みとDB接続を確認してください。'
            : '道路データを取得できませんでした。');
        }
      });
    return () => controller.abort();
  }, [source]);

  return (
    <section aria-labelledby="map-heading">
      <h2 id="map-heading">道路地図</h2>
      {error && <p role="status">{error}</p>}
      {!error && !map && <p role="status">読み込み中…</p>}
      {map && <MapDrawing key={map.source} {...map} />}
      {map?.source === 'osm' && (
        <p><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a></p>
      )}
    </section>
  );
}

function MapDrawing({ source, junctions, roads }) {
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
  const positions = new Map(junctions.map(({ id, x, y }) => [
    id, { x: left + (x - minX) * scale, y: top + (maxY - y) * scale },
  ]));
  const paths = { local: [], arterial: [] };
  for (const road of roads) {
    const start = positions.get(road.start_id);
    const end = positions.get(road.end_id);
    const kind = road.road_kind === 'arterial' ? 'arterial' : 'local';
    paths[kind].push(`M${start.x} ${start.y}L${end.x} ${end.y}`);
  }

  return (
    <MapViewport width={width} height={height}
      label={source === 'osm' ? '日本大学文理学部周辺の道路' : '仮想道路'}>
      {(zoom) => {
        const local = paths.local.join('');
        const arterial = paths.arterial.join('');
        return (
          <>
            <path className="road-local-outline" d={local} />
            <path className="road-arterial-outline" d={arterial} />
            <path className="road-local" d={local} />
            <path className="road-arterial" d={arterial} />
            {zoom >= 2 && source === 'demo' && junctions.map(({ id }) => {
              const { x, y } = positions.get(id);
              return <circle key={id} cx={x} cy={y} r={2 / zoom} />;
            })}
          </>
        );
      }}
    </MapViewport>
  );
}
