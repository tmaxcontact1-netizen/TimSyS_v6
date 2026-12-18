self.onmessage=async ({data:{model,wasm}})=>{
  try{
    const module=await createMiniSat({wasmBinary:wasm,locateFile:name=>name});
    const solver=module._timetable_solver_create();
    const deadline=Date.now()+240000;
    let variables=0;
    try{
      const adapter={
        addClause(literals){
          const pointer=module._malloc(Math.max(4,literals.length*4));
          try{
            module.HEAP32.set(literals,pointer/4);
            for(const literal of literals)variables=Math.max(variables,Math.abs(literal));
            return Boolean(module._timetable_solver_add(solver,pointer,literals.length));
          }finally{module._free(pointer);}
        },
        solve(){
          while(Date.now()<deadline){
            const status=module._timetable_solver_step(solver,4000);
            if(status===-1)return null;
            if(status===1)return Array.from({length:variables+1},(_,index)=>
              index>0&&Boolean(module._timetable_solver_value(solver,index)));
          }
          throw Error('MiniSAT found no complete timetable within its search limit.');
        }
      };
      const limits=new Map(model.limits.map(([teacher,days])=>
        [teacher,new Map(days.map(([day,max])=>[day,max??Infinity]))]));
      const result=timetableSolveExactly_(model.jobs,model.slots,limits,()=>adapter,null,null,model.caps,null,true);
      self.postMessage(result.assignment?{assignment:result.assignment,digest:model.digest}:
        {error:'MiniSAT found no complete timetable within its search limit.'});
    }finally{module._timetable_solver_destroy(solver);}
  }catch(error){self.postMessage({error:error.message||String(error)});}
};
