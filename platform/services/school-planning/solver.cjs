'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

function cpSat(model, python) {
  python ||= path.join(__dirname, 'runtime/python/python.exe');
  if (!python || !path.isAbsolute(python) || !fs.existsSync(python)) throw Error('Configure TIMSYS_SOLVER_PYTHON with the pinned OR-Tools runtime.');
  const result = spawnSync(python, ['-E', '-s', path.join(__dirname, 'solvers/cp_sat_runner.py')], {
    input: JSON.stringify(model), encoding: 'utf8', windowsHide: true,
    timeout: 250000, maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, SOLVER_WORKERS: process.env.SOLVER_WORKERS || '2' },
  });
  if (result.error) throw Error('CP-SAT exceeded its execution limit or could not start.');
  if (result.status !== 0) throw Error('CP-SAT failed. Verify the pinned OR-Tools installation and timetable model.');
  const value = JSON.parse(result.stdout);
  if (value.error) throw Error(value.error);
  return value;
}

async function miniSat(model) {
  const payload = JSON.parse(fs.readFileSync(path.join(__dirname, 'solvers/minisat-payload.json'), 'utf8'));
  const moduleUrl = 'data:text/javascript;base64,' + payload.module;
  const createMiniSat = (await import(moduleUrl)).default;
  let response;
  const self = { postMessage: value => { response = value; } };
  const context = vm.createContext({ self, createMiniSat, Date, Uint8Array, console });
  const workerSource = Buffer.from(payload.worker, 'base64').toString('utf8').replace(/^import[^\n]*\n/, '');
  new vm.Script(workerSource, { filename: 'timsys-minisat-worker.js' }).runInContext(context);
  await self.onmessage({ data: { model, wasm: new Uint8Array(Buffer.from(payload.wasm, 'base64')) } });
  if (!response || response.error) throw Error(response?.error || 'MiniSAT returned no result');
  return response;
}

module.exports = { cpSat, miniSat };
