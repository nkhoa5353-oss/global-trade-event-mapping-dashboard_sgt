'use strict';

const path = require('node:path');

const defaultSource = path.join(__dirname, 'source', 'events.json');

module.exports = {
  defaultSource,
  sourcePath: path.resolve(process.env.EVENTS_SOURCE_PATH || defaultSource)
};
