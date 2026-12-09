import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import DatabaseHealth from './DatabaseHealth.jsx';
import DriverOffer from './DriverOffer.jsx';
import PassengerTrip from './PassengerTrip.jsx';
import { useDispatchStatus } from './useDispatchStatus.js';
import { taxiSigns } from './taxi-sign.js';
import RoadMap from './RoadMap.jsx';
import './style.css';

const roles = {
  passenger: '利用者（乗客）',
  driver: 'ドライバー',
  management: '運行管理者',
  developer: '開発者',
};

async function request(path, options) {
  const response = await fetch(path, options);
  if (response.status === 204) return null;
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.message), { status: response.status });
  return data;
}

function Home({ onLogin }) {
  const [accounts, setAccounts] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    request('/api/accounts', { signal: controller.signal })
      .then(({ accounts }) => setAccounts(accounts))
      .catch(() => {
        if (!controller.signal.aborted) setError('利用者を読み込めませんでした。');
      });
    return () => controller.abort();
  }, []);

  async function login(code) {
    setPending(true);
    setError('');
    try {
      const { user } = await request('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      onLogin(user);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="app-home">
      <header className="home-header">
        <span className="app-name">ozaGO</span>
        <h1>利用者を選択</h1>
      </header>
      {error && <p role="alert">{error}</p>}
      {!error && !accounts && <p role="status">読み込み中…</p>}
      {accounts?.length === 0 && <p>利用できるアカウントがありません。</p>}
      <div className="role-grid">
        {Object.entries(roles).map(([role, title]) => {
          const options = accounts?.filter((account) => account.role === role);
          if (!options?.length) return null;
          return (
            <section key={role} className="role-card">
              <h2>{title}</h2>
              {options.map(({ code, name }) => (
                <button key={code} type="button" disabled={pending} onClick={() => login(code)}>
                  <span>{name}</span><span className="account-code">{code}</span>
                </button>
              ))}
            </section>
          );
        })}
      </div>
    </main>
  );
}

function DriverVehicle() {
  const { status, error: pollError, setStatus } = useDispatchStatus('/api/driver/vehicle');
  const vehicle = status?.vehicle;
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function changeState() {
    setPending(true);
    setError('');
    try {
      const state = vehicle.state === 'available' ? 'offline' : 'available';
      const result = await request('/api/driver/vehicle', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state }),
      });
      setStatus(result);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="workspace-panel" aria-labelledby="assigned-vehicle">
      <h2 id="assigned-vehicle">担当車両</h2>
      {error && <p role="alert">{error}</p>}
      {pollError && <p role="alert">担当車両を取得できませんでした。</p>}
      {!error && !pollError && vehicle === undefined && <p role="status">読み込み中…</p>}
      {vehicle === null && <p>担当車両がありません。</p>}
      {vehicle && (
        <>
          <div className="vehicle-identity" role="status">
            <strong>{vehicle.code}</strong>
            <span className={vehicle.state === 'occupied' ? 'vehicle-in-service' : 'taxi-sign'}
              data-state={vehicle.state}>{taxiSigns[vehicle.state]}</span>
          </div>
          {['offline', 'available'].includes(vehicle.state) && (
            <button type="button" disabled={pending} onClick={changeState}>
              {vehicle.state === 'available' ? '回送に切り替える' : '空車に切り替える'}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function DriverWorkspace() {
  const dispatch = useDispatchStatus('/api/driver/offer');
  return (
    <div className="workspace-layout">
      <aside className="workspace-sidebar" aria-label="ドライバーの操作">
        <DriverVehicle />
        <DriverOffer dispatch={dispatch} />
      </aside>
      <RoadMap trip={dispatch.status?.assignment} />
    </div>
  );
}

function App() {
  const [user, setUser] = useState(undefined);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    request('/api/session', { signal: controller.signal })
      .then(({ user }) => setUser(user))
      .catch(() => {
        if (!controller.signal.aborted) setUser(null);
      });
    return () => controller.abort();
  }, []);

  async function logout() {
    try {
      await request('/api/session', { method: 'DELETE' });
      setError('');
      setUser(null);
    } catch {
      setError('ログアウトできませんでした。');
    }
  }

  if (user === undefined) return <main><h1>ozaGO</h1><p role="status">読み込み中…</p></main>;
  if (!user) return <Home onLogin={setUser} />;

  return (
    <main>
      <header className="workspace-header">
        <div>
          <p className="app-name">ozaGO</p>
          <h1>{roles[user.role]}</h1>
        </div>
        <div className="workspace-account">
          <span>{user.name} <code>{user.code}</code></span>
          <button type="button" className="secondary-button" onClick={logout}>ログアウト</button>
        </div>
      </header>
      {error && <p role="alert">{error}</p>}
      {user.role === 'driver' && <DriverWorkspace />}
      {user.role === 'passenger' && <PassengerTrip />}
      {user.role === 'management' && <RoadMap showFleetSummary />}
      {user.role === 'developer' && (
        <div className="workspace-layout">
          <aside className="workspace-sidebar" aria-label="接続情報"><DatabaseHealth /></aside>
          <RoadMap />
        </div>
      )}
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
