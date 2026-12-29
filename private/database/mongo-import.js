'use strict';

require('../config/config');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { dbName, mongoClient } = require('./mongo');
const { readArray, readSmallArray } = require('../data/read-array');
const { withImportLock, syncActive, publishCandidate, discardPending } = require('../data/revisions');

const { sourcePath: file } = require('../data/source-path');
const batchSize = 2000;
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const validId = id => typeof id === 'string' && id.length > 0;

function collectIds(items, name) {
  const ids = new Set(items.map(item => item.id));
  if (!items.length || ids.size !== items.length || [...ids].some(id => !validId(id))) {
    throw new Error(`ID thiếu hoặc bị trùng trong ${name}.`);
  }
  return ids;
}

function validateEvent(event, placeIds, companyIds) {
  if (!validId(event.id) || !placeIds.has(event.placeId) || !event.type ||
      !isDate(event.start) || !isDate(event.end) || event.start > event.end || !Array.isArray(event.participants)) {
    throw new Error(`Sự kiện không hợp lệ: ${event.id}`);
  }
  const participants = new Set();
  for (const person of event.participants) {
    if (!companyIds.has(person.companyId) || participants.has(person.companyId) ||
        !isDate(person.from) || !isDate(person.to) || event.start > person.from || person.from > person.to || person.to > event.end) {
      throw new Error(`Người tham gia không hợp lệ: ${event.id}`);
    }
    participants.add(person.companyId);
  }
}

async function writeBatch(collection, dataset, items) {
  if (!items.length) return;
  await collection.bulkWrite(items.map(item => ({
    replaceOne: { filter: { dataset, id: item.id }, replacement: { ...item, dataset }, upsert: true }
  })), { ordered: false });
}

async function importEvents(collection, dataset, placeIds, companyIds) {
  let count = 0;
  let batch = [];
  for await (const event of readArray(file, 'events')) {
    validateEvent(event, placeIds, companyIds);
    batch.push(event);
    count++;
    if (batch.length === batchSize) {
      await writeBatch(collection, dataset, batch);
      batch = [];
      if (count % 100000 === 0) console.log(`Đã ghi ${count} sự kiện.`);
    }
  }
  await writeBatch(collection, dataset, batch);
  if (!count || await collection.countDocuments({ dataset }) !== count) {
    throw new Error('Số sự kiện trong MongoDB không khớp. Kiểm tra ID trùng trong tệp.');
  }
  return count;
}

async function run() {
  const original = await fs.promises.stat(file, { bigint: true });
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  const dataset = hash.digest('hex');
  const client = mongoClient(process.env.MONGO_IMPORT_URL || process.env.MONGO_URL);
  try {
    await client.connect();
    const db = client.db(dbName);
    await withImportLock(db, async () => {
      const catalog = db.collection('catalog');
      const active = await catalog.findOne({ _id: 'active' });
      await syncActive(db, active);
      if (active?.dataset === dataset) {
        await discardPending(db, active);
        console.log(`Bộ dữ liệu ${active.events} sự kiện đã được nhập.`);
        return;
      }
      const pending = await catalog.findOne({ _id: 'pending', dataset });
      if (pending) {
        await publishCandidate(db, active, { dataset, events: pending.events });
        return;
      }
      const [places, companies] = await Promise.all([
        readSmallArray(file, 'places'), readSmallArray(file, 'companies')
      ]);
      const placeIds = collectIds(places, 'places');
      const companyIds = collectIds(companies, 'companies');
      for (const place of places) {
        if (!Number.isFinite(place.lat) || Math.abs(place.lat) > 90 || !Number.isFinite(place.lon) || Math.abs(place.lon) > 180) {
          throw new Error(`Tọa độ không hợp lệ: ${place.id}`);
        }
      }
      for (const [name, items] of [['places', places], ['companies', companies]]) {
        const collection = db.collection(name);
        await collection.createIndex({ dataset: 1, id: 1 }, { unique: true });
        await writeBatch(collection, dataset, items);
      }
      const events = db.collection('events');
      await events.createIndex({ dataset: 1, id: 1 }, { unique: true });
      const count = await importEvents(events, dataset, placeIds, companyIds);
      await events.createIndex({ dataset: 1, placeId: 1, type: 1, start: -1 });
      const current = await fs.promises.stat(file, { bigint: true });
      if (original.ino !== current.ino || original.size !== current.size || original.mtimeNs !== current.mtimeNs) {
        throw new Error('Tệp sự kiện thay đổi trong khi nhập. Chạy lại sau khi hoàn tất chỉnh sửa.');
      }
      const published = await publishCandidate(db, active, { dataset, events: count, updatedAt: new Date() });
      if (published) console.log(`Đã kích hoạt ${count} sự kiện trong MongoDB ${dbName}.`);
    });
  } finally { await client.close(); }
}

run().catch(error => {
  console.error('Nhập MongoDB thất bại:', error.message);
  process.exitCode = error.code === 'IMPORT_BUSY' ? 75 : 1;
});
