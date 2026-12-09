import React, { useState } from 'react';
import { tripStatus } from './trip-status.js';

export default function DriverOffer({ dispatch }) {
  const { status, error } = dispatch;
  const [pending, setPending] = useState(false);
  const [lastAnswer, setLastAnswer] = useState(null);
  const [answerError, setAnswerError] = useState('');
  const [completedFare, setCompletedFare] = useState(null);
  const offer = status?.offer?.id === lastAnswer?.id ? null : status?.offer;
  const assignment = status?.assignment;

  async function answerOffer(answer) {
    setPending(true);
    setAnswerError('');
    try {
      const response = await fetch(`/api/driver/offer/${offer.id}/answer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      setLastAnswer({ id: offer.id, state: data.state });
      setCompletedFare(null);
    } catch (failure) {
      setAnswerError(failure instanceof TypeError || failure instanceof SyntaxError
        ? '回答を確認できませんでした。'
        : failure.message);
    } finally {
      setPending(false);
    }
  }

  async function confirmTripAction(action) {
    setPending(true);
    setAnswerError('');
    try {
      const response = await fetch(`/api/driver/trips/${assignment.id}/${action}`, { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      if (data.state === 'completed' && data.fareYen != null) setCompletedFare(data.fareYen);
    } catch (failure) {
      setAnswerError(failure instanceof TypeError || failure instanceof SyntaxError
        ? '乗降の確定を確認できませんでした。'
        : failure.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="workspace-panel" aria-labelledby="driver-offer-heading">
      <h2 id="driver-offer-heading">配車オファー</h2>
      {!status && !error && <p role="status">確認中…</p>}
      {error && <p role="status">配車オファーを確認できませんでした。</p>}
      {answerError && <p role="alert">{answerError}</p>}
      {assignment && (
        <>
          <p role="status">{assignment.vehicleCode} · {tripStatus[assignment.state]}</p>
          {assignment.state === 'at_pickup' && (
            <button type="button" disabled={pending} onClick={() => confirmTripAction('board')}>乗車を確定</button>
          )}
          {assignment.state === 'at_destination' && (
            <button type="button" disabled={pending} onClick={() => confirmTripAction('finish')}>降車を確定</button>
          )}
        </>
      )}
      {completedFare !== null && (
        <p role="status">降車完了 · 確定運賃 {completedFare.toLocaleString('ja-JP')}円</p>
      )}
      {status && !status.assignment && !offer && !error && !answerError && completedFare === null && (
        <p role="status">{lastAnswer?.state === 'rejected' ? 'オファーを拒否しました。' : '現在のオファーはありません。'}</p>
      )}
      {offer && (
        <>
          <div className="offer-countdown" role="status">
            <span>新しいオファー</span>
            <strong>残り {Math.max(0, Math.ceil(offer.remainingMs / 1000))} 秒</strong>
          </div>
          <div className="trip-controls">
            <button type="button" disabled={pending} onClick={() => answerOffer('accepted')}>承諾</button>
            <button type="button" className="secondary-button" disabled={pending} onClick={() => answerOffer('rejected')}>拒否</button>
          </div>
        </>
      )}
    </section>
  );
}
