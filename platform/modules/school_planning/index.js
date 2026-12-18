'use strict';

const { SchoolPlanningService } = require('../../services/school-planning/service.cjs');
function boot(ctx) {
  ctx.schoolPlanning = new SchoolPlanningService(ctx.db);
  const email = require('../../shared/services/email');
  const { SchoolPlanningSupervisor } = require('../../services/school-planning/supervision.cjs');
  ctx.schoolPlanningSupervisor = new SchoolPlanningSupervisor(ctx.schoolPlanning, { log: ctx.log, send: process.env.SMTP_HOST && process.env.FRONTEND_URL ? email.sendSchoolNotification : null });
  ctx.schoolPlanningSupervisor.start();
}
function teardown(ctx) { ctx.schoolPlanningSupervisor?.close(); ctx.schoolPlanning?.close(); }
function authorize(req, ctx) {
  const appId = req.params.appId;
  if (!['tpt', 'principaled'].includes(appId)) throw Object.assign(Error('Unknown school application'), { status: 404 });
  if (!req.user?.id) throw Object.assign(Error('Sign in to TimSyS'), { status: 401 });
  const permitted = permission => ctx.auth.checkPerm(req.user, 'admin:*') || ctx.auth.checkPerm(req.user, permission);
  if (!permitted('app:' + appId + ':use') || !permitted('school-planning:read')) throw Object.assign(Error('School planning access required'), { status: 403 });
  const id = String(req.user.id);
  const linked = ctx.db.query("SELECT u.username,s.work_email,s.email_work FROM users u LEFT JOIN staff s ON s.user_id=u.id AND s.employment_status<>'terminated' WHERE CAST(u.id AS TEXT)=? OR u.external_id=?", [id, id]).rows;
  const emails = [...new Set(linked.flatMap(row => [row.work_email, row.email_work, row.username]).filter(value => /^[^\s@]+@[^\s@]+$/.test(value || '')).map(value => value.toLowerCase()))];
  if (emails.length > 1) throw Object.assign(Error('Resolve the conflicting school account email links before opening TPT'), { status: 409 });
  const email = emails[0] || (/^[^\s@]+@[^\s@]+$/.test(req.user.email || '') ? req.user.email.toLowerCase() : id + '@timsys.local');
  return { id, email, permissions: req.user.permissions || [] };
}
function wrap(handler) {
  return async (req, ctx) => {
    try { return { success: true, data: await handler(req, ctx, authorize(req, ctx)) }; }
    catch (error) { return { success: false, statusCode: error.status || 400, error: { code: 'SCHOOL_PLANNING_FAILED', message: error.message } }; }
  };
}
const catalogue = wrap((req, ctx) => ctx.schoolPlanning.catalogue());
const invoke = wrap((req, ctx, actor) => {
  const { operation, args, commandId } = req.body || {};
  return ctx.schoolPlanning.invoke(actor, operation, args, commandId);
});
const file = wrap((req, ctx, actor) => {
  const entry = ctx.schoolPlanning.readFile(actor, req.params.id);
  return { name: entry.name, mimeType: entry.mimeType, content: entry.bytes.toString('base64') };
});
module.exports = { boot, teardown, catalogue, invoke, file };
