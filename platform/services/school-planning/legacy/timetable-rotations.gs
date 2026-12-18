function timetableRotationTeacherPair_(first,second,rotation){
  const bySubject=new Map([first,second].map(row=>[row.title,row.teachers.map(scheduleTeacherKey_).sort()]));
  return JSON.stringify(rotation.map(subject=>bySubject.get(subject)));
}

function timetableMusicDramaLink_(bundle){
  return bundle.some(row=>row.title==='Music')&&bundle.some(row=>row.title==='Drama');
}

function timetableMusicDramaPartner_(title){
  return title==='Music'?'Drama':title==='Drama'?'Music':title;
}

function orientMusicDramaSwap_(first,second){
  const family=entries=>{
    const linked=new Map();
    for(const row of entries)if(row.type==='class'&&row.linkId){
      if(!linked.has(row.linkId))linked.set(row.linkId,[]);
      linked.get(row.linkId).push(row);
    }
    return [...linked.values()].filter(timetableMusicDramaLink_).flat();
  };
  const key=row=>JSON.stringify([row.title,row.groups.map(group=>group.replace(/(\d)[AB]$/i,'$1')).sort()]);
  const lanes=new Map();
  for(const row of family(first.entries)){
    const id=key(row), label=JSON.stringify(row.groups.slice().sort());
    lanes.set(id,lanes.has(id)&&lanes.get(id)!==label?null:label);
  }
  const changes=new Set(family(second.entries).filter(row=>!row.locked&&row.day==null&&
    lanes.get(key(row))===JSON.stringify(row.groups.slice().sort())&&row.groups.every(group=>/\d[AB]$/i.test(group)))
    .map(row=>row.id));
  const reverse=group=>group.replace(/(\d)([AB])$/i,(_,number,lane)=>number+(lane.toUpperCase()==='A'?'B':'A'));
  return {...second,entries:second.entries.map(row=>changes.has(row.id)?{...row,groups:row.groups.map(reverse),
    ...(row.cohortGroups?.length?{cohortGroups:row.cohortGroups.map(reverse)}:{})}:row)};
}

function timetableRotationPreview_(first,second,rotation,contexts,fromEmpty=false,checkOnly=false,rotationOnly=false,earlyCore=false){
  const problems=[];
  const bellSignature=setup=>JSON.stringify(setup.days.map(day=>[day.weekday,schedulePeriods_(setup,day).map(p=>[p.id,p.start,p.end,p.run])]));
  if(bellSignature(first.setup)!==bellSignature(second.setup))return {blocked:true,problems:['The two terms use different bell schedules. Align their school days before pairing lessons.']};
  const whole=(entry)=>entry.type==='class'&&!entry.linkId&&entry.groups.length===1&&rotation.includes(entry.title);
  const partner=title=>rotation[1-rotation.indexOf(title)];
  const key=(entry,title=entry.title)=>JSON.stringify([title,entry.groups.slice().sort(),entry.length]);
  const positionOrder=(a,b)=>a.day-b.day||String(a.start).localeCompare(String(b.start),undefined,{numeric:true});
  const order=(a,b)=>(fromEmpty?key(a).localeCompare(key(b)):positionOrder(a,b))||a.id.localeCompare(b.id);
  const asBundles=entries=>{
    const linked=new Map();
    for(const row of entries.filter(row=>row.type==='class'&&row.linkId).slice().sort(order)){
      if(!linked.has(row.linkId))linked.set(row.linkId,[]);
      linked.get(row.linkId).push(row);
    }
    return linked;
  };
  const bundleKey=bundle=>JSON.stringify(bundle.map(row=>key(row)).sort());
  const bundleQueue=new Map(), peers=new Map();
  const sharedBundles=entries=>[...asBundles(entries).values()].filter(bundle=>!rotationOnly||timetableMusicDramaLink_(bundle));
  for(const bundle of sharedBundles(second.entries)){
    const signature=bundleKey(bundle);
    if(!bundleQueue.has(signature))bundleQueue.set(signature,[]);
    bundleQueue.get(signature).push(bundle);
  }
  for(const bundle of sharedBundles(first.entries)){
    const swaps=timetableMusicDramaLink_(bundle);
    const opposite=row=>key(row,swaps?timetableMusicDramaPartner_(row.title):row.title);
    const matches=bundleQueue.get(JSON.stringify(bundle.map(opposite).sort()));
    const pinned=bundle.find(row=>row.locked&&row.day!=null);
    const sameTime=pinned?matches?.findIndex(rows=>rows.some(row=>row.day===pinned.day&&row.start===pinned.start))??-1:-1;
    const equivalent=matches?.splice(Math.max(0,sameTime),1)[0];
    if(!equivalent){problems.push('Linked group has no match in the second term: '+bundle.map(row=>row.title+' '+row.groups.join(', ')).join(' / '));continue;}
    const members=new Map(equivalent.map(row=>[key(row),row]));
    for(const row of bundle)peers.set(row.id,members.get(opposite(row)));
  }
  for(const bundles of bundleQueue.values())for(const bundle of bundles)
    problems.push('Linked group has no match in the first term: '+bundle.map(row=>row.title+' '+row.groups.join(', ')).join(' / '));
  const secondQueue=new Map();
  const needsPeer=entry=>entry.type==='class'&&!entry.linkId&&(!rotationOnly||whole(entry));
  for(const entry of second.entries.filter(needsPeer).slice().sort(order)){
    const id=key(entry);
    if(!secondQueue.has(id))secondQueue.set(id,[]);
    secondQueue.get(id).push(entry);
  }
  const matchBuckets=new Map();
  for(const entry of first.entries.filter(needsPeer).slice().sort(order)){
    const possible=secondQueue.get(key(entry,whole(entry)?partner(entry.title):entry.title));
    const sameTime=entry.locked&&entry.day!=null?possible?.findIndex(candidate=>
      candidate.day===entry.day&&candidate.start===entry.start)??-1:-1;
    const sameRoom=possible?.findIndex(candidate=>candidate.roomId===entry.roomId)??-1;
    const replacement=possible?.splice(Math.max(0,sameTime>=0?sameTime:sameRoom),1)[0];
    if(!replacement){
      problems.push(entry.title+' · '+entry.groups.join(', ')+' has no matching lesson of the same length in the second term.');
      continue;
    }
    peers.set(entry.id,replacement);
    if(!whole(entry))continue;
    const id=JSON.stringify([entry.length,timetableRotationTeacherPair_(entry,replacement,rotation)]);
    if(!matchBuckets.has(id))matchBuckets.set(id,[[],[]]);
    matchBuckets.get(id)[rotation.indexOf(entry.title)].push(entry);
  }
  for(const rows of secondQueue.values())for(const row of rows)problems.push(row.title+' · '+row.groups.join(', ')+' has no matching lesson in the first term.');
  for(const [signature,[left,right]] of matchBuckets){
    if(left.length!==right.length){
      const duration=JSON.parse(signature)[0];
      const example=left[0]||right[0];
      problems.push('The swap for '+example.teachers.join(', ')+' and '+peers.get(example.id).teachers.join(', ')+
        ' has '+left.length+' and '+right.length+' blocks of '+duration+' periods. Balance this teacher pairing in Classes.');
    }
  }
  if(problems.length)return {blocked:true,problems:[...new Set(problems)]};
  const work=[], starts=new Map();
  const add=(entry,term,block,slot,rotationSide=null,rotationTeacherPair='')=>work.push({...entry,id:term+'-'+entry.id,rotationId:entry.id,rotationTerm:term,
    rotationBlock:block,rotationSide,rotationTeacherPair,day:slot.day,start:slot.start});
  const independent=(entry,term)=>add(entry,term,term+'-class-'+(entry.linkId||entry.id),
    fromEmpty&&!entry.locked?{day:null,start:null}:entry);
  for(const entry of first.entries){
    if(entry.type!=='class'){add(entry,'first','fixed-first-'+entry.id,entry);continue;}
    if(rotationOnly&&!peers.has(entry.id)){independent(entry,'first');continue;}
    const block=entry.linkId?'class-link-'+entry.linkId:'class-entry-'+entry.id;
    const side=whole(entry)?rotation.indexOf(entry.title):null;
    const other=peers.get(entry.id);
    if(!starts.has(block))starts.set(block,fromEmpty&&!entry.locked&&!other.locked?{day:null,start:null}:
      fromEmpty&&!entry.locked?other:entry);
    const start=starts.get(block);
    for(const row of [entry,other])if(row.locked&&(row.day!==start.day||row.start!==start.start))
      problems.push(row.title+' · '+row.groups.join(', ')+' has a different locked time from its linked block.');
    const teacherPair=side===null?'':timetableRotationTeacherPair_(entry,other,rotation);
    add(entry,'first',block,start,side,teacherPair);
    add(other,'second',block,start,side,teacherPair);
  }
  const pairedSecond=new Set([...peers.values()].map(row=>row.id));
  for(const entry of second.entries){
    if(entry.type!=='class')add(entry,'second','fixed-second-'+entry.id,entry);
    else if(rotationOnly&&!pairedSecond.has(entry.id))independent(entry,'second');
  }
  if(problems.length)return {blocked:true,problems:[...new Set(problems)]};
  const result=repairTimetableBlocks_({setup:first.setup,entries:work},contexts.first.roomBlocks,contexts,checkOnly,
    rotationOnly&&!earlyCore,earlyCore&&!fromEmpty);
  if(result.witness)return {witness:result.witness};
  if(result.browserModel)return {browserModel:result.browserModel};
  if(result.searchFailed)return {blocked:true,searchFailed:true,problems:[result.searchFailed]};
  if(contexts.first.openingOnly&&result.opening)return {opening:result.opening};
  if(result.unsupportedRules)return {blocked:true,problems:result.unsupportedRules};
  if(result.bottleneck){
    const {kind,resource,required,available,lessons,blocks,coverage}=result.bottleneck;
    const label=[...new Set(lessons.map(row=>row.title+' · '+(row.groups.join(', ')||row.teachers.join(', '))))].join('; ');
    const reason=kind==='capacity'?'A shared resource ('+resource+') needs '+required+' periods across only '+available+' legal slots.':
      kind==='linked-resource'?'Lessons that must run together require the same '+resource+'.':
      kind==='locked-conflict'?'Two fixed blocks require the same resource ('+resource+') at the same time.':
      kind==='locked-slot'?'A fixed block has an invalid time under the current rules.':
      kind==='exact-infeasible'?'There is no complete timetable for these '+blocks+' linked lessons and fixed commitments under the current rules.':
      kind==='exhausted'?'All legal placements for these blocks were checked. None satisfies the rules together.':
      'A block has no time that satisfies the fixed commitments, availability and locked swap rules.';
    const period=coverage?SCHEDULE_DAYS[coverage.slot.day]+' '+coverage.slot.start.toUpperCase():'';
    return {blocked:true,provenInfeasible:true,bottleneck:result.bottleneck,problems:[reason,
      'This check uses the current class links and approved room options.',
      ...(coverage?[period+' cannot cover every required class in both terms.',
        ...coverage.meetings.map(row=>(row.rotationTerm==='first'?'First Term':'Second Term')+' · '+period+' · '+row.title)]:[]),
      ...(label?[label]:[])]};
  }
  if(checkOnly)return {preflight:result.preflight,fromEmpty};
  const unresolved=result.entries.filter(e=>(e.type==='class'||e.movableCommitment)&&e.day===null);
  const recover=(source,term)=>{
    const positions=new Map(result.entries.filter(e=>e.rotationTerm===term).map(row=>[row.id,[row.day,row.start,row.roomId]]));
    return {...source,entries:source.entries.map(row=>{
      const position=positions.get(term+'-'+row.id);
      if(!position||row.type!=='class'&&!row.movableCommitment)return row;
      const locked=row.locked||position[0]!==null&&(source.setup.rules||[]).some(rule=>
        rule.mode==='locked'&&rule.kind==='slot'&&timetableRuleMatches_(rule,row));
      return {...row,day:position[0],start:position[1],roomId:position[2]??row.roomId,locked};
    })};
  };
  const plans=[recover(first,'first'),recover(second,'second')];
  const invalid=plans.flatMap(plan=>[...timetablePlacementIssues_(plan).values()]);
  if(invalid.length)return {blocked:true,problems:[...new Set(invalid)]};
  const lessonMoves=[];
  if(rotationOnly){
    const lists=plans.map(plan=>plan.entries.filter(row=>row.type==='class'&&row.day!==null&&!whole(row)));
    const buckets=new Map();
    lists.forEach((rows,index)=>rows.forEach(row=>{
      const id=key(row);
      if(!buckets.has(id))buckets.set(id,[[],[]]);
      buckets.get(id)[index].push(row);
    }));
    const at=row=>[row.day,row.start];
    for(const [left,right] of buckets.values()){
      const still=[];
      for(const row of left.slice().sort(positionOrder)){
        const match=right.findIndex(peer=>peer.day===row.day&&peer.start===row.start);
        if(match>=0)right.splice(match,1);
        else still.push(row);
      }
      right.sort(positionOrder);
      for(let index=0;index<Math.max(still.length,right.length);index++){
        const a=still[index],b=right[index],row=a||b;
        lessonMoves.push({subject:row.title,groups:row.groups,periods:row.length,
          first:a?at(a):null,second:b?at(b):null});
      }
    }
    lessonMoves.sort((a,b)=>a.groups.join(' ').localeCompare(b.groups.join(' '),undefined,{numeric:true})||
      a.subject.localeCompare(b.subject)||(a.first?.[0]??9)-(b.first?.[0]??9));
  }
  const roomChanges=plans.flatMap((plan,index)=>{
    const original=new Map((index===0?first:second).entries.map(row=>[row.id,row.roomId||'']));
    const context=index===0?contexts.first:contexts.second;
    const roomName=id=>context.catalog?.rooms.find(room=>room.id===id)?.name||id;
    return plan.entries.filter(row=>row.type==='class'&&row.day!==null&&(row.roomId||'')!==original.get(row.id))
      .map(row=>({term:index===0?'first':'second',subject:row.title,groups:row.groups,
        from:roomName(original.get(row.id)),to:roomName(row.roomId)}));
  });
  const lookup=new Map(result.entries.map(row=>[row.id,row]));
  const pairGroups=new Map();
  for(const row of first.entries.filter(whole)){
    const placed=lookup.get('first-'+row.id);
    if(placed.day===null)continue;
    const groupKey=JSON.stringify([placed.day,placed.start,row.length,timetableRotationTeacherPair_(row,peers.get(row.id),rotation)]);
    if(!pairGroups.has(groupKey))pairGroups.set(groupKey,[]);
    pairGroups.get(groupKey).push(row);
  }
  const matched=new Set();
  const rotationPairs=[...pairGroups.values()].filter(rows=>rows.length===2&&rows[0].title!==rows[1].title).map(rows=>{
    rows.forEach(row=>matched.add(row.id));
    const {day,start,length}=lookup.get('first-'+rows[0].id);
    return {day,start,length,groups:rows.map(row=>row.groups.join(', ')),first:rows.map(row=>row.title),
      second:rows.map(row=>peers.get(row.id).title)};
  });
  const unpaired=first.entries.filter(row=>row.type==='class'&&peers.has(row.id)).filter(row=>{
    const a=lookup.get('first-'+row.id), b=lookup.get('second-'+peers.get(row.id).id);
    if(a.day===null||a.day!==b.day||a.start!==b.start)return true;
    return whole(row)&&!matched.has(row.id);
  });
  return {plans,fromEmpty,mathsCutoffEnabled:first.setup.mathsCutoffEnabled!==false||second.setup.mathsCutoffEnabled!==false,
    pairedSlots:rotationPairs.length,rotationPairs,roomChanges,lessonMoves,alignment:result.alignment,earlyCoreBlockers:result.earlyCoreBlockers,
    earlyCoreExamples:result.earlyCoreExamples,
    diagnostics:result.rotationDiagnostics||[],reservedSwaps:result.reservedSwaps,backtracks:result.backtracks||[],
    opening:result.opening||[],openingSearch:result.openingSearch,layerTrace:result.layerTrace||[],
    unresolved:unresolved.map(row=>({term:row.rotationTerm,subject:row.title,group:row.groups.join(', '),periods:row.length})),
    unmatchedSlots:unpaired.map(row=>row.title+' · '+row.groups.join(', '))};
}

function prepareTimetableRotationTerm_(draft,policy,fromEmpty){
  if(!fromEmpty)return timetableApplyHardPolicy_(draft,policy);
  let sequence=0;
  const pinnedLinks=new Set(draft.entries.filter(entry=>entry.type==='class'&&entry.locked&&entry.day!==null&&entry.linkId)
    .map(entry=>entry.linkId));
  const pinned=draft.entries.filter(entry=>entry.type==='class'&&entry.day!==null&&
    (entry.locked||pinnedLinks.has(entry.linkId))).map(entry=>({...entry,locked:true}));
  const rules=timetableClassRules_(draft.setup.rules||[],policy,draft.catalog.subjects);
  const prepared=timetableApplyHardPolicy_({...draft,setup:{...draft.setup,...policy.bells,rules},entries:pinned},policy);
  const queue=timetablePreparedLessons_(prepared,()=> 'rotation-class-'+(++sequence));
  return {...prepared,entries:[...prepared.entries,...queue.pending],
    preparationIssues:[...queue.skipped].map(([reason,count])=>count+' '+reason+'.')};
}

function timetableRotationPlanSignature_(plans,rotation,rotationOnly=false){
  const classes=plan=>plan.entries.filter(entry=>entry.type==='class');
  const isSwap=entry=>!entry.linkId&&entry.groups.length===1&&rotation.includes(entry.title);
  const signature=(entries,swap,musicDrama=false)=>JSON.stringify(entries.map(entry=>JSON.stringify([
    musicDrama?timetableMusicDramaPartner_(entry.title):swap&&isSwap(entry)?rotation[1-rotation.indexOf(entry.title)]:entry.title,
    [...entry.groups].sort(),entry.day,entry.start,entry.length
  ])).sort());
  const compared=plan=>rotationOnly?classes(plan).filter(isSwap):classes(plan).filter(row=>
    !row.linkId||!['Music','Drama'].includes(row.title));
  if(signature(compared(plans[0]),true)!==signature(compared(plans[1]),false))return false;
  const staffTimes=plan=>JSON.stringify(classes(plan).filter(isSwap).map(row=>JSON.stringify([
    row.title,row.day,row.start,row.length,row.teachers.map(scheduleTeacherKey_).sort()
  ])).sort());
  if(staffTimes(plans[0])!==staffTimes(plans[1]))return false;
  const musicDrama=(plan,swap)=>{
    const bundles=new Map();
    for(const row of classes(plan).filter(row=>row.linkId)){
      if(!bundles.has(row.linkId))bundles.set(row.linkId,[]);
      bundles.get(row.linkId).push(row);
    }
    return signature([...bundles.values()].filter(timetableMusicDramaLink_).flat(),false,swap);
  };
  if(musicDrama(plans[0],true)!==musicDrama(plans[1],false))return false;
  const times=new Map();
  for(const entry of classes(plans[0]).filter(isSwap)){
    const slot=JSON.stringify([entry.day,entry.start,entry.length]);
    if(!times.has(slot))times.set(slot,[]);
    times.get(slot).push(entry.title);
  }
  return [...times.values()].every(pair=>pair.length===2&&pair[0]!==pair[1]);
}

function timetablePlacementSignature_(plan){
  return JSON.stringify(plan.entries.map(row=>JSON.stringify([row.type,row.title,
    [...row.groups].sort(),[...row.teachers].sort(),row.day,row.start,row.length,row.roomId||'',row.locked===true])).sort());
}

function saveTimetableRotationDrafts(year,terms,name,rotation,previews,lockSubjects=[]){
  requireSchoolPlannerEditor_();
  const label=String(name||'').trim();
  if(!label||label.length>70||!Array.isArray(terms)||terms.length!==2||terms[0]===terms[1]||
    !Array.isArray(rotation)||rotation.length!==2||rotation[0]===rotation[1]||!Array.isArray(previews)||previews.length!==2)
    throw Error('Choose two terms, two rotation subjects and one draft name.');
  if(!Array.isArray(lockSubjects)||lockSubjects.length>20||lockSubjects.some(title=>typeof title!=='string'||!title.trim()))
    throw Error('Choose the subjects whose placements should be locked.');
  const rotationOnly=lockSubjects.length>0;
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try{
    const store=PropertiesService.getScriptProperties(),saved=store.getProperties();
    const drafts=terms.map((term,index)=>{
      requireSchoolTerm_(year,term,saved);
      const preview=previews[index], source=preview.draftId||'';
      const current=getScheduleDraft(year,term,source);
      if(preview.revision!==current.revision)throw Error('The source draft changed. Run a new shared preview before saving.');
      const policy=timetableHardPolicy_(saved,year,term);
      if(!policy)throw Error('The timetable setup changed. Run a new shared preview before saving.');
      const expected=prepareTimetableRotationTerm_(current,policy,false);
      const hard=setup=>JSON.stringify([...new Set((setup.rules||[]).filter(rule=>['locked','required'].includes(rule.mode)&&
        !(rule.kind==='pattern'&&policy.coreSubjects.includes(rule.subject?.toLowerCase()))&&
        !(rule.kind==='avoid-slot'&&policy.mathsSubjects.includes(rule.subject)&&policy.afterMathsSlots.includes(rule.slot)&&
          String(rule.grade)==='8'&&rule.day==null&&!rule.teacher&&!rule.group))
        .map(rule=>JSON.stringify(rule,Object.keys(rule).sort())))].sort());
      const draft=normalizeScheduleDraft_(preview);
      if(lockSubjects.some(title=>!current.catalog.subjects.some(subject=>subject.label===title)))
        throw Error('Choose subjects from the saved Classes allocations.');
      if(hard(expected.setup)!==hard(draft.setup))throw Error('The required rules changed. Run a new preview before saving.');
      const movableIds=new Set(preview.entries.filter(row=>row.type!=='class'&&row.movableCommitment).map(row=>row.id));
      const meetingIdentity=row=>JSON.stringify([row.id,row.title,row.type,row.length,row.roomId||'',row.teachers.map(scheduleTeacherKey_).sort()]);
      const approvedMeetings=new Map(policy.meetings.map(row=>[row.id,row]));
      const actualMeetings=draft.entries.filter(row=>row.type!=='class');
      const actualById=new Map(actualMeetings.map(row=>[row.id,row]));
      if(movableIds.size){
        for(const id of movableIds){
          const row=actualById.get(id), approved=approvedMeetings.get(id);
          if(!row||!approved||meetingIdentity(row)!==meetingIdentity(approved)||row.day===null||
            row.day===policy.lifeDay&&['p1',policy.lifeSlot].includes(row.start))
            throw Error('A rescheduled meeting is missing, changed attendees or has an invalid time.');
        }
      }
      const missingRail=policy.meetings.filter(row=>row.title==='RAIL · RAIL OG'&&!actualById.has(row.id));
      const singleRail=missingRail.length===1&&actualMeetings.filter(row=>row.title==='RAIL · RAIL OG'&&movableIds.has(row.id)).length===1;
      const draftPolicy={...policy,meetings:policy.meetings.filter(row=>!movableIds.has(row.id)&&!(singleRail&&row===missingRail[0]))};
      const issues=[...timetableRequiredIssues_(draft).values(),...timetablePolicyOutputIssues_(draft,draftPolicy,current.catalog)];
      if(issues.length)throw Error(issues[0]);
      if(scheduleVariants_(saved,year,term).some(item=>item.name.toLowerCase()===label.toLowerCase()))
        throw Error('A draft already uses that name in '+term+'.');
      const id='draft-'+Utilities.getUuid(),key=scheduleVariantKey_(year,term,id);
      return {draft,key,id,term};
    });
    if(!timetableRotationPlanSignature_(drafts.map(item=>item.draft),rotation,rotationOnly))
      throw Error('The lessons no longer match across both terms. Run a new shared preview.');
    for(const {draft} of drafts){
      const lockedTitles=new Set([...rotation,...lockSubjects]);
      const bundles=Map.groupBy(draft.entries.filter(row=>row.type==='class'&&row.linkId),row=>row.linkId);
      const lockedLinks=new Set([...bundles].filter(([,rows])=>timetableMusicDramaLink_(rows)||
        rows.some(row=>lockedTitles.has(row.title))).map(([id])=>id));
      for(const row of draft.entries)if(row.type==='class'&&(lockedTitles.has(row.title)||lockedLinks.has(row.linkId)))row.locked=true;
    }
    const archive={}, writes={};
    for(const {key,draft} of drafts){
      const revision=Utilities.getUuid();
      archive[key]=scheduleDraftWrites_(key,{...draft,setup:{...draft.setup,straightSwapMode:'locked'}},revision,true);
      writes[key]=revision;
      writes[key+'|name']=label;
    }
    try{
      store.setProperties(Object.assign({},writes,...Object.values(archive)));
      return drafts.map(({term,id})=>({term,id,name:label}));
    }catch(error){
      if(!/property storage quota/i.test(String(error)))throw error;
      for(const key of [...Object.keys(writes),...Object.values(archive).flatMap(Object.keys)])store.deleteProperty(key);
    }
    const payload=JSON.stringify(archive);
    const file=DriveApp.createFile('Periodic Table timetable drafts '+year+' '+Utilities.getUuid()+'.json',payload,MimeType.PLAIN_TEXT);
    try{
      if(file.getBlob().getDataAsString()!==payload)throw Error('Drive did not verify the draft file.');
      for(const {key} of drafts)writes[key+'|archive']=file.getId();
      store.setProperties(writes);
    }catch(error){
      for(const key of Object.keys(writes))store.deleteProperty(key);
      file.setTrashed(true);
      throw error;
    }
    return drafts.map(({term,id})=>({term,id,name:label}));
  }finally{lock.releaseLock();}
}

function previewTimetableRotationSwap(year,firstTerm,secondTerm,firstId,secondId,rotation,mode='locked',fromEmpty=false,timing={}){
  requireSchoolPlannerEditor_();
  if(!['locked','preferred','open'].includes(mode))throw Error('Choose Locked, Preferred or Open.');
  if(firstTerm===secondTerm||!firstTerm||!secondTerm||(!fromEmpty&&(!firstId||!secondId))||!Array.isArray(rotation)||rotation.length!==2||rotation[0]===rotation[1])
    throw Error('Choose two different terms and two rotation subjects. Choose drafts if you want to use their lesson placements.');
  const saved=PropertiesService.getScriptProperties().getProperties();
  const searchSeed=fromEmpty&&Number.isInteger(timing.searchSeed)?timing.searchSeed>>>0:0;
  const sources=[[firstTerm,firstId],[secondTerm,secondId]].map(([term,id])=>{
    let current=getScheduleDraft(year,term,id);
    const savedPolicy=timetableHardPolicy_(saved,year,term);
    const benchmark=fromEmpty&&timing.handleBuild===true&&id?current:null;
    const lifeLocks=benchmark?.entries.filter(entry=>entry.type==='class'&&entry.title==='Life Skills'&&
      entry.locked&&entry.day===savedPolicy?.lifeDay&&entry.start===savedPolicy?.lifeSlot);
    const policy=benchmark&&savedPolicy?{...savedPolicy,setupRules:benchmark.setup.rules,
      meetings:benchmark.entries.filter(entry=>entry.type!=='class')}:savedPolicy;
    if(!policy)throw Error('Set up and validate the timetable rules for both terms first.');
    if(rotation.some(title=>!current.catalog.subjects.some(course=>course.label===title)))
      throw Error('Choose two rotation subjects that appear in both terms.');
    const setup={...current.setup,...(fromEmpty&&policy.setupRules&&!benchmark?{...policy.linkedSetup,rules:policy.setupRules}:{})};
    if(Array.isArray(timing.preferences))setup.rules=[...(setup.rules||[]).filter(rule=>rule.mode!=='preferred'),
      ...normalizeTimetableRules_(timing.preferences.filter(rule=>rule.mode==='preferred'),setup)];
    if(lifeLocks?.length){
      const unassigned=new Map(lifeLocks.filter(row=>!row.teachers.length).map(row=>[row.groups[0],row.roomId]));
      const subjects=current.catalog.subjects.map(course=>course.label!=='Life Skills'?course:{...course,
        groups:course.groups.map(group=>unassigned.has(group.label)?{...group,assigned:[]}:group)});
      current={...current,catalog:{...current.catalog,subjects}};
      policy.rooms={...policy.rooms};
      for(const row of lifeLocks.filter(entry=>!entry.teachers.length)){
        const key=timetablePolicyClassKey_(row);
        policy.rooms[key]=[...new Set([...(policy.rooms[key]||[]),row.roomId])];
      }
    }
    if(benchmark){
      const roomById=new Map(current.catalog.rooms.map(room=>[room.id,room]));
      policy.rooms={...policy.rooms};
      for(const entry of benchmark.entries){
        if(entry.type!=='class'||!['Arabic Social Studies','Islamic Studies'].includes(entry.title)||
          !entry.groups.every(group=>/^Grade 0?6 /.test(group)))continue;
        const room=roomById.get(entry.roomId),key=timetablePolicyClassKey_(entry);
        if(room?.teaching===false||!room||!Number.isInteger(policy.seats[key])||room.capacity<policy.seats[key])continue;
        policy.rooms[key]=[...new Set([...(policy.rooms[key]||[]),room.id])];
      }
    }
    const prepared=prepareTimetableRotationTerm_({...current,setup,entries:fromEmpty&&(searchSeed||!id)?lifeLocks||[]:current.entries},policy,fromEmpty===true);
    const omittedIds=new Set(fromEmpty&&timing.railOnce===true?prepared.entries.filter(entry=>
      entry.type!=='class'&&entry.title==='RAIL · RAIL OG').slice(1).map(entry=>entry.id):[]);
    prepared.entries=prepared.entries.filter(entry=>!omittedIds.has(entry.id));
    const originallyLocked=new Set(benchmark?.entries.filter(entry=>entry.locked).map(entry=>entry.id));
    const movable=fromEmpty&&timing.moveSundayOpeningMeetings===true?prepared.entries.filter(entry=>
      entry.type!=='class'&&!originallyLocked.has(entry.id)):[];
    const movableIds=new Set(movable.map(entry=>entry.id));
    if(movableIds.size)prepared.entries=prepared.entries.map(entry=>movableIds.has(entry.id)?
      {...entry,day:null,start:null,locked:false,movableCommitment:{day:policy.lifeDay,slots:[policy.lifeSlot],
        ...(entry.title==='Subject Leader Meeting'?{allowedDays:[3,4]}:{})}}:entry);
    if(timing.workCommitments===true){
      const added=workingScheduleEntries_(year,term,saved,prepared.entries).pending.filter(entry=>
        entry.teachers.length===1&&timetableWork_(prepared.setup,entry)&&!timetableContact_(prepared.setup,entry));
      prepared.entries.push(...added.map(entry=>({...entry,movableCommitment:{day:policy.lifeDay,slots:[policy.lifeSlot]}})));
    }
    prepared.setup.contactLeaders=current.catalog.teachers.filter(t=>current.catalog.leaders.includes(t.id)).map(t=>scheduleTeacherKey_(t.name));
    const roomBlocks=new Map(current.catalog.rooms.map(room=>[room.id,
      new Set(roomYearSetting_(saved,'blocked|'+roomPlanYear_(year)+'|'+term+'|'+room.id)||[])]));
    const rules=prepared.setup.rules;
    const roomChoices=new Map(prepared.entries.filter(entry=>entry.type==='class'&&!entry.locked).map(entry=>
      [entry.id,timetableRoomOptions_(year,term,saved,{...current.catalog,rules},entry,policy)]));
    const issues=fromEmpty?[...prepared.preparationIssues,...timetablePolicyInputIssues_(prepared,policy,current.catalog)]:
      timetablePolicyOutputIssues_(prepared,policy,current.catalog);
    return {policy:{...policy,meetings:policy.meetings.filter(entry=>!movableIds.has(entry.id)&&!omittedIds.has(entry.id))},catalog:current.catalog,draft:prepared,setup:prepared.setup,rules,roomBlocks,roomChoices,searchSeed,classesFirst:movableIds.size>0,
      handleBuild:timing.handleBuild===true,p08Caps:timing.p08Caps,coreDailyPattern:timing.handleBuild===true,
      openingOnly:timing.handleBuild===true&&timing.openingOnly===true,
      exhaustOpening:timing.handleBuild===true&&timing.exhaustOpening===true,
      witnessOnly:timing.handleBuild===true&&timing.witnessOnly===true,witnessEntries:timing.witnessOnly===true?benchmark?.entries:[],
      groupedBuild:fromEmpty&&timing.groupedBuild===true,
      solverEngine:timing.solverEngine,
      browserSolution:timing.browserSolution,
      traceGroup:timing.handleBuild===true?timing.traceGroup:'',
      avoidedOpenings:timing.handleBuild===true?timing.avoidedOpenings:[],
      inputIssues:issues.map(issue=>term+' · '+issue)};
  });
  const inputIssues=sources.flatMap(source=>source.inputIssues);
  if(inputIssues.length)return {mode,blocked:true,status:'setup',problems:inputIssues};
  if(mode==='open'&&timing.checkOnly!==true){
    const plans=sources.map((source,index)=>previewTimetableRules(year,[firstTerm,secondTerm][index],{
      ...source.draft,setup:{...source.draft.setup,straightSwapMode:'open'}
    },false));
    const gaps=plans.map(plan=>plan.entries?.filter(entry=>entry.type==='class'&&entry.day===null)
      .reduce((sum,row)=>sum+row.length,0)??null);
    const issues=plans.map(plan=>plan.setupIssues||plan.ruleIssues||[]);
    return {mode,independent:true,gaps,issues,complete:gaps.every(gap=>gap===0)&&issues.every(list=>!list.length)};
  }
  const [a,b]=sources;
  const diagnostic=timing.rotationOnly===true;
  const earlyCore=diagnostic&&timing.earlyCore===true&&!fromEmpty;
  if(earlyCore)for(const source of sources)source.roomChoices.clear();
  const secondDraft=fromEmpty?orientMusicDramaSwap_(a.draft,b.draft):b.draft;
  const result=timetableRotationPreview_(a.draft,secondDraft,rotation,{first:a,second:b},fromEmpty===true,
    timing.checkOnly===true,diagnostic&&!earlyCore,earlyCore);
  if(a.witnessOnly&&result.witness)return {witness:result.witness,status:result.witness.passed?'witness-pass':'witness-fail'};
  if(result.browserModel)return result;
  if(a.openingOnly&&result.opening)return {opening:result.opening,status:'opening'};
  if(result.blocked)return {...result,mode,diagnostic,status:result.provenInfeasible?'infeasible':result.searchFailed?'search-limit':'setup'};
  if(result.preflight)return {...result,mode,diagnostic,status:'checked'};
  const issues=result.plans.map((plan,i)=>[...new Set([
    ...timetableRequiredIssues_(plan).values(),...timetablePolicyOutputIssues_(plan,sources[i].policy,sources[i].catalog)
  ])]);
  const complete=!result.unresolved.length&&!result.unmatchedSlots.length&&!issues.some(rows=>rows.length)&&
    (mode!=='locked'||timetableRotationPlanSignature_(result.plans,rotation));
  return {...result,mode,issues,complete,diagnostic,status:complete?'complete':'search-limit',
    fingerprints:complete?result.plans.map(plan=>Utilities.base64EncodeWebSafe(
      Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,timetablePlacementSignature_(plan))).slice(0,14)):[],
    metrics:result.plans.map((plan,index)=>timetableCoreByPeriod_(plan,sources[index].policy.coreSubjects)),
    blocked:mode==='locked'&&!complete,independent:mode==='preferred'&&!complete};
}

function previewTimetableHandleOption(year,terms,rotation,seed,options={}){
  requireSchoolPlannerEditor_();
  if(!Array.isArray(terms)||terms.length!==2||!Number.isInteger(seed)||seed<1||seed>60)
    throw Error('Choose two semesters and a valid starting point.');
  const saved=PropertiesService.getScriptProperties().getProperties();
  const caps=Number(year)===2027?{Arabic:12,Science:10,English:6,Maths:6}:{};
  const benchmarkIds=terms.map(term=>listTimetableReviewDrafts(year,term).find(draft=>draft.name==='P08 Caps Review')?.id);
  if(benchmarkIds.some(id=>!id))throw Error('P08 Caps Review must exist in both semesters.');
  const previous=Array.isArray(options.regressFrom)?options.regressFrom.slice(0,6).filter(row=>
    typeof row?.group==='string'&&row.group.length<=80&&Number.isInteger(row.day)&&row.day>=0&&row.day<=6&&
    /^p\d{1,2}$/.test(row.start)):[];
  const preview=previewTimetableRotationSwap(year,...terms,...benchmarkIds,rotation,'locked',true,
    {searchSeed:previous.length?seed+271:seed,handleBuild:true,p08Caps:caps,avoidedOpenings:previous,
      openingOnly:options.openingOnly===true,exhaustOpening:options.exhaustOpening===true,
      witnessOnly:options.witnessOnly===true,traceGroup:options.traceEnglish===true?'Grade 8 6':'',
      workCommitments:options.workCommitments===true&&!options.witnessOnly,
      moveSundayOpeningMeetings:options.flexibleMeetings===true,
      railOnce:options.railOnce===true,preferences:options.preferences,groupedBuild:options.groupedBuild===true,
      solverEngine:options.solverEngine,browserSolution:options.browserSolution});
  if(preview.browserModel)return preview;
  if(options.witnessOnly===true)return {seed,status:preview.status,witness:preview.witness,problems:preview.problems||[]};
  if(options.openingOnly===true)return {seed,status:preview.status,opening:preview.opening||[],problems:preview.problems||[]};
  const blockedGroups=new Set((preview.unresolved||[]).flatMap(row=>row.group.split(', ')));
  const regressionOpening=(preview.rotationPairs||[]).slice().sort((a,b)=>
    Number(b.groups.some(group=>blockedGroups.has(group)))-Number(a.groups.some(group=>blockedGroups.has(group)))||
    a.day-b.day||a.start.localeCompare(b.start,undefined,{numeric:true})).slice(0,6)
    .map(row=>({group:row.groups.find(group=>blockedGroups.has(group))||row.groups[0],day:row.day,start:row.start}));
  const summary={seed,status:preview.status,problems:[...(preview.problems||[]),...(preview.issues||[]).flat()].slice(0,12),
    gaps:(preview.unresolved||[]).reduce((total,row)=>total+row.periods,0),
    unplaced:preview.unresolved||[],unmatched:preview.unmatchedSlots?.length||0,
    diagnostics:preview.diagnostics||[],reservedSwaps:preview.reservedSwaps,backtracks:preview.backtracks||[],
    regressionOpening,changedOpenings:previous.length,pairedSwaps:preview.pairedSlots,
    opening:preview.opening||[],openingSearch:preview.openingSearch,layerTrace:preview.layerTrace||[],
    traceLessons:options.traceEnglish===true?preview.plans?.map((plan,index)=>({term:terms[index],
      lessons:plan.entries.filter(row=>row.title==='English'&&row.groups.includes('Grade 8 6'))
        .map(row=>({day:row.day,start:row.start,length:row.length})),
      meetings:plan.entries.filter(row=>row.type!=='class'&&row.teachers.length>1&&row.day!=null).length,
      individualCommitments:plan.entries.filter(row=>row.movableCommitment&&row.teachers.length===1&&row.day!=null).length})):undefined};
  const breaches=(preview.metrics||[]).flatMap((rows,index)=>Object.entries(caps).flatMap(([subject,cap])=>{
    const count=rows.find(row=>row.period===8)?.subjects?.[subject]||0;
    return count>cap?[terms[index]+' '+subject+' P08 '+count+' exceeds '+cap]:[];
  }));
  if(breaches.length)return {...summary,status:preview.complete?'cap':summary.status,problems:[...summary.problems,...breaches]};
  if(!preview.complete)return summary;
  const registry=roomRegistry_(saved),scenario=year===2026?'current':Number(year)===2027?'all':String(year);
  const plans=preview.plans.map((plan,index)=>{
    const term=terms[index],targets=roomPlanGroups_(scenario,term,saved);
    const wholeClassRotation=[...new Set(preview.rotationPairs.map(row=>row.groups.join(' / ')))].map(group=>({
      group,pass:true,detail:'Same bell slots in both semesters.'
    }));
    return {...plan,term,year:Number(year),scenario,targets,wholeClassRotation,
      roomEvents:roomDraft_(scenario,term,saved,targets,registry.assignments,plan).events};
  });
  return {...summary,plans,caps,signature:preview.fingerprints.join(':'),metrics:preview.metrics};
}
function getStagingTimetableSolverAssets(){
  requireStagingPilotAccess_();
  requireSchoolPlannerEditor_();
  return JSON.parse(HtmlService.createHtmlOutputFromFile('TimetableSolverWorker').getContent());
}

