function timetableClassRules_(rules,policy,subjects){
  if(!policy)return rules;
  const core=new Set(policy.coreSubjects);
  return [...rules.filter(rule=>!(rule.kind==='slot'&&rule.subject==='Life Skills')&&
    !(rule.kind==='pattern'&&core.has(rule.subject?.toLowerCase()))),
    {kind:'slot',mode:'locked',subject:'Life Skills',day:policy.lifeDay,slot:policy.lifeSlot},
    ...subjects.filter(course=>core.has(course.label.toLowerCase())).map(course=>
      ({kind:'pattern',mode:'required',subject:course.label,singles:4,doubles:1,across:true}))];
}

function scheduleGroupKey_(subject,label){
    subject=subject.trim().toLowerCase().replace(/^visual arts$/,'visual art');
    label=label.trim().toLowerCase().replace(/\s*\+\s*/g,' + ');
    if(/^(drama|music|maths essential|maths enriched|tech|design\/digital technology|social studies english|english social studies)$/.test(subject))
      label=label.replace(/(\d)[ab](?=\s*\+|$)/g,'$1');
    return subject+'|'+label;
}
function timetableLinkLane_(course,group){
  const subject=course.id.toLowerCase();
  if(subject==='pe')return ['pe',group.label.match(/[AB]$/i)?.[0]?.toUpperCase()];
  if(/^visual arts?$/.test(subject)&&group.grade>6)return ['art',group.label.match(/[AB]$/i)?.[0]?.toUpperCase()];
  if(Number(group.grade)===8&&/^maths (essential|enriched)$/.test(subject))return ['maths',subject.endsWith('enriched')?'A':'B'];
  if(['music','drama'].includes(subject))return ['music-drama',subject==='drama'?'A':'B'];
  if(['tech','design/digital technology','english social studies','social studies english'].includes(subject))
    return ['tech-social-studies',subject.includes('studies')?'A':'B'];
  return [];
}
function mathsLinksFromClasses_(catalog){
  const members=label=>label.replace(/^Grade \d+ /i,'').split(/\s*\+\s*/).map(value=>value.replace(/[AB]$/i,''));
  const subjects=catalog.subjects||[];
  const enriched=subjects.find(course=>course.id==='Maths Enriched')?.groups||[];
  const essential=subjects.find(course=>course.id==='Maths Essential')?.groups||[];
  return Object.fromEntries(enriched.map(group=>[group.label,essential.filter(other=>other.grade===group.grade&&
    other.periods===group.periods&&members(other.label).every(section=>members(group.label).includes(section)))
    .map(other=>other.label).sort()]));
}
function bundlePreparedLessons_(records,mathsLinks,scheduleId){
  const cohorts=record=>record.entry.groups.flatMap(group=>{
    const match=group.match(/^(Grade \d+) (\d+[AB]?(?:\s*\+\s*\d+[AB]?)*)$/i);
    return match?match[2].split(/\s*\+\s*/).map(section=>match[1]+' '+section.replace(/[AB]$/i,'')):[];
  });
  const buckets=new Map(), ready=[],blocked=[];
  const explicit=Boolean(mathsLinks);
  const maths=explicit?records.filter(record=>record.family==='maths'):[];
  const used=new Set();
  const selected=Object.values(mathsLinks||{}).flat();
  for(const record of maths.filter(item=>item.lane==='A')){
    const partners=mathsLinks[record.entry.groups[0]]||[];
    if(!partners.length||partners.some(label=>selected.filter(item=>item===label).length!==1))continue;
    const matches=partners.map(label=>maths.find(other=>other.lane==='B'&&other.entry.groups[0]===label&&
      other.weekIndex===record.weekIndex&&other.entry.length===record.entry.length));
    const cohortGroups=matches.flatMap(other=>other?cohorts(other).map(group=>group+'A'):[]);
    if(matches.some(other=>!other)||!cohortGroups.length)continue;
    const linkId=scheduleId();
    ready.push({...record.entry,linkId,cohortGroups},...matches.map(other=>({...other.entry,linkId})));
    [record,...matches].forEach(item=>used.add(item));
  }
  blocked.push(...maths.filter(record=>!used.has(record)).map(record=>record.entry));
  for(const record of records){
    if(explicit&&record.family==='maths')continue;
    const key=[record.family,record.weekIndex,record.entry.length].join('|');
    if(!buckets.has(key))buckets.set(key,[]);
    buckets.get(key).push({...record,cohorts:cohorts(record)});
  }
  for(const bucket of buckets.values()){
    while(bucket.length){
      const component=[bucket.shift()];
      for(let i=0;i<component.length;i++){
        for(let j=bucket.length-1;j>=0;j--){
          if(bucket[j].lane===component[i].lane||!bucket[j].cohorts.some(group=>component[i].cohorts.includes(group)))continue;
          component.push(...bucket.splice(j,1));
        }
      }
      const coverage=new Map();
      for(const record of component)for(const group of record.cohorts){
        if(!coverage.has(group))coverage.set(group,[]);
        coverage.get(group).push(record.lane);
      }
      if(!coverage.size||[...coverage.values()].some(lanes=>lanes.length!==2||!lanes.includes('A')||!lanes.includes('B'))){
        blocked.push(...component.map(record=>record.entry));
        continue;
      }
      const linkId=scheduleId();
      ready.push(...component.map(({entry,lane})=>({...entry,linkId,groups:entry.groups.map(group=>
        group.replace(/(\d)[AB]?(?=\s*\+|$)/gi,'$1'+lane))})));
    }
  }
  return {ready,blocked};
}
function timetablePreparedLessons_(draft,scheduleId){
  const occupiedIds=new Set(draft.entries.flatMap(entry=>[entry.id,entry.linkId]).filter(Boolean));
  const nextId=()=>{
    for(let attempt=0;attempt<=occupiedIds.size;attempt++){
      const id=scheduleId();
      if(id&&!occupiedIds.has(id)){occupiedIds.add(id);return id;}
    }
    throw Error('Cannot allocate a unique timetable lesson or link ID. No lessons were queued.');
  };
  const {subjects,teachers,rooms}=draft.catalog;
  const names=new Map(teachers.filter(person=>!person.deleted).map(person=>[person.id,person.name]));
  const roomById=new Map(rooms.map(room=>[room.id,room]));
  const pending=[], linkedPending=[], skipped=new Map();
  const explicitLinks=draft.setup.subjectLinks||[];
  const explicitMembers=new Map(), explicitQueue=new Map();
  const groupKey=(subject,group)=>scheduleGroupKey_(subject,group);
  for(const link of explicitLinks)for(const member of link.members){
    const key=groupKey(member.subject,member.group);
    explicitMembers.set(key,(explicitMembers.get(key)||0)+1);
  }
  let roomsToCheck=0;
  const rotationSections=new Map();
  for(const course of subjects)for(const group of course.groups){
    const [family,lane]=timetableLinkLane_(course,group);
    if(family!=='tech-social-studies'||!group.periods)continue;
    const key=group.label.replace(/(\d)[AB]$/i,'$1');
    if(!rotationSections.has(key))rotationSections.set(key,new Set());
    rotationSections.get(key).add(lane);
  }
  const counts=new Map();
  const ids=new Map(subjects.flatMap(course=>[[course.id.toLowerCase(),course.id],[course.label.toLowerCase(),course.id]]));
  for(const entry of draft.entries.filter(item=>item.type==='class'))for(const group of entry.groups){
    const key=scheduleGroupKey_(ids.get(entry.title.toLowerCase())||entry.title,group);
    counts.set(key,(counts.get(key)||0)+entry.length);
  }
  for(const course of subjects)for(const group of course.groups){
    const missing=group.periods-(counts.get(scheduleGroupKey_(course.id,group.label))||0);
    if(missing<=0)continue;
    const assigned=group.assigned.map(id=>names.get(id)).filter(Boolean);
    const departmentRooms=/^pe$/i.test(course.id);
    const room=roomById.get(group.room);
    const approvedRooms=(group.roomPattern||[]).map(id=>roomById.get(id));
    const suitable=resource=>resource?.teaching!==false&&
      !(group.seats!=null&&resource?.capacity!=null&&group.seats>resource.capacity);
    const linked=['PE','Drama','Music','Maths Essential','Maths Enriched','English Social Studies','Design/Digital Technology',
      'Social Studies English','Life Skills','Tech'].includes(course.id)||
      (course.id==='Visual Art'&&group.grade>6)||/\d[ab]$/i.test(group.label);
    const [family,lane]=timetableLinkLane_(course,group);
    const member=groupKey(course.label,group.label), explicitlyLinked=explicitMembers.has(member);
    const wholeRotation=family==='tech-social-studies'&&rotationSections.get(group.label.replace(/(\d)[AB]$/i,'$1'))?.size===1;
    const autoLink=family&&lane&&!wholeRotation&&draft.setup.linkFamilies?.includes(family);
    const fixed=(draft.setup.rules||[]).some(rule=>rule.kind==='slot'&&rule.mode==='locked'&&rule.subject===course.label);
    const reason=linked&&!explicitlyLinked&&!autoLink&&!fixed&&!wholeRotation?
      (course.id==='Life Skills'?'Life Skills needs a locked time in Lesson Timing':'split or rotation periods without a link'):assigned.length!==1?'periods needing a teacher in Classes':
      (!departmentRooms&&(!suitable(room)||approvedRooms.some(resource=>!resource||!suitable(resource))))?
        'periods needing a suitable teaching room':'';
    if(reason){
      skipped.set(reason,(skipped.get(reason)||0)+missing);
      continue;
    }
    const provisional=!departmentRooms&&(!room||room.capacity==null||group.seats==null);
    const pattern=(draft.setup.rules||[]).filter(rule=>rule.kind==='pattern'&&rule.mode!=='flexible'&&
      rule.subject===course.label&&(!rule.grade||rule.grade===String(group.grade))&&
      (!rule.group||rule.group===group.label)&&(!rule.teacher||assigned.includes(rule.teacher)))
      .sort((a,b)=>Number(b.mode==='required')-Number(a.mode==='required')||
        Number(Boolean(b.group))-Number(Boolean(a.group))||Number(Boolean(b.grade))-Number(Boolean(a.grade)))[0];
    const existing=draft.entries.filter(entry=>entry.type==='class'&&
      entry.groups.some(label=>scheduleGroupKey_(entry.title,label)===scheduleGroupKey_(course.id,group.label)));
    const doubles=Math.max(0,(pattern?.doubles||0)-existing.filter(entry=>entry.length===2).length);
    const singles=Math.max(0,(pattern?.singles||0)-existing.filter(entry=>entry.length===1).length);
    if(pattern?.mode==='required'&&doubles*2+singles!==missing){
      const reason='periods whose singles and doubles do not match Classes or existing lessons';
      skipped.set(reason,(skipped.get(reason)||0)+missing);
      continue;
    }
    const availableDoubles=Math.min(doubles,Math.floor(missing/2));
    const lengths=[...Array(availableDoubles).fill(2),...Array(missing-2*availableDoubles).fill(1)];
    let offset=group.periods-missing;
    for(const [weekIndex,length] of lengths.entries()){
      const approved=departmentRooms?null:group.roomPattern?.slice(offset,offset+length);
      offset+=length;
      if(approved?.length&&approved.some(id=>id!==approved[0])){
        const reason='periods with a double that has two different room defaults';
        skipped.set(reason,(skipped.get(reason)||0)+length);
        continue;
      }
      const entry={id:nextId(),title:course.label,type:'class',teachers:assigned,groups:[group.label],
        roomId:departmentRooms?'':approved?.[0]||room?.id||'',day:null,start:null,length,locked:false,preference:'any'};
      if(explicitlyLinked){
        if(!explicitQueue.has(member))explicitQueue.set(member,[]);
        explicitQueue.get(member).push({entry,provisional});
      }else if(autoLink)linkedPending.push({family,lane,weekIndex,entry,provisional});
      else{
        pending.push(entry);
        if(provisional)roomsToCheck+=length;
      }
    }
  }
  const {ready,blocked}=bundlePreparedLessons_(linkedPending,draft.setup.mathsLinks??mathsLinksFromClasses_(draft.catalog),nextId);
  const used=new Set();
  for(const link of explicitLinks){
    const keys=link.members.map(member=>groupKey(member.subject,member.group));
    const queues=keys.map(key=>explicitQueue.get(key)||[]);
    if(keys.length<2||link.splitClass&&keys.length!==2||keys.some(key=>explicitMembers.get(key)!==1)||!queues[0].length||
      queues.some(queue=>queue.length!==queues[0].length||queue.some(({entry},index)=>entry.length!==queues[0][index].entry.length)))continue;
    for(const index of queues[0].keys()){
      const linkId=nextId();
      for(const [side,queue] of queues.entries()){
        const {entry,provisional}=queue[index];
        pending.push({...entry,linkId,...(link.splitClass?
          {cohortGroups:[link.splitClass+(side===0?'A':'B')],splitRoomRequired:!/^pe$/i.test(entry.title)}:{})});
        if(provisional)roomsToCheck+=entry.length;
        used.add(entry.id);
      }
    }
  }
  blocked.push(...[...explicitQueue.values()].flat().filter(({entry})=>!used.has(entry.id)).map(({entry})=>entry));
  pending.push(...ready);
  const unconfirmed=new Set(linkedPending.filter(record=>record.provisional).map(record=>record.entry.id));
  roomsToCheck+=ready.filter(entry=>unconfirmed.has(entry.id)).reduce((sum,entry)=>sum+entry.length,0);
  if(blocked.length)skipped.set('linked periods without a matching half, shared group or duration',
    blocked.reduce((sum,entry)=>sum+entry.length,0));
  return {pending,skipped,roomsToCheck,blocked};
}
