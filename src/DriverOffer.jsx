import React from 'react';
import { useDispatchStatus } from './useDispatchStatus.js';

export default function DriverOffer() {
  const { status, error } = useDispatchStatus('/api/driver/offer');
  const offer = status?.offer;

  return (
    <section aria-labelledby="driver-offer-heading">
      <h2 id="driver-offer-heading">配車オファー</h2>
      {!status && !error && <p role="status">確認中…</p>}
      {error && <p role="status">配車オファーを確認できませんでした。</p>}
      {status && !offer && !error && <p role="status">現在のオファーはありません。</p>}
      {offer && (
        <>
          <p role="status">新しいオファー · 残り {Math.max(0, Math.ceil(offer.remainingMs / 1000))} 秒</p>
          <div className="trip-controls">
            <button type="button" disabled>承諾</button>
            <button type="button" disabled>拒否</button>
          </div>
          <p>回答操作は準備中です。</p>
        </>
      )}
    </section>
  );
}
