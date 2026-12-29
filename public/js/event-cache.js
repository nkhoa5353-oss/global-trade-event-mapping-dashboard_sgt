'use strict';

const eventCacheName = 'saigontrade-event-session';
const eventCacheKey = 'saigontrade-event-cache-tab';
const eventCacheTtl = 5 * 60_000;
const eventsPerChunk = 10000;

function tabCacheKey(create = true) {
  try {
    let key = sessionStorage.getItem(eventCacheKey);
    if (!key && create) {
      key = crypto.randomUUID();
      sessionStorage.setItem(eventCacheKey, key);
    }
    return key;
  } catch { return null; }
}

function idbResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function idbComplete(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error || new Error('Bộ nhớ tạm đã hủy.'));
    transaction.onerror = () => reject(transaction.error || new Error('Không ghi được bộ nhớ tạm.'));
  });
}

async function eventCacheDatabase() {
  const request = indexedDB.open(eventCacheName, 1);
  request.onupgradeneeded = () => {
    const db = request.result;
    db.createObjectStore('headers').createIndex('expiresAt', 'expiresAt');
    db.createObjectStore('chunks');
  };
  return idbResult(request);
}

function chunkRange(key) {
  return IDBKeyRange.bound([key, 0], [key, Number.MAX_SAFE_INTEGER]);
}

function clearCacheEntry(transaction, key) {
  transaction.objectStore('headers').delete(key);
  transaction.objectStore('chunks').delete(chunkRange(key));
}

async function pruneEventCache() {
  const db = await eventCacheDatabase();
  try {
    const transaction = db.transaction(['headers', 'chunks'], 'readwrite');
    const finished = idbComplete(transaction);
    const cursor = transaction.objectStore('headers').index('expiresAt')
      .openKeyCursor(IDBKeyRange.upperBound(Date.now()));
    cursor.onsuccess = () => {
      const item = cursor.result;
      if (item) {
        clearCacheEntry(transaction, item.primaryKey);
        item.continue();
      }
    };
    await finished;
  } finally { db.close(); }
}

async function readEventCache(session) {
  const key = tabCacheKey();
  if (!key || !session.cacheScope || !session.dataVersion) return null;
  const db = await eventCacheDatabase();
  try {
    const transaction = db.transaction(['headers', 'chunks'], 'readonly');
    return await new Promise((resolve, reject) => {
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
      const request = transaction.objectStore('headers').get(key);
      request.onsuccess = () => {
        const header = request.result;
        if (!header || header.scope !== session.cacheScope || header.version !== session.dataVersion ||
            header.expiresAt <= Date.now() || header.data.format !== 'compact-v1') {
          resolve(null);
          return;
        }
        const chunks = transaction.objectStore('chunks').getAll(chunkRange(key));
        chunks.onsuccess = () => {
          const events = new Array(header.total);
          let count = 0;
          for (const group of chunks.result) {
            for (const row of group) events[count++] = row;
          }
          if (count === header.total) {
            setTimeout(() => pruneEventCache().catch(() => {}), Math.max(0, header.expiresAt - Date.now()));
          }
          resolve(count === header.total ? { ...header.data, events } : null);
        };
      };
    });
  } finally { db.close(); }
}

async function saveEventCache(session, version, data) {
  const key = tabCacheKey(false);
  if (!key || !session.cacheScope || !version || data.format !== 'compact-v1') return;
  const db = await eventCacheDatabase();
  try {
    if (key !== tabCacheKey(false)) return;
    const transaction = db.transaction(['headers', 'chunks'], 'readwrite');
    const finished = idbComplete(transaction);
    clearCacheEntry(transaction, key);
    const chunks = transaction.objectStore('chunks');
    const { events, ...header } = data;
    let offset = 0;
    function writeNext() {
      if (offset >= events.length) {
        transaction.objectStore('headers').put({
          scope: session.cacheScope, version, expiresAt: Date.now() + eventCacheTtl,
          total: events.length, data: header
        }, key);
        return;
      }
      const index = Math.floor(offset / eventsPerChunk);
      const rows = events.slice(offset, offset + eventsPerChunk);
      offset += rows.length;
      chunks.put(rows, [key, index]).onsuccess = writeNext;
    }
    writeNext();
    await finished;
    setTimeout(() => pruneEventCache().catch(() => {}), eventCacheTtl);
  } finally { db.close(); }
}

async function clearEventCache() {
  const key = tabCacheKey(false);
  if (!key) return;
  // Remove the tab key before waiting for any in-flight save to finish.
  sessionStorage.removeItem(eventCacheKey);
  const db = await eventCacheDatabase();
  try {
    const transaction = db.transaction(['headers', 'chunks'], 'readwrite');
    const finished = idbComplete(transaction);
    clearCacheEntry(transaction, key);
    await finished;
  } finally { db.close(); }
}
