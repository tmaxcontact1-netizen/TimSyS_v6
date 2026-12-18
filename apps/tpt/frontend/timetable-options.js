/* Generate alternate complete placements for a saved timetable without modifying its records. */
function timetableBenchmarkMoves(baseline,candidate){
  const buckets=new Map();
  for(const [index,plan] of [baseline,candidate].entries())for(const row of plan.entries){
    const groups=[...row.groups].sort().join(', ');
    const key=JSON.stringify([row.type,row.title,groups,[...row.teachers].sort(),row.length]);
    if(!buckets.has(key))buckets.set(key,{title:row.title,groups,rows:[[],[]]});
    buckets.get(key).rows[index].push(row);
  }
  const location=row=>JSON.stringify([row.day,row.start,row.roomId||'']);
  return [...buckets.values()].flatMap(({title,groups,rows:[oldRows,newRows]})=>{
    const missing=oldRows.filter(row=>{
      const match=newRows.findIndex(next=>location(next)===location(row));
      if(match<0)return true;
      newRows.splice(match,1);return false;
    });
    const byTime=(a,b)=>a.day-b.day||a.start.localeCompare(b.start,undefined,{numeric:true});
    missing.sort(byTime);newRows.sort(byTime);
    return Array.from({length:Math.max(missing.length,newRows.length)},(_,index)=>[title,groups,missing[index],newRows[index]]);
  });
}

function buildTimetableAlternativeOptions(plans,context={},startingSeed=1){
  const incomplete=plans.some(plan=>!plan.entries?.length||plan.entries.some(row=>row.day==null||!row.start));
  if(incomplete)return {options:[],attempts:0,reason:'Select a complete timetable to try new starting points.'};
  const exceptions=new Set(['staff','membership','room-data','room-fit-unconfirmed','inventory-unverified']);
  const sourceAudit=stressAuditTimetable(plans,{...context,runProbes:false});
  if(sourceAudit.findings.some(item=>!exceptions.has(item.code))||sourceAudit.results.some(row=>row.setupRules.hard.some(rule=>rule.status==='miss')))
    return {options:[],attempts:0,reason:'Resolve the selected timetable’s hard failures before building alternatives.'};
  const key=row=>JSON.stringify([row.title,(row.groups||[]).slice().sort(),row.day,row.start,row.length]);
  const signature=pair=>JSON.stringify(pair.map(plan=>plan.entries.map(key).sort()));
  const startingSignature=signature(plans), seen=new Set([startingSignature]), options=[];
  const editable=row=>!row.locked&&!row.linkId&&row.type==='class'&&row.length===1&&row.groups?.length===1&&
    !/(?:^life skills$|drama|music|social studies english|english social studies|design\/digital technology|^tech$|maths (?:enriched|essential))/i.test(row.title);
  const makeIndex=plan=>new Map(plan.entries.filter(editable).map(row=>[key(row),row]));
  const teacherKey=name=>String(name).replace(/\s*\(iqra\)$/i,'').split(',').reverse().join(' ').trim().toLowerCase().replace(/\s+/g,' ');
  const keys=(row,period)=>[
    ...(row.roomId&&row.roomId!=='gym-published'?['room:'+row.roomId]:[]),
    ...(row.teachers||[]).map(name=>'staff:'+teacherKey(name))
  ].map(resource=>JSON.stringify([row.day,period,resource]));
  const book=plan=>{
    const days=new Map(plan.setup.days.map(day=>{
      const raw=day.mode==='custom'?day.blocks:plan.setup.blocks;
      const end=day.mode==='short'?raw.findIndex(block=>block.id===day.cutoff)+1:raw.length;
      return [day.weekday,raw.slice(0,end).filter(block=>block.type==='period').map(block=>block.id)];
    }));
    const map=new Map();
    for(const row of plan.entries){
      const periods=days.get(row.day)||[], start=periods.indexOf(row.start);
      if(start<0)continue;
      for(const period of periods.slice(start,start+row.length))for(const k of keys(row,period)){
        if(!map.has(k))map.set(k,[]);
        map.get(k).push(row.id);
      }
    }
    return map;
  };
  const attempts=18;
  let launched=0;
  for(let pass=0;pass<attempts&&options.length<3;pass++){
    launched++;
    let seed=(startingSeed+pass*104729)>>>0, state=plans;
    const next=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const seedLabel=seed;
    let accepted=0;
    for(let step=0;step<3;step++){
      const index=state.map(makeIndex), first=[...index[0].values()];
      const bookings=state.map(book), buckets=new Map(), pairs=[];
      for(const row of first){
        if(index.some(map=>!map.has(key(row))))continue;
        const group=JSON.stringify([row.day,row.groups]);
        const previous=buckets.get(group)||[];
        for(const other of previous)if(other.start!==row.start&&other.title!==row.title)pairs.push([row,other]);
        previous.push(row);buckets.set(group,previous);
      }
      for(let i=pairs.length-1;i>0;i--){
        const j=Math.floor(next()*(i+1));[pairs[i],pairs[j]]=[pairs[j],pairs[i]];
      }
      let improved=false;
      for(const [a,b] of pairs){
        const avoidsClashes=index.every((map,i)=>{
          const first=map.get(key(a)),second=map.get(key(b));
          return [...keys(first,second.start),...keys(second,first.start)].every(k=>
            (bookings[i].get(k)||[]).every(id=>id===first.id||id===second.id));
        });
        if(!avoidsClashes)continue;
        const candidate=state.map((plan,i)=>{
          const first=index[i].get(key(a)),second=index[i].get(key(b));
          return {...plan,entries:plan.entries.map(row=>row===first?{...row,start:second.start}:row===second?{...row,start:first.start}:row)};
        });
        const id=signature(candidate);
        if(seen.has(id))continue;
        const audit=stressAuditTimetable(candidate,{...context,runProbes:false,ruleAudit:false});
        if(audit.findings.some(item=>!exceptions.has(item.code)))continue;
        if(candidate.some(plan=>auditDraftSetupRules(plan).hard.some(rule=>rule.status==='miss')))continue;
        seen.add(id);state=candidate;accepted++;improved=true;break;
      }
      if(!improved)break;
    }
    if(accepted)options.push({seed:seedLabel,plans:state,changedBlocks:state.reduce((sum,plan,i)=>{
      const original=new Map(plans[i].entries.map(row=>[row.id,row]));
      return sum+plan.entries.filter(row=>original.get(row.id)?.start!==row.start).length;
    },0)});
  }
  return {options,attempts:launched,reason:options.length<3?'Fewer than three distinct complete options passed all checks.':''};
}
