function numberedRoomLocation_(id) {
  if (!/^m(?:[1-9]|1[0-9]|2[0-3])$/.test(id)) return '';
  const number = Number(id.slice(1));
  if (number <= 9) return 'MS1';
  if ((number >= 11 && number <= 15) || number === 23) return 'MS2/1';
  return 'MS2/2';
}

function defaultRooms_() {
  const roomHolders = [
    'Khaled Merabi','Mohamed Soliman','Enas Asfoor','Mohamed AbdelBaky','Somaira Bilal (Iqra)',
    'Shasneem Abdulkhayum','Layal Chaaban','Mahmood Hassan','Fatima Kilani','Amy Pearson',
    'Jayden Summers','Karl Harrington','Josh DeBeer','Anthony Kuykendall','Sukaina Ibraheem',
    'Yosra Al Jannadi','Layla Abuawdah','Tamer Youssef','Jameela A. Rasool','Mariam Mohammed',
    'Zahra Alaali (floating) / Maryam Al Aali (shared room)','Thushara Dileepkumar'
  ];
  const rooms = [
    ['m1','Room 1','MS1','Maths',16],['m2','Room 2','MS1','Maths',24],['m3','Room 3','MS1','Maths',24],
    ...[4,5,6,7].map(i => ['m'+i,'Room '+i,'MS1','Science',24,'22 preferred']),
    ...[8,9].map(i => ['m'+i,'Room '+i,'MS1','Maths',22]),
    ...[10,11,12,13].map((i,j) => ['m'+i,'Room '+i,'MS2','English',[22,24,24,22][j]]),
    ['m14','Room 14','MS2','Social Studies English',22],['m15','Room 15','MS2','Drama',12],
    ...[16,17,18,19].map(i => ['m'+i,'Room '+i,'MS2','Arabic',22]),
    ['m20','Room 20','MS2','Islamic Studies',24,'Mariam teaches Grades 6 and 7 Islamic Studies here. Preferred capacity to confirm.'],
    ['m21','Room 21','MS2','Islamic Studies / Arabic Social Studies',22,'Zahra Alaali teaches Grades 6 and 7 Arabic Social Studies here. Maryam teaches Grade 8 Islamic Studies and Arabic Social Studies here.'],
    ['m22','Room 22','MS2','Design/Digital Technology',24],['m23','Room 23 · Staff room','','Staff use',null],
    ['admin141','Staff duties','','Staff duties',null,'Internal label from the imported master timetable.'],
    ['art-k','Art 1 · Farah','Portacabin','Visual Art',null,'Grades 7 and 8 use separately taught halves. Grade 6 is whole. Confirm practical capacity for 22 students.'],
    ['art-f','Art 2 · Filipa','Portacabin','Visual Art',null,'Grades 7 and 8 use separately taught halves. Grade 6 is whole. Confirm practical capacity for 22 students.'],
    ['music','Music room','Portacabin','Music',12],['stem','Innovation','Admin building','STEM / Design/Digital Technology',null,'The timetable lists Innovation for STEM and Grade 6 Tech.'],
    ['gym-published','Gym','Gym','PE',null,'Published timetable lists Gym without a partition.'],
    ['hall','Otaibi Hall','Shared','PE',null,'Shared with High School and events.'],
    ...[1,2,3].map(i => ['padel'+i,'Padel court '+i,'Outdoor','PE',null,'Shared with High School.']),
    ...['A','B','C','D'].map(zone => ['gym'+zone,'Indoor gym '+zone,'Gym','PE',null,'Confirm capacity and High School availability.']),
    ['track','Running track','Outdoor','PE',null,'Shared with High School.'],
    ...[1,2,3,4].map(i => ['pitch'+i,'Football pitch zone '+i,'Outdoor','PE',null,'Shared with High School.'])
  ];
  return rooms.map(([id,name,location,subject,capacity,note='']) => ({
    id,name:id==='m23'?'Room 23':name,location:numberedRoomLocation_(id)||location,subject:id==='m23'?'Staff Room':subject,capacity,note,practical:/^m[4-7]$/.test(id)?22:null,
    building:numberedRoomLocation_(id), parentRoom:'',
    use:/^m[4-7]$/.test(id)?'Lab':id==='m23'?'Staff room':subject==='PE'?'Sports space':
      location==='Portacabin'||id==='stem'||['m15','m22'].includes(id)?'Specialist classroom':
      /^m\d+$/.test(id)?'Classroom':'Other',
    shared:subject==='PE', teaching:!['m23','admin141'].includes(id),
    holder:iqraDisplayName_(roomHolders[Number(id.slice(1))-1]) ||
      ({'art-k':'Farah Kilani','art-f':'Filipa Domingues',music:'Michael William',stem:'Zahra Ali'})[id] ||
      (subject==='PE'?'Ronaldo Tiope / Reem Al Doy / Cezar Tudorascu':'')
  }));
}

function roomPlanYear_(scope) {
  if (scope==='current') return FIRST_ALLOCATION_YEAR;
  if (scope==='one'||scope===CONTINGENCY_PLAN) return CONTINGENCY_PLAN;
  if (scope==='all') return PLANNED_HIRE_YEAR;
  if (!/^\d{4}$/.test(String(scope))) throw new Error('Choose a school year.');
  return allocationYear_(Number(scope));
}

function legacyRoomScope_(year) {
  return year===FIRST_ALLOCATION_YEAR?'current':year===CONTINGENCY_PLAN?'one':'all';
}

function roomYearSettingKey_(key) {
  const parts=key.split('|');
  parts[1]=roomPlanYear_(parts[1]);
  return parts.join('|');
}

function roomYearSetting_(saved,key) {
  const canonical=roomYearSettingKey_(key);
  const parts=canonical.split('|');
  if (Object.prototype.hasOwnProperty.call(saved,'ANALYTICS|'+canonical)) return analyticsValue_(saved,canonical);
  parts[1]=legacyRoomScope_(roomPlanYear_(parts[1]));
  return analyticsValue_(saved,parts.join('|'));
}

function roomPlanGroups_(scenario, term, saved, published=false) {
  const [, subjects, timetable] = PUBLISHED_TIMETABLE;
  const year=roomPlanYear_(scenario);
  const state = published?null:schoolYearState_(year, saved);
  const enrolment=Object.fromEntries(studentPlanningData_(year,saved,state||{}).grades.map(g=>[g.grade,g.sections]));
  const base = (timetable[term]||[]).filter(([grade]) => grade > 0).map(([grade,name,index,,periods]) =>
    ({grade,name,subject:subjects[index],periods}));
  const extras = [];
  for (const grade of !state?.semesters&&timetable[term]?(scenario === 'all' ? [6,7,8] : scenario === 'one' ? [6] : []):[]) {
    for (const [subject,periods,names] of extraClassGroups_(grade,6,term)) {
      for (const name of names) extras.push({grade,name,subject,periods});
    }
  }
  const records = !published&&state?.semesters ? (state.semesters[term]||[]).flatMap(section => effectiveGroups_(state,section,term)
    .filter(group => group.grade).map(group => ({...group,subject:section.id}))) : ['current','one','all'].includes(scenario)||published ? base : [];
  const signature = group => [group.subject,group.grade,group.name].join('|');
  const covered = new Set(records.flatMap(group => [signature(group),
    ...(group.members || []).map(name => signature({...group,name}))]));
  return [...records,...extras.filter(group => !covered.has(signature(group))&&
    !state?.subjectGroups?.[[term,encodeURIComponent(group.subject),group.grade].join('|')]?.active)].map(group => {
    const {subject,grade,name,periods} = group;
    const half = /^(PE|Visual Art)$/.test(subject) && (subject === 'PE' || grade > 6);
    const rotation = subject === 'Drama' || subject === 'Music';
    const stream = subject === 'Maths Essential' || subject === 'Maths Enriched';
    const display = group.subjectGroup ? name : half ? name.replace(/^(\d+)([12])$/, (_, n, side) => n + (side === '1' ? 'A' : 'B'))
      : rotation ? name.replace(/^[12](\d+)$/, '$1') : name;
    const id = [term,subject,grade,name].join('|');
    const override=roomYearSetting_(saved,'size|'+scenario+'|'+id);
    const calculated=allocationGroupEnrollment_(subject,group,enrolment);
    const size=allocationGroupSize_(group,calculated,override);
    const whole=!group.subjectGroup&&!group.members&&!stream&&!rotation&&!half;
    const seats=size.seats??(whole?22:half&&!group.members&&!group.subjectGroup?11:null);
    return {id,subject,grade,name:display,periods,slots:year===FIRST_ALLOCATION_YEAR&&!group.subjectGroup?PUBLISHED_GROUP_SLOTS[id]||[]:[],
      seats,seatSource:override?.source||(group.seats!=null?'actual':calculated.seats!=null?(calculated.split?'split enrollment':'enrollment'):seats!==null?'estimate':'unknown'),
      sizeInput:override};
  }).sort((a,b) => a.subject.localeCompare(b.subject) || a.grade-b.grade ||
    a.name.localeCompare(b.name,undefined,{numeric:true}));
}

function roomDraft_(scenario,term,saved,groups,assignments,draft) {
  const year=roomPlanYear_(scenario);
  draft = draft || readScheduleDraft_(saved,scheduleDraftKey_(year,term));
  const normalize=text=>text.trim().toLowerCase();
  const key=(subject,group)=>normalize(subject)+'|'+normalize(group);
  const byGroup=new Map(groups.map(group=>[key(group.subject,'Grade '+group.grade+' '+group.name),group]));
  const dayPeriods=new Map(draft.setup.days.map(day=>[day.weekday,schedulePeriods_(draft.setup,day)]));
  const events=[];
  for(const entry of draft.entries){
    if(entry.type!=='class'||entry.day===null) continue;
    const span=scheduleSpan_(dayPeriods.get(entry.day)||[],entry.start,entry.length);
    const matched=entry.groups.map(label=>byGroup.get(key(entry.title,label))||
      (/^(Music|Drama|Maths Essential|Maths Enriched)$/i.test(entry.title)?
        byGroup.get(key(entry.title,label.replace(/^(Grade [678] \d+)[AB]$/i,'$1'))):undefined));
    const roomIds=[...new Set(matched.map(group=>group&&assignments[scenario][group.id]))];
    const room=entry.roomId??(roomIds.length===1?roomIds[0]||'':'');
    const seats=matched.length&&matched.every(group=>group?.seats!=null)?matched.reduce((n,group)=>n+group.seats,0):null;
    events.push({id:entry.id,label:entry.title+' · '+entry.groups.join(', '),room,seats,
      estimated:matched.some(group=>group?.seatSource==='estimate'),day:entry.day,teachers:entry.teachers,
      slots:span.map(block=>entry.day+':'+block.id),start:span[0]?.start??null,end:span.at(-1)?.end??null});
  }
  return {events,setup:draft.setup};
}

function roomRegistry_(saved,year) {
  const rooms = new Map(defaultRooms_().map(room => [room.id,room]));
  const legacy={current:{...PUBLISHED_ROOM_ASSIGNMENTS},one:{},all:{}};
  const byYear={};
  for (const [key,value] of Object.entries(saved)) {
    if (key.startsWith('ROOM-resource|')) {
      if(key.split('|').length>2)continue;
      const room = JSON.parse(value);
      rooms.set(room.id,{...rooms.get(room.id),...room,...numberedRoomManifestFields_(room),holder:iqraDisplayName_(room.holder),revision:value});
    }
    if (key.startsWith('ROOM-assignment|')) {
      const [,scenario,...group] = key.split('|');
      if (Object.prototype.hasOwnProperty.call(legacy,scenario)) legacy[scenario][group.join('|')]=value;
      else if (/^(?:202[6-9]|203[01]|contingency)$/.test(scenario)) {
        const rows=byYear[scenario]||(byYear[scenario]={});
        rows[group.join('|')]=value;
      }
    }
  }
  if(year!=null)for(const [key,value] of Object.entries(saved)){
    if(!key.startsWith('ROOM-resource|'+year+'|'))continue;
    const room=JSON.parse(value);
    rooms.set(room.id,{...rooms.get(room.id),...room,revision:value});
  }
  const years=[...new Set([...schoolCalendarYears_(saved).map(record=>record.year),FIRST_ALLOCATION_YEAR,PLANNED_HIRE_YEAR,CONTINGENCY_PLAN])];
  const assignments=Object.fromEntries(years.map(year=>[year,{
    ...legacy.current,...legacy[legacyRoomScope_(year)],...byYear[year]
  }]));
  assignments.current=assignments[FIRST_ALLOCATION_YEAR];
  assignments.one=assignments[CONTINGENCY_PLAN];
  assignments.all=assignments[PLANNED_HIRE_YEAR];
  return {rooms:[...rooms.values()],assignments};
}


function roomPeriodPlan_(scenario, term, saved) {
  const year=roomPlanYear_(scenario);
  if(!/^S[1-9]\d?$/.test(term))throw new Error('Choose a room scenario and semester.');
  const structure=schoolStructure_(year,saved), terms=schoolTermIds_(structure);
  if(!terms.includes(term))term=terms[0];
  const {assignments} = roomRegistry_(saved);
  const scoped = Object.fromEntries([...new Set(['current',scenario])].map(key =>
    [key,Object.fromEntries(Object.entries(assignments[key]).filter(([id]) => id.startsWith(term+'|')))]));
  const groups = roomPlanGroups_(scenario,term,saved);
  const legacyPrefix='ANALYTICS|blocked|'+legacyRoomScope_(year)+'|'+term+'|';
  const yearPrefix='ANALYTICS|blocked|'+year+'|'+term+'|';
  const inputs={};
  for (const prefix of [legacyPrefix,yearPrefix]) for (const [key,value] of Object.entries(saved)) {
    if (key.startsWith(prefix)) inputs['blocked|'+scenario+'|'+term+'|'+key.slice(prefix.length)]=JSON.parse(value);
  }
  return {
    assignments:scoped,structure,term,
    scenarios:{[scenario]:{[term]:groups}},
    drafts:{[scenario]:{[term]:roomDraft_(scenario,term,saved,groups,scoped)}},
    inputs,
    published:year===FIRST_ALLOCATION_YEAR?{[term]:roomPlanGroups_('current',term,saved,true)}:{},
    publishedSetup:year===FIRST_ALLOCATION_YEAR?defaultScheduleSetup_():null
  };
}

function getRoomRegister() {
  const saved = PropertiesService.getScriptProperties().getProperties();
  return {rooms:roomRegistry_(saved).rooms,
    inputs:Object.fromEntries(Object.entries(saved).filter(([key]) => key.startsWith('ANALYTICS|travel|'))
      .map(([key,value]) => [key.slice(10),JSON.parse(value)]))};
}

function getRoomPeriodPlan(scenario, term) {
  return roomPeriodPlan_(scenario,term,PropertiesService.getScriptProperties().getProperties());
}

function roomUseSummary_(saved) {
  return Object.fromEntries(['current','one','all'].map(scenario =>
    [scenario,Object.fromEntries(schoolTermIds_(schoolStructure_(roomPlanYear_(scenario),saved)).map(term => {
      const totals = {};
      for (const group of roomPlanGroups_(scenario,term,saved))
        totals[group.subject] = (totals[group.subject] || 0) + group.periods;
      return [term,totals];
    }))]));
}

function getRoomUseSummary() {
  return roomUseSummary_(PropertiesService.getScriptProperties().getProperties());
}

function roomAnalysisInputs_(saved) {
  const inputs=Object.fromEntries(Object.entries(saved).filter(([key])=>/^ANALYTICS\|(blocked|travel)\|/.test(key))
    .map(([key,value])=>[key.slice(10),JSON.parse(value)]));
  for (const [key,value] of Object.entries(inputs)) {
    const [kind,scope,...rest]=key.split('|');
    if (kind!=='blocked') continue;
    const aliases={2026:'current',2027:'all',contingency:'one'};
    if (aliases[scope]) inputs[[kind,aliases[scope],...rest].join('|')]=value;
  }
  return inputs;
}

function numberedRoomManifestFields_(room){
  const location=numberedRoomLocation_(room.id);
  if(!location||room.locationVerified===true)return {};
  return {...roomLocationFields_(location),...(room.id==='m23'?{name:'Room 23',subject:'Staff Room',department:'Staff Room'}:{})};
}

function roomLocationFields_(location){
  const value=String(location||'').trim().slice(0,90);
  const building=['MS1','MS2/1','MS2/2'].includes(value.toUpperCase())?value.toUpperCase():'';
  return {location:building||(/^ms2$/i.test(value)?'MS2':value),building};
}

function saveRoomResource(input) {
  requireSchoolPlannerEditor_();
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties = PropertiesService.getScriptProperties();
    const id = input.id || Utilities.getUuid();
    const existing = properties.getProperty('ROOM-resource|' + id);
    if ((input.revision || '') !== (existing || '')) throw new Error('This room changed elsewhere. Reopen Rooms to refresh.');
    const quickField=input.buildingOnly===true?'location':input.quickField;
    if(quickField){
      const base=defaultRooms_().find(room=>room.id===id);
      if(!base&&!existing)throw new Error('This room no longer exists. Reopen Rooms to refresh.');
      const savedRoom=existing?JSON.parse(existing):{};
      const room={...base,...savedRoom,...numberedRoomManifestFields_({id,...savedRoom})};
      if(quickField==='location')Object.assign(room,roomLocationFields_(input.buildingOnly?input.building:input.location),{locationVerified:true});
      else if(['department','holder'].includes(quickField))room[quickField]=String(input[quickField]||'').trim()
        .slice(0,quickField==='holder'?120:90);
      else if(quickField==='capacity'){
        const count=Number(input.capacity);
        if(!Number.isInteger(count)||count<Math.max(1,room.practical??1)||count>500)
          throw new Error('Enter a maximum between 1 and 500 that is at least the comfortable class size.');
        room.capacity=count;
      }else if(quickField==='use'){
        if(!['Classroom','Lab','Specialist classroom','Sports space','Staff room','Office','Storage','Other'].includes(input.use))
          throw new Error('Choose a room use.');
        room.use=input.use;
        if(['Office','Storage','Staff room'].includes(room.use))room.teaching=false;
      }else throw new Error('Choose an editable room field.');
      const revision=JSON.stringify(room);
      properties.setProperty('ROOM-resource|'+id,revision);
      return {...room,revision};
    }
    const capacity = input.capacity === '' ? null : Number(input.capacity);
    const use=String(input.use||''),parentRoom=String(input.parentRoom||'');
    if(!['','Classroom','Lab','Specialist classroom','Sports space','Staff room','Office','Storage','Other'].includes(use))
      throw new Error('Choose a valid room use.');
    if(parentRoom){
      const parent=defaultRooms_().find(room=>room.id===parentRoom);
      const savedParent=properties.getProperty('ROOM-resource|'+parentRoom);
      if(parentRoom===id||!parent&&!savedParent||savedParent&&JSON.parse(savedParent).parentRoom)
        throw new Error('Choose a main room for this side room.');
      const isParent=Object.entries(properties.getProperties()).some(([key,value])=>
        key.startsWith('ROOM-resource|')&&JSON.parse(value).parentRoom===id);
      if(isParent)throw new Error('This room already has side rooms. Keep it as a main room.');
    }
    const practical=input.practical===''||input.practical==null?null:Number(input.practical);
    const room = {id,name:String(input.name || '').trim().slice(0,90),
      ...roomLocationFields_(['MS1','MS2/1','MS2/2'].includes(input.building)?input.building:input.location),locationVerified:true,
      subject:String(input.subject || '').trim().slice(0,90),capacity,practical,shared:input.shared===true||input.shared==='on',
      department:String(input.department||'').trim().slice(0,90),
      holder:String(input.holder||'').trim().slice(0,120),
      teaching:input.teaching===true||input.teaching==='on',
      use,parentRoom,note:String(input.note || '').trim().slice(0,500)};
    if (!room.name || (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 500))||
      (practical!==null&&(!Number.isInteger(practical)||practical<1||practical>(capacity??500)))) {
      throw new Error('Enter a room name and a capacity between 1 and 500, or leave capacity blank.');
    }
    const revision = JSON.stringify(room);
    properties.setProperty('ROOM-resource|' + id, revision);
    return {...room,revision};
  } finally { lock.releaseLock(); }
}

function saveRoomAssignment(scenario, id, room, previous) {
  requireSchoolPlannerEditor_();
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties = PropertiesService.getScriptProperties();
    const saved = properties.getProperties();
    const year=roomPlanYear_(scenario);
    const term = id.split('|')[0];
    if (!schoolTermIds_(schoolStructure_(roomPlanYear_(scenario),saved)).includes(term) ||
        !roomPlanGroups_(scenario,term,saved).some(group => group.id === id)) {
      throw new Error('This teaching group has changed. Reopen Rooms to refresh.');
    }
    if (room) {
      const resource=saved['ROOM-resource|'+year+'|'+room]||saved['ROOM-resource|'+room];
      const defaults=defaultRooms_().find(item=>item.id===room);
      if ((!resource&&!defaults)||(resource?JSON.parse(resource).teaching??defaults?.teaching:defaults.teaching)===false) {
        throw new Error('Choose a teaching room.');
      }
    }
    const key='ROOM-assignment|'+year+'|'+id;
    const effective=roomRegistry_(saved).assignments[year][id];
    if ((effective ?? null) !== previous) throw new Error('Another editor changed this assignment. Reopen Rooms to refresh.');
    properties.setProperty(key,room);
    return room;
  } finally { lock.releaseLock(); }
}

