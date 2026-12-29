'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { pipeline } = require('node:stream/promises');
const { GridFSBucket } = require('mongodb');
const { runtime, cacheDirectory, ensureCache, projection } = require('./cache');

const threshold = 10;
const names = ['events', 'places', 'companies'];

async function withImportLock(db, run) {
  const locks = db.collection('catalog');
  const now = new Date();
  const owner = randomUUID();
  const leaseMs = 300000;
  try {
    await locks.updateOne({ _id: 'import-lock', expires: { $lte: now } }, {
      $set: { owner, expires: new Date(Date.now() + leaseMs) }
    }, { upsert: true });
  } catch (error) {
    if (error.code === 11000) {
      const busy = new Error('Đang có tiến trình nhập dữ liệu.');
      busy.code = 'IMPORT_BUSY';
      throw busy;
    }
    throw error;
  }
  const renew = setInterval(() => {
    locks.updateOne({ _id: 'import-lock', owner }, { $set: { expires: new Date(Date.now() + leaseMs) } })
      .catch(error => console.error('Không gia hạn được khóa nhập:', error.message));
  }, 45000);
  try { return await run(); }
  finally {
    clearInterval(renew);
    await locks.deleteOne({ _id: 'import-lock', owner });
  }
}

async function recordChange(entry) {
  await fsp.mkdir(runtime, { recursive: true });
  const log = path.join(runtime, 'changes.jsonl');
  let previous = '';
  try { previous = await fsp.readFile(log, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (previous.split('\n').filter(Boolean).some(line => JSON.parse(line).id === entry.id)) return;
  const temp = log + '.' + randomUUID() + '.tmp';
  try {
    await fsp.writeFile(temp, previous + JSON.stringify(entry) + '\n', { flag: 'wx' });
    await fsp.rename(temp, log);
  } finally { await fsp.rm(temp, { force: true }); }
}

async function writeActiveMetadata(info) {
  const file = path.join(runtime, 'metadata.json');
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    await fsp.writeFile(temp, JSON.stringify({ ...info, changeThreshold: threshold }, null, 2) + '\n', { flag: 'wx' });
    await fsp.rename(temp, file);
  } finally { await fsp.rm(temp, { force: true }); }
}

async function compareCollection(collection, oldDataset, newDataset) {
  const query = dataset => collection.find({ dataset }, { projection, batchSize: 2000 }).sort({ id: 1 });
  const old = query(oldDataset), next = query(newDataset);
  const summary = { added: 0, updated: 0, removed: 0 };
  try {
    let [a, b] = await Promise.all([old.next(), next.next()]);
    while (a || b) {
      if (!a || (b && a.id !== b.id && Buffer.compare(Buffer.from(b.id), Buffer.from(a.id)) < 0)) {
        summary.added++; b = await next.next();
      } else if (!b || a.id !== b.id) {
        summary.removed++; a = await old.next();
      } else {
        if (!isDeepStrictEqual(a, b)) summary.updated++;
        [a, b] = await Promise.all([old.next(), next.next()]);
      }
    }
    return summary;
  } finally { await Promise.all([old.close(), next.close()]); }
}

async function archiveVersion(db, active) {
  const info = await ensureCache(db, active.dataset, active.events);
  const { file, bytes, sha256 } = info.variants.fullGzip;
  const bucketName = 'event_archives';
  const files = db.collection(bucketName + '.files');
  const selector = { 'metadata.dataset': active.dataset, 'metadata.sha256': sha256, 'metadata.verified': true };
  const existing = await files.findOne(selector);
  if (existing?.length === bytes) return { id: existing._id, sha256, bytes };
  const bucket = new GridFSBucket(db, { bucketName });
  const upload = bucket.openUploadStream(`${active.dataset}.json.gz`, {
    metadata: { dataset: active.dataset, events: active.events, sha256, verified: false, encoding: 'gzip' }
  });
  try {
    await pipeline(fs.createReadStream(path.join(cacheDirectory(active.dataset), file)), upload);
    const digest = createHash('sha256');
    let received = 0;
    for await (const chunk of bucket.openDownloadStream(upload.id)) {
      digest.update(chunk);
      received += chunk.length;
    }
    if (received !== bytes || digest.digest('hex') !== sha256) throw new Error('Kiểm tra bản lưu nén thất bại.');
    await files.updateOne({ _id: upload.id }, { $set: { 'metadata.verified': true } });
    return { id: upload.id, sha256, bytes };
  } catch (error) {
    await upload.abort().catch(() => {});
    await bucket.delete(upload.id).catch(() => {});
    throw error;
  }
}

async function deleteVersion(db, dataset) {
  if (!dataset) return;
  const active = await db.collection('catalog').findOne({ _id: 'active' });
  if (active?.dataset === dataset) throw new Error('Không thể dọn phiên bản đang phục vụ.');
  for (const name of names) await db.collection(name).deleteMany({ dataset });
}

async function syncActive(db, active) {
  if (!active) return;
  const info = await ensureCache(db, active.dataset, active.events);
  await writeActiveMetadata(info);
  const entry = active.change || {
    id: 'bootstrap-' + active.dataset, action: 'initialized', to: active.dataset,
    at: info.createdAt, events: active.events
  };
  await recordChange(entry);
  if (entry.archive && !active.cleaned) {
    const archive = await db.collection('event_archives.files').findOne({
      _id: entry.archive.id, 'metadata.verified': true, 'metadata.sha256': entry.archive.sha256
    });
    if (!archive || archive.length !== entry.archive.bytes) throw new Error('Chưa xác minh được bản lưu cũ.');
    await deleteVersion(db, entry.from);
    await db.collection('catalog').updateOne({ _id: 'active', dataset: active.dataset }, { $set: { cleaned: true } });
  }
}

async function publishCandidate(db, active, candidate) {
  const catalog = db.collection('catalog');
  const pending = await catalog.findOne({ _id: 'pending' });
  const changed = active ? Object.fromEntries(await Promise.all(names.map(async name =>
    [name, await compareCollection(db.collection(name), active.dataset, candidate.dataset)]))) : null;
  const eventChanges = changed ? Object.values(changed.events).reduce((sum, count) => sum + count, 0) : candidate.events;
  const entry = {
    id: `${active?.dataset || 'initial'}:${candidate.dataset}`, from: active?.dataset || null,
    to: candidate.dataset, at: new Date().toISOString(), events: candidate.events,
    eventChanges, changes: changed
  };
  if (active && eventChanges < threshold) {
    await catalog.replaceOne({ _id: 'pending' }, { ...candidate, stagedAt: new Date() }, { upsert: true });
    await recordChange({ ...entry, id: 'staged:' + entry.id, action: 'staged' });
    if (pending?.dataset !== candidate.dataset) await deleteVersion(db, pending?.dataset);
    console.log(`Đã ghi nhận ${eventChanges}/${threshold} thay đổi sự kiện; bản đang phục vụ được giữ nguyên.`);
    return false;
  }
  await ensureCache(db, candidate.dataset, candidate.events);
  const archive = active ? await archiveVersion(db, active) : null;
  const change = { ...entry, action: 'published', archive };
  // Dùng ID riêng cho mỗi lần kích hoạt, kể cả khi quay lại một bộ cũ.
  change.id = randomUUID();
  await catalog.replaceOne({ _id: 'active' }, { ...candidate, change, cleaned: !archive }, { upsert: true });
  await syncActive(db, { ...candidate, change, cleaned: !archive });
  if (pending) {
    if (![candidate.dataset, active?.dataset].includes(pending.dataset)) await deleteVersion(db, pending.dataset);
    await catalog.deleteOne({ _id: 'pending' });
  }
  return true;
}

async function discardPending(db, active) {
  const catalog = db.collection('catalog');
  const pending = await catalog.findOne({ _id: 'pending' });
  if (!pending) return;
  if (pending.dataset !== active.dataset) {
    await recordChange({
      id: 'reverted:' + pending.dataset + ':' + pending.stagedAt.toISOString(),
      action: 'reverted', at: new Date().toISOString(), from: pending.dataset, to: active.dataset,
      events: active.events
    });
    await deleteVersion(db, pending.dataset);
  }
  await catalog.deleteOne({ _id: 'pending' });
}

module.exports = { withImportLock, syncActive, publishCandidate, discardPending };
