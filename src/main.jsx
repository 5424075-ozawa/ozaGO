import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import RoadMap from './RoadMap.jsx';
import './style.css';

function App() {
  const [check, setCheck] = useState(0);
  const [result, setResult] = useState({ message: '確認中…' });

  useEffect(() => {
    const controller = new AbortController();

    async function checkDatabase() {
      setResult({ message: '確認中…' });
      try {
        const response = await fetch('/api/health', {
          signal: controller.signal,
        });
        if (response.status === 503) {
          setResult(await response.json());
          return;
        }
        if (!response.ok) {
          throw new Error('API unavailable');
        }
        const { database } = await response.json();
        setResult({ database, message: '接続済み' });
      } catch {
        if (!controller.signal.aborted) {
          setResult({ message: 'APIに接続できませんでした。' });
        }
      }
    }

    checkDatabase();
    return () => controller.abort();
  }, [check]);

  return (
    <main>
      <h1>ozaGO</h1>
      <RoadMap />
      <section aria-labelledby="connection-heading">
        <h2 id="connection-heading">データベース接続</h2>
        <p role="status">{result.message}</p>
        {result.database && (
          <dl>
            <dt>データベース</dt><dd>{result.database.name}</dd>
            <dt>PostgreSQL</dt><dd>{result.database.postgres}</dd>
            <dt>PostGIS</dt><dd>{result.database.postgis}</dd>
          </dl>
        )}
        <button onClick={() => setCheck((current) => current + 1)}>接続を再確認</button>
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
