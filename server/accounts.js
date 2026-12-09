import { randomUUID } from 'node:crypto';
import express from 'express';
import { lockDispatchWrites } from './dispatch.js';

const cookieName = 'ozago_session';
const cookieOptions = { httpOnly: true, sameSite: 'strict', path: '/api' };
const sessionLifetime = 8 * 60 * 60 * 1000;

export function createAccounts(pool) {
  const router = express.Router();
  const sessions = new Map();

  function sessionId(request) {
    const cookie = request.headers.cookie?.split(';').find((part) => (
      part.trimStart().startsWith(cookieName + '=')
    ));
    return cookie?.trim().slice(cookieName.length + 1);
  }

  async function requireAccount(request, response, next) {
    const token = sessionId(request);
    const session = sessions.get(token);
    if (!session || session.expires <= Date.now()) {
      sessions.delete(token);
      return response.status(401).json({ message: 'ホームで利用者を選択してください。' });
    }

    const { rows: [user] } = await pool.query(
      'SELECT id, code, name, role FROM ozago.users WHERE enabled AND id = $1',
      [session.userId],
    );
    if (!user) {
      sessions.delete(token);
      return response.status(401).json({ message: 'この利用者は利用できません。' });
    }
    response.locals.user = user;
    next();
  }

  router.use(express.json({ limit: '2kb' }));
  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/accounts', async (_request, response) => {
    const { rows: accounts } = await pool.query(
      'SELECT code, name, role FROM ozago.users WHERE enabled ORDER BY id',
    );
    response.json({ accounts });
  });

  router.post('/session', async (request, response) => {
    const code = request.body?.code;
    if (typeof code !== 'string') {
      return response.status(400).json({ message: '利用者を選択してください。' });
    }
    const { rows: [user] } = await pool.query(
      'SELECT id, code, name, role FROM ozago.users WHERE enabled AND code = $1',
      [code],
    );
    if (!user) return response.status(404).json({ message: '利用者が見つかりません。' });

    const now = Date.now();
    for (const [token, session] of sessions) {
      if (session.expires <= now) sessions.delete(token);
    }
    sessions.delete(sessionId(request));
    const token = randomUUID();
    sessions.set(token, { userId: user.id, expires: now + sessionLifetime });
    response.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionLifetime });
    response.json({ user });
  });

  router.get('/session', requireAccount, (_request, response) => {
    response.json({ user: response.locals.user });
  });

  router.delete('/session', (request, response) => {
    sessions.delete(sessionId(request));
    response.clearCookie(cookieName, cookieOptions);
    response.sendStatus(204);
  });

  function requireDriver(_request, response, next) {
    if (response.locals.user.role !== 'driver') {
      return response.status(403).json({ message: 'ドライバーのみ操作できます。' });
    }
    next();
  }

  router.get('/driver/vehicle', requireAccount, requireDriver, async (_request, response) => {
    const { rows: [vehicle] } = await pool.query(`
      SELECT v.code, p.state
      FROM ozago.driver_assignments AS a
      JOIN ozago.vehicles AS v ON v.id = a.vehicle_id AND v.enabled
      JOIN ozago.vehicle_positions AS p ON p.vehicle_id = v.id
      WHERE a.driver_id = $1 AND a.ended_at IS NULL
    `, [response.locals.user.id]);
    response.json({ vehicle: vehicle ?? null });
  });

  router.patch('/driver/vehicle', requireAccount, requireDriver, async (request, response) => {
    const state = request.body?.state;
    if (state !== 'offline' && state !== 'available') {
      return response.status(400).json({ message: '回送または空車を指定してください。' });
    }

    const client = await pool.connect();
    let vehicle;
    try {
      await client.query('BEGIN');
      const { rows: [dispatch] } = await client.query(
        "SELECT to_regclass('ozago.dispatch_offers') IS NOT NULL AS ready",
      );
      if (dispatch.ready) await lockDispatchWrites(client);
      const { rows: [updated] } = await client.query(`
        UPDATE ozago.vehicle_positions AS p
        SET state = $1
        FROM ozago.driver_assignments AS a, ozago.vehicles AS v, ozago.users AS u
        WHERE a.driver_id = $2 AND a.ended_at IS NULL
          AND u.id = a.driver_id AND u.enabled AND u.role = 'driver'
          AND p.vehicle_id = a.vehicle_id AND v.id = p.vehicle_id AND v.enabled
          AND p.state IN ('offline', 'available')
          ${dispatch.ready ? `AND NOT EXISTS (
            SELECT 1 FROM ozago.dispatch_offers AS o
            WHERE o.vehicle_id = v.id AND o.state = 'pending' AND o.expires_at > clock_timestamp()
          )` : ''}
        RETURNING v.code, p.state
      `, [state, response.locals.user.id]);
      vehicle = updated;
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    if (!vehicle) {
      return response.status(409).json({ message: '現在の担当車両は状態を切り替えられません。' });
    }
    response.json({ vehicle });
  });

  return { router, requireAccount };
}
