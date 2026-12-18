function timetableOptionResources_(job,option){
  return job.variants?.[option]?.resources||job.resources;
}

function timetableOptionStart_(job,option){
  return job.variants?.[option]?.start??option;
}

function timetableDailyWeight_(job,resource){
  return resource.startsWith('core-day|')?1:job.length;
}

function timetableMiniSatFactory_(heapBytes){
  const core=timetableMiniSatCore_(heapBytes);
  core._createTheSolver();
  let variables=0;
  return {
    addClause(literals){
      const highest=literals.reduce((maximum,literal)=>Math.max(maximum,Math.abs(literal)),variables);
      if(highest>variables){core._ensureVar(highest);variables=highest;}
      const stack=core.Runtime.stackSave();
      try{
        const address=core.allocate((literals.length+1)*4,'i32',core.ALLOC_STACK);
        for(const [index,literal] of literals.entries())core.setValue(address+index*4,literal,'i32');
        core.setValue(address+literals.length*4,0,'i32');
        return Boolean(core._addClause(address));
      }finally{core.Runtime.stackRestore(stack);}
    },
    solve(){
      if(!core._solve())return null;
      const address=core._getSolution();
      return Array.from({length:core._getNumVars()+1},(_,index)=>index>0&&core.getValue(address+index-1,'i8')===0);
    }
  };
}

function timetableCpSat_(jobs,slots,limits,caps){
  const properties=PropertiesService.getScriptProperties();
  const endpoint=properties.getProperty('TIMETABLE_STAGING_SOLVER_URL');
  const token=properties.getProperty('TIMETABLE_STAGING_SOLVER_TOKEN');
  if(!endpoint||!/^https:\/\/[^\s]+$/.test(endpoint)||!token)
    return {searchFailed:'The staging CP-SAT service is not configured.'};
  // The solver needs constraint keys, not teacher names or record metadata.
  const keys=new Map();
  const key=value=>{
    if(!keys.has(value)){
      const prefix=value.startsWith('core-day|')?'core-day|':
        value.includes('|group:')?'constraint|group:':'constraint|';
      keys.set(value,prefix+keys.size);
    }
    return keys.get(value);
  };
  const payload={jobs:jobs.map(job=>({
    ...{length:job.length,side:job.side,locked:job.locked,original:job.original,rotationKey:key(job.rotationKey)},
    rows:job.rows.map(row=>({type:row.type,title:key(row.title),rotationTerm:row.rotationTerm,
      groups:row.groups.map(key),teachers:row.teachers.map(key)})),
    teachers:job.teachers.map(key),resources:job.resources.map(key),options:job.options,
    variants:job.variants.map(variant=>({...variant,rooms:variant.rooms.map(room=>room&&key(room)),
      resources:variant.resources.map(key)})),cappedLoads:[...job.cappedLoads]
  })),slots,limits:[...limits].map(([teacher,days])=>[key(teacher),[...days].map(([day,max])=>[day,Number.isFinite(max)?max:slots.length])]),caps};
  const response=UrlFetchApp.fetch(endpoint,{method:'post',contentType:'application/json',
    headers:{Authorization:'Bearer '+token},payload:JSON.stringify(payload),muteHttpExceptions:true,followRedirects:false});
  if(response.getResponseCode()!==200)return {searchFailed:'The staging CP-SAT service could not complete the request.'};
  const result=JSON.parse(response.getContentText());
  if(result.status==='INFEASIBLE')return {infeasible:true};
  if(!['OPTIMAL','FEASIBLE'].includes(result.status))return {searchFailed:'CP-SAT found no complete timetable within its search limit.'};
  if(!Array.isArray(result.assignment)||result.assignment.length!==jobs.length)
    throw Error('CP-SAT returned an invalid lesson count.');
  return {assignment:result.assignment};
}

function timetableMatchRooms_(placements,deadline){
  const claims=new Map();
  const links=placements.map(()=>new Set());
  for(const [index,placement] of placements.entries()){
    for(const key of new Set(placement.choices.flatMap(choice=>choice.claims))){
      if(!claims.has(key))claims.set(key,[]);
      for(const other of claims.get(key)){links[index].add(other);links[other].add(index);}
      claims.get(key).push(index);
    }
  }
  const assigned=[], visited=new Set();
  for(const root of links.keys()){
    if(visited.has(root))continue;
    const component=[root], occupied=new Set();
    visited.add(root);
    for(const index of component)for(const other of links[index])if(!visited.has(other)){
      component.push(other);
      visited.add(other);
    }
    const match=remaining=>{
      if(Date.now()>=deadline)return null;
      if(!remaining.length)return true;
      let next, available;
      for(const index of remaining){
        const choices=placements[index].choices.filter(choice=>choice.claims.every(key=>!occupied.has(key)));
        if(!choices.length)return false;
        if(!available||choices.length<available.length){next=index;available=choices;}
      }
      const rest=remaining.filter(index=>index!==next);
      for(const choice of available){
        choice.claims.forEach(key=>occupied.add(key));
        assigned[next]=choice.option;
        const result=match(rest);
        if(result!==false)return result;
        choice.claims.forEach(key=>occupied.delete(key));
      }
      return false;
    };
    const matched=match(component);
    if(matched===null)return {timedOut:true};
    if(!matched)return {conflict:component.map(index=>placements[index].literal)};
  }
  return {assigned};
}

function timetableSolveExactly_(jobs,slots,limits,createSolver,coverageCell=null,maxMoved=null,caps={},maxUnplaced=null,grouped=false){
  const originalJobs=jobs;
  const members=grouped?new Map():null;
  const optionKey=(job,index)=>{
    const variant=job.variants[index];
    return JSON.stringify([variant.start,variant.rooms,[...variant.resources].sort()]);
  };
  if(grouped){
    for(const [index,job] of jobs.entries()){
      const choices=new Map(job.options.flatMap((span,option)=>span?[[optionKey(job,option),option]]:[]));
      const signature=JSON.stringify([job.rows.map(row=>[row.type,row.title,row.rotationTerm,row.groups,row.teachers]),
        job.length,job.side,job.rotationKey,[...job.teachers].sort(),[...job.cappedLoads].sort(),
        [...choices.keys()].sort(),job.locked?index:null]);
      if(!members.has(signature))members.set(signature,[]);
      members.get(signature).push({index,choices});
    }
    jobs=[...members.values()].map(group=>{
      const job=jobs[group[0].index], byStart=new Map();
      for(const option of group[0].choices.values()){
        const start=job.variants[option].start;
        if(!byStart.has(start))byStart.set(start,[]);
        byStart.get(start).push(option);
      }
      const roomChoices=[...byStart.values()];
      const representatives=roomChoices.map(options=>options[0]);
      return {...job,requiredCount:group.length,group,roomChoices,
        options:representatives.map(option=>job.options[option]),
        variants:representatives.map((option,index)=>{
          const variant=job.variants[option];
          return {...variant,resources:variant.resources.filter(resource=>
            roomChoices[index].every(other=>job.variants[other].resources.includes(resource)))};
        })};
    });
  }
  const solver=createSolver();
  const fixedLiteral=1;
  let variable=fixedLiteral, contradiction=false;
  let source='';
  solver.addClause([fixedLiteral],source);
  const add=clause=>{
    if(contradiction||clause.includes(fixedLiteral))return;
    if(!solver.addClause(clause.filter(literal=>literal!==-fixedLiteral),source))contradiction=true;
  };
  const atMost=(items,limit)=>{
    limit-=items.reduce((sum,[literal,weight])=>sum+(literal===fixedLiteral?weight:0),0);
    if(limit<0){add([]);return;}
    items=items.filter(([literal])=>Math.abs(literal)!==fixedLiteral);
    if(items.length&&items.every(([,weight])=>weight===2)){
      items=items.map(([literal])=>[literal,1]);limit=Math.floor(limit/2);
    }
    if(limit===Infinity||items.reduce((sum,item)=>sum+item[1],0)<=limit)return;
    if(limit===0){items.forEach(([literal])=>add([-literal]));return;}
    if(limit===1&&items.length<=6&&items.every(([,weight])=>weight===1)){
      for(let i=0;i<items.length;i++)for(let j=i+1;j<items.length;j++)add([-items[i][0],-items[j][0]]);
      return;
    }
    let prior=[];
    for(const [literal,weight] of items){
      if(weight>limit){add([-literal]);continue;}
      const next=Array.from({length:Math.min(limit,prior.length+weight)},()=>++variable);
      for(let i=0;i<prior.length;i++){
        add([-prior[i],next[i]]);
        if(i+weight>=limit)add([-literal,-prior[i]]);
        else add([-literal,-prior[i],next[i+weight]]);
      }
      add([-literal,next[weight-1]]);
      for(let i=1;i<next.length;i++)add([-next[i],next[i-1]]);
      prior=next;
    }
  };
  const occupied=new Map(), daily=new Map(), rotations=new Map(), ordered=new Map(), requiredPeriods=new Map(), capped=new Map();
  const roomDemand=new Map();
  const append=(map,key,value)=>{
    if(!map.has(key))map.set(key,[]);
    map.get(key).push(value);
  };
  const either=literals=>{
    if(literals.includes(fixedLiteral))return fixedLiteral;
    if(literals.length===1)return literals[0];
    const combined=++variable;
    for(const literal of literals)add([-literal,combined]);
    add([-combined,...literals]);
    return combined;
  };
  const exactCount=(literals,count)=>{
    if(literals.length<count){add([]);return;}
    if(literals.length===count){literals.forEach(literal=>add([literal]));return;}
    let prior=[];
    for(const literal of literals){
      const next=Array.from({length:Math.min(count,prior.length+1)},()=>++variable);
      for(const [i,threshold] of next.entries()){
        const previous=prior[i], lower=i===0?fixedLiteral:prior[i-1];
        add([-threshold,...(previous?[previous]:[]),literal]);
        add([-threshold,...(previous?[previous]:[]),lower]);
        if(previous)add([-previous,threshold]);
        add([-literal,-lower,threshold]);
      }
      if(prior.length===count)add([-literal,-prior[count-1]]);
      prior=next;
    }
    add([prior[count-1]]);
  };
  const all=jobs.map(job=>{
    source='Lesson · '+job.rows.map(row=>row.title+' '+row.groups.join(' ')).join(' / ');
    if(!job.maySkip)for(const resource of job.resources)
      requiredPeriods.set(resource,(requiredPeriods.get(resource)||0)+job.length*(job.requiredCount||1));
    const starts=new Map(), days=new Map(), startLiterals=[];
    const singleton=coverageCell===null&&!job.maySkip&&job.options.filter(Boolean).length===1;
    const choices=job.options.map((cells,option)=>{
      if(!cells||coverageCell!==null&&!cells.includes(coverageCell))return null;
      const literal=singleton?fixedLiteral:++variable, start=timetableOptionStart_(job,option);
      append(starts,start,literal);
      for(const cell of cells)for(const resource of timetableOptionResources_(job,option)){
        if(!job.resources.includes(resource))append(occupied,cell+'|'+resource,[literal,1]);
      }
      return literal;
    });
    for(const [start,variants] of starts){
      const literal=either(variants), option=job.options.findIndex((cells,index)=>
        cells&&timetableOptionStart_(job,index)===start);
      startLiterals.push([start,literal]);
      if(coverageCell===null&&job.options[option].some(cell=>slots[cell].start==='p8')){
        for(const [key,weight] of job.cappedLoads||[])append(capped,key,[literal,weight]);
      }
      for(const cell of job.options[option])for(const resource of job.resources)
        append(occupied,cell+'|'+resource,[literal,1]);
      append(days,slots[start].day,literal);
      if(grouped&&variants.length>1)atMost(variants.map(value=>[value,1]),1);
      if(grouped){
        const original=originalJobs[job.group[0].index];
        for(const [member,row] of original.rows.entries()){
          const acceptable=new Set(job.roomChoices[option].map(choice=>original.variants[choice].rooms[member]));
          if(acceptable.has('')||acceptable.has(undefined)||acceptable.has('gym-published'))continue;
          for(const cell of job.options[option])
            append(roomDemand,row.rotationTerm+'|'+cell,{literal,acceptable});
        }
      }
      if(job.side!==null){
        const key=job.rotationKey+':'+start;
        if(!rotations.has(key))rotations.set(key,[[],[]]);
        rotations.get(key)[job.side].push(literal);
      }
    }
    for(const [day,startsOnDay] of days){
      if(!job.teachers.length)continue;
      const literals=grouped&&job.requiredCount>1?startsOnDay:[either(startsOnDay)];
      for(const teacher of job.teachers)for(const literal of literals)
        append(daily,teacher+'|'+day,[literal,timetableDailyWeight_(job,teacher)]);
    }
    if(!grouped&&!job.locked&&!job.maySkip&&coverageCell===null){
      const signature=JSON.stringify([job.rows.map(row=>[row.title,row.rotationTerm,row.groups,row.teachers,row.roomId]),
        job.length,job.side,job.variants.flatMap((variant,index)=>job.options[index]?[[variant.start,variant.resources]]:[])]);
      if(ordered.has(signature)){
        const prior=ordered.get(signature);
        for(const [start,literal] of startLiterals)add([-literal,...prior.filter(([earlier])=>earlier<start).map(([,value])=>value)]);
      }
      ordered.set(signature,startLiterals);
    }
    return choices;
  });
  const skipped=[];
  for(const [index,options] of all.entries()){
    source='Place · '+jobs[index].rows.map(row=>row.title+' '+row.groups.join(' ')).join(' / ');
    const literals=options.filter(Boolean);
    if(jobs[index].maySkip){
      const skip=++variable;literals.push(skip);
      skipped.push([skip,jobs[index].weight]);
    }
    const required=jobs[index].requiredCount||1;
    if(required>1)exactCount(literals,required);
    else{
      if(coverageCell===null||jobs[index].locked&&literals.length)add(literals);
      atMost(literals.map(literal=>[literal,1]),1);
    }
  }
  if(skipped.length)atMost(skipped,maxUnplaced);
  if(maxMoved!=null&&coverageCell===null){
    const retained=jobs.flatMap((job,index)=>!job.locked&&job.original>=0?[[all[index][job.original],1]]:[]);
    const available=retained.filter(([literal])=>literal);
    const budget=maxMoved-(retained.length-available.length);
    if(budget<0)add([]);else atMost(available.map(([literal,weight])=>[-literal,weight]),budget);
  }
  for(const [key,load] of capped)atMost(load,caps[key.split('|')[1]]*2);
  const resourceSlots=new Map();
  for(const key of occupied.keys())append(resourceSlots,key.slice(key.indexOf('|')+1),key);
  for(const [key,occupants] of occupied){
    const resource=key.slice(key.indexOf('|')+1);
    source='Use at most once · '+key;
    atMost(occupants,1);
    source='Fill required period · '+key;
    if(coverageCell===null){
      if(requiredPeriods.get(resource)===resourceSlots.get(resource).length)add(occupants.map(([literal])=>literal));
    }else if(key.startsWith(coverageCell+'|')&&resource.includes('|group:')&&requiredPeriods.get(resource)===slots.length){
      add(occupants.map(([literal])=>literal));
    }
  }
  if(coverageCell!==null)for(const [resource,periods] of requiredPeriods){
    if(periods===slots.length&&resource.includes('|group:')&&!occupied.has(coverageCell+'|'+resource))add([]);
  }
  const coreBlocks=new Map();
  for(const job of jobs)if(!job.maySkip)for(const resource of job.teachers)if(resource.startsWith('core-day|'))
    coreBlocks.set(resource,(coreBlocks.get(resource)||0)+(job.requiredCount||1));
  const dayCount=new Set(slots.map(slot=>slot.day)).size;
  for(const [key,load] of daily){
    source='Daily teaching limit · '+key;
    const separator=key.lastIndexOf('|');
    const resource=key.slice(0,separator);
    atMost(load,limits.get(resource).get(Number(key.slice(separator+1))));
    if(coverageCell===null&&coreBlocks.get(resource)===dayCount)add(load.map(([literal])=>literal));
  }
  for(const [key,[left,right]] of rotations){
    source='Straight swap · '+key;
    left.forEach(literal=>add([-literal,...right]));
    right.forEach(literal=>add([-literal,...left]));
  }
  if(grouped){
    const byStart=new Map();
    for(const [key,[left]] of rotations)for(const literal of left)append(byStart,key.slice(key.lastIndexOf(':')+1),[literal,1]);
    for(const load of byStart.values())atMost(load,1);
    // Every set of rooms must have enough space for the lessons confined to it.
    // These cuts expose small room bottlenecks before the first complete time assignment.
    for(const demand of roomDemand.values()){
      const sets=new Map();
      const remember=set=>sets.set(JSON.stringify([...set].sort()),set);
      for(const {acceptable} of demand)if(acceptable.size>1)remember(acceptable);
      const original=[...sets.values()];
      for(const left of original)for(const right of original){
        if(left!==right&&[...left].some(room=>right.has(room)))remember(new Set([...left,...right]));
      }
      for(const rooms of sets.values()){
        const loads=new Map();
        for(const {literal,acceptable} of demand)if([...acceptable].every(room=>rooms.has(room)))
          loads.set(literal,(loads.get(literal)||0)+1);
        source='Simultaneous room capacity';
        atMost([...loads],rooms.size);
      }
    }
  }
  if(grouped){
    const deadline=Date.now()+240000;
    while(!contradiction&&Date.now()<deadline){
      const solution=solver.solve();
      if(!solution)break;
      const placements=all.flatMap((choices,index)=>{
        const job=jobs[index], original=originalJobs[job.group[0].index];
        const selected=choices.flatMap((literal,option)=>literal&&solution[literal]?[{literal,option}]:[]);
        if(selected.length!==job.group.length)throw Error('The grouped solver returned the wrong number of lesson placements.');
        return selected.map(({literal,option},offset)=>({
          literal, member:job.group[offset],
          choices:job.roomChoices[option].map(variant=>({
            option:optionKey(original,variant),
            claims:original.variants[variant].resources.filter(resource=>resource.includes('|room:')||resource.startsWith('room:'))
              .flatMap(resource=>job.options[option].map(cell=>cell+'|'+resource))
          }))
        }));
      });
      const match=timetableMatchRooms_(placements,deadline);
      if(match.timedOut)break;
      if(match.assigned){
        const assignment=Array(originalJobs.length).fill(-1);
        placements.forEach(({member},index)=>{assignment[member.index]=member.choices.get(match.assigned[index]);});
        return {assignment};
      }
      source='Room conflict in selected periods';
      add([...new Set(match.conflict)].map(literal=>-literal));
    }
    return {searchFailed:true};
  }
  if(contradiction)return {infeasible:true,witness:solver.explain?.()};
  const solution=solver.solve();
  if(!solution)return {infeasible:true,witness:solver.explain?.()};
  return coverageCell===null?{assignment:all.map(options=>options.findIndex(literal=>literal&&solution[literal]))}:{infeasible:false};
}

function timetableCoverageConflict_(jobs,slots,limits,rawOptions){
  const occupiedByMeetings=new Map();
  for(const job of jobs)if(job.locked&&job.rows.some(row=>row.type!=='class')){
    for(const cell of job.options[job.original]||[]){
      if(!occupiedByMeetings.has(cell))occupiedByMeetings.set(cell,[]);
      occupiedByMeetings.get(cell).push(job);
    }
  }
  const candidates=[...occupiedByMeetings].sort(([a],[b])=>a-b);
  const smallSolver=()=>timetableMiniSatFactory_(64*1024*1024);
  for(const [cell,meetings] of candidates){
    if(!timetableSolveExactly_(jobs,slots,limits,smallSolver,cell).infeasible)continue;
    let necessary=[...meetings];
    for(const meeting of meetings){
      const remaining=necessary.filter(job=>job!==meeting);
      const sample=jobs.flatMap((job,index)=>meetings.includes(job)&&!remaining.includes(job)?[]:
        [{...job,options:rawOptions[index]}]);
      const {eligible,bottleneck}=timetablePlacementModel_(sample,slots);
      if(bottleneck)continue;
      sample.forEach((job,index)=>{job.options=eligible[index];});
      if(timetableSolveExactly_(sample,slots,limits,smallSolver,cell).infeasible)necessary=remaining;
    }
    return {slot:slots[cell],meetings:necessary.flatMap(job=>job.rows)};
  }
  return null;
}

function timetablePlacementModel_(jobs,slots){
  const fixed=slots.map(()=>new Set());
  for(const job of jobs.filter(job=>job.locked)){
    const cells=job.options[job.original];
    if(!cells)return {bottleneck:{kind:'locked-slot',lessons:job.rows}};
    for(const cell of cells)for(const resource of timetableOptionResources_(job,job.original)){
      if(fixed[cell].has(resource))return {bottleneck:{kind:'locked-conflict',resource,lessons:job.rows}};
      fixed[cell].add(resource);
    }
  }
  const domains=jobs.map(job=>job.options.map((span,option)=>span&&(job.locked||
    span.every(cell=>timetableOptionResources_(job,option).every(resource=>!fixed[cell].has(resource))))?span:null));
  const rotations=[[],[]];
  jobs.forEach((job,index)=>{if(job.side!==null)rotations[job.side].push(index);});
  const rotationOptions=[new Map(),new Map()];
  for(const side of [0,1])for(const index of rotations[side]){
    const job=jobs[index];
    for(const [option,span] of domains[index].entries())if(span){
      const key=(job.rotationKey??job.length)+':'+timetableOptionStart_(job,option);
      if(!rotationOptions[side].has(key))rotationOptions[side].set(key,[]);
      rotationOptions[side].get(key).push(timetableOptionResources_(job,option));
    }
  }
  const eligible=domains.map((options,index)=>options.map((span,slot)=>{
    const job=jobs[index];
    if(!span||job.side===null)return span;
    const resources=new Set(timetableOptionResources_(job,slot));
    const key=(job.rotationKey??job.length)+':'+timetableOptionStart_(job,slot);
    return rotationOptions[1-job.side].get(key)?.some(peer=>peer.every(resource=>!resources.has(resource)))?span:null;
  }));
  const byResource=new Map();
  for(const [index,job] of jobs.entries()){
    if(job.maySkip)continue;
    const cells=[...new Set(eligible[index].filter(Boolean).flat())];
    if(!cells.length)return {bottleneck:{kind:'no-slot',lessons:job.rows}};
    if(job.locked)continue;
    const mandatory=timetableOptionResources_(job,eligible[index].findIndex(Boolean))
      .filter(resource=>eligible[index].every((span,option)=>!span||timetableOptionResources_(job,option).includes(resource)));
    for(const resource of mandatory){
      if(!byResource.has(resource))byResource.set(resource,[]);
      for(let period=0;period<job.length;period++)byResource.get(resource).push({index,cells});
    }
  }
  for(const [resource,periods] of byResource){
    const owner=new Int32Array(slots.length).fill(-1);
    const order=periods.map((_,index)=>index).sort((a,b)=>periods[a].cells.length-periods[b].cells.length||a-b);
    for(const index of order){
      const checked=new Set(), demand=new Set();
      function augment(period){
        demand.add(period);
        for(const cell of periods[period].cells){
          if(checked.has(cell))continue;
          checked.add(cell);
          if(owner[cell]===-1||augment(owner[cell])){
            owner[cell]=period;
            return true;
          }
        }
        return false;
      }
      if(!augment(index))return {bottleneck:{kind:'capacity',resource,required:demand.size,available:checked.size,
        lessons:[...new Set([...demand].map(period=>periods[period].index))].flatMap(job=>jobs[job].rows),
        slots:[...checked].sort((a,b)=>a-b).map(cell=>slots[cell])}};
    }
  }
  return {eligible};
}

function repairTimetableBlocks_(result, roomBlocks, parallel=null, checkOnly=false, alignTerms=false, preferExisting=false) {
  const {setup,entries}=result, rules=setup.rules||[], placed=new Map();
  const staticKinds=new Set(['slot','avoid-slot','before-break','through-after-break','after-break',
    'avoid-final','straddle-break','early-day','midday','late-day','room']);
  const hardRules=items=>items.filter(rule=>rule.mode==='required'||rule.mode==='locked');
  const unsupported=items=>hardRules(items).filter(rule=>
    (!staticKinds.has(rule.kind)&&!['pattern','daily-teaching','weekly-work','weekly-contact'].includes(rule.kind))||
    (rule.kind==='daily-teaching'&&(rule.grade||rule.group||rule.subject)));
  const unavailable=(parallel?Object.entries(parallel):[['', {rules}]]).flatMap(([term,context])=>
    unsupported(context.rules).map(rule=>(term==='second'?'Second term':term==='first'?'First term':'Current term')+
      ' · This build cannot enforce '+timetableRuleLabel_(rule)+'. Review it in Timetable Setup.'));
  if(unavailable.length)return parallel?{...result,unsupportedRules:[...new Set(unavailable)]}:result;
  const hard=hardRules(rules);
  const days=new Map(setup.days.map(day=>[day.weekday,schedulePeriods_(setup,day)]));
  const slots=[...days].flatMap(([day,periods])=>periods.map((slot,index)=>({day,start:slot.id,index})));
  const slotIndex=new Map(slots.map((slot,index)=>[slot.day+':'+slot.start,index]));
  const leaders=new Set(setup.contactLeaders||[]), daily=hard.filter(rule=>rule.kind==='daily-teaching');
  const context=entry=>parallel?.[entry.rotationTerm]||{setup,rules,roomBlocks};
  const scope=(entry,key)=>parallel?entry.rotationTerm+'|'+key:key;
  const grouped=new Map();
  const slotOrder=[...slots.entries()];
  let searchSeed=parallel?.first.searchSeed||0;
  if(searchSeed){
    for(let index=slotOrder.length-1;index>0;index--){
      searchSeed=(Math.imul(searchSeed,1664525)+1013904223)>>>0;
      const other=searchSeed%(index+1);
      [slotOrder[index],slotOrder[other]]=[slotOrder[other],slotOrder[index]];
    }
  }
  for(const entry of entries){
    const key=parallel?entry.rotationBlock:entry.linkId?'link:'+entry.linkId:'entry:'+entry.id;
    if(!grouped.has(key))grouped.set(key,[]);
    grouped.get(key).push(entry);
  }
  const jobs=[];
  const avoidedOpenings=parallel?.first.avoidedOpenings||[];
  const coreStaff=new Set(parallel?.first.handleBuild?entries.filter(row=>row.type==='class'&&
    timetableCore_(row.title,context(row).setup.coreSubjects)).flatMap(row=>
    row.teachers.map(name=>scope(row,scheduleTeacherKey_(name)))):[]);
  for(const rows of grouped.values()){
    const first=rows[0], locked=rows.some(row=>row.locked||row.type!=='class'&&!row.movableCommitment);
    if(rows.some(row=>row.length!==first.length||row.day!==first.day||row.start!==first.start))
      return parallel?{...result,unsupportedRules:['A linked block has inconsistent lengths or starting positions. Review its link in Classes.']}:result;
    const resources=rows.flatMap(row=>scheduleResources_(row).map(key=>scope(row,key)));
    const duplicate=resources.find((resource,index)=>resources.indexOf(resource)!==index);
    if(duplicate)return parallel?{...result,bottleneck:{kind:'linked-resource',resource:duplicate,lessons:rows}}:result;
    const roomOptions=rows.map(row=>locked||row.type!=='class'?[row.roomId||'']:
      context(row).roomChoices?.get(row.rotationId)||[row.roomId||'']);
    const corePatternRows=rows.filter(row=>context(row).coreDailyPattern&&row.type==='class'&&
      timetableCore_(row.title,context(row).setup.coreSubjects));
    const teachers=[...new Set([...rows.filter(row=>row.type==='class').flatMap(row=>row.teachers.map(name=>scope(row,scheduleTeacherKey_(name)))),
      ...corePatternRows.map(row=>'core-day|'+scope(row,timetablePolicyClassKey_(row)))])];
    const must=rows.map(row=>context(row).rules.filter(rule=>staticKinds.has(rule.kind)&&
      (rule.mode==='required'||rule.mode==='locked')&&timetableRuleMatches_(rule,row)));
    const preferred=rows.map(row=>context(row).rules.filter(rule=>rule.mode==='preferred'&&staticKinds.has(rule.kind)&&
      timetableRuleMatches_(rule,row)));
    const side=first.rotationSide??null, length=first.length;
    const rotationKey=length+':'+(first.rotationTeacherPair||'');
    if(side!==null)resources.push('rotation:'+rotationKey+':'+side);
    const originalStart=slotIndex.get(first.day+':'+first.start)??-1;
    const variants=[], options=[], costs=[];
    let original=-1;
    const allowBreak=rows.every(row=>timetableAllowsBreak_(context(row).rules,row));
    for(const [start,slot] of slotOrder){
      if(locked&&start!==originalStart)continue;
      if(!locked&&side!==null&&avoidedOpenings.some(opening=>opening.day===slot.day&&opening.start===slot.start&&
        rows.some(row=>row.rotationTerm==='first'&&row.groups.includes(opening.group))))continue;
      const periods=days.get(slot.day), span=scheduleSpan_(periods,slot.start,length,allowBreak);
      if(!span.length)continue;
      if(corePatternRows.length&&length===2&&span[0].run===span[1].run)continue;
      if(rows.some(row=>row.movableCommitment?.allowedDays&&!row.movableCommitment.allowedDays.includes(slot.day)))continue;
      if(rows.some(row=>row.movableCommitment&&slot.day===row.movableCommitment.day&&
        span.some(period=>row.movableCommitment.slots.includes(period.id))))continue;
      const valid=rows.map((row,i)=>roomOptions[i].flatMap(roomId=>{
        const next={...row,roomId}, local=context(row);
        if(span.some(period=>local.roomBlocks.get(roomId)?.has(slot.day+':'+period.id))||
          must[i].some(rule=>timetableRuleCost_(rule,next,slot.day,periods,span,placed,local.setup)))return [];
        const earlyCost=row.movableCommitment?span.reduce((sum,period)=>sum+Math.max(0,2-period.run),0):0;
        const chess={'English':50,'Maths':45,'Maths Essential':45,'Maths Enriched':45,'Science':35,'Arabic':30};
        const lateCoreCost=(local.handleBuild||local.classesFirst)&&row.type==='class'&&timetableCore_(row.title,local.setup.coreSubjects)?
          span.reduce((sum,period)=>sum+(chess[row.title]||30)*(period.run>=2?3:period.run),0):0;
        return [{next,cost:preferred[i].reduce((sum,rule)=>sum+
          rule.weight*timetableRuleCost_(rule,next,slot.day,periods,span,placed,local.setup),0)+earlyCost+lateCoreCost+(roomId===(row.roomId||'')?0:0.25)}];
      }));
      const cells=span.map(period=>slotIndex.get(slot.day+':'+period.id));
      const chosen=[];
      function addRooms(index,cost){
        if(index===rows.length){
          const rooms=[...new Set(chosen.filter(row=>row.roomId&&row.roomId!=='gym-published')
            .map(row=>scope(row,'room:'+row.roomId)))];
          if(start===originalStart&&chosen.every((row,i)=>row.roomId===(rows[i].roomId||'')))original=options.length;
          variants.push({start,rooms:chosen.map(row=>row.roomId),resources:[...resources,...rooms]});
          options.push(cells);costs.push(cost);
          return;
        }
        for(const option of valid[index]){
          if(chosen.some(row=>row.rotationTerm===option.next.rotationTerm&&scheduleRoomConflict_(row,option.next)))continue;
          chosen.push(option.next);addRooms(index+1,cost+option.cost);chosen.pop();
        }
      }
      addRooms(0,0);
    }
    if(!parallel&&!options.length)return result;
    const cappedLoads=new Map();
    for(const row of rows){
      const subject=/^Maths (Essential|Enriched)$/.test(row.title)?'Maths':row.title;
      if(row.type!=='class'||parallel?.first.p08Caps?.[subject]==null)continue;
      const key=row.rotationTerm+'|'+subject;
      const weight=new Set(scheduleResources_(row).filter(resource=>/^group:grade /i.test(resource))).size;
      cappedLoads.set(key,(cappedLoads.get(key)||0)+weight);
    }
    const rotation=side!==null||rows.some(row=>row.type==='class'&&/^(Drama|Music)$/.test(row.title));
    const chess={'English':50,'Maths':45,'Maths Essential':45,'Maths Enriched':45,'Science':35,'Arabic':30};
    const priority=Math.max(0,...rows.map(row=>chess[row.title]||0));
    const layer=rows.some(row=>row.type==='class'&&timetableCore_(row.title,context(row).setup.coreSubjects))?0:
      rotation&&rows.some(row=>row.teachers.some(name=>coreStaff.has(scope(row,scheduleTeacherKey_(name)))))?1:
      rotation?2:rows.some(row=>row.type!=='class'&&row.teachers.length>1)?3:
      rows.some(row=>row.type==='class')?4:5;
    jobs.push({rows,locked,original,options,costs,teachers,length,weight:rows.length*length,side,rotationKey,resources,variants,cappedLoads,layer,priority});
  }
  const backtracks=[];
  let opening=[],openingSearch;
  const layerTrace=[];
  if(parallel?.first.handleBuild){
    for(const job of jobs)job.openingOrder=searchSeed=(Math.imul(searchSeed,1664525)+1013904223)>>>0;
    jobs.sort((a,b)=>Number(b.locked)-Number(a.locked)||a.layer-b.layer||
      (a.layer===0?b.priority-a.priority||b.length-a.length:0)||a.openingOrder-b.openingOrder);
  }
  const rawOptions=parallel?jobs.map(job=>job.options):null;
  if(parallel){
    const {bottleneck,eligible}=timetablePlacementModel_(jobs,slots);
    if(bottleneck)return {...result,bottleneck};
    for(const [index,job] of jobs.entries())job.options=eligible[index];
  }
  if(checkOnly)return {...result,preflight:{blocks:jobs.length,
    tightBlocks:jobs.filter(job=>!job.locked).map(job=>({
      lesson:job.rows[0].title,group:job.rows[0].groups.join(', '),
      choices:new Set(job.options.flatMap((span,option)=>span?[timetableOptionStart_(job,option)]:[])).size
    })).sort((a,b)=>a.choices-b.choices).slice(0,12)}};
  const limits=new Map();
  for(const job of jobs)for(const teacher of job.teachers)if(!limits.has(teacher)){
    if(teacher.startsWith('core-day|')){limits.set(teacher,new Map([...days.keys()].map(day=>[day,1])));continue;}
    const [term,name]=parallel?teacher.split('|'):[null,teacher];
    const localRules=parallel?parallel[term].rules.filter(rule=>rule.kind==='daily-teaching'&&['locked','required'].includes(rule.mode)):daily;
    const localLeaders=parallel?new Set(parallel[term].setup.contactLeaders||[]):leaders;
    limits.set(teacher,new Map([...days.keys()].map(day=>[day,Math.min(Infinity,...localRules.filter(rule=>(rule.day==null||rule.day===day)&&
      (!rule.role||(rule.role==='leader')===localLeaders.has(name))&&(!rule.teacher||scheduleTeacherKey_(rule.teacher)===name))
      .map(rule=>rule.amount))])));
  }
  if(parallel?.first.groupedBuild){
    let exact;
    const browser=parallel.first.solverEngine==='minisat-wasm';
    if(browser){
      const model={jobs:jobs.map(job=>({...job,
        rows:job.rows.map(({title,type,rotationTerm,groups,teachers})=>({title,type,rotationTerm,groups,teachers})),
        cappedLoads:[...job.cappedLoads]})),slots,limits:[...limits].map(([teacher,days])=>[teacher,[...days]]),
        caps:parallel.first.p08Caps};
      const digest=Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(model)));
      const supplied=parallel.first.browserSolution;
      if(!supplied)return {...result,browserModel:JSON.stringify({...model,digest})};
      if(supplied.digest!==digest||!Array.isArray(supplied.assignment)||supplied.assignment.length!==jobs.length)
        throw Error('The timetable inputs changed. Start a new blank build.');
      exact={assignment:supplied.assignment};
    }
    try{
      if(!browser)exact=parallel.first.solverEngine==='cp-sat'?timetableCpSat_(jobs,slots,limits,parallel.first.p08Caps):
        timetableSolveExactly_(jobs,slots,limits,()=>timetableMiniSatFactory_(256*1024*1024),
        null,null,parallel.first.p08Caps,null,true);
    }catch(error){
      if(!String(error).includes('abort()'))throw error;
      return {...result,searchFailed:'The grouped solver reached its memory limit before finding a complete pair.'};
    }
    if(exact.searchFailed)return {...result,searchFailed:typeof exact.searchFailed==='string'?exact.searchFailed:
      'No complete timetable found within the search limit.'};
    if(!exact.assignment)return {...result,bottleneck:{kind:'exact-infeasible',blocks:jobs.length,lessons:[]}};
    const assigned=new Map();
    jobs.forEach((job,index)=>{
      const choice=exact.assignment[index];
      if(!Number.isInteger(choice)||!job.options[choice]||job.locked&&choice!==job.original)
        throw Error('The solver returned an invalid or unplaced block.');
      const variant=job.variants[choice];
      job.rows.forEach((row,member)=>assigned.set(row.id,{...row,...slots[variant.start],roomId:variant.rooms[member]}));
    });
    return {...result,entries:entries.map(row=>assigned.get(row.id)||row)};
  }
  let exact=null;
  if(parallel&&!preferExisting&&!parallel.first.handleBuild){
    try{exact=timetableSolveExactly_(jobs,slots,limits,timetableMiniSatFactory_,null,parallel.first.maxMoved??null,parallel.first.p08Caps);}
    catch(error){
      if(!String(error).includes('abort()'))throw error;
    }
  }
  if(exact?.infeasible){
    let coverage=null;
    try{coverage=timetableCoverageConflict_(jobs,slots,limits,rawOptions);}
    catch(error){if(!String(error).includes('abort()'))throw error;}
    return {...result,bottleneck:{kind:'exact-infeasible',coverage,blocks:jobs.length,lessons:[]}};
  }
  const owners=slots.map(()=>new Map()), dailyJobs=new Map(), assignment=jobs.map(()=>-1);
  const rotationAt=slots.map(()=>new Map()), unpaired=new Set(), dynamic=jobs.some(job=>job.side!==null);
  const p08Owners=new Map();
  const p08=span=>span?.some(cell=>slots[cell].start==='p8');
  const capFor=key=>parallel.first.p08Caps[key.split('|')[1]]*2;
  const capConflicts=(job,slot,index,conflicts)=>{
    if(!job.cappedLoads.size||!p08(job.options[slot]))return true;
    for(const [key,weight] of job.cappedLoads){
      const occupants=[...(p08Owners.get(key)||[])].filter(owner=>owner!==index&&!conflicts.has(owner));
      let excess=occupants.reduce((total,owner)=>total+jobs[owner].cappedLoads.get(key),weight)-capFor(key);
      for(const owner of occupants){
        if(excess<=0)break;
        if(jobs[owner].locked)continue;
        conflicts.add(owner);excess-=jobs[owner].cappedLoads.get(key);
      }
      if(excess>0)return false;
    }
    return true;
  };
  const capFits=(job,slot)=>{
    if(!job.cappedLoads.size||!p08(job.options[slot]))return true;
    return [...job.cappedLoads].every(([key,weight])=>
      [...(p08Owners.get(key)||[])].reduce((total,owner)=>total+jobs[owner].cappedLoads.get(key),weight)<=capFor(key));
  };
  const counterpart=(job,slot)=>rotationAt[timetableOptionStart_(job,slot)].get(job.rotationKey+':'+(1-job.side));
  const dayJobs=(teacher,day)=>{
    const key=teacher+'|'+day;
    if(!dailyJobs.has(key))dailyJobs.set(key,new Set());
    return dailyJobs.get(key);
  };
  function place(index,next){
    const job=jobs[index], previous=assignment[index];
    if(previous>=0){
      if(job.cappedLoads.size&&p08(job.options[previous]))for(const key of job.cappedLoads.keys())p08Owners.get(key)?.delete(index);
      if(job.side!==null){
        const peer=counterpart(job,previous);
        if(peer!==undefined)unpaired.add(peer);
        unpaired.delete(index);
        rotationAt[timetableOptionStart_(job,previous)].delete(job.rotationKey+':'+job.side);
      }
      for(const cell of job.options[previous])for(const resource of timetableOptionResources_(job,previous))owners[cell].delete(resource);
      for(const teacher of job.teachers)dayJobs(teacher,slots[timetableOptionStart_(job,previous)].day).delete(index);
    }
    assignment[index]=next;
    if(next>=0){
      if(job.cappedLoads.size&&p08(job.options[next]))for(const key of job.cappedLoads.keys()){
        if(!p08Owners.has(key))p08Owners.set(key,new Set());
        p08Owners.get(key).add(index);
      }
      if(job.side!==null){
        const peer=counterpart(job,next);
        if(peer===undefined)unpaired.add(index);
        else unpaired.delete(peer);
        rotationAt[timetableOptionStart_(job,next)].set(job.rotationKey+':'+job.side,index);
      }
      for(const cell of job.options[next])for(const resource of timetableOptionResources_(job,next))owners[cell].set(resource,index);
      for(const teacher of job.teachers)dayJobs(teacher,slots[timetableOptionStart_(job,next)].day).add(index);
    }
  }
  const initial=[...jobs.entries()];
  if(parallel)initial.sort(([,a],[,b])=>Number(b.locked)-Number(a.locked));
  const dailyFits=(job,slot)=>job.teachers.every(teacher=>{
    const day=slots[timetableOptionStart_(job,slot)].day;
    const load=[...dayJobs(teacher,day)].reduce((count,owner)=>count+timetableDailyWeight_(jobs[owner],teacher),timetableDailyWeight_(job,teacher));
    return load<=limits.get(teacher).get(day);
  });
  if(parallel?.first.witnessOnly){
    const key=row=>JSON.stringify([row.type,row.title,[...row.groups].sort(),row.teachers.map(scheduleTeacherKey_).sort(),row.length]);
    const reference={first:new Map(),second:new Map()};
    for(const term of ['first','second'])for(const row of parallel[term].witnessEntries||[]){
      const id=key(row),list=reference[term].get(id)||[];
      list.push(row);reference[term].set(id,list);
    }
    const missing=[];
    const model=jobs.map(job=>{
      const options=job.options.map((span,option)=>{
        if(!span)return null;
        const slot=slots[timetableOptionStart_(job,option)];
        const rooms=job.variants[option].rooms;
        return job.rows.every((row,index)=>(reference[row.rotationTerm].get(key(row))||[]).some(entry=>
          entry.day===slot.day&&entry.start===slot.start&&(entry.roomId||'')===rooms[index]))?span:null;
      });
      if(!options.some(Boolean))missing.push(job.rows.map(row=>({term:row.rotationTerm,subject:row.title,groups:row.groups,
        saved:(reference[row.rotationTerm].get(key(row))||[]).map(row=>[row.day,row.start,row.roomId])})));
      return {...job,options};
    });
    if(missing.length)return {...result,witness:{passed:false,blocks:jobs.length,unmatched:missing}};
    const checked=timetableSolveExactly_(model,slots,limits,()=>timetableMiniSatFactory_(64*1024*1024),null,null,parallel.first.p08Caps);
    return {...result,witness:{passed:Boolean(checked.assignment),blocks:jobs.length,unmatched:[],
      reason:checked.infeasible?'Saved placements violate a shared slot, workload, pattern or P08 constraint.':''}};
  }
  if(exact?.assignment)exact.assignment.forEach((option,index)=>place(index,option));
  for(const [index,job] of initial)if(!exact&&job.options[job.original]){
    if(job.options[job.original].some(cell=>timetableOptionResources_(job,job.original).some(resource=>owners[cell].has(resource)))){
      if(!parallel||job.locked)return result;
      continue;
    }
    if(parallel&&!dailyFits(job,job.original))continue;
    place(index,job.original);
  }
  const blankBuild=parallel&&jobs.every(job=>job.locked||job.original<0);
  if(blankBuild&&jobs.filter(job=>!job.locked).length<=22){
    const pending=jobs.flatMap((job,index)=>assignment[index]<0?[index]:[]);
    let nodes=0, limitReached=false;
    const open=(job,slot)=>dailyFits(job,slot)&&job.options[slot].every(cell=>
      timetableOptionResources_(job,slot).every(resource=>!owners[cell].has(resource)));
    function search(queue){
      if(!queue.length)return !unpaired.size;
      if(++nodes>12000){limitReached=true;return false;}
      let selected, options;
      for(const index of queue){
        const job=jobs[index], choices=job.options.flatMap((span,slot)=>span&&open(job,slot)?[slot]:[]);
        if(!choices.length)return false;
        if(!options||choices.length<options.length){selected=index;options=choices;}
      }
      const job=jobs[selected], rest=queue.filter(index=>index!==selected);
      options.sort((a,b)=>job.costs[a]-job.costs[b]||a-b);
      for(const slot of options){
        place(selected,slot);
        if(search(rest))return true;
        place(selected,-1);
        if(limitReached)break;
      }
      return false;
    }
    if(!search(pending)&&!limitReached)return {...result,bottleneck:{kind:'exhausted',lessons:pending.flatMap(index=>jobs[index].rows)}};
  }
  if(blankBuild){
    const open=(job,option)=>dailyFits(job,option)&&capFits(job,option)&&job.options[option].every(cell=>
      timetableOptionResources_(job,option).every(resource=>!owners[cell].has(resource)));
    const traceJobs=parallel.first.traceGroup?initial.filter(([,job])=>job.rows.some(row=>
      row.rotationTerm==='first'&&row.title==='English'&&row.groups.includes(parallel.first.traceGroup))):[];
    const availability=()=>new Map(traceJobs.filter(([index])=>assignment[index]<0).map(([index,job])=>[index,
      new Set(job.options.flatMap((span,option)=>span&&open(job,option)?[timetableOptionStart_(job,option)]:[])).size]));
    const commit=(index,option)=>{
      const before=availability();place(index,option);
      for(const [target,count] of availability())if(!count&&before.get(target)>0){
        const chosen=slots[timetableOptionStart_(jobs[index],option)];
        layerTrace.push({layer:jobs[index].layer+1,lesson:jobs[index].rows[0].title,groups:jobs[index].rows[0].groups,
          day:chosen.day,start:chosen.start,remainingBefore:before.get(target)});
      }
    };
    const placeLayer=(layer)=>{
      for(const [index,job] of initial){
        if(job.layer!==layer||assignment[index]>=0||job.side!==null)continue;
        const choices=job.options.flatMap((span,option)=>span&&open(job,option)?[option]:[]);
        choices.sort((a,b)=>job.costs[a]-job.costs[b]||a-b);
        if(choices.length)commit(index,choices[0]);
      }
    };
    const opposing=new Map();
    for(const [index,job] of jobs.entries())if(job.side===1){
      for(const [option,span] of job.options.entries())if(span){
        const key=(job.rotationKey??job.length)+':'+timetableOptionStart_(job,option);
        if(!opposing.has(key))opposing.set(key,[]);
        opposing.get(key).push([index,option]);
      }
    }
    const constrained=job=>new Set(job.options.flatMap((span,option)=>span?[timetableOptionStart_(job,option)]:[])).size;
    const anchors=initial.filter(([index,job])=>job.side===0&&assignment[index]<0)
      .sort(([,a],[,b])=>constrained(a)-constrained(b));
    const placeAnchor=([index,job],dependentOnly=false)=>{
      let bestPair;
      for(const [option,span] of job.options.entries()){
        if(!span||!open(job,option))continue;
        const start=timetableOptionStart_(job,option);
        place(index,option);
        for(const [peer,alternative] of opposing.get(job.rotationKey+':'+start)||[]){
          if(assignment[peer]>=0||!open(jobs[peer],alternative))continue;
          if(dependentOnly&&job.layer!==1&&jobs[peer].layer!==1)continue;
          const score=job.costs[option]+jobs[peer].costs[alternative]+owners[start].size*0.25;
          if(!bestPair||score<bestPair.score)bestPair={option,peer,alternative,score};
        }
        place(index,-1);
      }
      if(bestPair){commit(index,bestPair.option);commit(bestPair.peer,bestPair.alternative);}
    };
    if(parallel.first.handleBuild){
      placeLayer(0);
      anchors.forEach(anchor=>placeAnchor(anchor,true));
      placeLayer(1);
      placeLayer(2);
    }
    anchors.filter(([index])=>assignment[index]<0).forEach(anchor=>placeAnchor(anchor));
    if(parallel.first.handleBuild&&jobs.some((job,index)=>job.side!==null&&assignment[index]<0)){
      const included=initial.filter(([index,job])=>job.side!==null||assignment[index]>=0);
      const rotationModel=included.map(([index,job])=>job.side!==null?job:{...job,locked:true,original:assignment[index],
        options:job.options.map((span,option)=>option===assignment[index]?span:null)});
      const {eligible}=timetablePlacementModel_(rotationModel,slots);
      if(eligible){
        rotationModel.forEach((job,index)=>{job.options=eligible[index];});
        try{
          const optimized=timetableSolveExactly_(rotationModel,slots,limits,()=>timetableMiniSatFactory_(48*1024*1024),
            null,null,parallel.first.p08Caps);
          if(optimized.assignment){
            for(const [index,job] of included)if(job.side!==null)place(index,-1);
            for(const [offset,[index,job]] of included.entries())if(job.side!==null)place(index,optimized.assignment[offset]);
          }
        }catch(error){if(!String(error).includes('abort()'))throw error;}
      }
    }
    if(parallel.first.handleBuild){
      for(const [index,job] of jobs.entries())job.reserved=job.side!==null&&assignment[index]>=0&&
        counterpart(job,assignment[index])!==undefined;
      opening=jobs.flatMap((job,index)=>{
        if(job.side!==0||!job.reserved)return [];
        const option=assignment[index],slot=slots[timetableOptionStart_(job,option)];
        const peer=jobs[counterpart(job,option)];
        return [{day:slot.day,start:slot.start,length:job.length,groups:[job,peer].flatMap(item=>
          item.rows.filter(row=>row.rotationTerm==='first').flatMap(row=>row.groups)).sort()}];
      }).sort((a,b)=>a.day-b.day||a.start.localeCompare(b.start,undefined,{numeric:true})||
        a.groups.join().localeCompare(b.groups.join()));
      if(parallel.first.openingOnly)return {...result,opening};
      placeLayer(3);
      placeLayer(4);
      placeLayer(5);
    }
    const queue=initial.filter(([index])=>assignment[index]<0).map(([index,job])=>({index,job,
      options:job.options.flatMap((span,slot)=>span?[slot]:[])}))
      .sort((a,b)=>a.options.length-b.options.length||b.job.length-a.job.length||b.job.resources.length-a.job.resources.length);
    for(const {index,job,options} of queue){
      const choices=options.filter(slot=>open(job,slot));
      choices.sort((a,b)=>job.costs[a]-job.costs[b]||owners[timetableOptionStart_(job,a)].size-owners[timetableOptionStart_(job,b)].size||a-b);
      if(choices.length)commit(index,choices[0]);
    }
  }
  const missing=new Set(jobs.flatMap((job,index)=>assignment[index]<0?[index]:[]));
  const weight=()=>[...missing].reduce((sum,index)=>sum+jobs[index].weight,0)+
    [...unpaired].reduce((sum,index)=>sum+jobs[index].weight*0.7,0);
  const missedCore=()=>parallel?.first.handleBuild?[...missing].reduce((sum,index)=>
    sum+(jobs[index].layer===0?jobs[index].priority*jobs[index].length:0),0):0;
  let best=[...assignment], bestWeight=weight(), seed=(572031+searchSeed)>>>0;
  let bestCore=missedCore();
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const tabu=jobs.map(job=>new Int32Array(job.options.length));
  const searchSteps=parallel?.first.handleBuild?60000:460000;
  for(let step=0;bestWeight&&step<searchSteps;step++){
    if(step%20000===19999){
      jobs.forEach((_,index)=>place(index,-1));
      missing.clear();
      best.forEach((slot,index)=>{place(index,slot);if(slot<0)missing.add(index);});
    }
    const remaining=unpaired.size&&(!missing.size||random()<0.30)?unpaired:missing;
    const index=[...remaining][Math.floor(random()*remaining.size)], job=jobs[index];
    let choice=null;
    for(const [slot,span] of job.options.entries()){
      if(!span||assignment[index]===slot)continue;
      const conflicts=new Set();
      let blocked=false;
      for(const cell of span)for(const resource of timetableOptionResources_(job,slot)){
        const owner=owners[cell].get(resource);
        if(owner!==undefined&&owner!==index)conflicts.add(owner);
      }
      if([...conflicts].some(owner=>jobs[owner].locked||jobs[owner].reserved))continue;
      for(const teacher of job.teachers){
        const day=slots[timetableOptionStart_(job,slot)].day, limit=limits.get(teacher).get(day);
        if(!Number.isFinite(limit))continue;
        const retained=[...dayJobs(teacher,day)].filter(owner=>owner!==index&&!conflicts.has(owner));
        let excess=retained.reduce((sum,owner)=>sum+timetableDailyWeight_(jobs[owner],teacher),timetableDailyWeight_(job,teacher))-limit;
        for(const owner of retained.filter(owner=>!jobs[owner].locked&&!jobs[owner].reserved).sort((a,b)=>jobs[a].weight-jobs[b].weight)){
          if(excess<=0)break;
          conflicts.add(owner);excess-=timetableDailyWeight_(jobs[owner],teacher);
        }
        if(excess>0){blocked=true;break;}
      }
      if(blocked||!capConflicts(job,slot,index,conflicts)||[...conflicts].some(owner=>jobs[owner].reserved))continue;
      const cost=[...conflicts].reduce((sum,owner)=>sum+jobs[owner].weight+
        (parallel?.first.handleBuild&&jobs[owner].layer===0?jobs[owner].priority/100:0),0);
      const noise=step%20000<5000?0.7:step%20000<14000?2.7:6;
      let pairingCost=0;
      if(dynamic){
        const peer=job.side===null?undefined:counterpart(job,slot);
        if(job.side!==null)pairingCost+=peer!==undefined&&!conflicts.has(peer)?-1.5:0.8;
        for(const owner of conflicts){
          const displaced=jobs[owner];
          if(displaced.side===null)continue;
          const mate=counterpart(displaced,assignment[owner]);
          if(mate!==undefined&&!conflicts.has(mate)&&mate!==index&&mate!==peer)pairingCost+=1;
        }
      }
      const score=cost+pairingCost+(slot===job.original?0:0.08)+random()*noise+(tabu[index][slot]>step?2.2:0);
      if(!choice||score<choice.score)choice={slot,conflicts,score};
    }
    if(!choice){if(dynamic)continue;break;}
    for(const owner of choice.conflicts){
      tabu[owner][assignment[owner]]=step+24+Math.floor(random()*44);
      place(owner,-1);missing.add(owner);
    }
    if(assignment[index]>=0)place(index,-1);
    place(index,choice.slot);missing.delete(index);
    const count=weight();
    if(count<bestWeight||count===bestWeight&&missedCore()<bestCore){best=[...assignment];bestWeight=count;bestCore=missedCore();}
  }
  const rotationDiagnostics=[];
  let repairAlternatives;
  if(parallel&&bestWeight){
    jobs.forEach((_,index)=>place(index,-1));
    best.forEach((slot,index)=>place(index,slot));
    function alternatives(index,protectedJobs){
      const job=jobs[index], options=[];
      for(const [slot,span] of job.options.entries()){
        if(!span)continue;
        const conflicts=new Map();
        const add=(owner,resource)=>{
          if(!conflicts.has(owner))conflicts.set(owner,new Set());
          conflicts.get(owner).add(resource);
        };
        for(const cell of span)for(const resource of timetableOptionResources_(job,slot)){
          const owner=owners[cell].get(resource);
          if(owner!==undefined&&owner!==index)add(owner,resource);
        }
        let hard=false;
        const blocked=owner=>jobs[owner].locked||jobs[owner].side!==null||protectedJobs.has(owner);
        for(const teacher of job.teachers){
          const day=slots[timetableOptionStart_(job,slot)].day;
          const retained=[...dayJobs(teacher,day)].filter(owner=>owner!==index&&!conflicts.has(owner));
          let excess=retained.reduce((count,owner)=>count+timetableDailyWeight_(jobs[owner],teacher),timetableDailyWeight_(job,teacher))-limits.get(teacher).get(day);
          for(const owner of retained.filter(owner=>!blocked(owner)).sort((a,b)=>jobs[a].weight-jobs[b].weight)){
            if(excess<=0)break;
            add(owner,teacher+' daily limit');excess-=timetableDailyWeight_(jobs[owner],teacher);
          }
          if(excess>0){hard=true;for(const owner of retained)add(owner,teacher+' daily limit');}
        }
        const capOwners=new Set(conflicts.keys());
        if(!capConflicts(job,slot,index,capOwners))hard=true;
        for(const owner of capOwners)if(!conflicts.has(owner))add(owner,'P08 Subject Cap');
        options.push({slot,conflicts,hard:hard||[...conflicts.keys()].some(blocked)});
      }
      return options.sort((a,b)=>Number(a.hard)-Number(b.hard)||a.conflicts.size-b.conflicts.size||
        (job.rows[0].title==='English'?Number([...b.conflicts.keys()].some(owner=>jobs[owner].rows[0].title==='Arabic'))-
          Number([...a.conflicts.keys()].some(owner=>jobs[owner].rows[0].title==='Arabic')):0)||
        job.costs[a.slot]-job.costs[b.slot]||a.slot-b.slot);
    }
    repairAlternatives=alternatives;
    let nodes=0;
    function insert(queue,protectedJobs,remaining){
      if(!queue.length)return true;
      if(++nodes>2200)return false;
      const [index,...rest]=queue;
      if(assignment[index]>=0)return insert(rest,protectedJobs,remaining);
      for(const option of alternatives(index,protectedJobs).filter(option=>!option.hard&&option.conflicts.size<=remaining).slice(0,9)){
        const displaced=[...option.conflicts.keys()].map(owner=>[owner,assignment[owner]]);
        displaced.forEach(([owner])=>place(owner,-1));
        place(index,option.slot);protectedJobs.add(index);
        if(insert([...rest,...displaced.map(([owner])=>owner)],protectedJobs,remaining-displaced.length))return true;
        protectedJobs.delete(index);place(index,-1);
        displaced.forEach(([owner,slot])=>place(owner,slot));
      }
      return false;
    }
    for(const depth of [2,4,6,9]){
      for(const [index,slot] of assignment.entries())if(slot<0&&jobs[index].side===null){
        nodes=0;insert([index],new Set(),depth);
      }
      if(assignment.every(slot=>slot>=0))break;
    }
    if(parallel.first.handleBuild){
      for(const [index,job] of jobs.entries()){
        if(job.side!==0||assignment[index]>=0)continue;
        const repairs=[];
        for(const left of alternatives(index,new Set()).filter(option=>!option.hard)){
          const start=timetableOptionStart_(job,left.slot);
          const resources=new Set(timetableOptionResources_(job,left.slot));
          for(const [peer,other] of jobs.entries()){
            if(other.side!==1||assignment[peer]>=0||other.rotationKey!==job.rotationKey)continue;
            for(const right of alternatives(peer,new Set()).filter(option=>!option.hard&&
              timetableOptionStart_(other,option.slot)===start&&
              timetableOptionResources_(other,option.slot).every(resource=>!resources.has(resource)))){
              repairs.push({peer,left:left.slot,right:right.slot,
                displaced:[...new Set([...left.conflicts.keys(),...right.conflicts.keys()])]});
            }
          }
        }
        repairs.sort((a,b)=>a.displaced.length-b.displaced.length||job.costs[a.left]-job.costs[b.left]);
        for(const repair of repairs.slice(0,24)){
          const removed=repair.displaced.map(owner=>[owner,assignment[owner]]);
          removed.forEach(([owner])=>place(owner,-1));
          place(index,repair.left);
          const peer=jobs[repair.peer];
          const fits=dailyFits(peer,repair.right)&&capFits(peer,repair.right);
          if(fits){
            place(repair.peer,repair.right);nodes=0;
            if(insert(repair.displaced,new Set([index,repair.peer]),6))break;
            place(repair.peer,-1);
          }
          place(index,-1);
          removed.forEach(([owner,slot])=>place(owner,slot));
        }
      }
    }
    const cohorts=jobs.map(job=>[...new Set(job.resources.flatMap(resource=>{
      const name=resource.split('|').at(-1);
      return /^group:grade \d+ \d+[ab]$/.test(name)?[name.slice(0,-1)]:[];
    }))]);
    function refill(neighborhood){
      const restore=neighborhood.map(index=>[index,assignment[index]]);
      restore.forEach(([index])=>place(index,-1));
      let searched=0;
      function search(queue){
        if(!queue.length)return true;
        if(++searched>420)return false;
        let chosen, options;
        for(const index of queue){
          const job=jobs[index], available=job.options.flatMap((span,slot)=>span&&dailyFits(job,slot)&&capFits(job,slot)&&
            span.every(cell=>timetableOptionResources_(job,slot).every(resource=>!owners[cell].has(resource)))?[slot]:[]);
          if(!available.length)return false;
          if(!options||available.length<options.length){chosen=index;options=available;}
        }
        const prev=restore.find(([index])=>index===chosen)[1], remaining=queue.filter(index=>index!==chosen);
        options.sort((a,b)=>Number(b===prev)-Number(a===prev)||jobs[chosen].costs[a]-jobs[chosen].costs[b]||a-b);
        for(const slot of options){
          place(chosen,slot);
          if(search(remaining))return true;
          place(chosen,-1);
          if(searched>420)break;
        }
        return false;
      }
      if(search(neighborhood))return true;
      restore.forEach(([index,slot])=>place(index,slot));
      return false;
    }
    for(const [index,slot] of assignment.entries())if(slot<0&&jobs[index].length===1&&jobs[index].side===null){
      for(const candidate of alternatives(index,new Set()).filter(option=>!option.hard).slice(0,5)){
        const blockers=[...candidate.conflicts.keys()];
        const affected=new Set([...cohorts[index],...blockers.flatMap(owner=>cohorts[owner])]);
        const movable=jobs.flatMap((job,owner)=>assignment[owner]>=0&&!job.locked&&job.side===null&&job.length===1&&cohorts[owner].length===1&&
          affected.has(cohorts[owner][0])?[owner]:[]);
        const neighborhood=[...new Set([index,...blockers,...movable])];
        if(neighborhood.length<=80&&refill(neighborhood))break;
      }
    }
    const remaining=jobs.flatMap((job,index)=>assignment[index]<0?[index]:[]);
    if(remaining.length&&remaining.length<=6&&!unpaired.size){
      const belongs=(job,term)=>job.rows.every(row=>row.rotationTerm===term);
      for(const term of ['first','second']){
        const pending=remaining.filter(index=>belongs(jobs[index],term));
        if(!pending.length)continue;
        const affected=new Set(pending.flatMap(index=>cohorts[index]));
        const movable=job=>!job.locked&&job.side===null&&belongs(job,term);
        const local=jobs.flatMap((job,index)=>movable(job)?[index]:[]);
        for(const narrow of [true,false]){
          const active=new Set(local.filter(index=>!narrow||cohorts[index].some(cohort=>affected.has(cohort))));
          if(pending.some(index=>!active.has(index)))continue;
          for(const index of pending)for(const option of alternatives(index,new Set()).filter(item=>!item.hard).slice(0,3))
            for(const owner of option.conflicts.keys())if(movable(jobs[owner]))active.add(owner);
          const included=jobs.flatMap((job,index)=>active.has(index)||assignment[index]>=0?[index]:[]);
          const modelJobs=included.map(index=>active.has(index)?jobs[index]:
            {...jobs[index],locked:true,original:assignment[index],options:jobs[index].options.map((span,slot)=>slot===assignment[index]?span:null)});
          const model=timetablePlacementModel_(modelJobs,slots);
          if(model.bottleneck)continue;
          try{
            const restricted=modelJobs.map((job,index)=>({...job,options:model.eligible[index]}));
            const repaired=timetableSolveExactly_(restricted,slots,limits,()=>timetableMiniSatFactory_(96*1024*1024),
              null,null,parallel.first.p08Caps);
            if(!repaired.assignment)continue;
            included.forEach(index=>place(index,-1));
            included.forEach((index,row)=>place(index,repaired.assignment[row]));
            break;
          }catch(error){if(!String(error).includes('abort()'))throw error;}
        }
      }
    }
    best=[...assignment];
    bestWeight=jobs.reduce((sum,job,index)=>sum+(best[index]<0?job.weight:0),0)+unpaired.size;
  }
  if(!bestWeight&&parallel?.first.maxMoved==null&&rules.some(rule=>rule.mode==='preferred'&&staticKinds.has(rule.kind))){
    jobs.forEach((_,index)=>place(index,-1));
    best.forEach((slot,index)=>place(index,slot));
    for(let pass=0;pass<4;pass++){
      let improved=false;
      const priority=jobs.map((job,index)=>[index,job]).sort(([,a],[,b])=>
        Number(b.rows[0].type==='class')-Number(a.rows[0].type==='class')||
        Number(b.rows[0].teachers.length>1)-Number(a.rows[0].teachers.length>1));
      for(const [index,job] of priority){
        const from=assignment[index];
        if(job.locked||job.side!==null||!job.costs[from])continue;
        for(const [to,span] of job.options.entries()){
          if(!span||job.costs[to]>=job.costs[from])continue;
          const conflicts=new Set(span.flatMap(cell=>timetableOptionResources_(job,to).map(resource=>owners[cell].get(resource)))
            .filter(owner=>owner!==undefined&&owner!==index));
          if(conflicts.size>1)continue;
          const [other]=conflicts, swap=jobs[other], otherFrom=assignment[other];
          if(swap&&(swap.locked||swap.side!==null))continue;
          place(index,-1);
          if(swap)place(other,-1);
          const open=(item,slot)=>capFits(item,slot)&&item.options[slot].every(cell=>
            timetableOptionResources_(item,slot).every(resource=>!owners[cell].has(resource)));
          const fits=(item,slot)=>item.teachers.every(teacher=>{
            const day=slots[timetableOptionStart_(item,slot)].day;
            return [...dayJobs(teacher,day)].reduce((sum,owner)=>sum+timetableDailyWeight_(jobs[owner],teacher),0)<=limits.get(teacher).get(day);
          });
          if(open(job,to))place(index,to);
          if(assignment[index]===to&&fits(job,to)){
            if(swap){
              const budget=job.costs[from]+swap.costs[otherFrom]-job.costs[to];
              for(const [relocation,span] of swap.options.entries()){
                if(!span||swap.costs[relocation]>=budget||!open(swap,relocation))continue;
                place(other,relocation);
                if(fits(swap,relocation))break;
                place(other,-1);
              }
            }
            if(!swap||assignment[other]>=0){improved=true;break;}
          }
          place(index,-1);
          if(swap)place(other,-1);
          place(index,from);
          if(swap)place(other,otherFrom);
        }
      }
      if(!improved)break;
    }
    best=[...assignment];
  }
  const earlyCoreBlockers={}, earlyCoreExamples=[];
  if(!bestWeight&&parallel?.first.classesFirst&&parallel.first.maxMoved==null){
    jobs.forEach((_,index)=>place(index,-1));
    best.forEach((slot,index)=>place(index,slot));
    const lateCells=slots.map(slot=>days.get(slot.day)[slot.index].run>=2);
    const lateByJob=new Map(jobs.map(job=>{
      const core=job.rows.filter(row=>row.type==='class'&&timetableCore_(row.title,context(row).setup.coreSubjects))
        .reduce((sum,row)=>sum+(context(row).lateCoreWeights?.[row.title]??1),0);
      return [job,job.options.map(span=>span&&core*span.reduce((sum,cell)=>sum+Number(lateCells[cell]),0))];
    }));
    const late=(job,option)=>lateByJob.get(job)[option];
    const blockers=(job,option,index)=>new Set(job.options[option].flatMap(cell=>
      timetableOptionResources_(job,option).map(resource=>owners[cell].get(resource)))
      .filter(owner=>owner!==undefined&&owner!==index));
    const fixed=index=>jobs[index].locked||jobs[index].side!==null;
    const lateCore=()=>jobs.map((job,index)=>({job,index,amount:late(job,assignment[index])}))
      .filter(row=>row.amount&&!fixed(row.index)).sort((a,b)=>b.amount-a.amount);
    const earlier=(job,index)=>job.options.flatMap((span,option)=>span&&late(job,option)<late(job,assignment[index])?
      [{option,owners:[...blockers(job,option,index)]}]:[]).sort((a,b)=>
      a.owners.length-b.owners.length||job.costs[a.option]-job.costs[b.option]);
    for(let pass=0;pass<5;pass++){
      let improved=false;
      for(const {job,index} of lateCore()){
        const from=assignment[index];
        for(const {option,owners:displaced} of earlier(job,index)){
          if(displaced.length>4||displaced.some(fixed))continue;
          const previous=displaced.map(owner=>[owner,assignment[owner]]);
          const budget=late(job,from)+previous.reduce((sum,[owner,slot])=>sum+late(jobs[owner],slot),0)-late(job,option)-1;
          place(index,-1);
          previous.forEach(([owner])=>place(owner,-1));
          let nodes=0;
          const refill=(pending,remaining,protectedJobs,depth)=>{
            if(!pending.length)return true;
            if(++nodes>110)return false;
            const ranked=pending.map(owner=>{
              const other=jobs[owner];
              const options=other.options.flatMap((span,slot)=>{
                if(!span) return [];
                const displaced=[...blockers(other,slot,owner)];
                if(displaced.length>depth||displaced.some(item=>fixed(item)||protectedJobs.has(item)))return [];
                const restore=displaced.map(item=>[item,assignment[item]]);
                const balance=remaining-late(other,slot)+restore.reduce((sum,[item,original])=>sum+late(jobs[item],original),0);
                return balance>=0?[{slot,restore,balance}]:[];
              });
              return {owner,other,options};
            }).sort((a,b)=>a.options.length-b.options.length);
            const {owner,other,options}=ranked[0];
            protectedJobs.add(owner);
            for(const {slot,restore,balance} of options.sort((a,b)=>a.restore.length-b.restore.length||
              b.balance-a.balance||other.costs[a.slot]-other.costs[b.slot]).slice(0,10)){
              restore.forEach(([item])=>place(item,-1));
              if(dailyFits(other,slot)){
                place(owner,slot);
                if(refill([...pending.filter(item=>item!==owner),...restore.map(([item])=>item)],
                  balance,protectedJobs,depth-restore.length))return true;
                place(owner,-1);
              }
              restore.forEach(([item,original])=>place(item,original));
            }
            protectedJobs.delete(owner);
            return false;
          };
          if(dailyFits(job,option)){
            place(index,option);
            if(refill(displaced,budget,new Set([index]),3)){improved=true;break;}
            place(index,-1);
          }
          place(index,from);
          previous.forEach(([owner,slot])=>place(owner,slot));
        }
      }
      if(!improved)break;
    }
    for(const {job,index} of lateCore()){
      const choices=earlier(job,index);
      const reason=!choices.length?'No legal earlier slot under the lesson rules':
        choices.every(choice=>choice.owners.some(fixed))?'Every earlier option hits a locked placement or rotation':
        'Earlier options require a wider exchange or would exceed a daily teaching limit';
      const coreRows=job.rows.filter(row=>row.type==='class'&&timetableCore_(row.title,context(row).setup.coreSubjects)).length;
      earlyCoreBlockers[reason]=(earlyCoreBlockers[reason]||0)+coreRows*
        job.options[assignment[index]].reduce((sum,cell)=>sum+Number(lateCells[cell]),0);
      if(earlyCoreExamples.length<12){
        const candidate=choices.find(choice=>!choice.owners.some(fixed))||choices[0];
        const label=row=>row.title+' · '+row.groups.join(', ');
        const slot=candidate&&slots[timetableOptionStart_(job,candidate.option)];
        const conflicts=candidate?.owners.map(owner=>[...new Set(jobs[owner].rows.map(label))].join(' / '))||[];
        earlyCoreExamples.push({lesson:label(job.rows[0]),day:slot?.day,start:slot?.start,conflicts,reason});
      }
    }
    best=[...assignment];
  }
  if(preferExisting&&!bestWeight){
    jobs.forEach((_,index)=>place(index,-1));
    best.forEach((slot,index)=>place(index,slot));
    const cohorts=new Map(), optionsByStart=new Map();
    for(const [index,job] of jobs.entries()){
      if(job.locked||job.side!==null||job.length!==1||job.rows.length!==1||job.rows[0].type!=='class')continue;
      const cohort=job.resources.filter(resource=>resource.includes('|group:')).sort();
      if(!cohort.length)continue;
      const key=JSON.stringify([job.length,cohort]);
      if(!cohorts.has(key))cohorts.set(key,[]);
      cohorts.get(key).push(index);
      optionsByStart.set(index,new Map(job.options.flatMap((span,slot)=>span?[[timetableOptionStart_(job,slot),slot]]:[])));
    }
    const quality=(index,option)=>{
      const job=jobs[index],term=job.rows[0].rotationTerm;
      if(!timetableCore_(job.rows[0].title,parallel[term].setup.coreSubjects))return 0;
      return job.options[option].reduce((cost,cell)=>{
        const slot=slots[cell],periods=days.get(slot.day), late=periods[slot.index].run>=2;
        return cost+(slot.start==='p8'?10000:0)+(late?100:0)+slot.index;
      },0);
    };
    const tryCycle=indices=>{
      const previous=indices.map(index=>assignment[index]);
      const next=indices.map((index,i)=>optionsByStart.get(index).get(timetableOptionStart_(jobs[indices[(i+1)%indices.length]],previous[(i+1)%indices.length])));
      if(next.some(slot=>slot===undefined)||indices.reduce((sum,index,i)=>sum+quality(index,next[i])-quality(index,previous[i]),0)>=0)return false;
      indices.forEach(index=>place(index,-1));
      let fits=true;
      for(const [i,index] of indices.entries()){
        const job=jobs[index],slot=next[i];
        if(!dailyFits(job,slot)||job.options[slot].some(cell=>timetableOptionResources_(job,slot).some(resource=>owners[cell].has(resource)))){fits=false;break;}
        place(index,slot);
      }
      if(fits)return true;
      indices.forEach(index=>place(index,-1));
      indices.forEach((index,i)=>place(index,previous[i]));
      return false;
    };
    for(let pass=0;pass<5;pass++){
      let changed=false;
      for(const indexes of cohorts.values())for(const a of indexes){
        if(!quality(a,assignment[a]))continue;
        let moved=false;
        for(const b of indexes){
          if(b===a)continue;
          if(tryCycle([a,b])||indexes.some(c=>c!==a&&c!==b&&tryCycle([a,b,c]))){moved=true;break;}
        }
        changed=changed||moved;
      }
      if(!changed)break;
    }
    best=[...assignment];
  }
  let alignment;
  if(alignTerms&&!bestWeight){
    const families=new Map(), familyByJob=new Map();
    for(const [index,job] of jobs.entries()){
      if(job.side!==null||job.rows.some(row=>row.type!=='class'))continue;
      const key=JSON.stringify(job.rows.map(row=>JSON.stringify([row.title,[...row.groups].sort(),row.length])).sort());
      if(!families.has(key))families.set(key,{first:[],second:[],weight:job.weight});
      const family=families.get(key);
      family[job.rows[0].rotationTerm].push(index);
      familyByJob.set(index,family);
    }
    jobs.forEach((_,index)=>place(index,-1));
    best.forEach((option,index)=>place(index,option));
    const startOf=index=>timetableOptionStart_(jobs[index],assignment[index]);
    const unchanged=family=>{
      const starts=new Set(family.first.map(startOf));
      return family.second.filter(index=>starts.has(startOf(index))).length*family.weight;
    };
    const total=()=>[...families.values()].reduce((sum,family)=>sum+unchanged(family),0);
    const before=total();
    const blockers=(index,option)=>{
      const job=jobs[index];
      return [...new Set(job.options[option].flatMap(cell=>timetableOptionResources_(job,option)
        .map(resource=>owners[cell].get(resource))).filter(owner=>owner!==undefined&&owner!==index))];
    };
    for(let pass=0;pass<6;pass++){
      let improved=false;
      for(const [index,family] of familyByJob){
        const job=jobs[index], original=assignment[index], current=startOf(index);
        if(job.locked)continue;
        const wanted=new Set(family[job.rows[0].rotationTerm==='first'?'second':'first'].map(startOf));
        if(wanted.has(current))continue;
        const choices=job.options.flatMap((span,option)=>span&&wanted.has(timetableOptionStart_(job,option))?[option]:[])
          .sort((a,b)=>job.costs[a]-job.costs[b]||a-b);
        for(const option of choices){
          const conflicts=blockers(index,option);
          if(conflicts.length>1||conflicts.some(owner=>!familyByJob.has(owner)||jobs[owner].locked))continue;
          const [other]=conflicts, otherJob=jobs[other], otherOriginal=assignment[other];
          const affected=new Set([family,...(otherJob?[familyByJob.get(other)]:[])]);
          const score=()=>[...affected].reduce((sum,item)=>sum+unchanged(item),0);
          const previous=score();
          place(index,-1);
          if(otherJob)place(other,-1);
          let accepted=false;
          if(dailyFits(job,option)){
            place(index,option);
            if(!otherJob)accepted=score()>previous;
            else{
              const otherFamily=familyByJob.get(other);
              const peerStarts=new Set(otherFamily[otherJob.rows[0].rotationTerm==='first'?'second':'first'].map(startOf));
              const relocations=otherJob.options.flatMap((span,slot)=>span&&(timetableOptionStart_(otherJob,slot)===current||
                peerStarts.has(timetableOptionStart_(otherJob,slot)))?[slot]:[])
                .sort((a,b)=>otherJob.costs[a]-otherJob.costs[b]||a-b);
              for(const slot of relocations){
                if(blockers(other,slot).length||!dailyFits(otherJob,slot))continue;
                place(other,slot);
                if(score()>previous){accepted=true;break;}
                place(other,-1);
              }
            }
          }
          if(accepted){improved=true;break;}
          place(index,-1);
          place(index,original);
          if(otherJob)place(other,otherOriginal);
        }
      }
      if(!improved)break;
    }
    const compared=[...families.values()].reduce((sum,family)=>sum+Math.min(family.first.length,family.second.length)*family.weight,0);
    alignment={before:compared-before,after:compared-total()};
    best=[...assignment];
  }
  if(parallel?.first.handleBuild){
    const tally=new Map();
    jobs.forEach((job,index)=>{
      if(job.options[best[index]]?.some(cell=>slots[cell].start==='p8'))
        for(const [key,load] of job.cappedLoads)tally.set(key,(tally.get(key)||0)+load);
    });
    const caps=parallel.first.p08Caps;
    if(best.some(option=>option<0)||[...tally].some(([key,load])=>load>caps[key.split('|')[1]]*2)){
      const overflow=new Set([...tally].filter(([key,load])=>load>caps[key.split('|')[1]]*2).map(([key])=>key));
      const missingJobs=jobs.filter((_,index)=>best[index]<0);
      const repair=(canMove,canStart,target=null,maxUnplaced=null)=>{
        const included=jobs.flatMap((job,index)=>!target||best[index]>=0||target.has(index)?[index]:[]);
        const families=target?new Set(included.filter(index=>jobs[index].side!==null&&
          (target.has(index)||canMove(jobs[index],index))).map(index=>jobs[index].rotationKey)):null;
        const limited=included.map(index=>{
          const job=jobs[index];
          if(job.locked)return job;
          const preservePair=families&&job.side!==null&&!families.has(job.rotationKey);
          const movable=!preservePair&&canMove(job,index);
          const starts=new Map();
          const options=job.options.map((span,option)=>{
            if(!span)return null;
            if(option===best[index])return span;
            const start=timetableOptionStart_(job,option);
            if(!movable||!canStart(start))return null;
            if(!starts.has(start))starts.set(start,[]);
            starts.get(start).push(option);
            return null;
          });
          for(const candidates of starts.values()){
            candidates.sort((a,b)=>job.costs[a]-job.costs[b]||a-b);
            for(const option of candidates.slice(0,3))options[option]=job.options[option];
          }
          return {...job,side:preservePair?null:job.side,locked:!movable,original:best[index],options,
            maySkip:maxUnplaced!==null&&movable&&job.side===null};
        });
        // Optional blocks do not imply mandatory room, teacher or class coverage.
        const {eligible}=timetablePlacementModel_(limited,slots);
        if(!eligible||eligible.reduce((sum,options)=>sum+options.filter(Boolean).length,0)>6000)return false;
        limited.forEach((job,index)=>{job.options=eligible[index];});
        try{
          const repaired=timetableSolveExactly_(limited,slots,limits,()=>timetableMiniSatFactory_(96*1024*1024),null,null,caps,maxUnplaced);
          if(repaired.assignment){included.forEach((index,row)=>{best[index]=repaired.assignment[row];});return true;}
        }catch(error){if(!String(error).includes('abort()'))throw error;}
        return false;
      };
      const occupancy=slots.map(()=>new Map());
      const dailyOccupancy=new Map(), cappedOccupancy=new Map();
      const recordOwner=(map,key,index)=>{
        if(!map.has(key))map.set(key,[]);
        map.get(key).push(index);
      };
      const rotationKeys=new Set(missingJobs.filter(job=>job.side!==null).map(job=>job.rotationKey));
      const focus=new Set();
      const collectDependencies=()=>{
        for(const cell of occupancy)cell.clear();
        dailyOccupancy.clear();
        cappedOccupancy.clear();
        partners.clear();
        jobs.forEach((job,index)=>{
        const span=job.options[best[index]];
        if(span){
          const day=slots[span[0]].day;
          for(const teacher of job.teachers)recordOwner(dailyOccupancy,teacher+'|'+day,index);
          if(p08(span))for(const key of job.cappedLoads.keys())recordOwner(cappedOccupancy,key,index);
        }
        for(const cell of span||[])for(const resource of timetableOptionResources_(job,best[index]))occupancy[cell].set(resource,index);
        if(job.side!==null&&best[index]>=0)
          partners.set(job.rotationKey+'|'+timetableOptionStart_(job,best[index])+'|'+job.side,index);
        });
      };
      const dependenciesFor=(job,index,option)=>{
        const span=job.options[option], day=slots[span[0]].day;
        const direct=new Set(span.flatMap(cell=>timetableOptionResources_(job,option).map(resource=>occupancy[cell].get(resource))));
        direct.delete(undefined);
        direct.delete(index);
        if([...direct].some(owner=>jobs[owner].locked))return null;
        const dependencies=new Set(direct);
        const addCapacity=(owners,limit,load,weight)=>{
          const retained=owners.filter(owner=>owner!==index&&!direct.has(owner));
          if(load+retained.reduce((sum,owner)=>sum+weight(owner),0)<=limit)return true;
          const fixed=retained.filter(owner=>jobs[owner].locked);
          if(load+fixed.reduce((sum,owner)=>sum+weight(owner),0)>limit)return false;
          for(const owner of retained)if(!jobs[owner].locked)dependencies.add(owner);
          return true;
        };
        for(const teacher of job.teachers)if(!addCapacity(dailyOccupancy.get(teacher+'|'+day)||[],
          limits.get(teacher).get(day),timetableDailyWeight_(job,teacher),owner=>timetableDailyWeight_(jobs[owner],teacher)))return null;
        if(p08(span))for(const [key,load] of job.cappedLoads)if(!addCapacity(cappedOccupancy.get(key)||[],
          capFor(key),load,owner=>jobs[owner].cappedLoads.get(key)))return null;
        return [...dependencies];
      };
      const partners=new Map();
      collectDependencies();
      jobs.forEach((job,index)=>{
        const span=job.options[best[index]];
        if(!span||rotationKeys.has(job.rotationKey)&&job.side!==null||p08(span)&&
          [...job.cappedLoads.keys()].some(key=>overflow.has(key)))focus.add(index);
      });
      const reopen=(affected,index,next)=>{
        const job=jobs[index];
        if(job.locked||affected.has(index))return;
        affected.add(index);next.push(index);
        if(job.side!==null&&best[index]>=0){
          const peer=partners.get(job.rotationKey+'|'+timetableOptionStart_(job,best[index])+'|'+(1-job.side));
          if(peer!==undefined&&!affected.has(peer)&&!jobs[peer].locked){affected.add(peer);next.push(peer);}
        }
      };
      const expand=(affected,frontier,breadth)=>{
        const next=[];
        for(const index of frontier){
          const job=jobs[index], byStart=new Map();
          job.options.forEach((span,option)=>{
            if(!span||option===best[index])return;
            const blockers=dependenciesFor(job,index,option);
            if(!blockers)return;
            const start=timetableOptionStart_(job,option), cost=blockers.filter(owner=>!affected.has(owner)).length;
            if(!byStart.has(start)||byStart.get(start).cost>cost)byStart.set(start,{cost,blockers});
          });
          for(const choice of [...byStart.values()].sort((a,b)=>a.cost-b.cost).slice(0,breadth))
            choice.blockers.forEach(owner=>reopen(affected,owner,next));
        }
        return next;
      };
      let repaired=false;
      const affected=new Set(focus);
      let frontier=[...focus];
      for(const breadth of [3,3,2,2]){
        if(!frontier.length)break;
        frontier=expand(affected,frontier,breadth);
        const layers=[...new Set([...affected].map(index=>jobs[index].layer+1))].sort();
        const before=best.filter(option=>option<0).length;
        repaired=repair((job,index)=>affected.has(index),()=>true);
        backtracks.push({layers,blocks:affected.size,before,after:best.filter(option=>option<0).length});
        if(repaired)break;
      }
      if(!repaired&&!overflow.size){
        const before=best.filter(option=>option<0).length;
        const missingWeight=jobs.reduce((sum,job,index)=>sum+(best[index]<0?job.weight:0),0);
        if(repair((job,index)=>affected.has(index),()=>true,null,missingWeight-1)){
          collectDependencies();
          backtracks.push({layers:[...new Set([...affected].map(index=>jobs[index].layer+1))].sort(),
            blocks:affected.size,before,after:best.filter(option=>option<0).length});
          repaired=best.every(option=>option>=0);
        }
      }
      if(!repaired&&!overflow.size){
        // Progress can come from closing one gap while keeping the other unfinished blocks out
        // of the exact subproblem. A failing gap elsewhere must not reject a valid repair.
        let progress=0;
        for(const index of [...focus].filter(index=>best[index]<0&&jobs[index].side===null)){
          if(best[index]>=0)continue;
          const affected=new Set([index]);
          let frontier=[index];
          for(const breadth of [3,2,2]){
            frontier=expand(affected,frontier,breadth);
            const before=best.filter(option=>option<0).length;
            const placed=repair((job,id)=>affected.has(id),()=>true,new Set([index]));
            backtracks.push({layers:[...new Set([...affected].map(id=>jobs[id].layer+1))].sort(),
              blocks:affected.size,before,after:best.filter(option=>option<0).length});
            if(placed||!frontier.length)break;
          }
          if(best[index]>=0){
            if(++progress===3)break;
            collectDependencies();
          }
        }
      }
      const dayList=[...days.keys()];
      const neighborhoods=[...dayList.map(day=>[day]),...dayList.flatMap((day,index)=>
        dayList.slice(index+1).map(other=>[day,other]))].filter(neighborhood=>missingJobs.every(job=>
        job.options.some((span,option)=>span&&neighborhood.includes(slots[timetableOptionStart_(job,option)].day))));
      const latePressure=neighborhood=>jobs.reduce((score,job,index)=>{
        const span=job.options[best[index]];
        return score+Number(span?.some(cell=>neighborhood.includes(slots[cell].day)&&slots[cell].start==='p8')&&
          [...job.cappedLoads.keys()].some(key=>overflow.has(key)));
      },0);
      neighborhoods.sort((a,b)=>a.length-b.length||latePressure(b)-latePressure(a));
      for(const neighborhood of repaired?[]:neighborhoods){
        const repairDays=new Set(neighborhood);
        if(repair((job,index)=>best[index]<0||repairDays.has(slots[timetableOptionStart_(job,best[index])].day),
          start=>repairDays.has(slots[start].day)))break;
      }
      if(best.some(option=>option<0)&&!overflow.size){
        const pending=jobs.flatMap((job,index)=>best[index]<0?[index]:[]);
        const targets=new Map();
        for(const index of pending){
          const job=jobs[index], key=job.side===null?index:job.rotationKey;
          if(!targets.has(key))targets.set(key,new Set());
          targets.get(key).add(index);
        }
        for(const [key,target] of targets){
          const resources=new Set([...target].flatMap(index=>jobs[index].resources));
          const groups=new Set([...resources].filter(resource=>resource.includes('|group:')));
          const canMove=job=>job.side!==null&&job.rotationKey===key||job.resources.some(resource=>groups.has(resource));
          repair((job,index)=>target.has(index)||canMove(job),()=>true,target);
        }
      }
    }
  }
  if(parallel?.first.exhaustOpening&&(best.some(option=>option<0)||unpaired.size)){
    const selected=new Map(opening.flatMap(row=>row.groups.map(group=>
      [group+'|'+row.day+'|'+row.start,row.length])));
    const fixedRotation=jobs.map(job=>{
      if(!job.reserved)return job;
      const group=job.rows.find(row=>row.rotationTerm==='first')?.groups[0];
      const options=job.options.map((span,option)=>{
        if(!span)return null;
        const slot=slots[timetableOptionStart_(job,option)];
        return selected.get(group+'|'+slot.day+'|'+slot.start)===job.length?span:null;
      });
      const fixed=options.findIndex(Boolean), single=fixed>=0&&options.filter(Boolean).length===1;
      return {...job,options,locked:job.locked||single,original:single?fixed:job.original};
    });
    const {eligible,bottleneck}=timetablePlacementModel_(fixedRotation,slots);
    if(bottleneck)openingSearch='exhausted';
    if(eligible)try{
        fixedRotation.forEach((job,index)=>{job.options=eligible[index];});
        const exact=timetableSolveExactly_(fixedRotation,slots,limits,()=>timetableMiniSatFactory_(96*1024*1024),
          null,null,parallel.first.p08Caps);
        if(exact.assignment){best=exact.assignment;openingSearch='pass';}
        else if(exact.infeasible)openingSearch='exhausted';
      }catch(error){if(!String(error).includes('abort()'))throw error;}
    if(!openingSearch)openingSearch='incomplete';
  }
  if(repairAlternatives&&best.some(option=>option<0)){
    jobs.forEach((_,index)=>place(index,-1));
    best.forEach((slot,index)=>place(index,slot));
    for(const [index,slot] of best.entries())if(slot<0){
      const job=jobs[index], row=job.rows[0], choices=repairAlternatives(index,new Set());
      rotationDiagnostics.push({lesson:row.title+' · '+row.groups.join(', '),
        legalSlots:new Set(choices.map(choice=>timetableOptionStart_(job,choice.slot))).size,
        choices:choices.slice(0,3).map(choice=>({
          day:slots[timetableOptionStart_(job,choice.slot)].day,start:slots[timetableOptionStart_(job,choice.slot)].start,
          rooms:[...new Set(job.variants[choice.slot].rooms.filter(Boolean))],
          blockers:[...choice.conflicts].map(([owner,resources])=>({lessons:[...new Set(jobs[owner].rows.map(item=>
            item.title+' · '+(item.groups.join(', ')||item.teachers.join(', '))))],resources:[...resources],
            fixed:jobs[owner].locked,layer:jobs[owner].layer+1}))
        }))});
    }
  }
  const positions=new Map(jobs.flatMap((job,index)=>job.rows.map((row,member)=>{
    const option=job.variants[best[index]];
    return [row.id,option&&{...slots[option.start],roomId:option.rooms[member]}];
  })));
  const candidate={...result,rotationDiagnostics,alignment,earlyCoreBlockers,earlyCoreExamples,backtracks,opening,openingSearch,layerTrace,
    reservedSwaps:parallel?.first.handleBuild?jobs.filter(job=>job.side===0&&job.reserved).length:undefined,entries:entries.map(entry=>{
    if(entry.locked||entry.type!=='class'&&!entry.movableCommitment)return entry;
    const slot=positions.get(entry.id);
    if(!slot)return {...entry,day:null,start:null,issue:entry.issue||'No placement found within the repair search.'};
    const moved={...entry,day:slot.day,start:slot.start,roomId:slot.roomId};delete moved.issue;return moved;
  })};
  return !parallel&&timetableRequiredIssues_(candidate).size?result:candidate;
}
