'use strict';
const crypto = require('node:crypto');
// The TimSyS platform supervises school schedules and the durable notification queue.
// A claimed notification is never automatically resent after an ambiguous shutdown.
class SchoolPlanningSupervisor {
  constructor(service, { send, log }) { this.service = service; this.send = send; this.log = log; this.busy = false; }
  update(current, state, operation) {
    return this.service.db.transaction(() => {
      const updated = this.service.db.query('UPDATE school_planning_workspaces SET revision=revision+1,state_json=? WHERE id=? AND revision=?', [JSON.stringify(state), 'local-school', current.revision]);
      if (updated.changes) this.service.audit({ id: 'timsys-school-supervisor' }, operation, current.revision + 1);
      return Boolean(updated.changes);
    });
  }
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      let current = this.service.load();
      if (!current) return;
      const actor = { id: 'timsys-school-supervisor', email: current.state.properties.TIMSYS_OWNER, permissions: ['school-planning:manage'] };
      if (current.state.triggers.some(value => value.event === 'weekly')) {
        const output = await this.service.execute({ actor, state: current.state, scheduled: true });
        if (JSON.stringify(output.state) !== JSON.stringify(current.state)) this.update(current, output.state, 'scheduled-duty-review');
      }
      if (!this.send) return;
      current = this.service.load();
      const message = current.state.outbox.find(value => value.status === 'pending');
      if (!message) return;
      message.status = 'delivering'; message.claimId = crypto.randomUUID(); message.claimedAt = Date.now();
      if (!this.update(current, current.state, 'notification-claimed')) return;
      let status = 'sent', error;
      try { await this.send(message); } catch (failure) { status = 'failed'; error = failure.message; }
      // Keep the receipt update separate from unrelated UI edits and retry only the local CAS.
      for (let attempt = 0; attempt < 5; attempt++) {
        const latest = this.service.load();
        const entry = latest.state.outbox.find(value => value.id === message.id && value.claimId === message.claimId);
        if (!entry) break;
        entry.status = status; entry.completedAt = Date.now(); if (error) entry.error = error;
        if (this.update(latest, latest.state, 'notification-' + status)) break;
      }
    } catch (error) { this.log?.error('School planning supervision failed', { message: error.message }); }
    finally { this.busy = false; }
  }
  start() { this.timer = setInterval(() => void this.tick(), 60000); this.timer.unref(); }
  close() { clearInterval(this.timer); }
}
module.exports = { SchoolPlanningSupervisor };
