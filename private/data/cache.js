'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const { createGzip, createBrotliCompress, createZstdCompress, constants } = require('node:zlib');

const runtime = process.env.DATA_CACHE_DIR || path.join(__dirname, 'runtime');
const builds = new Map();
const projection = { _id: 0, dataset: 0 };
const cacheSchema = 'v1';
const zstdLevel = 19;

function cacheDirectory(dataset) {
  if (!/^[a-f0-9]{64}$/.test(dataset)) throw new Error('Phiên bản dữ liệu không hợp lệ.');
  return path.join(runtime, cacheSchema, dataset);
}

async function readMetadata(dataset) {
  try {
    const folder = cacheDirectory(dataset);
    const info = JSON.parse(await fsp.readFile(path.join(folder, 'metadata.json'), 'utf8'));
    for (const variant of Object.values(info.variants)) {
      if ((await fsp.stat(path.join(folder, variant.file))).size !== variant.bytes) return null;
    }
    return info;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function dictionary() {
  const index = new Map(), values = [];
  return {
    values,
    id(value) {
      if (!index.has(value)) { index.set(value, values.length); values.push(value); }
      return index.get(value);
    }
  };
}

async function writeCompressed(raw, destination, compressor) {
  const hash = createHash('sha256');
  let bytes = 0;
  const meter = new Transform({
    transform(chunk, encoding, callback) {
      bytes += chunk.length;
      hash.update(chunk);
      callback(null, chunk);
    }
  });
  await pipeline(fs.createReadStream(raw), compressor, meter, fs.createWriteStream(destination, { flags: 'wx' }));
  return { file: path.basename(destination), bytes, sha256: hash.digest('hex') };
}

function zstdCompressor() {
  if (!createZstdCompress) return null;
  return createZstdCompress({
    params: { [constants.ZSTD_c_compressionLevel]: zstdLevel, [constants.ZSTD_c_windowLog]: 23 }
  });
}

async function spool(db, dataset, folder) {
  const filter = { dataset };
  const [places, companies] = await Promise.all([
    db.collection('places').find(filter, { projection }).sort({ id: 1 }).toArray(),
    db.collection('companies').find(filter, { projection }).sort({ id: 1 }).toArray()
  ]);
  const placeIds = new Map(places.map(({ id }, index) => [id, index]));
  const companyIds = new Map(companies.map(({ id }, index) => [id, index]));
  const types = dictionary(), roles = dictionary(), locations = dictionary(), dates = dictionary();
  const byType = new Map(), byPlace = new Map();
  let count = 0, withSource = 0, firstDay = '', lastDay = '';
  const prefix = '{"places":' + JSON.stringify(places) + ',"companies":' + JSON.stringify(companies) + ',"events":[';
  const fullFile = path.join(folder, 'full.json');
  const packedFile = path.join(folder, 'compact.json');

  async function* rows() {
    yield [prefix, prefix];
    const cursor = db.collection('events').find(filter, { projection, batchSize: 2000 }).sort({ id: 1 });
    let full = '', packed = '';
    try {
      for await (const event of cursor) {
        const { id, placeId, type, name, start, end, participants, source } = event;
        if (!placeIds.has(placeId)) throw new Error('Thiếu địa điểm trong bộ dữ liệu.');
        const row = [id, placeIds.get(placeId), types.id(type), name, dates.id(start), dates.id(end),
          participants.map(person => {
            if (!companyIds.has(person.companyId)) throw new Error('Thiếu doanh nghiệp trong bộ dữ liệu.');
            return [companyIds.get(person.companyId), roles.id(person.role), locations.id(person.location),
              dates.id(person.from), dates.id(person.to)];
          })];
        if (source) { row.push(source); withSource++; }
        if (!firstDay || start < firstDay) firstDay = start;
        if (end > lastDay) lastDay = end;
        byType.set(type, (byType.get(type) || 0) + 1);
        byPlace.set(placeId, (byPlace.get(placeId) || 0) + 1);
        const separator = count++ ? ',' : '';
        full += separator + JSON.stringify(event);
        packed += separator + JSON.stringify(row);
        if (full.length >= 256 * 1024) { yield [full, packed]; full = ''; packed = ''; }
      }
    } finally { await cursor.close(); }
    const dictionaries = { format: 'compact-v1', types: types.values, roles: roles.values,
      locations: locations.values, dates: dates.values };
    yield [full + ']}', packed + '],' + JSON.stringify(dictionaries).slice(1)];
  }

  const full = await fsp.open(fullFile, 'wx');
  let packed;
  try {
    packed = await fsp.open(packedFile, 'wx');
    for await (const [fullChunk, packedChunk] of rows()) {
      await Promise.all([full.writeFile(fullChunk), packed.writeFile(packedChunk)]);
    }
  } finally { await Promise.all([full.close(), packed?.close()]); }
  return {
    fullFile, packedFile,
    summary: {
      collections: ['places', 'companies', 'events'],
      counts: { events: count, places: places.length, companies: companies.length, eventsWithSource: withSource },
      firstDay, lastDay, byType: Object.fromEntries(byType), byPlace: Object.fromEntries(byPlace)
    }
  };
}

async function buildCache(db, dataset, expectedCount) {
  const directory = cacheDirectory(dataset);
  const existing = await readMetadata(dataset);
  if (existing) return existing;
  await fsp.mkdir(path.dirname(directory), { recursive: true });
  const temp = await fsp.mkdtemp(path.join(path.dirname(directory), '.building-'));
  try {
    const { fullFile, packedFile, summary } = await spool(db, dataset, temp);
    if (expectedCount !== undefined && summary.counts.events !== expectedCount) {
      throw new Error('Số sự kiện của file cache không khớp MongoDB.');
    }
    const [fullSize, packedSize] = await Promise.all([fsp.stat(fullFile), fsp.stat(packedFile)]);
    const tasks = [
      writeCompressed(fullFile, path.join(temp, 'full.json.gz'), createGzip({ level: 9 })),
      writeCompressed(packedFile, path.join(temp, 'compact.json.gz'), createGzip({ level: 9 })),
      writeCompressed(packedFile, path.join(temp, 'compact.json.br'), createBrotliCompress({
        params: { [constants.BROTLI_PARAM_QUALITY]: 8, [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
          [constants.BROTLI_PARAM_SIZE_HINT]: packedSize.size }
      }))
    ];
    const codec = zstdCompressor();
    const zstdFile = path.join(temp, 'compact.json.zst');
    const zstd = codec ? writeCompressed(packedFile, zstdFile, codec).catch(async error => {
      console.error('Không tạo được bản nén Zstandard:', error.message);
      await fsp.rm(zstdFile, { force: true });
      return null;
    }) : Promise.resolve(null);
    const results = await Promise.allSettled([...tasks, zstd]);
    for (const result of results) if (result.status === 'rejected') throw result.reason;
    const [fullGzip, compactGzip, compactBr, compactZstd] = results.map(result => result.value);
    const variants = { fullGzip, compactGzip, compactBr };
    if (compactZstd) {
      if (compactZstd.bytes < Math.min(compactBr.bytes, compactGzip.bytes)) {
        variants.compactZstd = { ...compactZstd, level: zstdLevel };
      } else await fsp.unlink(zstdFile);
    }
    await Promise.all([fsp.unlink(fullFile), fsp.unlink(packedFile)]);
    const info = {
      dataset, schema: cacheSchema, createdAt: new Date().toISOString(), ...summary,
      decodedBytes: { full: fullSize.size, compact: packedSize.size },
      variants
    };
    await fsp.writeFile(path.join(temp, 'metadata.json'), JSON.stringify(info, null, 2) + '\n');
    try { await fsp.rename(temp, directory); }
    catch (error) {
      if (!['EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error;
      const concurrent = await readMetadata(dataset);
      if (!concurrent) throw error;
      return concurrent;
    }
    return info;
  } finally { await fsp.rm(temp, { recursive: true, force: true }); }
}

function ensureCache(db, dataset, expectedCount) {
  if (!builds.has(dataset)) {
    builds.set(dataset, buildCache(db, dataset, expectedCount).finally(() => builds.delete(dataset)));
  }
  return builds.get(dataset);
}

module.exports = { runtime, cacheDirectory, readMetadata, ensureCache, projection };
