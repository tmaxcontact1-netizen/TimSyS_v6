function timetableHardPolicy_(saved,year,term){
  const file=saved[['SCHEDULE-hard-policy',year,term].join('|')];
  return file?JSON.parse(DriveApp.getFileById(file).getBlob().getDataAsString()):null;
}

function timetablePolicyClassKey_(entry){
  const title=String(entry.title).trim().toLowerCase().replace(/^visual arts$/,'visual art')
    .replace(/^english social studies$/,'social studies english').replace(/^tech$/,'design/digital technology');
  const groups=entry.groups.map(label=>{
    const normalized=label.toLowerCase().trim().replace(/^grade 0/,'grade ').replace(/\s*\+\s*/g,'+');
    return /^(maths essential|maths enriched|drama|music)$/.test(title)?
      normalized.replace(/[ab](?=\+|$)/g,''):normalized;
  }).sort();
  return JSON.stringify([title,groups,entry.teachers.map(scheduleTeacherKey_).sort()]);
}

function timetablePolicyInventory_(entries){
  const classes={}, linked={};
  const courses=entries.filter(entry=>entry.type==='class');
  const bundles=new Map();
  for(const entry of courses){
    const key=timetablePolicyClassKey_(entry);
    const row=classes[key]||(classes[key]={periods:0,rooms:[]});
    row.periods+=entry.length;
    if(!row.rooms.includes(entry.roomId||''))row.rooms.push(entry.roomId||'');
    if(entry.linkId){
      if(!bundles.has(entry.linkId))bundles.set(entry.linkId,[]);
      bundles.get(entry.linkId).push([key,entry.length]);
    }
  }
  for(const group of bundles.values()){
    const key=JSON.stringify(group.map(row=>row[0]).sort());
    linked[key]=(linked[key]||0)+Math.min(...group.map(row=>row[1]));
  }
  return {classes,linked};
}

function timetablePolicyExpectedClasses_(catalog){
  const names=new Map(catalog.teachers.map(person=>[person.id,person.name]));
  return timetablePolicyInventory_(catalog.subjects.flatMap(course=>course.groups.filter(group=>group.periods>0)
    .map(group=>({title:course.label,type:'class',groups:[group.label],teachers:group.assigned.map(id=>names.get(id)||id),
      length:group.periods,roomId:group.room||''})))).classes;
}

function timetableSplitFamily_(subject,group){
  if(/^(music|drama)$/.test(subject))return 'music-drama';
  if(subject==='pe')return 'pe';
  if(subject==='visual art'&&/^grade [78] /.test(group))return 'art';
  return '';
}

function timetablePolicyInputIssues_(draft,policy,catalog){
  const issues=[];
  const calendar=setup=>JSON.stringify([setup.weekStart,setup.start,setup.end,setup.blocks,setup.days],
    (key,value)=>value&&typeof value==='object'&&!Array.isArray(value)?
      Object.fromEntries(Object.keys(value).sort().map(field=>[field,value[field]])):value);
  if(calendar(draft.setup)!==calendar(policy.bells))issues.push('The build must use the approved bell schedule.');
  const expected=timetablePolicyExpectedClasses_(catalog);
  const actual=timetablePolicyInventory_(draft.entries);
  for(const key of new Set([...Object.keys(expected),...Object.keys(actual.classes)])){
    const target=expected[key]?.periods||0, count=actual.classes[key]?.periods||0;
    const [subject,groups]=JSON.parse(key);
    if(target!==count)issues.push(subject+' · '+groups.join(', ')+' has '+count+' of '+target+' required periods with the assigned staff.');
    if(subject!=='pe'&&actual.classes[key]&&(!policy.rooms[key]||
      actual.classes[key].rooms.some(room=>!room||!policy.rooms[key].includes(room))))
      issues.push(subject+' · '+groups.join(', ')+' needs an approved room.');
  }
  for(const key of new Set([...Object.keys(policy.linked),...Object.keys(actual.linked)])){
    const members=JSON.parse(key).map(item=>JSON.parse(item));
    if(members.every(([subject,groups])=>groups.length===1&&timetableSplitFamily_(subject,groups[0])))continue;
    const queued=actual.linked[key]||0, required=policy.linked[key]||0;
    if(queued===required)continue;
    const label=JSON.parse(key).map(item=>JSON.parse(item).slice(0,2).flat().join(' ')).join(' / ');
    issues.push(label+' has '+queued+' linked periods queued and '+required+' required.');
  }
  const splitPeriods=new Map(), splitBlocks=new Map();
  const splitKey=(subject,group)=>{
    const family=timetableSplitFamily_(subject,group);
    return family?family+' · '+group.replace(/[ab]$/,''):'';
  };
  for(const [key,record] of Object.entries(expected)){
    const [subject,groups]=JSON.parse(key), group=groups.length===1&&splitKey(subject,groups[0]);
    if(group){const periods=splitPeriods.get(group)||[];periods.push(record.periods);splitPeriods.set(group,periods);}
  }
  for(const entry of draft.entries.filter(row=>row.type==='class')){
    const [subject,groups]=JSON.parse(timetablePolicyClassKey_(entry));
    if(groups.length!==1||!splitKey(subject,groups[0]))continue;
    const block=entry.linkId||entry.id, rows=splitBlocks.get(block)||[];
    rows.push({entry,subject,group:groups[0],key:splitKey(subject,groups[0])});splitBlocks.set(block,rows);
  }
  const paired=new Map();
  for(const rows of splitBlocks.values()){
    const [first,second]=rows;
    if(rows.length!==2||first.key!==second.key||first.entry.length!==second.entry.length||
      new Set(rows.flatMap(({entry})=>entry.teachers.map(scheduleTeacherKey_))).size!==2||
      (first.key.startsWith('music-drama')?first.subject===second.subject:first.group===second.group)){
      issues.push(first.key+' must be paired as one block with two different teachers.');continue;
    }
    paired.set(first.key,(paired.get(first.key)||0)+first.entry.length);
  }
  for(const [key,periods] of splitPeriods){
    const queued=paired.get(key)||0;
    if(periods.length!==2||periods.some(required=>required!==queued))
      issues.push(key+' has '+queued+' paired periods queued against Classes ('+periods.join(' / ')+').');
  }
  return issues;
}

function timetablePolicyMeetingKey_(entry){
  return JSON.stringify([entry.id,entry.title,entry.type,entry.day,entry.start,entry.length,entry.roomId||'',
    entry.teachers.map(scheduleTeacherKey_).sort()]);
}

function timetablePolicyOutputIssues_(draft,policy,catalog){
  const issues=timetablePolicyInputIssues_(draft,policy,catalog), meetings=draft.entries.filter(entry=>entry.type!=='class');
  const actual=new Set(meetings.map(timetablePolicyMeetingKey_));
  for(const entry of policy.meetings)if(!actual.has(timetablePolicyMeetingKey_(entry)))
    issues.push('Fixed commitment missing or moved: '+entry.title+'.');
  if(meetings.some(entry=>{
    if(entry.day!==policy.lifeDay)return false;
    const day=draft.setup.days.find(item=>item.weekday===entry.day);
    return day&&scheduleSpan_(schedulePeriods_(draft.setup,day),entry.start,entry.length,true)
      .some(slot=>slot.id===policy.lifeSlot);
  }))
    issues.push('The Life Skills slot cannot contain a meeting or planning period.');
  const courses=draft.entries.filter(entry=>entry.type==='class');
  const life=courses.filter(entry=>entry.title==='Life Skills');
  if(life.length!==policy.lifeGroups||life.some(entry=>entry.day!==policy.lifeDay||entry.start!==policy.lifeSlot||!entry.locked))
    issues.push('Every Life Skills group must be locked to the approved slot.');
  if(courses.some(entry=>entry.day===null))issues.push('Place every required lesson before treating this build as complete.');
  const days=new Map(draft.setup.days.map(day=>[day.weekday,schedulePeriods_(draft.setup,day)]));
  const rooms=new Map(catalog.rooms.map(room=>[room.id,room]));
  const leaderIds=new Set(catalog.leaders), leader=new Set(catalog.teachers.filter(person=>leaderIds.has(person.id))
    .map(person=>scheduleTeacherKey_(person.name)));
  const accounting={...draft.setup,contactResponsibilities:policy.contactResponsibilities,subjectLeaderContact:false,
    excludedResponsibilities:policy.excludedResponsibilities||[]};
  const daily=new Map(), contact=new Map(), work=new Map();
  const patterns=new Map(), linked=new Map(), booked=new Set(), roomBookings=new Map();
  const tally=(map,key,amount)=>map.set(key,(map.get(key)||0)+amount);
  for(const entry of draft.entries){
    if(entry.day===null)continue;
    const slots=days.get(entry.day)||[];
    const span=scheduleSpan_(slots,entry.start,entry.length,timetableAllowsBreak_(draft.setup.rules||[],entry));
    if(!span.length){issues.push(entry.title+' does not fit the school day.');continue;}
    for(const key of scheduleBusyKeys_(entry,entry.day,span)){
      if(booked.has(key))issues.push('Teacher or class clash: '+entry.title+'.');
      booked.add(key);
    }
    for(const slot of span)if(entry.roomId){
      const key=[entry.day,slot.id,entry.roomId].join('|'), previous=roomBookings.get(key)||[];
      if(previous.some(other=>scheduleRoomConflict_(entry,other)))issues.push('Room clash: '+entry.title+'.');
      previous.push(entry);roomBookings.set(key,previous);
    }
    for(const name of entry.teachers){
      const teacher=scheduleTeacherKey_(name);
      if(entry.type==='class')tally(daily,teacher+'|'+entry.day,entry.length);
      if(timetableContact_(accounting,entry))tally(contact,teacher,entry.length);
      if(timetableWork_(accounting,entry))tally(work,teacher,entry.length);
    }
    if(entry.type!=='class')continue;
    const classKey=timetablePolicyClassKey_(entry), [subject,groups]=JSON.parse(classKey);
    const room=rooms.get(entry.roomId), seats=policy.seats[classKey];
    if(subject!=='pe'&&(!room||room.teaching===false||seats!=null&&room.capacity!=null&&seats>room.capacity))
      issues.push('Unsuitable room: '+entry.title+' · '+groups.join(', ')+'.');
    if(policy.coreSubjects.includes(subject)){
      const counts=patterns.get(classKey)||[0,0,0];
      counts[entry.length===1?0:entry.length===2?1:2]++;
      patterns.set(classKey,counts);
    }
    if(entry.linkId){
      const rows=linked.get(entry.linkId)||[];
      rows.push(entry);linked.set(entry.linkId,rows);
    }
  }
  for(const rows of linked.values())if(rows.length<2||rows.some(row=>
    row.day!==rows[0].day||row.start!==rows[0].start||row.length!==rows[0].length))
    issues.push('Linked lessons must stay together: '+rows[0].title+'.');
  for(const [key,counts] of patterns){
    const [subject,groups]=JSON.parse(key);
    if(counts[0]!==4||counts[1]!==1||counts[2])
      issues.push(subject+' · '+groups.join(', ')+' needs four singles and one double.');
  }
  for(const [key,amount] of daily)if(amount>policy.dailyCap)issues.push(key+' exceeds the daily taught limit.');
  for(const [key,amount] of contact)if(amount>(leader.has(key)?policy.leaderContactCap:policy.weeklyContactCap))
    issues.push(key+' exceeds the weekly contact limit.');
  for(const [key,amount] of work)if(leader.has(key)&&amount>policy.leaderWorkCap)
    issues.push(key+' exceeds the weekly subject leader work limit.');
  return [...new Set(issues)];
}

function timetableApplyHardPolicy_(draft,policy){
  const rules=(draft.setup.rules||[]).filter(rule=>!(rule.kind==='slot'&&rule.subject==='Life Skills')&&
    !(rule.kind==='room'&&/^pe$/i.test(rule.subject))&&
    !(rule.kind==='avoid-slot'&&rule.mode==='required'&&String(rule.grade)==='8'&&rule.day==null&&
      !rule.teacher&&!rule.group&&policy.mathsSubjects.includes(rule.subject)&&policy.afterMathsSlots.includes(rule.slot)));
  rules.push({kind:'slot',mode:'locked',subject:'Life Skills',day:policy.lifeDay,slot:policy.lifeSlot});
  rules.push({kind:'daily-teaching',mode:'required',amount:policy.dailyCap});
  rules.push({kind:'weekly-contact',mode:'required',role:'teacher',amount:policy.weeklyContactCap});
  rules.push({kind:'weekly-contact',mode:'required',role:'leader',amount:policy.leaderContactCap});
  rules.push({kind:'weekly-work',mode:'required',role:'leader',amount:policy.leaderWorkCap});
  return {...draft,setup:{...draft.setup,subjectLeaderContact:false,contactResponsibilities:policy.contactResponsibilities,
    rules:normalizeTimetableRules_(rules,draft.setup)},
    entries:[...draft.entries.filter(entry=>entry.type==='class').map(entry=>/^pe$/i.test(entry.title)?
      {...entry,roomId:'',splitRoomRequired:false}:entry),...policy.meetings.map(entry=>({...entry,locked:true}))]};
}

function timetableCoreByPeriod_(draft,coreSubjects){
  const subjects=new Set(coreSubjects.map(title=>title.toLowerCase()));
  const days=new Map(draft.setup.days.map(day=>[day.weekday,schedulePeriods_(draft.setup,day)]));
  const totals=[];
  for(const [day,slots] of days){
    const covered=slots.map(()=>new Map());
    for(const entry of draft.entries.filter(row=>row.day===day&&row.type==='class')){
      const start=slots.findIndex(slot=>slot.id===entry.start);
      if(start<0)continue;
      const core=subjects.has(entry.title.toLowerCase());
      const halves=scheduleResources_(entry).filter(resource=>/^group:grade \d+ \d+[ab]$/.test(resource));
      for(const coverage of covered.slice(start,start+entry.length))
        for(const half of halves)if(core||!coverage.has(half))coverage.set(half,core?entry.title:'');
    }
    covered.forEach((coverage,index)=>{
      const tally=totals[index]||(totals[index]={period:index+1,core:0,total:0,subjects:{}});
      tally.total+=coverage.size/2;
      for(const title of coverage.values())if(title){
        tally.core+=0.5;
        const subject=/^Maths (Essential|Enriched)$/i.test(title)?'Maths':title;
        tally.subjects[subject]=(tally.subjects[subject]||0)+0.5;
      }
    });
  }
  return totals;
}
