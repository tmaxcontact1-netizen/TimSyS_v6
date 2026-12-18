'use strict';

const crypto = require('node:crypto');
const zlib = require('node:zlib');

function bytes(value) {
  if (Buffer.isBuffer(value)) return value;
  if (Array.isArray(value)) return Buffer.from(value);
  return Buffer.from(String(value ?? ''), 'utf8');
}

function blob(value, type = 'application/octet-stream', name = '') {
  const content = bytes(value);
  return {
    getBytes: () => Array.from(content),
    getDataAsString: () => content.toString('utf8'),
    getContentType: () => type,
    getName: () => name,
    setName(next) { name = next; return this; },
  };
}

// Read stored/deflated DOCX entries without extracting paths to the filesystem.
function unzip(input) {
  const data = bytes(input.getBytes());
  if (data.length < 22) throw Error('Invalid ZIP directory');
  let end = data.length - 22;
  const minimum = Math.max(0, data.length - 65557);
  while (end >= minimum && data.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < minimum || data.readUInt16LE(end + 4) || data.readUInt16LE(end + 6) || end + 22 + data.readUInt16LE(end + 20) !== data.length) throw Error('Invalid ZIP directory');
  let offset = data.readUInt32LE(end + 16);
  const count = data.readUInt16LE(end + 10);
  if (count > 2000) throw Error('Too many document parts');
  const output = [];
  let total = 0;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end) throw Error('Invalid ZIP entry');
    if (data.readUInt32LE(offset) !== 0x02014b50) throw Error('Invalid ZIP entry');
    const method = data.readUInt16LE(offset + 10);
    const size = data.readUInt32LE(offset + 20);
    const expanded = data.readUInt32LE(offset + 24);
    const nameLength = data.readUInt16LE(offset + 28);
    if (offset + 46 + nameLength > end) throw Error('Invalid ZIP filename');
    const name = data.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    total += expanded;
    if (total > 40 * 1024 * 1024 || expanded > 20 * 1024 * 1024) throw Error('Document exceeds expanded size limit');
    const local = data.readUInt32LE(offset + 42);
    if (local + 30 > offset) throw Error('Invalid ZIP entry offset');
    if (data.readUInt32LE(local) !== 0x04034b50 || data.readUInt16LE(offset + 8) & 1) throw Error('Unsupported ZIP entry');
    const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28);
    if (start + size > data.readUInt32LE(end + 16)) throw Error('Invalid ZIP content boundary');
    const compressed = data.subarray(start, start + size);
    const content = method === 0 ? compressed : method === 8 ? zlib.inflateRawSync(compressed, { maxOutputLength: expanded + 1 }) : null;
    if (!content || content.length !== expanded || zlib.crc32(content) !== data.readUInt32LE(offset + 16)) throw Error('Invalid document compression or checksum');
    output.push(blob(content, 'application/octet-stream', name));
    offset += 46 + nameLength + data.readUInt16LE(offset + 30) + data.readUInt16LE(offset + 32);
  }
  return output;
}

function formatDate(value, zone, pattern) {
  const date = new Date(value);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: zone || 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(date).map(part => [part.type, part.value]));
  return pattern.replace(/yyyy|MMMM|MMM|MM|dd|EEE|HH|mm|ss|'[^']*'/g, token => ({
    yyyy: parts.year, MM: parts.month, dd: parts.day, EEE: parts.weekday,
    HH: parts.hour, mm: parts.minute, ss: parts.second,
    MMM: new Intl.DateTimeFormat('en', { month: 'short', timeZone: zone }).format(date),
    MMMM: new Intl.DateTimeFormat('en', { month: 'long', timeZone: zone }).format(date),
  })[token] ?? token.slice(1, -1));
}

function createAdapters(state, actor, views) {
  state.properties ||= {};
  state.files ||= {};
  state.books ||= {};
  state.outbox ||= [];
  state.forms ||= {};
  state.triggers ||= [];
  const properties = {
    getProperty: key => state.properties[key] ?? null,
    getProperties: () => ({ ...state.properties }),
    setProperty(key, value) { state.properties[key] = String(value); return this; },
    setProperties(values, clear = false) { if (clear) state.properties = {}; for (const [key, value] of Object.entries(values)) this.setProperty(key, value); return this; },
    deleteProperty(key) { delete state.properties[key]; return this; },
  };
  const iterator = entries => {
    let index = 0;
    return { hasNext: () => index < entries.length, next: () => entries[index++] };
  };
  function file(id) {
    const record = state.files[id];
    if (!record || record.trashed) throw Error('File not found');
    return {
      getId: () => id,
      getName: () => record.name,
      getBlob: () => blob(Buffer.from(record.content || '', 'base64'), record.mimeType, record.name),
      getUrl: () => '/api/timsys/v1/apps/tpt/shared/school-planning/1.0.0/files/' + id,
      setContent(value) { record.content = bytes(value).toString('base64'); return this; },
      setName(value) { record.name = String(value); return this; },
      setTrashed(value) { record.trashed = Boolean(value); return this; },
      moveTo(folder) { record.parents = [folder.getId()]; return this; },
      createFile: (...args) => createFile(args, id),
      getFilesByName: name => iterator(Object.values(state.files).filter(row => !row.trashed && row.parents?.includes(id) && row.name === name).map(row => file(row.id))),
      getFiles: () => iterator(Object.values(state.files).filter(row => !row.trashed && row.parents?.includes(id)).map(row => file(row.id))),
    };
  }
  function createFile(args, parent) {
    const [first, text, mimeType] = args;
    const isBlob = first && typeof first.getBytes === 'function';
    const id = crypto.randomUUID();
    state.files[id] = {
      id, name: isBlob ? first.getName() : String(first),
      content: bytes(isBlob ? first.getBytes() : text).toString('base64'),
      mimeType: isBlob ? first.getContentType() : mimeType || 'text/plain',
      parents: parent ? [parent] : [], owner: actor.email, trashed: false,
    };
    return file(id);
  }
  function range(rows, row, column, height = 1, width = 1) {
    if (![row, column, height, width].every(value => Number.isInteger(value) && value > 0) || height * width > 1000000) throw Error('Invalid cell range');
    return {
      getValues: () => Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => rows[row - 1 + y]?.[column - 1 + x] ?? '')),
      getValue() { return this.getValues()[0][0]; },
      getRow: () => row,
      setValues(values) {
        if (values.length !== height || values.some(value => value.length !== width)) throw Error('Cell range dimensions differ');
        for (let y = 0; y < height; y++) {
          rows[row - 1 + y] ||= [];
          for (let x = 0; x < width; x++) rows[row - 1 + y][column - 1 + x] = values[y][x];
        }
        return this;
      },
      setValue(value) { return this.setValues([[value]]); },
      setNumberFormat() { return this; },
      createTextFinder(text) {
        return { matchEntireCell() { return this; }, findNext() {
          const index = rows.slice(row - 1, row - 1 + height).findIndex(cells => String(cells[column - 1]) === String(text));
          return index < 0 ? null : range(rows, row + index, column);
        } };
      },
    };
  }
  function book(id) {
    const record = state.books[id];
    if (!record) throw Error('Workbook not found');
    function sheet(name) {
      const rows = record.sheets[name];
      if (!rows) return null;
      return {
        getName: () => name,
        setName(next) { record.sheets[next] = rows; delete record.sheets[name]; name = next; return this; },
        getLastRow: () => rows.length,
        getMaxRows: () => Math.max(1000, rows.length),
        getRange: (...args) => range(rows, ...args),
        getDataRange: () => range(rows, 1, 1, Math.max(1, rows.length), Math.max(1, ...rows.map(value => value.length))),
        appendRow(values) { rows.push(values); return this; },
        deleteRow(index) { rows.splice(index - 1, 1); return this; },
        insertRowsAfter() { return this; },
        setFrozenRows() { return this; },
        clear() { rows.length = 0; return this; },
      };
    }
    return {
      getId: () => id,
      getUrl: () => '/app/tpt',
      getSheets: () => Object.keys(record.sheets).map(sheet),
      getSheetByName: sheet,
      insertSheet(name) { if (record.sheets[name]) throw Error('Sheet already exists'); record.sheets[name] = []; return sheet(name); },
    };
  }
  const spreadsheet = {
    openById: book,
    create(name) {
      const created = createFile([name, '', 'application/vnd.timsys.workbook']);
      state.books[created.getId()] = { sheets: { Sheet1: [] } };
      return book(created.getId());
    },
    flush() {},
  };
  const drive = {
    createFile: (...args) => createFile(args),
    createFolder: name => createFile([name, '', 'application/vnd.timsys.folder']),
    getFileById: file, getFolderById: file,
  };
  const utilities = {
    getUuid: crypto.randomUUID,
    DigestAlgorithm: { SHA_256: 'sha256', MD5: 'md5' },
    Charset: { UTF_8: 'utf8' },
    computeDigest: (algorithm, value) => Array.from(crypto.createHash(algorithm).update(bytes(value)).digest()),
    base64Encode: value => bytes(value).toString('base64'),
    base64Decode: value => Array.from(Buffer.from(value, 'base64')),
    base64EncodeWebSafe: value => bytes(value).toString('base64url'),
    base64DecodeWebSafe: value => Array.from(Buffer.from(value, 'base64url')),
    newBlob: blob, formatDate, unzip,
    gzip: value => blob(zlib.gzipSync(bytes(value.getBytes()))),
    ungzip: value => blob(zlib.gunzipSync(bytes(value.getBytes()), { maxOutputLength: 40 * 1024 * 1024 })),
  };
  const lock = { tryLock: () => true, waitLock() {}, releaseLock() {}, hasLock: () => true };
  const html = name => {
    let content = views(name);
    return { getContent: () => content, setContent(value) { content = value; return this; }, setTitle() { return this; }, addMetaTag() { return this; } };
  };
  function form(id) {
    const record = state.forms[id];
    if (!record) throw Error('School form not found');
    function item(value) {
      const view = {
        getId: () => value.id, getTitle: () => value.title,
        getChoices: () => (value.choices || []).map(choice => ({ getValue: () => choice })),
        asListItem: () => view,
      };
      for (const field of ['Title', 'Required', 'IncludesYear', 'ChoiceValues']) {
        view['set' + field] = next => { value[field === 'ChoiceValues' ? 'choices' : field[0].toLowerCase() + field.slice(1)] = next; return view; };
      }
      return view;
    }
    const result = {
      getId: () => id,
      getEditUrl: () => '/app/tpt?form=' + id + '&edit=true',
      getPublishedUrl: () => '/app/tpt?form=' + id,
      getItems: type => record.items.filter(value => !type || value.type === type).map(item),
    };
    for (const type of ['Date', 'List', 'MultipleChoice', 'Checkbox']) {
      result['add' + type + 'Item'] = () => {
        const value = { id: crypto.randomUUID(), type, title: '', required: false };
        record.items.push(value); return item(value);
      };
    }
    for (const field of ['Description', 'CollectEmail', 'AllowResponseEdits', 'PublishingSummary', 'ConfirmationMessage']) {
      result['set' + field] = value => { record[field[0].toLowerCase() + field.slice(1)] = value; return result; };
    }
    return result;
  }
  const formApp = {
    ItemType: { LIST: 'List' }, openById: form,
    create(title) { const id = crypto.randomUUID(); state.forms[id] = { id, title, items: [], responses: [] }; return form(id); },
  };
  const triggerView = value => ({
    getUniqueId: () => value.id, getHandlerFunction: () => value.handler, getTriggerSourceId: () => value.form,
  });
  const scriptApp = {
    WeekDay: { THURSDAY: 4 },
    getService: () => ({ getUrl: () => '/app/tpt' }),
    getOAuthToken: () => 'timsys-local-file-transport',
    getProjectTriggers: () => state.triggers.map(triggerView),
    deleteTrigger(trigger) { state.triggers = state.triggers.filter(value => value.id !== trigger.getUniqueId()); },
    newTrigger(handler) {
      const value = { id: crypto.randomUUID(), handler };
      const builder = {
        forForm(target) { value.form = target.getId(); return builder; },
        onFormSubmit() { value.event = 'submit'; return builder; },
        timeBased() { value.event = 'weekly'; return builder; },
        onWeekDay(day) { value.day = day; return builder; },
        atHour(hour) { value.hour = hour; return builder; },
        inTimezone(zone) { value.zone = zone; return builder; },
        create() { state.triggers.push(value); return triggerView(value); },
      };
      return builder;
    },
  };
  function submitForm(id, answers) {
    const record = state.forms[id];
    if (!record || !answers || typeof answers !== 'object') throw Error('Invalid school form');
    for (const field of record.items) {
      const value = answers[field.id];
      if (field.required && (value === undefined || value === '' || Array.isArray(value) && !value.length)) throw Error('Complete ' + field.title);
      const values = Array.isArray(value) ? value : [value];
      if (field.choices && values.some(choice => choice !== undefined && !field.choices.includes(choice))) throw Error('Invalid choice in ' + field.title);
      if (field.type === 'Date' && !/^\d{4}-\d{2}-\d{2}$/.test(value || '')) throw Error('Invalid leave date');
    }
    const response = { id: crypto.randomUUID(), email: actor.email, answers, createdAt: Date.now() };
    record.responses.push(response);
    return {
      source: form(id), response: {
        getId: () => response.id, getRespondentEmail: () => actor.email,
        getItemResponses: () => record.items.map(field => ({ getItem: () => ({ getTitle: () => field.title }), getResponse: () => answers[field.id] })),
      },
    };
  }
  return {
    properties, drive, spreadsheet, file, createFile, blob, submitForm,
    globals: {
      PropertiesService: { getScriptProperties: () => properties },
      LockService: { getScriptLock: () => lock },
      Session: { getActiveUser: () => ({ getEmail: () => actor.email }), getEffectiveUser: () => ({ getEmail: () => actor.owner }), getScriptTimeZone: () => 'Asia/Riyadh' },
      Utilities: utilities, SpreadsheetApp: spreadsheet, DriveApp: drive, FormApp: formApp, ScriptApp: scriptApp,
      MimeType: { PLAIN_TEXT: 'text/plain', PDF: 'application/pdf', ZIP: 'application/zip' },
      HtmlService: { createHtmlOutputFromFile: html },
      MailApp: { getRemainingDailyQuota: () => 100, sendEmail(...args) { state.outbox.push({ id: crypto.randomUUID(), actor: actor.id, args, status: 'pending', createdAt: Date.now() }); } },
    },
  };
}

module.exports = { createAdapters, blob, unzip };
