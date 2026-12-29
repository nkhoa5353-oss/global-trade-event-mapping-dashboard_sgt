'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

const file = path.join(__dirname, '.env.local');
const secret = () => randomBytes(32).toString('hex');
const database = 'saigontrade';
const port = 27018;
const reader = secret();
const importer = secret();
const settings = {
  ODOO_DB: 'sgt_odoo_01',
  MONGO_DB: database,
  MONGO_PORT: port,
  MONGO_ROOT_PASSWORD: secret(),
  MONGO_READ_PASSWORD: reader,
  MONGO_IMPORT_PASSWORD: importer,
  MONGO_URL: `mongodb://saigontrade_reader:${reader}@127.0.0.1:${port}/${database}`,
  MONGO_IMPORT_URL: `mongodb://saigontrade_importer:${importer}@127.0.0.1:${port}/${database}`,
  JWT_SECRET: secret()
};
try {
  fs.writeFileSync(file, Object.entries(settings).map(([key, value]) => `${key}=${value}`).join('\n') + '\n',
    { flag: 'wx', mode: 0o600 });
  console.log('Đã tạo private/config/.env.local.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('Đã có private/config/.env.local.');
}
