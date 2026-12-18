'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { miniSat, cpSat } = require('./solver.cjs');

function blankModel() {
  const slots = Array.from({ length: 40 }, (_, index) => ({ day: Math.floor(index / 8), start: 'p' + (index % 8 + 1) }));
  const jobs = [];
  const limits = new Map();
  function add(term, title, teachers, groups, side, rotationKey, fixed) {
    const resources = [...teachers.map(name => term + '|teacher:' + name), ...groups.map(name => term + '|group:' + name), term + '|room:' + (groups[0] || title)];
    for (const name of resources) limits.set(name, Array.from({ length: 5 }, (_, day) => [day, 8]));
    jobs.push({
      length: 1, side, rotationKey, locked: fixed !== undefined, original: fixed ?? 0,
      rows: [{ type: fixed === undefined ? 'class' : 'meeting', title, rotationTerm: term, groups, teachers }],
      teachers: resources, resources, cappedLoads: [],
      options: slots.map((_, index) => fixed === undefined || index === fixed ? [index] : null),
      variants: slots.map((_, index) => ({ start: index, rooms: [groups[0] || title], resources })),
    });
  }
  for (const term of ['first', 'second']) {
    for (let index = 0; index < 9; index++) add(term, 'Meeting ' + index, ['leadership-a', 'leadership-b'], [], null, 'meeting-' + term + index, index);
  }
  add('first', 'Social Studies English', ['social'], ['group-1'], 0, 'swap-1');
  add('second', 'Design/Digital Technology', ['technology'], ['group-1'], 1, 'swap-1');
  add('first', 'Design/Digital Technology', ['technology'], ['group-2'], 0, 'swap-2');
  add('second', 'Social Studies English', ['social'], ['group-2'], 1, 'swap-2');
  return { jobs, slots, limits: [...limits], caps: {}, digest: 'blank-two-semester-acceptance' };
}

function audit(model, assignment) {
  assert.equal(assignment.length, model.jobs.length);
  const occupied = new Set();
  const meetings = { first: 0, second: 0 };
  const swaps = new Map();
  for (const [index, job] of model.jobs.entries()) {
    const selected = assignment[index];
    assert.ok(Number.isInteger(selected) && job.options[selected]?.length, 'Every job must have a legal placement');
    if (job.locked) assert.equal(selected, job.original, 'Locked meetings must retain their slot');
    for (const slot of job.options[selected]) for (const resource of job.variants[selected].resources) {
      const key = slot + ':' + resource;
      assert.ok(!occupied.has(key), 'A teacher, group or room clashes');
      occupied.add(key);
    }
    if (job.rows[0].type === 'meeting') meetings[job.rows[0].rotationTerm]++;
    if (job.side !== null) {
      const positions = swaps.get(job.rotationKey) || [];
      positions.push(job.variants[selected].start);
      swaps.set(job.rotationKey, positions);
    }
  }
  assert.deepEqual(meetings, { first: 9, second: 9 });
  assert.equal(swaps.size, 2);
  for (const positions of swaps.values()) assert.equal(positions[0], positions[1]);
}

test('TimSyS MiniSAT completes a blank two-semester model with nine meetings and both swaps', async () => {
  const model = blankModel();
  const result = await miniSat(model);
  audit(model, result.assignment);
});

test('TimSyS CP-SAT completes the same blank model and rejects an impossible model', () => {
  const model = blankModel();
  const result = cpSat(model, process.env.TIMSYS_SOLVER_PYTHON);
  assert.ok(['OPTIMAL', 'FEASIBLE'].includes(result.status));
  audit(model, result.assignment);
  model.jobs[0].options.fill(null);
  assert.equal(cpSat(model, process.env.TIMSYS_SOLVER_PYTHON).status, 'INFEASIBLE');
});

test('MiniSAT rejects a blank model with a required job having no placement', async () => {
  const model = blankModel();
  model.jobs[0].options.fill(null);
  await assert.rejects(miniSat(model));
});

module.exports = { blankModel, audit };
