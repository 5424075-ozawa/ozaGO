import React, { useEffect, useState } from 'react';

const width = 560;
const height = 260;
const padding = 36;

export default function RoadMap() {
  const [map, setMap] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/map', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Map unavailable');
        return response.json();
      })
      .then(setMap)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);

  return (
    <section aria-labelledby="map-heading">
      <h2 id="map-heading">道路地図</h2>
      {failed && <p role="status">道路データを取得できませんでした。</p>}
      {!failed && !map && <p role="status">読み込み中…</p>}
      {map && <MapDrawing {...map} />}
    </section>
  );
}

function MapDrawing({ junctions, roads }) {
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

  return (
    <svg className="road-map" viewBox={`0 0 ${width} ${height}`} role="img"
      aria-label={`交差点${junctions.length}か所、道路${roads.length}本`}>
      {roads.map(({ id, start_id, end_id, length_m }) => {
        const start = positions.get(start_id);
        const end = positions.get(end_id);
        return (
          <g key={id}>
            <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} />
            <text x={(start.x + end.x) / 2} y={(start.y + end.y) / 2 + 24}>
              {Math.round(length_m)} m
            </text>
          </g>
        );
      })}
      {junctions.map(({ id, code }) => {
        const { x, y } = positions.get(id);
        return (
          <g key={id}>
            <circle cx={x} cy={y} r={7} />
            <text x={x} y={y - 14}>{code}</text>
          </g>
        );
      })}
    </svg>
  );
}
