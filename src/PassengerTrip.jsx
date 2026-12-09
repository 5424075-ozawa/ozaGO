import React, { useEffect, useState } from 'react';
import RoadMap from './RoadMap.jsx';

const distanceFormat = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 });
const fareFormat = new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY' });
const emptyTrip = { pickup: null, destination: null };

export default function PassengerTrip() {
  const [selecting, setSelecting] = useState('pickup');
  const [trip, setTrip] = useState(emptyTrip);
  const [estimate, setEstimate] = useState(null);
  const [estimateError, setEstimateError] = useState('');
  const [pickError, setPickError] = useState('');

  useEffect(() => {
    if (!trip.pickup || !trip.destination) return;
    const controller = new AbortController();

    async function loadEstimate() {
      try {
        const response = await fetch('/api/trip-estimate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(trip),
          signal: controller.signal,
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || '見積もりを取得できませんでした。');
        if (!controller.signal.aborted) setEstimate(result);
      } catch (error) {
        if (!controller.signal.aborted) {
          setEstimateError(error instanceof SyntaxError || error instanceof TypeError
            ? '見積もりを取得できませんでした。'
            : error.message);
        }
      }
    }

    loadEstimate();
    return () => controller.abort();
  }, [trip]);

  function pickRoad(point) {
    if (!point) {
      setPickError('道路の線に近い場所を選んでください。');
      return;
    }
    setPickError('');
    setEstimate(null);
    setEstimateError('');
    setTrip((current) => ({ ...current, [selecting]: point }));
    if (selecting === 'pickup' && !trip.destination) setSelecting('destination');
  }

  function reset() {
    setTrip(emptyTrip);
    setSelecting('pickup');
    setEstimate(null);
    setEstimateError('');
    setPickError('');
  }

  return (
    <>
      <section aria-labelledby="trip-heading">
        <h2 id="trip-heading">ルートと運賃</h2>
        <div className="trip-controls">
          <button type="button" aria-pressed={selecting === 'pickup'} onClick={() => setSelecting('pickup')}>
            {trip.pickup ? '乗車地点を選び直す' : '乗車地点を選ぶ'}
          </button>
          <button type="button" aria-pressed={selecting === 'destination'} onClick={() => setSelecting('destination')}>
            {trip.destination ? '目的地を選び直す' : '目的地を選ぶ'}
          </button>
          <button type="button" className="secondary-button" disabled={!trip.pickup && !trip.destination}
            onClick={reset}>リセット</button>
        </div>
        <p>道路をクリックして{selecting === 'pickup' ? '乗車地点' : '目的地'}を指定してください。</p>
        {pickError && <p role="status">{pickError}</p>}
        {estimateError && <p role="alert">{estimateError}</p>}
        {!estimate && !estimateError && trip.pickup && trip.destination && <p role="status">計算中…</p>}
        {estimate && (
          <dl aria-live="polite">
            <dt>走行距離</dt>
            <dd>{estimate.distanceMeters < 1000
              ? `${distanceFormat.format(estimate.distanceMeters)} m`
              : `${distanceFormat.format(estimate.distanceMeters / 1000)} km`}</dd>
            <dt>概算運賃</dt><dd>{fareFormat.format(estimate.fareYen)}</dd>
          </dl>
        )}
      </section>
      <RoadMap trip={{ ...trip, segments: estimate?.segments }} onRoadPick={pickRoad} />
    </>
  );
}
