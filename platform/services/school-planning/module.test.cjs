'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const moduleApi = require('../../modules/school_planning');
test('versioned app scope and trusted central staff identity cannot be replaced by caller input', async () => {
  let actor;
  const ctx = { db: { query: () => ({ rows: [{ work_email: 'staff@example.school' }] }) }, auth: { checkPerm: (user, permission) => user.permissions.includes(permission) }, schoolPlanning: { invoke: async value => { actor = value; return true; } } };
  const req = { params: { appId: 'tpt' }, user: { id: '7', permissions: ['app:tpt:use', 'school-planning:read'] }, body: { operation: 'getSchoolCalendar', args: [], commandId: 'synthetic-command', email: 'forged@example.school', permissions: ['admin:*'] } };
  assert.equal((await moduleApi.invoke(req, ctx)).success, true);
  assert.equal(actor.email, 'staff@example.school');
  assert.deepEqual(actor.permissions, req.user.permissions);
  assert.equal((await moduleApi.invoke({ ...req, params: { appId: 'principaled' } }, ctx)).statusCode, 403);
  assert.equal((await moduleApi.invoke({ ...req, params: { appId: 'dressed' } }, ctx)).statusCode, 404);
  ctx.db.query = () => ({ rows: [{ work_email: 'one@example.school', email_work: 'other@example.school' }] });
  assert.equal((await moduleApi.invoke(req, ctx)).statusCode, 409);
});
