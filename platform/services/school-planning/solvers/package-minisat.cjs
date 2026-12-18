const fs=require('node:fs');
const path=require('node:path');
const [modulePath,wasmPath,output]=process.argv.slice(2);
if(!modulePath||!wasmPath||!output)throw Error('Provide the Emscripten module, wasm file, and output path.');
const solver=fs.readFileSync(path.join(__dirname,'../server/timetable-block-repair.gs'),'utf8');
const names=['timetableOptionResources_','timetableOptionStart_','timetableDailyWeight_',
  'timetableMatchRooms_','timetableSolveExactly_'];
const functions=names.map(name=>{
  const start=solver.indexOf('function '+name+'(');
  const next=solver.indexOf('\nfunction ',start+1);
  if(start<0||next<0)throw Error('Cannot package '+name);
  return solver.slice(start,next);
});
const compiled=fs.readFileSync(modulePath,'utf8');
const worker=`import createMiniSat from '__MINISAT_MODULE__';\n${functions.join('\n')}\n`+
  fs.readFileSync(path.join(__dirname,'minisat-worker.js'),'utf8');
const encode=value=>Buffer.from(value).toString('base64');
fs.writeFileSync(output,JSON.stringify({module:encode(compiled),worker:encode(worker),
  wasm:fs.readFileSync(wasmPath).toString('base64'),license:encode(fs.readFileSync(modulePath+'.LICENSE'))}));
