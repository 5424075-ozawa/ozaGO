import React, { useEffect, useRef, useState } from 'react';
import RoadMap from './RoadMap.jsx';
import { useDispatchStatus } from './useDispatchStatus.js';
import { tripStatus } from './trip-status.js';

const distanceFormat = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 });
const fareFormat = new Intl.NumberFormat('ja-JP', { style: 'currency', currency: 'JPY' });
const emptyTrip = { pickup: null, destination: null };

export default function PassengerTrip() {
  const [selecting, setSelecting] = useState('pickup');
  const [trip, setTrip] = useState(emptyTrip);
  const [estimate, setEstimate] = useState(null);
  const [estimateError, setEstimateError] = useState('');
  const [pickError, setPickError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [sending, setSending] = useState(false);
  const receiptToken = useRef(null);
  const { status, setStatus } = useDispatchStatus('/api/ride-requests/latest');
  const currentRequest = status?.request;
  const hasActiveRequest = ['searching', 'offering', 'assigned'].includes(currentRequest?.state);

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
    if (sending || hasActiveRequest) return;
    if (!point) {
      setPickError('道路の線に近い場所を選んでください。');
      return;
    }
    setPickError('');
    setEstimate(null);
    setEstimateError('');
    setSubmitError('');
    receiptToken.current = null;
    setTrip((current) => ({ ...current, [selecting]: point }));
    if (selecting === 'pickup' && !trip.destination) setSelecting('destination');
  }

  function reset() {
    setTrip(emptyTrip);
    setSelecting('pickup');
    setEstimate(null);
    setEstimateError('');
    setPickError('');
    setSubmitError('');
    receiptToken.current = null;
  }

  async function submitRequest() {
    receiptToken.current ??= crypto.randomUUID();
    setSending(true);
    setSubmitError('');
    try {
      const response = await fetch('/api/ride-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...trip, fareRuleId: estimate.fareRuleId, receiptToken: receiptToken.current }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (result.estimate) {
          setEstimate(result.estimate);
          receiptToken.current = null;
        }
        throw new Error(result.message);
      }
      setStatus(result);
      receiptToken.current = null;
    } catch (error) {
      setSubmitError(error instanceof TypeError || error instanceof SyntaxError
        ? '配車依頼を確認できませんでした。同じ内容で再試行できます。'
        : error.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="workspace-layout">
      <aside className="workspace-sidebar" aria-label="配車の操作">
        <section className="workspace-panel" aria-labelledby="trip-heading">
          <h2 id="trip-heading">ルートと運賃</h2>
          <div className="trip-controls">
            <button type="button" disabled={sending || hasActiveRequest}
              aria-pressed={selecting === 'pickup'} onClick={() => setSelecting('pickup')}>
              {trip.pickup ? '乗車地点を選び直す' : '乗車地点を選ぶ'}
            </button>
            <button type="button" disabled={sending || hasActiveRequest}
              aria-pressed={selecting === 'destination'} onClick={() => setSelecting('destination')}>
              {trip.destination ? '目的地を選び直す' : '目的地を選ぶ'}
            </button>
            <button type="button" className="secondary-button"
              disabled={sending || hasActiveRequest || (!trip.pickup && !trip.destination)}
              onClick={reset}>リセット</button>
          </div>
          <p className="panel-hint">道路をクリックして{selecting === 'pickup' ? '乗車地点' : '目的地'}を指定してください。</p>
          {pickError && <p role="status">{pickError}</p>}
          {estimateError && <p role="alert">{estimateError}</p>}
          {submitError && <p role="alert">{submitError}</p>}
          {!estimate && !estimateError && trip.pickup && trip.destination && <p role="status">計算中…</p>}
          {estimate && (
            <dl className="estimate-grid" aria-live="polite">
              <dt>走行距離</dt>
              <dd>{estimate.distanceMeters < 1000
                ? `${distanceFormat.format(estimate.distanceMeters)} m`
                : `${distanceFormat.format(estimate.distanceMeters / 1000)} km`}</dd>
              <dt>概算運賃</dt><dd>{fareFormat.format(estimate.fareYen)}</dd>
            </dl>
          )}
          {estimate && (
            <button type="button" className="primary-action" disabled={sending || hasActiveRequest} onClick={submitRequest}>
              {sending ? '送信中…' : '配車を依頼'}
            </button>
          )}
          {['searching', 'offering'].includes(currentRequest?.state) && (
            <p role="status">ドライバーの応答を待っています。</p>
          )}
          {currentRequest?.state === 'assigned' && (
            <p role="status">配車確定 · 車両 {currentRequest.vehicleCode} · {tripStatus[currentRequest.tripState]}</p>
          )}
          {currentRequest?.state === 'completed' && (
            <p role="status">運行完了 · 確定運賃 {fareFormat.format(currentRequest.fareYen)}</p>
          )}
          {currentRequest?.state === 'failed' && <p role="status">配車が成立しませんでした。</p>}
        </section>
      </aside>
      <RoadMap trip={currentRequest?.state === 'assigned'
        ? currentRequest
        : { ...trip, segments: estimate?.segments }} onRoadPick={pickRoad} />
    </div>
  );
}
