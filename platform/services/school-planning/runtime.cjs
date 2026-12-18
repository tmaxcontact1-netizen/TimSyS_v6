'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { createAdapters } = require('./storage-adapters.cjs');
const { cpSat, miniSat } = require('./solver.cjs');
const modules = [
  'allocation-state.gs', 'staffing-and-students.gs', 'rooms.gs', 'allocation-edits.gs',
  'timetable-and-people.gs', 'timetable-classes.gs', 'timetable-hard-rules.gs',
  'vendor/timetable-minisat.gs', 'timetable-block-repair.gs', 'timetable-rotations.gs',
  'plan-transfer.gs', 'cover.gs', 'duties.gs', 'review-workflow.gs', 'portal-identity.gs',
  'Uploads.gs', 'StudioNative.gs',
];
const sources = modules.map(name => fs.readFileSync(path.join(__dirname, 'legacy', name), 'utf8')).join('\n');
const excluded = new Set(['doGet', 'setup', 'rebuildObservationIndex', 'getStagingTimetableSolverAssets', 'nb', 'Xd']);
const operations = [...new Set([...sources.matchAll(/^function\s+(\w+)\s*\(/gm)].map(match => match[1]))]
  .filter(name => !name.endsWith('_') && !excluded.has(name) && !/^er[A-Z]/.test(name));
operations.push('getTimSysForm', 'submitTimSysForm');

function canManage(actor) { return actor.permissions.includes('admin:*') || actor.permissions.includes('*') || actor.permissions.includes('school-planning:manage'); }
function canEdit(actor) { return canManage(actor) || actor.permissions.includes('school-planning:edit'); }
function isRead(name, args) {
  if (['runObservationWorkspace', 'openProfileObservation', 'rpc'].includes(name)) {
    const call = name === 'openProfileObservation' ? args[3] : args[0]?.argument || args[0];
    return !call || ['bootstrap', 'list', 'get', 'profile', 'notifications'].includes(call.path) && !call.body;
  }
  return /^(get|list|read|preview|inspect|export|check|find|calculate)/.test(name);
}

function createRuntime(state, actor, options = {}) {
  const views = name => {
    if (name === 'TimetableSolverWorker') throw Error('Solvers are executed by TimSyS.');
    const filename = name === 'StudioIndex' ? 'studio.html' : 'index.html';
    const root = options.frontendRoot || path.join(process.env.TIMSYS_LAUNCHER_DIST || path.resolve(__dirname, '../../../apps/launcher/dist'), 'tpt');
    return fs.readFileSync(path.join(root, filename), 'utf8');
  };
  state.properties ||= {};
  const owner = state.properties['TIMSYS_OWNER'] || actor.email;
  if (!state.properties.TIMSYS_OWNER && !canManage(actor)) throw Error('A TimSyS school administrator must initialize TPT.');
  state.properties.TIMSYS_OWNER = owner;
  const adapters = createAdapters(state, { ...actor, owner }, views);
  const props = adapters.properties;
  if (!props.getProperty('TIMSYS_INITIALIZED')) {
    const folder = adapters.drive.createFolder('School observation records');
    const index = adapters.spreadsheet.create('School observation index');
    const visits = index.getSheets()[0].setName('Visits');
    visits.appendRow(['VISIT_ID', 'RECORD_FILE_ID', 'SUMMARY_JSON', 'SEARCH_CACHE']);
    const cover = adapters.spreadsheet.create('School cover');
    props.setProperties({
      'OBSERVATION|TBO_FOLDER': folder.getId(), 'OBSERVATION|TBO_INDEX': index.getId(),
      'OBSERVATION|TBO_OWNER': owner, 'OBSERVATION|TBO_DOMAIN': owner.split('@')[1],
      'OBSERVATION|STUDIO_ACCESS': JSON.stringify({ revision: 0, users: [{ email: owner, role: 'administrator' }] }),
      'COVER_PORTAL_STORE': JSON.stringify({ id: cover.getId(), editors: [owner] }),
      'REVIEW-workflow-config': JSON.stringify({ principal: owner, admins: [], staff: {} }),
      TIMSYS_UPLOAD_FOLDER: adapters.drive.createFolder('School attachments').getId(),
      TIMETABLE_STAGING_SOLVER_URL: 'https://solver.timsys.local/solve',
      TIMETABLE_STAGING_SOLVER_TOKEN: 'timsys-owned-worker-local-transport',
      TIMSYS_INITIALIZED: '1',
    });
  }
  if (canManage(actor)) {
    const access = JSON.parse(props.getProperty('OBSERVATION|STUDIO_ACCESS'));
    const member = access.users.find(value => value.email === actor.email);
    if (!member || member.role !== 'administrator') {
      if (member) member.role = 'administrator'; else access.users.push({ email: actor.email, role: 'administrator' });
      access.revision++;
      props.setProperty('OBSERVATION|STUDIO_ACCESS', JSON.stringify(access));
    }
  }
  const domain = owner.split('@')[1];
  const code = sources
    .replaceAll("email.endsWith('@bayanschool.edu.bh')", "/^[^\\s@]+@[^\\s@]+$/.test(email)")
    .replaceAll('/^[a-z0-9._-]+@bayanschool\\.edu\\.bh$/', '/^[^\\s@]+@[^\\s@]+$/')
    .replaceAll("email.split('@')[1]!==props.getProperty('TBO_DOMAIN')", 'false')
    .replaceAll("email.split('@')[1]!==PropertiesService.getScriptProperties().getProperty('TBO_DOMAIN')", 'false')
    .replaceAll('bayanschool.edu.bh', domain)
    .replaceAll('bayanschool\\.edu\\.bh', domain.replaceAll('.', '\\.'))
    .replaceAll('Bahrain Bayan School', 'TPT')
    .replaceAll("source:'Google Form'", "source:'TimSyS form'")
    .replaceAll("if(prior.status==='sent')return {sent:true,alreadySent:true};", "if(['sent','queued'].includes(prior.status))return {queued:true,alreadyQueued:true};")
    .replaceAll("status:'sent',at:Date.now()}));return {sent:true};", "status:'queued',at:Date.now()}));return {queued:true};")
    .replace(/https:\/\/script\.google\.com\/[^'"\s]+/g, '/app/tpt');
  // Native account permissions replace the source handoff's Google-domain authority.
  const actorAccess = { manage: canManage(actor), edit: canEdit(actor) };
  const context = vm.createContext({
    ...adapters.globals, console: { log() {}, info() {}, warn() {}, error() {} },
    TIMSYS_ACTOR: actor, TIMSYS_ACCESS: actorAccess,
    UrlFetchApp: { fetch(address, request) {
      const deletion = /^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/([a-zA-Z0-9_-]+)$/.exec(address);
      if (deletion && request.method === 'delete') {
        adapters.file(deletion[1]).setTrashed(true);
        return { getResponseCode: () => 204, getContentText: () => '' };
      }
      if (address !== 'https://solver.timsys.local/solve') throw Error('Use a TimSyS-owned service integration.');
      const value = cpSat(JSON.parse(request.payload), options.python || process.env.TIMSYS_SOLVER_PYTHON);
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify(value) };
    } },
    TIMSYS_UPLOADS: {
      folder: () => ({ id: props.getProperty('TIMSYS_UPLOAD_FOLDER'), viewer: { id: 'timsys-school-access' } }),
      write(folder, id, value, metadata) {
        if (state.files[id]) {
          const old = state.files[id];
          if (old.owner !== actor.email || old.content !== Buffer.from(value.bytes).toString('base64')) throw Error('Upload identifier conflict');
        } else state.files[id] = { id, name: value.name, content: Buffer.from(value.bytes).toString('base64'), mimeType: value.mimeType, parents: [folder.id], owner: actor.email, metadata };
        return { id, name: value.name, mimeType: value.mimeType, size: value.bytes.length, url: '/api/timsys/v1/apps/tpt/shared/school-planning/1.0.0/files/' + id };
      },
      reserve: crypto.randomUUID,
    },
  });
  new vm.Script(code, { filename: 'timsys-school-planning-domain.js' }).runInContext(context, { timeout: 10000 });
  new vm.Script(`
    requireSchoolPlannerEditor_ = function () { if (!TIMSYS_ACCESS.edit) throw Error('School planning edit permission required.'); };
    requireStagingPilotAccess_ = function () { requireSchoolPlannerEditor_(); };
    getProductionStorageLinks = function () { return []; };
    reviewWorkflowAccess_ = function () {
      const store = PropertiesService.getScriptProperties();
      const config = JSON.parse(store.getProperty(REVIEW_WORKFLOW_CONFIG) || '{}');
      const email = TIMSYS_ACTOR.email;
      return {store, config, email, principal: TIMSYS_ACCESS.manage || config.principal === email,
        admin: TIMSYS_ACCESS.manage || config.principal === email || (config.admins || []).includes(email)};
    };
    periodicUploadFolder_ = TIMSYS_UPLOADS.folder;
    reservePortalUploadId_ = TIMSYS_UPLOADS.reserve;
    writeVerifiedPortalUpload_ = TIMSYS_UPLOADS.write;
    const nativeCover = SpreadsheetApp.openById(JSON.parse(PropertiesService.getScriptProperties().getProperty('COVER_PORTAL_STORE')).id);
    for (const [name, headers] of Object.entries(COVER_SHEETS)) {
      if (!nativeCover.getSheetByName(name)) nativeCover.insertSheet(name).appendRow(headers);
    }
    const nativeCoverSetup = nativeCover.getSheetByName('Cover setup');
    if (nativeCoverSetup.getLastRow() < 2) nativeCoverSetup.appendRow(['Week beginning', '', 'Defaults to this school week']);
    if (nativeCoverSetup.getLastRow() < 3) nativeCoverSetup.appendRow(['Semester', 1, 'Choose semester 1 or 2']);
  `, { filename: 'timsys-account-and-storage-bindings.js' }).runInContext(context);
  return {
    context, state,
    runScheduled(now = new Date()) {
      for (const trigger of state.triggers.filter(value => value.event === 'weekly')) {
        if (trigger.handler !== 'prepareNextWeekDutyReview_') throw Error('Unregistered scheduled school operation');
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: trigger.zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(now).map(part => [part.type, part.value]));
        const date = [parts.year, parts.month, parts.day].join('-');
        if (parts.weekday !== 'Thu' || Number(parts.hour) < trigger.hour || trigger.lastDate === date) continue;
        new vm.Script('prepareNextWeekDutyReview_()').runInContext(context, { timeout: 30000 });
        trigger.lastDate = date;
      }
      return { supervised: true };
    },
    async invoke(operation, args) {
      if (!operations.includes(operation) || !Array.isArray(args) || args.length > 20) throw Error('Unknown school planning operation');
      const selfService = ['submitReviewLeave', 'submitTimSysForm'].includes(operation) || operation === 'rpc' && ['shared-observation', 'teacher-sign'].includes(args[0]?.path);
      if (!isRead(operation, args) && !selfService && !canEdit(actor)) throw Error('School planning edit permission required.');
      if (operation === 'getTimSysForm') {
        const form = state.forms[args[0]];
        if (!form) throw Error('School form not found');
        return { id: form.id, title: form.title, description: form.description, items: form.items, confirmationMessage: form.confirmationMessage };
      }
      if (operation === 'submitTimSysForm') {
        const config = JSON.parse(props.getProperty('REVIEW-workflow-config') || '{}');
        if (!config.staff?.[actor.email]) throw Error('Ask an administrator to link your staff profile before submitting leave.');
        const submitted = state.forms[args[0]];
        if (!submitted || args[0] !== props.getProperty('REVIEW-leave-form')) throw Error('School form not found');
        const dateField = submitted.items.find(value => value.type === 'Date');
        const weekday = new Date(args[1]?.[dateField?.id] + 'T00:00:00Z').getUTCDay();
        if (!Number.isInteger(weekday) || weekday > 4) throw Error('Choose a school day.');
        context.formEvent = adapters.submitForm(args[0], args[1]);
        for (const trigger of state.triggers.filter(value => value.form === args[0] && value.event === 'submit')) {
          if (trigger.handler !== 'receiveLeaveFormResponse_') throw Error('Unregistered school form handler');
          new vm.Script('receiveLeaveFormResponse_(formEvent)').runInContext(context, { timeout: 10000 });
        }
        return { submitted: true, message: state.forms[args[0]].confirmationMessage };
      }
      if (/(Permission|ProfileLink|CalendarYear|SchoolStructure)/.test(operation) && !canManage(actor)) throw Error('School administrator permission required.');
      if (args.some(value => value && typeof value === 'object' && value.browserSolution)) throw Error('Solver output must come from the TimSyS solver service.');
      context.callArguments = args;
      let result = await new vm.Script(operation + '(...callArguments)').runInContext(context, { timeout: 250000 });
      if (result?.browserModel) {
        const solution = await miniSat(JSON.parse(result.browserModel));
        const last = args.length - 1;
        if (!args[last] || typeof args[last] !== 'object' || Array.isArray(args[last])) throw Error('Solver request options missing');
        context.callArguments = args.map((value, index) => index === last ? { ...value, browserSolution: solution } : value);
        result = new vm.Script(operation + '(...callArguments)').runInContext(context, { timeout: 250000 });
      }
      return result === undefined ? null : JSON.parse(JSON.stringify(result));
    },
  };
}

// Regex candidates include private IIFE declarations in the source handoff.
// Publish only actual global entrypoints and the two native form operations.
{
  const context = createRuntime({}, { id: 'contract-discovery', email: 'service@timsys.local', permissions: ['school-planning:manage'] }).context;
  const exposed = operations.filter(name => typeof context[name] === 'function' || ['getTimSysForm', 'submitTimSysForm'].includes(name));
  operations.splice(0, operations.length, ...exposed);
  Object.freeze(operations);
}
module.exports = { createRuntime, operations, isRead, canManage, canEdit };
