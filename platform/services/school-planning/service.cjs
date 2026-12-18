'use strict';

const { Worker } = require('node:worker_threads');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRuntime, operations, canManage, canEdit } = require('./runtime.cjs');
const contract = require('./contract.json');
const workspaceId = 'local-school';
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

class SchoolPlanningService {
  constructor(db) { this.db = db; this.workers = new Set(); }

  load() {
    const row = this.db.query('SELECT revision,state_json FROM school_planning_workspaces WHERE id=?', [workspaceId]).rows[0];
    return row ? { revision: row.revision, state: JSON.parse(row.state_json) } : null;
  }

  initialize(actor) {
    return this.db.transaction(() => {
      const current = this.load();
      if (current) return current;
      const runtime = createRuntime({}, actor);
      this.db.query('INSERT INTO school_planning_workspaces(id,revision,state_json) VALUES(?,1,?)', [workspaceId, JSON.stringify(runtime.state)]);
      this.audit(actor, 'initialize', 1);
      return { revision: 1, state: runtime.state };
    });
  }

  audit(actor, operation, revision) {
    this.db.query('INSERT INTO school_planning_audit(id,workspace_id,user_id,operation,revision,created_at) VALUES(?,?,?,?,?,?)',
      [crypto.randomUUID(), workspaceId, actor.id, operation, revision, Date.now()]);
  }

  async invoke(actor, operation, args, commandId) {
    if (!operations.includes(operation) || !Array.isArray(args) || args.length > 20) throw Error('Unknown school planning operation');
    if (typeof commandId !== 'string' || !/^[a-zA-Z0-9_-]{16,100}$/.test(commandId)) throw Error('A stable command identifier is required');
    const payloadHash = digest({ operation, args });
    const receipt = this.db.query('SELECT payload_hash,response_json FROM school_planning_receipts WHERE workspace_id=? AND user_id=? AND command_id=?', [workspaceId, actor.id, commandId]).rows[0];
    if (receipt) {
      if (receipt.payload_hash !== payloadHash) throw Object.assign(Error('Command identifier conflict'), { status: 409 });
      return JSON.parse(receipt.response_json);
    }
    const current = this.load() || this.initialize(actor);
    if (this.workers.size >= 4) throw Object.assign(Error('The shared planning service is busy. Retry shortly.'), { status: 503 });
    const output = await this.execute({ actor, operation, args, state: current.state });
    const changed = digest(output.state) !== digest(current.state);
    return this.db.transaction(() => {
      const retry = this.db.query('SELECT payload_hash,response_json FROM school_planning_receipts WHERE workspace_id=? AND user_id=? AND command_id=?', [workspaceId, actor.id, commandId]).rows[0];
      if (retry) {
        if (retry.payload_hash !== payloadHash) throw Object.assign(Error('Command identifier conflict'), { status: 409 });
        return JSON.parse(retry.response_json);
      }
      if (changed) {
        const updated = this.db.query('UPDATE school_planning_workspaces SET revision=revision+1,state_json=? WHERE id=? AND revision=?', [JSON.stringify(output.state), workspaceId, current.revision]);
        if (!updated.changes) throw Object.assign(Error('School records changed during this request. Retry from the refreshed view.'), { status: 409 });
      }
      this.db.query('INSERT INTO school_planning_receipts(workspace_id,user_id,command_id,payload_hash,response_json) VALUES(?,?,?,?,?)', [workspaceId, actor.id, commandId, payloadHash, JSON.stringify(output.result)]);
      this.audit(actor, operation, current.revision + Number(changed));
      return output.result;
    });
  }

  execute(workerData) {
    return new Promise((resolve, reject) => {
      const worker = new Worker(path.join(__dirname, 'worker.cjs'), { workerData, resourceLimits: { maxOldGenerationSizeMb: 512 } });
      this.workers.add(worker);
      let settled = false;
      const finish = (error, result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.workers.delete(worker);
        void worker.terminate();
        if (error) reject(error); else resolve(result);
      };
      const timer = setTimeout(() => finish(Error('School planning operation exceeded its execution limit')), 260000);
      worker.once('message', result => {
        finish(result.error ? Error(result.error) : null, result);
      });
      worker.once('error', error => finish(error));
      worker.once('exit', code => finish(Error('School planning worker stopped before returning a result (' + code + ')')));
    });
  }

  readFile(actor, id) {
    const state = this.load()?.state;
    const file = state?.files[id];
    if (!file || file.trashed) throw Object.assign(Error('File not found'), { status: 404 });
    let permitted = canManage(actor) || file.owner === actor.email;
    if (!permitted) {
      permitted = Object.values(state.files).some(record => {
        if (record.trashed || record.mimeType !== 'text/plain') return false;
        try {
          const value = JSON.parse(Buffer.from(record.content, 'base64').toString());
          return (value.owner === actor.email || value.members?.includes(actor.email)) && JSON.stringify(value.state).includes(id);
        } catch { return false; }
      });
    }
    if (!permitted) throw Object.assign(Error('Record access required'), { status: 403 });
    return { ...file, bytes: Buffer.from(file.content, 'base64') };
  }

  catalogue() { return { ...contract, callableOperations: operations }; }
  close() { for (const worker of this.workers) worker.terminate(); this.workers.clear(); }
}

module.exports = { SchoolPlanningService };
