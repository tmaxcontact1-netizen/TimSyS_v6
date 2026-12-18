'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { SchoolPlanningService } = require('./service.cjs');
const { createRuntime, operations } = require('./runtime.cjs');
const admin = { id: 'admin-test', email: 'admin@timsys.local', permissions: ['admin:*'] };
function database() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.resolve(__dirname, '../../modules/school_planning/migrations/001_school_planning.sql'), 'utf8'));
  return {
    sqlite,
    query(sql, values = []) { const statement = sqlite.prepare(sql); return statement.columns().length ? { rows: statement.all(...values) } : { rows: [], ...statement.run(...values) }; },
    transaction(fn) { sqlite.exec('BEGIN IMMEDIATE'); try { const result = fn(); sqlite.exec('COMMIT'); return result; } catch (error) { sqlite.exec('ROLLBACK'); throw error; } },
  };
}
test('shared persistence, command replay, rollback, audit and authorization survive service restart', async () => {
  const db = database(); const service = new SchoolPlanningService(db);
  const call = (operation, args, id = crypto.randomUUID(), actor = admin) => service.invoke(actor, operation, args, id);
  try {
    const calendar = await call('getSchoolCalendar', []);
    assert.ok(calendar);
    const cover = await call('loadPlannerCover', []);
    assert.equal(cover.semester, 1);
    assert.match(cover.week, /^\d{4}-\d{2}-\d{2}$/);
    const id = crypto.randomUUID();
    const result = await call('saveAnalyticsInput', ['cap|2027', 27, null], id);
    const revision = service.load().revision;
    assert.deepEqual(await call('saveAnalyticsInput', ['cap|2027', 27, null], id), result);
    assert.equal(service.load().revision, revision);
    await assert.rejects(call('saveAnalyticsInput', ['cap|2027', 28, 27], id), /conflict/);
    await assert.rejects(call('saveAnalyticsInput', ['cap|2027', -1, 27]), /Check the value/);
    assert.equal(service.load().revision, revision);
    const restarted = new SchoolPlanningService(db);
    assert.equal(JSON.parse(restarted.load().state.properties['ANALYTICS|cap|2027']), 27);
    const reader = { id: 'reader', email: 'reader@timsys.local', permissions: ['school-planning:read'] };
    await assert.rejects(call('saveAnalyticsInput', ['cap|2027', 28, 27], crypto.randomUUID(), reader), /permission required/);
    assert.ok(await call('getSchoolCalendar', [], crypto.randomUUID(), reader));
    assert.ok(db.query('SELECT * FROM school_planning_audit').rows.length >= 4);
    assert.ok(!operations.includes('doGet'));
    assert.ok(!operations.includes('receiveLeaveFormResponse_'));
    const runtime = createRuntime({}, admin);
    for (const operation of operations) assert.ok(typeof runtime.context[operation] === 'function' || ['getTimSysForm', 'submitTimSysForm'].includes(operation), operation + ' must have a real public implementation');
    restarted.close();
  } finally { service.close(); db.sqlite.close(); }
});
test('native leave form retains fields and account identity without Google storage', async () => {
  const runtime = createRuntime({}, admin);
  const links = await runtime.invoke('createLeaveIntakeForm', []);
  const id = new URL(links.respondUrl, 'http://localhost').searchParams.get('form');
  assert.ok(id);
  const form = await runtime.invoke('getTimSysForm', [id]);
  assert.equal(form.items.length, 4);
  assert.equal(runtime.state.triggers[0].handler, 'receiveLeaveFormResponse_');
  const answers = Object.fromEntries(form.items.map(field => [field.id, field.type === 'Date' ? '2026-12-20' : field.type === 'Checkbox' ? [] : field.choices[0]]));
  runtime.state.properties['REVIEW-workflow-config'] = JSON.stringify({ principal: admin.email, staff: { [admin.email]: 'test-staff' } });
  const submitted = await runtime.invoke('submitTimSysForm', [id, answers]);
  assert.equal(submitted.submitted, true);
  assert.equal(runtime.state.forms[id].responses[0].email, admin.email);
  assert.equal(Object.keys(runtime.state.properties).filter(key => key.startsWith('REVIEW-leave|')).length, 1);
});
test('private files require ownership or explicit observation membership', () => {
  const db = database(); const service = new SchoolPlanningService(db);
  try {
    const { state } = service.initialize(admin);
    state.files.attachment = { id: 'attachment', owner: admin.email, name: 'test.txt', content: Buffer.from('retained').toString('base64') };
    db.query('UPDATE school_planning_workspaces SET state_json=?', [JSON.stringify(state)]);
    assert.equal(service.readFile(admin, 'attachment').bytes.toString(), 'retained');
    assert.throws(() => service.readFile({ ...admin, email: 'other@timsys.local', permissions: [] }, 'attachment'), /Record access/);
  } finally { service.close(); db.sqlite.close(); }
});
module.exports = { database };
test('observation creation and evidence uploads use native storage with replay and conflict checks', async () => {
  const runtime = createRuntime({}, admin);
  const visit = await runtime.invoke('rpc', [{ path: 'visits', body: {} }]);
  assert.equal(visit.ok, true, visit.error);
  const request = { observationId: visit.data.id, requestId: crypto.randomUUID(), baseRevision: 0, purpose: 'observation-evidence', file: { name: 'synthetic-evidence.pdf', bytes: Buffer.from('%PDF-1.7\nSynthetic test evidence\n%%EOF').toString('base64') } };
  const uploaded = await runtime.invoke('studioUpload', [request]);
  assert.equal(uploaded.ok, true, uploaded.error);
  const saved = runtime.state.files[uploaded.data.attachment.id];
  assert.ok(saved); assert.equal(saved.owner, admin.email);
  assert.equal(Buffer.from(saved.content, 'base64').toString(), '%PDF-1.7\nSynthetic test evidence\n%%EOF');
  const again = await runtime.invoke('studioUpload', [request]);
  assert.equal(again.ok, true, again.error); assert.equal(again.data.alreadySaved, true);
  assert.equal(again.data.attachment.id, uploaded.data.attachment.id);
  const conflict = await runtime.invoke('studioUpload', [{ ...request, file: { ...request.file, name: 'different.pdf' } }]);
  assert.equal(conflict.ok, false);
  const restored = createRuntime(JSON.parse(JSON.stringify(runtime.state)), admin);
  const record = await restored.invoke('rpc', [{ path: 'visits/' + visit.data.id }]);
  assert.equal(record.ok, true, record.error); assert.equal(record.data.attachments.length, 1);
});
test('linked staff may submit their own leave without gaining planner edit authority', async () => {
  const state = createRuntime({}, admin).state;
  const staff = { id: 'staff', email: 'staff@timsys.local', permissions: ['school-planning:read'] };
  state.properties['REVIEW-workflow-config'] = JSON.stringify({ principal: admin.email, staff: { [staff.email]: 'synthetic-staff' } });
  const runtime = createRuntime(state, staff);
  const result = await runtime.invoke('submitReviewLeave', [{ date: '2026-12-20', type: 'annual', allDay: true }]);
  assert.equal(result.email, staff.email); assert.equal(result.status, 'Pending');
  await assert.rejects(runtime.invoke('saveAnalyticsInput', ['cap|2027', 28, null]), /permission/);
  await assert.rejects(runtime.invoke('rpc', [{ path: 'shared-observation', body: { id: crypto.randomUUID() } }]).then(result => { if (!result.ok) throw Error(result.error); }), /unavailable|not found|shared|access|permission/i);
});
