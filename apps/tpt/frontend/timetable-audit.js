/* Independent timetable audit. Reads raw records and never calls the planner or its validators. */
function stressAuditTimetable(plans,{rooms=[],rotation=[],caps={},requiredMeetings=[],samePlacements=true,runProbes=true,ruleAudit=true}={}){
  const findings=[], probes=[];
  const key=parts=>JSON.stringify(parts);
  const normalize=value=>String(value??'').trim().toLowerCase().replace(/\s+/g,' ');
  const teacher=name=>normalize(String(name).replace(/\s*\(iqra\)$/i,'').split(',').reverse().join(' '));
  const subject=value=>normalize(value).replace(/^visual arts$/,'visual art')
    .replace(/^english social studies$/,'social studies english').replace(/^tech$/,'design/digital technology');
  const bucket=value=>subject(value).replace(/^maths (enriched|essential)$/,'maths');
  const roomById=new Map(rooms.map(room=>[room.id,room]));
  const groupsFor=row=>{
    const raw=row.linkId&&row.cohortGroups?.length?row.cohortGroups:row.groups||[];
    return [...new Set(raw.flatMap(value=>{
      const label=normalize(value);
      const match=label.match(/^grade 0*([0-9]+) ([0-9]+[ab]?(?:\s*\+\s*[0-9]+[ab]?)*)$/);
      if(!match)return label?['group:'+label]:[];
      return match[2].split(/s*\+\s*/).flatMap(section=>{
        const suffix=section.match(/[ab]$/)?.[0];
        const base='grade '+Number(match[1])+' '+Number(section.replace(/[ab]$/,''));
        return suffix?[base+suffix]:[base+'a',base+'b'];
      });
    }))];
  };
  const lessonGroup=row=>key([subject(row.title),(row.groups||[]).map(group=>normalize(group)
    .replace(/^grade 0*([0-9]+) 0*([0-9]+)/,'grade $1 $2')).sort()]);
  const display=row=>row.title+' · '+((row.groups||[]).join(', ')||(row.teachers||[]).join(', '));
  const scan=(plan,emit,physicalOnly=false)=>{
    const setup=plan.setup||{}, rows=Array.isArray(plan.entries)?plan.entries:[];
    const bells=new Map(), ids=new Set(), links=new Map(), teacherSlots=new Map(), classSlots=new Map(), roomSlots=new Map();
    const teachersByDay=new Map(), weekly=new Map(), subjectPeriods=new Map(), coreDays=new Map(), actual=new Map();
    const append=(map,k,v)=>{const list=map.get(k)||[];list.push(v);map.set(k,list);};
    const tally=(map,k,n)=>map.set(k,(map.get(k)||0)+n);
    const findingsAt=(code,row,day,period,detail)=>emit(code,display(row),day,period,detail);
    for(const day of setup.days||[]){
      let blocks=day.mode==='custom'?day.blocks:setup.blocks;
      blocks=Array.isArray(blocks)?blocks:[];
      if(day.mode==='short'){
        const end=blocks.findIndex(block=>block.id===day.cutoff&&block.type==='period');
        if(end<0)emit('bell','Invalid short day',day.weekday,'','Final teaching period is missing.');
        blocks=end<0?[]:blocks.slice(0,end+1);
      }
      if(bells.has(day.weekday)||new Set(blocks.map(block=>block.id)).size!==blocks.length||
        blocks.some(block=>!Number.isFinite(block.minutes)||block.minutes<=0))
        emit('bell','Invalid bell template',day.weekday,'','Check duplicate days, block IDs and durations.');
      let segment=0;
      bells.set(day.weekday,blocks.flatMap(block=>block.type==='break'?(segment++,[]):block.type==='period'?[{id:block.id,segment}]:[]));
    }
    const rules=(setup.rules||[]).filter(rule=>rule.mode==='locked'||rule.mode==='required');
    const applies=(rule,row)=> (!rule.subject||subject(rule.subject)===subject(row.title))&&
      (!rule.teacher||(row.teachers||[]).some(name=>teacher(name)===teacher(rule.teacher)))&&
      (!rule.grade||(row.groups||[]).some(group=>normalize(group).startsWith('grade '+Number(rule.grade)+' ')))&&
      (!rule.group||(row.groups||[]).some(group=>normalize(group)===normalize(rule.group)));
    for(const row of rows){
      const isClass=row.type==='class', day=row.day, slots=bells.get(day)||[];
      if(!physicalOnly&&!['class','planning','meeting'].includes(row.type))findingsAt('type',row,day,row.start,'Unknown timetable block type.');
      if(!row.id||ids.has(row.id))findingsAt('id',row,day,row.start,'Missing or duplicate timetable block ID.');
      ids.add(row.id);
      if(row.linkId)append(links,row.linkId,row);
      if(day==null||row.start==null){findingsAt('gap',row,day,row.start,'Block has no teaching slot.');continue;}
      const start=slots.findIndex(slot=>slot.id===row.start), length=Number(row.length);
      if(start<0||!Number.isInteger(length)||length<=0||start+length>slots.length){
        findingsAt('bell',row,day,row.start,'This block cannot fit into the day.');continue;
      }
      const span=slots.slice(start,start+length);
      const crosses=span[0].segment!==span.at(-1).segment;
      const members=isClass?groupsFor(row):[];
      const staff=(row.teachers||[]).map(teacher).filter(Boolean);
      const matching=rules.filter(rule=>applies(rule,row));
      if(!physicalOnly){
        if(!staff.length)findingsAt('staff',row,day,row.start,'Teacher is unassigned. Confirm staffing before use.');
        if(isClass&&!members.length)findingsAt('membership',row,day,row.start,'Student membership cannot be established.');
        if(crosses&&!(setup.rules||[]).some(r=>applies(r,row)&&((r.kind==='pattern'&&r.across)||r.kind==='straddle-break')))
          findingsAt('span',row,day,row.start,'The block crosses a break without permission.');
        for(const r of matching){
          const hits=span.some(slot=>slot.id===r.slot)&&(r.day==null||Number(r.day)===day);
          if((r.kind==='slot'&&(!hits||row.start!==r.slot))||(r.kind==='avoid-slot'&&hits)||
            (r.kind==='room'&&r.room!==row.roomId))
            findingsAt('rule',row,day,row.start,'Required '+r.kind+' rule failed.');
        }
        if(isClass){
          const group=lessonGroup(row);
          tally(actual,group,length);
          append(coreDays,group,{row,day,length,crosses,matching});
          staff.forEach(id=>tally(teachersByDay,key([id,day]),length));
        }
        const workOnly=normalize(row.title).startsWith('subject leader')&&setup.subjectLeaderContact===false;
        const namedContact=(setup.contactResponsibilities||[]).map(normalize).includes(normalize(row.title.split(' · ')[0]))||
          (setup.contactResponsibilities||[]).map(normalize).includes(normalize(row.title));
        if(isClass||namedContact&&!workOnly)staff.forEach(id=>tally(weekly,key([id,'weekly-contact']),length));
        if(isClass||!(setup.excludedResponsibilities||[]).map(normalize).includes(normalize(row.title)))
          staff.forEach(id=>tally(weekly,key([id,'weekly-work']),length));
        const room=roomById.get(row.roomId);
        if(isClass&&subject(row.title)!=='pe'&&(!row.roomId||rooms.length&&!room))
          findingsAt('room-data',row,day,row.start,'Room is missing or unconfirmed.');
        if(room?.teaching===false&&isClass)findingsAt('room-fit',row,day,row.start,'Assigned space is unavailable for teaching.');
        if(row.roomId&&(plan.auditRoomBlocks?.[row.roomId]||[]).some(block=>span.some(t=>block===day+':'+t.id)))
          findingsAt('room-closed',row,day,row.start,'Assigned room is blocked at this time.');
        if((plan.auditStaffBlocks||[]).some(block=>staff.includes(teacher(block.teacher))&&
          Number(block.day)===day&&span.some(t=>t.id===block.period)))
          findingsAt('staff-closed',row,day,row.start,'Assigned teacher is unavailable.');
      }
      for(const period of span){
        const slot=[day,period.id];
        for(const id of new Set(staff))append(teacherSlots,key([id,...slot]),row);
        for(const member of members)append(classSlots,key([member,...slot]),row);
        if(row.roomId)append(roomSlots,key([row.roomId,...slot]),row);
        if(period.id===(plan.auditPeriod||'p8')&&isClass){
          const name=bucket(row.title);
          if(!subjectPeriods.has(name))subjectPeriods.set(name,new Set());
          for(const member of members)subjectPeriods.get(name).add(key([day,period.id,member]));
        }
      }
    }
    for(const [code,slots] of [['teacher-clash',teacherSlots],['class-clash',classSlots],['room-clash',roomSlots]]){
      for(const [slot,occupants] of slots)if(occupants.length>1){
        const [resource,day,period]=JSON.parse(slot);
        const intendedPE=code==='room-clash'&&occupants.every(e=>subject(e.title)==='pe')&&
          (resource==='gym-published'||occupants.length===2&&occupants[0].linkId&&occupants[0].linkId===occupants[1].linkId);
        if(!intendedPE)emit(code,resource,day,period,occupants.map(display).join(' / '));
      }
    }
    if(physicalOnly)return;
    for(const [id,rows] of links){
      const first=rows[0];
      if(rows.length<2||rows.some(row=>row.day!==first.day||row.start!==first.start||row.length!==first.length))
        emit('link',id,first.day,first.start,'Linked lessons are missing or no longer simultaneous.');
      if(rows.some(row=>row.splitRoomRequired)&&new Set(rows.map(row=>row.roomId).filter(Boolean)).size!==rows.length)
        emit('split-room',id,first.day,first.start,'Split groups need separate rooms.');
    }
    const leaders=new Set((setup.contactLeaders||[]).map(teacher));
    for(const [index,kind] of [[teachersByDay,'daily-teaching'],[weekly,'weekly-contact'],[weekly,'weekly-work']]){
      for(const [k,n] of index){
        const [id,scope]=JSON.parse(k);
        if(kind!=='daily-teaching'&&scope!==kind)continue;
        for(const r of rules.filter(r=>r.kind===kind&&(!r.teacher||teacher(r.teacher)===id)&&
          (!r.role||(r.role==='leader')===leaders.has(id))&&(kind!=='daily-teaching'||r.day==null||Number(r.day)===scope))){
          if(n>r.amount)emit('load',id,kind==='daily-teaching'?scope:null,'',n+' '+kind+' periods exceed '+r.amount+'.');
        }
      }
    }
    for(const blocks of coreDays.values()){
      const pattern=blocks[0].matching.find(r=>r.kind==='pattern');
      if(!pattern)continue;
      const placed=blocks.map(x=>x.day);
      const doubles=blocks.filter(x=>x.length===2&&(!pattern.across||x.crosses));
      if(doubles.length!==Number(pattern.doubles)||blocks.filter(x=>x.length===1).length!==Number(pattern.singles)||
        new Set(placed).size!==blocks.length)
        findingsAt('pattern',blocks[0].row,null,'','Weekly singles, break-straddling doubles or day distribution are wrong.');
    }
    for(const [name,cap] of Object.entries(caps)){
      const count=(subjectPeriods.get(bucket(name))?.size||0)/2;
      if(count>cap)emit('period-cap',name,null,plan.auditPeriod||'p8',count+' section-equivalent periods exceed '+cap+'.');
    }
    const expected=new Map();
    for(const target of plan.targets||[]){
      if(!target.periods)continue;
      const label='Grade '+target.grade+' '+target.name;
      const name=subject(target.subject);
      const groupKey=key([name,normalize(label).replace(/([0-9])[ab]$/,'$1')]);
      const previous=expected.get(groupKey)||{periods:0,sizes:[]};
      previous.periods+=target.periods;
      if(Number.isFinite(target.seats))previous.sizes.push({seats:target.seats,source:target.seatSource||'unknown'});
      expected.set(groupKey,previous);
    }
    if(!expected.size)emit('inventory-unverified','Class demand',null,'','No independent Classes inventory was supplied.');
    else{
      const placed=new Map();
      for(const row of rows.filter(e=>e.type==='class'&&e.day!=null))for(const group of row.groups||[]){
        const k=key([subject(row.title),normalize(group).replace(/([0-9])[ab]$/,'$1')]);
        tally(placed,k,row.length);
        const r=roomById.get(row.roomId),sizes=expected.get(k)?.sizes||[];
        if(r&&Number.isFinite(r.capacity)&&sizes.length){
          const least=sizes.reduce((a,b)=>a.seats<=b.seats?a:b);
          const actualCount=['actual','enrollment'].includes(least.source)&&sizes.length===1;
          if(least.seats>r.capacity)findingsAt(actualCount?'room-fit':'room-fit-unconfirmed',row,row.day,row.start,
            (r.name||r.id)+' has capacity '+r.capacity+'. The '+least.source+' headcount is '+least.seats+'.');
        }
      }
      for(const k of new Set([...expected.keys(),...placed.keys()])){
        const n=placed.get(k)||0, need=expected.get(k)?.periods||0;
        if(n!==need)emit(n<need?'missing-demand':'extra-demand',JSON.parse(k).join(' · '),null,'',n+' scheduled, '+need+' required.');
      }
    }
    for(const [name,count] of Object.entries(plan.auditMeetings||Object.fromEntries(requiredMeetings.map(name=>[name,1])))){
      const found=rows.filter(e=>e.type!=='class'&&e.title===name&&e.day!=null).length;
      if(found!==count)emit('meeting',name,null,'',found+' meetings placed, '+count+' expected.');
    }
    return Object.fromEntries([...subjectPeriods].map(([name,items])=>[name,items.size/2]));
  };
  const results=plans.map((plan,index)=>{
    const issues=[];
    const counts=scan(plan,(code,label,day,period,detail)=>{
      const issue={term:plan.term||'S'+(index+1),code,label,day,period,detail};
      issues.push(issue);findings.push(issue);
    });
    if(runProbes&&plan.entries?.length){
      const first=plan.entries.find(row=>row.type==='class'&&row.day!=null&&row.teachers?.length);
      if(first){
        const template={...first,id:'audit-probe',title:'Audit Probe',linkId:'',locked:false,cohortGroups:[]};
        const cases=[
          ['Teacher Double Booking','teacher-clash',{...template,groups:[],roomId:''}],
          ['Class Double Booking','class-clash',{...template,teachers:[],groups:first.groups,roomId:''}],
          ...(first.roomId?[['Room Double Booking','room-clash',{...template,teachers:[],groups:[],roomId:first.roomId}]]:[]),
          ['Invalid Start','bell',{...template,start:'audit-invalid-slot'}],
          ['Unplaced Block','gap',{...template,day:null,start:null}],
          ['Duplicate Block ID','id',{...first}]
        ];
        for(const [test,code,poison] of cases){
          const clean=[], changed=[];
          scan(plan,kind=>clean.push(kind),true);
          scan({...plan,entries:[...plan.entries,poison]},kind=>changed.push(kind),true);
          probes.push({term:plan.term||'S'+(index+1),test,detected:changed.filter(k=>k===code).length>clean.filter(k=>k===code).length});
        }
      }
    }
    return {term:plan.term||'S'+(index+1),counts,issues,...(ruleAudit&&typeof auditDraftSetupRules==='function'?{setupRules:auditDraftSetupRules(plan)}:{})};
  });
  if(plans.length===2&&rotation.length===2){
    const [a,b]=plans;
    const swap=rotation.map(subject);
    const signature=(plan,reverse)=>key(plan.entries.filter(e=>e.type==='class'&&
      (samePlacements||swap.includes(subject(e.title))||['music','drama'].includes(subject(e.title)))).map(e=>{
      let name=subject(e.title);
      if(reverse&&swap.includes(name))name=swap[1-swap.indexOf(name)];
      else if(reverse&&name==='music')name='drama';
      else if(reverse&&name==='drama')name='music';
      return key([name,(e.groups||[]).map(normalize).sort(),e.day,e.start,e.length]);
    }).sort());
    const staffSignature=plan=>key(plan.entries.filter(e=>e.type==='class'&&swap.includes(subject(e.title)))
      .map(e=>key([subject(e.title),(e.teachers||[]).map(teacher).sort(),e.day,e.start,e.length])).sort());
    if(signature(a,true)!==signature(b,false)||staffSignature(a)!==staffSignature(b))findings.push({term:'Both',code:'rotation',label:'Semester rotations',detail:'A class moved or did not switch to its required counterpart.'});
  }
  return {results,findings,probes};
}
