'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { createRuntime } = require('./runtime.cjs');
(async () => {
  const runtime = createRuntime(workerData.state, workerData.actor);
  const result = workerData.scheduled ? runtime.runScheduled() : await runtime.invoke(workerData.operation, workerData.args);
  parentPort.postMessage({ result, state: runtime.state });
})().catch(error => parentPort.postMessage({ error: error.message }));
