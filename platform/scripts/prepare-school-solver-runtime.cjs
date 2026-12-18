'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
async function verify(root) {
  const executable = path.join(root, 'python.exe');
  const result = spawnSync(executable, ['-I', '-c', 'import ortools; from ortools.sat.python import cp_model; assert ortools.__version__ == "9.15.6755"; print(ortools.__version__)'], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  if (result.error || result.status !== 0 || result.stdout.trim() !== '9.15.6755') throw Error('The portable CP-SAT runtime must contain OR-Tools 9.15.6755.');
  return executable;
}
async function prepare({ pythonRoot, sitePackages, destination }) {
  for (const value of [pythonRoot, sitePackages, destination]) if (!value || !path.isAbsolute(value)) throw Error('Supply absolute runtime source and destination paths.');
  try { await fs.access(destination); throw Error('Choose a new destination; existing runtimes are preserved.'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  await fs.mkdir(destination, { recursive: true });
  for (const item of await fs.readdir(pythonRoot, { withFileTypes: true })) {
    if (item.isFile() && /(?:\.exe|\.dll|LICENSE\.txt)$/.test(item.name) || ['Lib', 'DLLs'].includes(item.name)) {
      await fs.cp(path.join(pythonRoot, item.name), path.join(destination, item.name), { recursive: true, filter: file => !['site-packages', '__pycache__', 'test', 'tests', 'idlelib', 'tkinter', 'ensurepip'].includes(path.basename(file)) });
    }
  }
  await fs.cp(sitePackages, path.join(destination, 'Lib/site-packages'), { recursive: true, filter: file => !['__pycache__', 'pip', 'setuptools'].includes(path.basename(file)) });
  await verify(destination);
  await fs.writeFile(path.join(destination, 'timsys-solver-runtime.json'), JSON.stringify({ owner: 'timsys', ortools: '9.15.6755', portable: true, builtAt: new Date().toISOString() }, null, 2));
}
if (require.main === module) {
  const [pythonRoot, sitePackages, destination] = process.argv.slice(2);
  prepare({ pythonRoot, sitePackages, destination }).then(() => console.log('Portable TimSyS CP-SAT runtime verified.')).catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { prepare, verify };
