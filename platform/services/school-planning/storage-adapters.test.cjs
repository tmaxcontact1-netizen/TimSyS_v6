'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { blob, unzip, createAdapters } = require('./storage-adapters.cjs');
function zip(text) {
  const name = Buffer.from('word/document.xml'), content = Buffer.from(text), compressed = zlib.deflateRawSync(content);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt32LE(zlib.crc32(content), 14); local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(content.length, 22); local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50); central.writeUInt16LE(8, 10); central.writeUInt32LE(zlib.crc32(content), 16); central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(content.length, 24); central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(central.length + name.length, 12); end.writeUInt32LE(local.length + name.length + compressed.length, 16);
  return Buffer.concat([local, name, compressed, central, name, end]);
}
test('native document reader verifies compressed content and rejects damaged directories and oversized entries', () => {
  const input = zip('<w:document>Preserved text</w:document>');
  const parts = unzip(blob(input)); assert.equal(parts[0].getName(), 'word/document.xml'); assert.equal(parts[0].getDataAsString(), '<w:document>Preserved text</w:document>');
  const damaged = Buffer.from(input); damaged[30 + 'word/document.xml'.length + 2] ^= 255;
  assert.throws(() => unzip(blob(damaged)));
  assert.throws(() => unzip(blob(Buffer.alloc(5))), /ZIP directory/);
  const huge = Buffer.from(input); const offset = huge.readUInt32LE(huge.length - 6); huge.writeUInt32LE(25 * 1024 * 1024, offset + 24);
  assert.throws(() => unzip(blob(huge)), /size limit/);
});
test('native date formatting respects school timezone and private file IDs persist', () => {
  const state = {}, actor = { email: 'admin@timsys.local', owner: 'admin@timsys.local' };
  const adapters = createAdapters(state, actor, () => '');
  assert.equal(adapters.globals.Utilities.formatDate(new Date('2026-12-17T22:15:00Z'), 'Asia/Bahrain', 'yyyy-MM-dd'), '2026-12-18');
  const file = adapters.drive.createFile('Retained file', 'original bytes', 'text/plain');
  const restored = createAdapters(JSON.parse(JSON.stringify(state)), actor, () => '');
  assert.equal(restored.file(file.getId()).getBlob().getDataAsString(), 'original bytes');
});
