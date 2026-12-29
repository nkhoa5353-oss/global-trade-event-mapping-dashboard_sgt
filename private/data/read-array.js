'use strict';

const fs = require('node:fs');
const { compose } = require('node:stream');
const { parser } = require('stream-json');
const { pick } = require('stream-json/filters/Pick');
const { streamArray } = require('stream-json/streamers/StreamArray');

async function* readArray(file, name) {
  const stream = compose(createInput(file), parser(), pick({ filter: name, once: true }), streamArray());
  for await (const { value } of stream) yield value;
}

function createInput(file) {
  return typeof file === 'string' ? fs.createReadStream(file) : file;
}

async function readSmallArray(file, name) {
  const items = [];
  for await (const item of readArray(file, name)) items.push(item);
  return items;
}

module.exports = { readArray, readSmallArray };
