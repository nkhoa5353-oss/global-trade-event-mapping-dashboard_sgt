'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { createGunzip } = require('node:zlib');
const { dbName, mongoClient } = require('../database/mongo');
const { cacheDirectory, ensureCache } = require('./cache');

let client;

async function activeDataset() {
  client ??= mongoClient(process.env.MONGO_URL);
  const db = client.db(dbName);
  const active = await db.collection('catalog').findOne({ _id: 'active' });
  if (!active) throw new Error('Chưa nhập dữ liệu vào MongoDB.');
  return { db, active };
}

async function activeCache() {
  const { db, active } = await activeDataset();
  return ensureCache(db, active.dataset, active.events);
}

function chooseEncoding(header, candidates) {
  const choices = new Map();
  for (const token of (header || '').split(',')) {
    const [name, ...params] = token.trim().toLowerCase().split(';');
    const quality = params.map(param => param.trim()).find(param => param.startsWith('q='));
    const value = quality ? Number(quality.slice(2)) : 1;
    if (name && Number.isFinite(value) && value >= 0 && value <= 1) choices.set(name.trim(), value);
  }
  const ranked = candidates.map(([encoding, file]) => ({
    encoding, file, quality: choices.get(encoding) ?? choices.get('*') ?? 0
  })).filter(item => item.quality > 0);
  ranked.sort((a, b) => b.quality - a.quality || a.file.bytes - b.file.bytes);
  if (ranked.length) return ranked[0];
  if ((choices.get('identity') ?? choices.get('*') ?? 1) > 0) {
    return { encoding: 'identity', file: candidates.find(([encoding]) => encoding === 'gzip')[1] };
  }
  return null;
}

function matchesETag(value, etag) {
  return (value || '').split(',').some(token => {
    const item = token.trim().replace(/^W\//, '');
    return item === '*' || item === etag;
  });
}

async function sendEvents(request, response, compact = false) {
  const info = await activeCache();
  const candidates = compact
    ? [['zstd', info.variants.compactZstd], ['br', info.variants.compactBr], ['gzip', info.variants.compactGzip]].filter(([, file]) => file)
    : [['gzip', info.variants.fullGzip]];
  const chosen = chooseEncoding(request.headers['accept-encoding'], candidates);
  if (!chosen) {
    response.writeHead(406, { 'Cache-Control': 'no-store', Vary: 'Accept-Encoding, Cookie' });
    response.end();
    return;
  }
  const { file, encoding } = chosen;
  const etag = `"${file.sha256}-${encoding}"`;
  const cacheHeaders = {
    ETag: etag, 'Cache-Control': 'private, no-cache, must-revalidate',
    Vary: 'Accept-Encoding, Cookie',
    'X-Content-Type-Options': 'nosniff', 'X-Data-Version': info.dataset
  };
  if (matchesETag(request.headers['if-none-match'], etag)) {
    response.writeHead(304, cacheHeaders);
    response.end();
    return;
  }
  const identity = encoding === 'identity';
  const length = identity ? info.decodedBytes[compact ? 'compact' : 'full'] : file.bytes;
  const handle = await fs.open(path.join(cacheDirectory(info.dataset), file.file), 'r');
  try {
    response.writeHead(200, {
      ...cacheHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': length,
      ...(identity ? {} : { 'Content-Encoding': encoding })
    });
    const stream = handle.createReadStream();
    if (identity) await pipeline(stream, createGunzip(), response);
    else await pipeline(stream, response);
  } finally { await handle.close(); }
}

async function eventsVersion() {
  return (await activeDataset()).active.dataset;
}

async function eventsMetadata() {
  return activeCache();
}

async function closeEventsStore() {
  if (client) await client.close();
}

module.exports = { sendEvents, eventsMetadata, eventsVersion, closeEventsStore };
