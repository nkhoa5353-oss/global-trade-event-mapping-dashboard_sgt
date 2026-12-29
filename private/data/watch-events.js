'use strict';

require('../config/config');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const importer = path.join(__dirname, '..', 'database', 'mongo-import.js');
const { sourcePath: source } = require('./source-path');
let timer, child;
let pending = false;

function queue(delay = 3000) {
  pending = true;
  clearTimeout(timer);
  timer = setTimeout(run, delay);
}

function run() {
  if (child || !pending) return;
  pending = false;
  child = spawn(process.execPath, [importer], { stdio: 'inherit' });
  child.on('error', error => console.error('Không chạy được công cụ nhập:', error.message));
  child.on('close', code => {
    child = null;
    if (code && code !== 75) console.error('Nhập tự động chưa thành công; sẽ thử lại khi tệp thay đổi.');
    if (code === 75) queue(10000);
    else if (pending) queue();
  });
}

const watcher = fs.watch(path.dirname(source), (action, name) => {
  if (!name || name === path.basename(source)) queue();
});
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    watcher.close();
    clearTimeout(timer);
    if (child) child.kill(signal);
  });
}
console.log(`Theo dõi ${path.relative(process.cwd(), source)}.`);
queue(100);
