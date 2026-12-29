'use strict';

const http = require('node:http');
const https = require('node:https');
const { randomBytes } = require('node:crypto');
const jwt = require('jsonwebtoken');

const upstream = new URL(process.env.ODOO_URL || 'http://127.0.0.1:8070');
const db = process.env.ODOO_DB;
const sessions = new Map();
const ttlSeconds = 8 * 3600;
const tokenSecret = process.env.JWT_SECRET;
if (!tokenSecret || Buffer.byteLength(tokenSecret) < 32) {
  throw new Error('Cần JWT_SECRET ngẫu nhiên ít nhất 32 byte. Chạy npm run setup:local.');
}
const tokenClaims = { issuer: 'saigontrade', audience: 'saigontrade-dashboard' };
const secure = process.env.COOKIE_SECURE === '1' ? '; Secure' : '';
const cookie = (value, age) => `st_token=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`;
function rpc(route, params, session) {
  const body = JSON.stringify({ jsonrpc: '2.0', method: 'call', params, id: 1 });
  return new Promise((resolve, reject) => {
    const request = (upstream.protocol === 'https:' ? https : http).request(
      new URL(route, upstream), {
        method: 'POST', headers: { 'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body), ...(session ? { Cookie: session } : {}) }
      }, response => {
        let data = '';
        response.setEncoding('utf8');
        response.on('data', chunk => {
          data += chunk;
          if (data.length > 2_000_000) response.destroy(new Error('Odoo response too large'));
        });
        response.on('error', reject);
        response.on('end', () => {
          try {
            const payload = JSON.parse(data);
            const sessionCookie = response.headers['set-cookie']?.find(item => item.startsWith('session_id='));
            resolve({ ...payload, session: sessionCookie?.split(';')[0] });
          } catch (error) { reject(error); }
        });
      }
    );
    request.setTimeout(6000, () => request.destroy(new Error('Odoo timeout')));
    request.on('error', reject);
    request.end(body);
  });
}
async function readBody(request) {
  let value = '';
  for await (const chunk of request) {
    value += chunk;
    if (value.length > 8192) throw new Error('Invalid body');
  }
  return JSON.parse(value);
}
setInterval(() => {
  for (const [id, session] of sessions) if (session.expires <= Date.now()) sessions.delete(id);
}, 60_000).unref();

function sessionId(request) {
  const token = /(?:^|;\s*)st_token=([^;]{1,1024})(?:;|$)/.exec(request.headers.cookie || '')?.[1];
  if (!token) return null;
  try {
    const claims = jwt.verify(token, tokenSecret, { ...tokenClaims, algorithms: ['HS256'] });
    if (typeof claims.jti !== 'string' || typeof claims.exp !== 'number') return null;
    const session = getSession(claims.jti);
    return session && String(session.uid) === claims.sub ? claims.jti : null;
  } catch {
    return null;
  }
}

function getSession(id) {
  const session = sessions.get(id);
  if (session && session.expires > Date.now()) return session;
  sessions.delete(id);
  return null;
}

async function login(request, id, send) {
  let input;
  try { input = await readBody(request); } catch { return send(400, { error: 'Dữ liệu đăng nhập không hợp lệ.' }); }
  const { login, password, database } = input || {};
  const selectedDb = db || database;
  if ([login, password, selectedDb].some(value => typeof value !== 'string' || !value.trim())) {
    return send(400, { error: 'Nhập database, tài khoản và mật khẩu Odoo.' });
  }
  const auth = await rpc('/web/session/authenticate', { db: selectedDb.trim(), login: login.trim(), password });
  if (!auth.result?.uid || !auth.session || (auth.result.user_id && auth.result.uid !== auth.result.user_id)) {
    return send(401, { error: 'Odoo chưa xác thực tài khoản. Kiểm tra database, mật khẩu và yêu cầu xác thực bổ sung.' });
  }
  const verified = await rpc('/web/session/get_session_info', {}, auth.session);
  if (verified.result?.uid !== auth.result.uid) return send(401, { error: 'Odoo chưa thiết lập phiên đăng nhập.' });
  sessions.delete(id);
  const jti = randomBytes(24).toString('hex');
  const uid = auth.result.uid;
  const token = jwt.sign({}, tokenSecret, {
    ...tokenClaims, algorithm: 'HS256', subject: String(uid), jwtid: jti, expiresIn: ttlSeconds
  });
  sessions.set(jti, {
    upstream: verified.session || auth.session, uid, expires: Date.now() + ttlSeconds * 1000,
    cacheScope: randomBytes(16).toString('hex')
  });
  return send(200, { name: verified.result.name || login }, { 'Set-Cookie': cookie(token, ttlSeconds) });
}

async function logout(id, send) {
  const session = getSession(id);
  sessions.delete(id);
  if (session) await rpc('/web/session/destroy', {}, session.upstream).catch(() => {});
  return send(200, {}, clearSessionHeaders());
}

async function verifySession(id) {
  const session = getSession(id);
  if (!session) return null;
  const result = await rpc('/web/session/get_session_info', {}, session.upstream);
  if (getSession(id) !== session) return null;
  if (result.result?.uid !== session.uid) {
    sessions.delete(id);
    return null;
  }
  if (result.session) session.upstream = result.session;
  return { name: result.result.name || result.result.username || 'Odoo', cacheScope: session.cacheScope };
}

function clearSessionHeaders() {
  return { 'Set-Cookie': cookie('', 0) };
}

module.exports = {
  databaseConfigured: Boolean(db),
  sessionId,
  hasSession: id => Boolean(getSession(id)),
  login,
  logout,
  verifySession,
  clearSessionHeaders
};
