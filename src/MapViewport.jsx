import React, { useEffect, useRef, useState } from 'react';

const initialView = { x: 0, y: 0, scale: 1 };

function gesture(points) {
  const [first, second] = points.values();
  if (!second) return { x: first.x, y: first.y, distance: 0 };
  return {
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
    distance: Math.hypot(first.x - second.x, first.y - second.y),
  };
}

export default function MapViewport({ width, height, label, children, overlay, onMapTap }) {
  const svg = useRef(null);
  const pointers = useRef(new Map());
  const dragStart = useRef(null);
  const [view, setView] = useState(initialView);

  function moveView(previous, next, factor) {
    if (![previous.x, previous.y, next.x, next.y, factor].every(Number.isFinite)) return;
    setView((current) => {
      const scale = Math.min(16, Math.max(1, current.scale * factor));
      const ratio = scale / current.scale;
      return {
        scale,
        x: Math.min(0, Math.max(width * (1 - scale), next.x - (previous.x - current.x) * ratio)),
        y: Math.min(0, Math.max(height * (1 - scale), next.y - (previous.y - current.y) * ratio)),
      };
    });
  }

  function svgPoint(element, event) {
    return new DOMPoint(event.clientX, event.clientY)
      .matrixTransform(element.getScreenCTM().inverse());
  }

  useEffect(() => {
    const element = svg.current;
    function onWheel(event) {
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1);
      const point = svgPoint(element, event);
      moveView(point, point, Math.exp(-delta / 360));
    }
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [width, height]);

  function startDrag(event) {
    if (event.button !== 0 || pointers.current.size >= 2) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, svgPoint(event.currentTarget, event));
    dragStart.current = pointers.current.size === 1
      ? { x: event.clientX, y: event.clientY }
      : null;
  }

  function drag(event) {
    const points = pointers.current;
    if (!points.has(event.pointerId)) return;
    const start = dragStart.current;
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4) return;
    dragStart.current = null;
    const previous = gesture(points);
    points.set(event.pointerId, svgPoint(event.currentTarget, event));
    const next = gesture(points);
    moveView(previous, next, previous.distance ? next.distance / previous.distance : 1);
  }

  function endDrag(event) {
    pointers.current.delete(event.pointerId);
    if (!pointers.current.size) dragStart.current = null;
  }

  function endPointer(event) {
    const start = dragStart.current;
    if (onMapTap && start && pointers.current.has(event.pointerId)
      && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4) {
      const point = svgPoint(event.currentTarget, event);
      const matrix = event.currentTarget.getScreenCTM();
      onMapTap({
        x: (point.x - view.x) / view.scale,
        y: (point.y - view.y) / view.scale,
        tolerance: 14 / (matrix.a * view.scale),
      });
    }
    endDrag(event);
  }

  function zoom(factor) {
    const center = { x: width / 2, y: height / 2 };
    moveView(center, center, factor);
  }

  function onKeyDown(event) {
    const directions = {
      ArrowUp: [0, 40], ArrowDown: [0, -40],
      ArrowLeft: [40, 0], ArrowRight: [-40, 0],
    };
    if (directions[event.key]) {
      event.preventDefault();
      const [x, y] = directions[event.key];
      moveView({ x: 0, y: 0 }, { x, y }, 1);
    }
  }

  return (
    <div className="map-viewport">
      <svg ref={svg} className={onMapTap ? 'road-map road-map-selectable' : 'road-map'}
        viewBox={`0 0 ${width} ${height}`}
        role="img" aria-label={label} tabIndex={0} onKeyDown={onKeyDown}
        onPointerDown={startDrag} onPointerMove={drag} onPointerUp={endPointer}
        onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          {children(view.scale)}
        </g>
        <g className="map-overlay">{overlay(view)}</g>
      </svg>
      <div className="map-controls" role="group" aria-label="地図の表示操作">
        <button type="button" aria-label="拡大" disabled={view.scale >= 16} onClick={() => zoom(1.5)}>＋</button>
        <button type="button" aria-label="縮小" disabled={view.scale <= 1} onClick={() => zoom(1 / 1.5)}>−</button>
        <button type="button" onClick={() => setView(initialView)}>全体表示</button>
      </div>
    </div>
  );
}
