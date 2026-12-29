'use strict';

const { MongoClient } = require('mongodb');

const dbName = process.env.MONGO_DB || 'saigontrade';

function mongoClient(uri) {
  if (!uri) throw new Error('Thiếu cấu hình kết nối MongoDB.');
  return new MongoClient(uri, { serverSelectionTimeoutMS: 6000 });
}

module.exports = { dbName, mongoClient };
