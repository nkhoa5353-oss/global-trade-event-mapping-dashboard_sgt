'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const auth = require('../auth/auth');
const { sendEvents, eventsMetadata, eventsVersion, closeEventsStore } = require('../data/events-store');

const assets = {
  '/': ['html/index.html', 'text/html'],
  '/login': ['html/login.html', 'text/html'],
  '/css/base.css': ['css/base.css', 'text/css'],
  '/css/style.css': ['css/style.css', 'text/css'],
  '/css/login.css': ['css/login.css', 'text/css'],
  '/js/api.js': ['js/api.js', 'text/javascript'],
  '/js/event-cache.js': ['js/event-cache.js', 'text/javascript'],
  '/js/event-data.js': ['js/event-data.js', 'text/javascript'],
  '/js/app.js': ['js/app.js', 'text/javascript'],
  '/js/globe.js': ['js/globe.js', 'text/javascript'],
  '/js/login.js': ['js/login.js', 'text/javascript'],
  '/assets/earth.jpg': ['assets/earth.jpg', 'image/jpeg'],
  '/assets/world.json': ['assets/world.json', 'application/json']
};
const server = http.createServer(async (request, response) => {
  const send = (status, data, headers = {}) => {
    response.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff', ...headers
    });
    response.end(Buffer.isBuffer(data) ? data : JSON.stringify(data));
  };
  const route = request.url.split('?')[0];
  const id = auth.sessionId(request);
  if (request.method === 'POST' && request.headers.origin) {
    try {
      if (new URL(request.headers.origin).host !== request.headers.host) return send(403, {});
    } catch { return send(403, {}); }
  }
  try {
    if (request.method === 'POST' && route === '/api/login') return await auth.login(request, id, send);
    if (request.method === 'POST' && route === '/api/logout') return await auth.logout(id, send);
    if (request.method === 'GET' && ['/api/session', '/api/events', '/api/events/metadata'].includes(route)) {
      const user = await auth.verifySession(id);
      if (!user) return send(401, { error: 'Vui lòng đăng nhập Odoo.' }, auth.clearSessionHeaders());
      if (route === '/api/session') return send(200, { ...user, dataVersion: await eventsVersion() });
      if (route === '/api/events/metadata') return send(200, await eventsMetadata());
      const compact = new URLSearchParams(request.url.split('?')[1]).get('format') === 'compact';
      return await sendEvents(request, response, compact);
    }
    if (request.method === 'GET' && route === '/api/config') {
      return send(200, { databaseConfigured: auth.databaseConfigured });
    }
    if (request.method === 'GET' && route === '/' && !auth.hasSession(id)) {
      return send(302, {}, { Location: '/login' });
    }
    if (request.method === 'GET' && Object.hasOwn(assets, route)) {
      const [file, mime] = assets[route];
      return send(200, fs.readFileSync(path.join(__dirname, '..', '..', 'public', file)), {
        'Content-Type': mime === 'image/jpeg' ? mime : `${mime}; charset=utf-8`,
        'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
      });
    }
    return send(404, { error: 'Không tìm thấy.' });
  } catch (error) {
    if (response.headersSent || response.destroyed) {
      if (!response.destroyed) response.destroy();
      return;
    }
    const api = route.startsWith('/api/');
    return send(api ? 503 : 500, { error: api ? 'Không kết nối được dịch vụ Odoo hoặc MongoDB. Kiểm tra cấu hình trên máy chủ.' : 'Không tải được tài nguyên.' });
  }
}).listen(Number(process.env.PORT || 8080), '127.0.0.1', () => {
  console.log(`SaigonTrade: http://127.0.0.1:${process.env.PORT || 8080}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close(async () => {
      await closeEventsStore();
      process.exit(0);
    });
  });
}
