'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { createGunzip } = require('node:zlib');
const { defaultSource } = require('./source-path');

async function restoreSeed() {
  if (fs.existsSync(defaultSource)) {
    console.log('Đã có events.json. Giữ nguyên dữ liệu hiện tại.');
    return;
  }
  const archive = defaultSource + '.gz';
  if (!fs.existsSync(archive)) {
    throw new Error('Chép events.json.gz từ máy nguồn vào private/data/source/ trước.');
  }
  const temp = defaultSource + '.' + randomUUID() + '.tmp';
  try {
    await pipeline(
      fs.createReadStream(archive),
      createGunzip(),
      fs.createWriteStream(temp, { flags: 'wx', mode: 0o600 })
    );
    if (fs.existsSync(defaultSource)) {
      console.log('Đã có events.json. Giữ nguyên dữ liệu hiện tại.');
      return;
    }
    await fsp.rename(temp, defaultSource);
    console.log('Đã giải nén bộ mẫu 1.000.000 sự kiện.');
  } finally {
    await fsp.rm(temp, { force: true });
  }
}

restoreSeed().catch(error => {
  console.error('Không khôi phục được bộ mẫu:', error.message);
  process.exitCode = 1;
});
