const STAFFING_POSTS = [
  {id:'karl', teacher:'planned-hire:1', replaces:'staff:15', title:'Karl replacement', courses:'English', kind:'replacement'},
  {id:'cezar', teacher:'planned-hire:2', replaces:'staff:27', title:'Cezar replacement after HS transfer', courses:'PE', kind:'replacement'},
  {id:'english', title:'Additional English', courses:'English', kind:'expansion'},
  {id:'maths', title:'Additional Maths', courses:'Maths', kind:'expansion'},
  {id:'science', title:'Additional Science', courses:'Science', kind:'expansion'},
  {id:'arabic', title:'Additional Arabic', courses:'Arabic', kind:'expansion'},
  {id:'arts', title:'Additional Art / Music', courses:'Art / Music', kind:'expansion'}
];

function analyticsValue_(saved, key) {
  return JSON.parse(saved['ANALYTICS|' + key] || 'null');
}

function saveAnalyticsInput(key, value, previous) {
  requireSchoolPlannerEditor_();
  const limits = [
    [/^enrollment\|(?:20(?:2[6-9]|3[01])|contingency)\|[678]\|\d{1,2}$/,0,500],
    [/^size\|(?:current|one|all|202[6-9]|203[01]|contingency)\|S[12]\|[^|]{1,90}\|[678]\|[^|]{1,90}$/,0,500],
    [/^allowance\|20(?:2[6-9]|3[01])\|S[12]\|[^|]{1,100}$/,0,40],
    [/^fte\|20(?:2[6-9]|3[01])\|[^|]{1,100}$/,0,1],
    [/^cap\|20(?:2[6-9]|3[01])$/,1,40],
    [/^monitors\|20(?:2[6-9]|3[01])\|S[12]\|\d{1,2}$/,0,50],
    [/^travel\|[^|]{1,90}\|[^|]{1,90}$/,0,120]
  ];
  const limit=limits.find(([pattern])=>pattern.test(key));
  const post=/^post\|20(?:2[7-9]|3[01])\|(karl|cezar|english|maths|science|arabic|arts|other)$/.test(key);
  const calendar=/^blocked\|(?:current|one|all|202[6-9]|203[01]|contingency)\|S[12]\|[^|]{1,90}$/.test(key);
  const valueType=/^size\|/.test(key);
  const size=valueType&&typeof value==='object'&&value!==null;
  const number=size?value.count:value;
  if (!limit&&!post&&!calendar) throw new Error('Unknown analytics input.');
  if (value!==null&&(
    limit&&(!Number.isFinite(number)||number<limit[1]||number>limit[2]||
      (/^(size|enrollment|monitors)\|/.test(key)&&!Number.isInteger(number))||
      (size&&!['actual','estimate'].includes(value.source))) ||
    post&&(!value||!['requested','approved','excluded'].includes(value.status)||
      typeof value.teacher!=='string'||value.teacher.length>100||
      (value.title!==undefined&&(typeof value.title!=='string'||value.title.length>90))||
      (value.courses!==undefined&&(typeof value.courses!=='string'||value.courses.length>130))||
      (key.endsWith('|other')&&value.status!=='excluded'&&(!value.title?.trim()||!value.courses?.trim()||
        value.courses==='To confirm'||value.title==='Additional post under consideration'))) ||
    calendar&&(!Array.isArray(value)||value.length>120||value.some(slot=>!/^([0-6]):[\w-]{1,80}$/.test(slot)))
  )) throw new Error('Check the value and try again.');
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties=PropertiesService.getScriptProperties();
    const roomSetting=calendar||valueType;
    const id='ANALYTICS|'+(roomSetting?roomYearSettingKey_(key):key);
    const current=roomSetting?roomYearSetting_(properties.getProperties(),key):JSON.parse(properties.getProperty(id)||'null');
    if (JSON.stringify(current)!==JSON.stringify(previous??null)) {
      throw new Error('This input changed elsewhere. Refresh and try again.');
    }
    if(post&&value?.teacher&&value.status!=='excluded'){
      const saved=properties.getProperties(),year=Number(key.split('|')[1]);
      const state=schoolYearState_(year,saved);
      if(!state.teachers.some(teacher=>teacher.id===value.teacher))throw new Error('Choose an active teacher.');
      if(staffingPosts_(year,saved).some(item=>item.id!==key.split('|')[2]&&item.status!=='excluded'&&item.teacher===value.teacher)){
        throw new Error('This teacher is already linked to a staffing post.');
      }
    }
    if(value===null&&!roomSetting) properties.deleteProperty(id);
    else properties.setProperty(id,JSON.stringify(value));
    return value;
  } finally { lock.releaseLock(); }
}

function staffingPosts_(year,saved){
  if(year===2026)return [];
  const setup=JSON.parse(saved['AY-setup|'+year]||'null');
  if(setup)return setup.additions.map(post=>({id:post.id,teacher:post.id,title:post.name,courses:'To confirm',kind:post.kind,replaces:post.replaces,status:'requested'}));
  return [...STAFFING_POSTS,{id:'other',title:'Additional post under consideration',courses:'To confirm',kind:'expansion'}]
    .map(post=>{
      let result={...post,status:post.id==='other'?'excluded':'requested'};
      for(let plan=2027;plan<=year;plan++)result={...result,...analyticsValue_(saved,'post|'+plan+'|'+post.id)};
      return result;
    });
}

function effectiveGroups_(state, section, term) {
  const groups = section.groups.slice();
  for (const grade of schoolGradeIds_(state.structure||schoolStructure_(0,{}))) {
    const plan = state.subjectGroups[[term,encodeURIComponent(section.id),grade].join('|')];
    if (!plan?.active) continue;
    for (let index=groups.length-1;index>=0;index--) if(groups[index].grade===grade) groups.splice(index,1);
    groups.push(...plan.groups.map(({name,periods,teacher,seats})=>({
      grade,name,periods,seats,subjectGroup:true,assigned:teacher?[teacher]:[]
    })));
  }
  return groups;
}

function studentPlanningData_(year,saved,state) {
  const record=analyticsValue_(saved,'student-plan|'+year);
  const grades=schoolGradeIds_(state.structure||schoolStructure_(year,saved)).map(grade=>{
    const sections=state.setup?Array.from({length:state.setup.counts[grade]},(_,i)=>i+1):[1,2,3,4,5,...(state.extraClasses||[]).filter(item=>item.grade===grade).map(item=>item.number)].sort((a,b)=>a-b);
    return {grade,sections:sections.map(number=>[number,analyticsValue_(saved,'enrollment|'+year+'|'+grade+'|'+number)])};
  });
  return {year,record,grades,revision:JSON.stringify([record,grades])};
}

function getStudentPlanning(year) {
  allocationYear_(year);
  const saved=PropertiesService.getScriptProperties().getProperties();
  return studentPlanningData_(year,saved,schoolYearState_(year,saved));
}

function saveStudentPlanning(year,value,sections,previous) {
  requireSchoolPlannerEditor_();
  allocationYear_(year);
  const valid=(n,min,max)=>n===null||(Number.isInteger(n)&&n>=min&&n<=max);
  if(!value||!valid(value.total,0,4500)||![6,7,8].every(grade=>
    valid(value.grades?.[grade],0,1500)&&valid(value.classes?.[grade],1,30))||
    !Array.isArray(sections)||sections.some(row=>!Array.isArray(row)||row.length!==3||!valid(row[2],0,500))) {
    throw new Error('Enter whole numbers or leave the count blank.');
  }
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties=PropertiesService.getScriptProperties(), saved=properties.getProperties();
    const current=studentPlanningData_(year,saved,schoolYearState_(year,saved));
    if(current.revision!==previous?.revision)throw new Error('This year changed elsewhere. Reopen Students and try again.');
    const expected=current.grades.flatMap(g=>g.sections.map(([n])=>g.grade+'|'+n));
    const requested=sections.map(([grade,n])=>grade+'|'+n);
    if(expected.join(',')!==requested.join(','))throw new Error('The section list changed. Reopen Students and try again.');
    const updates={['ANALYTICS|student-plan|'+year]:JSON.stringify({
      total:value.total,grades:value.grades,classes:year===FIRST_ALLOCATION_YEAR?{}:value.classes
    })};
    for(const [grade,number,count] of sections)updates['ANALYTICS|enrollment|'+year+'|'+grade+'|'+number]=JSON.stringify(count);
    properties.setProperties(updates);
    return studentPlanningData_(year,{...saved,...updates},schoolYearState_(year,saved));
  } finally {lock.releaseLock();}
}

function allocationGroupEnrollment_(subject,group,enrolment) {
  const half=subject==='PE'||(subject==='Visual Art'&&group.grade>6);
  const rotation=subject==='Drama'||subject==='Music';
  const stream=/^Maths (Essential|Enriched)$/.test(subject);
  const split=half||rotation;
  const number=name=>Number(half?name.slice(0,-1):rotation?name.slice(1):name);
  const members=group.subjectGroup?[]:(group.members||[group.name]).map(number);
  const sections=enrolment[group.grade]||[];
  const counts=members.map(member=>sections.find(([section])=>section===member)?.[1]);
  const seats=stream||!counts.length||counts.some(count=>count==null)?null:
    counts.reduce((total,count)=>total+(split?Math.ceil(count/2):count),0);
  return {members,split,stream,seats};
}

function allocationGroupSize_(group,calculated,override) {
  if(override?.count!=null)return {seats:override.count,source:override.source||'group override'};
  if(group.seats!=null)return {seats:group.seats,source:'subject group'};
  return {seats:calculated.seats,source:calculated.seats==null?'':calculated.split?'split from section enrollment':'section enrollment'};
}

function staffingCoverageKey_(subject,group) {
  const name=String(subject).trim().toLowerCase().replace(/^visual arts$/,'visual art');
  const label=String(group).trim().toLowerCase().replace(/\s*\+\s*/g,' + ');
  const rotation=/^(drama|music|maths enriched|maths essential)$/.test(name);
  return name+'|'+(rotation?label.replace(/^(grade [678] \d+)[ab]$/,'$1'):label);
}

function getStaffingPlanningData(year) {
  allocationYear_(year);
  const saved=PropertiesService.getScriptProperties().getProperties(), state=schoolYearState_(year,saved);
  if(!state.semesters)return JSON.stringify({year,active:false});
  const roomPlan=roomRegistry_(saved);
  const scenario=roomPlanYear_(year);
  const studentPlan=studentPlanningData_(year,saved,state);
  const enrolment=Object.fromEntries(studentPlan.grades.map(g=>[g.grade,g.sections]));
  const [publishedNames,subjects,published]=PUBLISHED_TIMETABLE;
  const teachers=state.teachers.map(teacher=>{
    const original=/^staff:\d+$/.test(teacher.id)?publishedNames[Number(teacher.id.slice(6))]:'';
    const names=original?.split(',').map(name=>name.trim()).reverse().join(' ');
    const nickname=names&&TEACHER_ALIASES[names];
    return {...teacher,aliases:[teacher.name,original,nickname&&nickname+' '+original.split(',')[0]].filter(Boolean)};
  });
  const terms={};
  for(const term of schoolTermIds_(state.structure)){
    const draft=readScheduleDraft_(saved,scheduleDraftKey_(year,term));
    const sections=state.semesters[term];
    const leaders=new Set(sections.find(section=>section.id==='Subject Leader')?.groups.flatMap(g=>g.assigned)||[]);
    const allowances=Object.fromEntries(teachers.map(({id})=>[id,Math.min(leaders.has(id)?22:40,
      analyticsValue_(saved,'allowance|'+year+'|'+term+'|'+id)??analyticsValue_(saved,'cap|'+year)??27)]));
    const expectedGroups=[];
    const groupRows=sections.flatMap(section=>effectiveGroups_(state,section,term).filter(g=>g.grade).map(g=>{
      const label=name=>'Grade '+g.grade+' '+name;
      const names=[coverGradeGroup_(section.id,g),...(g.members||[]).map(name=>
        coverGradeGroup_(section.id,{...g,name,members:undefined}))];
      expectedGroups.push({periods:g.periods,slots:new Set(),keys:names.map(name=>staffingCoverageKey_(section.id,label(name)))});
      const calculated=allocationGroupEnrollment_(section.id,g,enrolment);
      const key=[term,section.id,g.grade,g.name].join('|');
      const override=roomYearSetting_(saved,'size|'+scenario+'|'+key);
      const {seats}=allocationGroupSize_(g,calculated,override);
      const {members,split,stream}=calculated;
      return {subject:section.id,grade:g.grade,name:g.name,members,periods:g.periods,singles:g.singles,doubles:g.doubles,seats,split,stream,
        assigned:g.assigned,room:roomPlan.assignments[scenario][key]??''};
    }));
    let entries=draft.entries;
    if(!entries.length&&year===2026){
      entries=published[term].flatMap(([grade,group,course,teacher])=>{
        if(!grade)return [];
        const title=subjects[course],key=[term,title,grade,group].join('|');
        return (PUBLISHED_GROUP_SLOTS[key]||[]).map(slot=>({title,type:'class',day:Math.floor(slot/8),
          start:'p'+(slot%8+1),length:1,groups:['Grade '+grade+' '+coverGradeGroup_(title,{name:group,grade})],
          teachers:[iqraDisplayName_(publishedNames[teacher])],roomId:roomPlan.assignments.current[key]||''}));
      });
    }
    const timing={}, daily=[], slotTeachers={}, roomUse={};
    let placed=0, missingRoom=0, classMinutes=0, otherMinutes=0, unmatchedPeriods=0, noTeacherPeriods=0;
    const expectedByKey=new Map();
    for(const group of expectedGroups)for(const key of group.keys){
      if(!expectedByKey.has(key))expectedByKey.set(key,new Set());
      expectedByKey.get(key).add(group);
    }
    for(const day of draft.setup.days){
      let phase=0;
      const blocks=scheduleDayBlocks_(draft.setup,day).flatMap(block=>{
        if(block.type==='break')phase=Math.min(phase+1,2);
        return block.type==='period'?[{...block,phase}]:[];
      });
      const perTeacher={}, concurrency=new Map();
      let teacherPeriods=0, minutes=0;
      for(const entry of entries.filter(e=>e.day===day.weekday)){
        const start=blocks.findIndex(block=>block.id===entry.start);
        if(start<0)continue;
        const span=blocks.slice(start,start+entry.length);
        const matched=entry.type==='class'?new Set((entry.groups||[]).flatMap(name=>
          [...(expectedByKey.get(staffingCoverageKey_(entry.title,name))||[])])):new Set();
        for(const block of span){
          const slot=day.weekday+':'+block.id;
          for(const name of new Set(entry.teachers)){
            perTeacher[name]=(perTeacher[name]||0)+1;
            teacherPeriods++;minutes+=block.minutes;
            if(entry.type==='class')classMinutes+=block.minutes;
            else otherMinutes+=block.minutes;
            if(!concurrency.has(slot))concurrency.set(slot,new Set());
            concurrency.get(slot).add(name);
          }
          if(entry.type!=='class')continue;
          placed++;
          if(!matched.size)unmatchedPeriods++;
          if(!entry.teachers.length)noTeacherPeriods++;
          else for(const group of matched)group.slots.add(slot);
          if(!timing[entry.title])timing[entry.title]={};
          const buckets=timing[entry.title][day.weekday]||(timing[entry.title][day.weekday]=[0,0,0]);
          buckets[block.phase]++;
          if(!entry.roomId){missingRoom++;continue;}
          const usage=roomUse[entry.roomId]||(roomUse[entry.roomId]={slots:{},teachers:[]});
          usage.slots[slot]=(usage.slots[slot]||0)+1;
          for(const name of entry.teachers)if(!usage.teachers.includes(name))usage.teachers.push(name);
        }
      }
      daily.push({day:day.weekday,slots:blocks.length,teacherPeriods,minutes,peak:Math.max(0,...[...concurrency.values()].map(set=>set.size))});
      slotTeachers[day.weekday]=perTeacher;
    }
    const blocked={}, scenarioAvailability={one:{},all:{}};
    for(const room of roomPlan.rooms){
      const value=roomYearSetting_(saved,'blocked|'+scenario+'|'+term+'|'+room.id);
      if(Array.isArray(value))blocked[room.id]=value.length;
      for(const key of Object.keys(scenarioAvailability)){
        const projected=roomYearSetting_(saved,'blocked|'+key+'|'+term+'|'+room.id);
        if(Array.isArray(projected))scenarioAvailability[key][room.id]=projected.length;
      }
    }
    const extraProfiles=Object.fromEntries(schoolGradeIds_(state.structure).map(grade=>{
      const number=Math.max(...enrolment[grade].map(([n])=>n))+1;
      return [grade,[0,1].map(offset=>extraClassGroups_(grade,number+offset,term).flatMap(([subject,periods,groups])=>
        groups.map(()=>({subject,periods,smaller:groups.length>1||subject==='Drama'||subject==='Music',
          stream:/^Maths (Essential|Enriched)$/.test(subject)}))))];
    }));
    const coverage=expectedGroups.reduce((result,group)=>{
      result.required+=group.periods;
      result.matched+=Math.min(group.periods,group.slots.size);
      result.extra+=Math.max(0,group.slots.size-group.periods);
      return result;
    },{required:0,matched:0,extra:0,unmatchedPeriods,noTeacherPeriods,classMinutes,otherMinutes});
    const unscheduled=draft.entries.filter(entry=>entry.type==='class'&&entry.day===null).reduce((sum,e)=>sum+e.length,0);
    coverage.unscheduled=unscheduled;
    coverage.complete=coverage.required>0&&coverage.matched===coverage.required&&
      !coverage.extra&&!unmatchedPeriods&&!noTeacherPeriods&&!unscheduled;
    terms[term]={groups:groupRows,allowances,extraProfiles,daily,slotTeachers,timing,placed,missingRoom,blocked,scenarioAvailability,coverage,
      roomUse:Object.fromEntries(Object.entries(roomUse).map(([id,usage])=>[id,
        {used:Object.keys(usage.slots).length,overlaps:Object.values(usage.slots).filter(n=>n>1).length,teachers:usage.teachers}])),
      timingSource:draft.entries.length?'Saved timetable':year===2026?'Published timetable':'No saved timetable'};
  }
  const rooms=roomPlan.rooms.filter(room=>room.teaching!==false&&room.id!=='gym-published').map(room=>{
    const canonical=name=>String(name||'').normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/\(.*?\)/g,'')
      .replace(/[^\p{L}\p{N}\s,]/gu,' ').split(/[\s,]+/).filter(Boolean);
    const holder=String(room.holder||'');
    const candidates=(room.subject==='PE'?[]:holder.split('/')).filter(name=>!/\bfloating\b/i.test(name)).map(canonical).filter(tokens=>tokens.length>=2);
    const bases=teachers.filter(teacher=>teacher.aliases.some(alias=>{
      const tokens=canonical(alias);
      return candidates.some(parts=>parts.every(part=>tokens.includes(part)));
    })).map(t=>t.id);
    return {id:room.id,name:room.name,subjects:room.subject.split(/\s*\/\s*(?=(?:Design\/Digital Technology|Arabic Social Studies)$)/),
      capacity:room.capacity,practical:room.practical,shared:room.shared,holder,bases};
  });
  return JSON.stringify({year,active:true,structure:state.structure,teachers,enrolment,studentRecord:studentPlan.record,rooms,terms});
}

function getWorkforceDashboard() {
  const saved = PropertiesService.getScriptProperties().getProperties();
  const years = [];
  for (const year of schoolYearChoices_(saved)) {
    const state = schoolYearState_(year, saved);
    if (!state.semesters) {
      years.push({year, active: false});
      continue;
    }
    const teachers = [...state.teachers, ...state.deletedTeachers];
    const names = new Map(teachers.map(teacher => [teacher.id, teacher.name]));
    const active = new Set(state.teachers.map(teacher => teacher.id));
    const inputs=Object.fromEntries(Object.entries(saved).filter(([key])=>key.startsWith('ANALYTICS|')&&
      key.split('|')[2]===String(year)).map(([key,value])=>[key.slice(10),JSON.parse(value)]));
    const sectionsByGrade=schoolGradeIds_(state.structure).map(grade=>({grade,sections:state.setup?Array.from({length:state.setup.counts[grade]},(_,i)=>i+1):[1,2,3,4,5,
      ...state.extraClasses.filter(item=>item.grade===grade).map(item=>item.number)]}));
    const gradeCoverage=[];
    const subjects = new Map();
    const termOrder=schoolTermIds_(state.structure);
    const emptyLoad=()=>Object.fromEntries(termOrder.map(term=>[term,{}]));
    const loads = new Map(state.teachers.map(teacher => [teacher.id,emptyLoad()]));
    for (const [term, sections] of Object.entries(state.semesters)) {
      for (const section of sections) {
        if (!subjects.has(section.id)) subjects.set(section.id, {name: section.label});
        const metrics = {periods: 0, open: 0, groups: 0};
        const effective=effectiveGroups_(state,section,term);
        const groupNames=new Map();
        for(const group of effective){
          const key=JSON.stringify([group.grade,group.name.trim().toLowerCase()]);
          groupNames.set(key,(groupNames.get(key)||0)+1);
        }
        for (const group of effective) {
          const assignees = [...new Set(group.assigned)];
          const assigned=assignees.filter(id=>active.has(id)).length;
          const monitors=inputs['monitors|'+year+'|'+term+'|'+group.row];
          const missing=section.breakDuty?(monitors===undefined?0:Math.max(0,monitors-assigned)*group.periods):
            assigned?0:group.periods;
          metrics.groups++;
          metrics.periods += group.periods * (section.breakDuty ? monitors??assignees.length : 1);
          metrics.open += missing;
          if(section.breakDuty&&monitors===undefined) metrics.unknown=(metrics.unknown||0)+1;
          if(group.grade||section.breakDuty) gradeCoverage.push({
            term,subject:section.id,grade:group.grade,name:group.name,row:group.row,periods:group.periods,
            missing,inactive:assignees.filter(id=>!active.has(id)).map(id=>names.get(id)||id),
            duplicate:groupNames.get(JSON.stringify([group.grade,group.name.trim().toLowerCase()]))>1||
              (!section.breakDuty&&assignees.length>1),
            activeAssigned:assigned,assignedIds:assignees,requiredMonitors:monitors,
            eligible:section.teachers.filter(id=>active.has(id))
          });
          for (const id of assignees) {
            if (!loads.has(id)) loads.set(id,emptyLoad());
            const load = loads.get(id)[term];
            load[section.id] = (load[section.id] || 0) + group.periods;
          }
        }
        subjects.get(section.id)[term] = metrics;
      }
    }
    const plannedGroups = Object.entries(state.subjectGroups).flatMap(([key, plan]) => {
      const [term, subject, grade] = key.split('|');
      const course=state.semesters[term]?.find(section=>section.id===decodeURIComponent(subject));
      const original=course?.groups.filter(group=>group.grade===Number(grade))||[];
      const net=plan.groups.reduce((sum,group)=>sum+group.periods,0)-original.reduce((sum,group)=>sum+group.periods,0);
      const requirement=[...new Set(original.map(group=>group.periods))];
      return plan.groups.map(group => ({...group, active:plan.active, net, requirement,term, subject: decodeURIComponent(subject),
        grade: Number(grade), teacher: names.get(group.teacher) || group.teacher}));
    });
    const setupHireIds=new Set(teachers.filter(t=>t.hireKind).map(t=>t.id));
    const isNewHire = id => setupHireIds.has(id) || id.startsWith('planned-hire:') ||
      /^New\s+\d+$/i.test(names.get(id) || '');
    years.push({year, active: true, headcount: active.size,termOrder,structure:state.structure,
      plannedHires: state.teachers.filter(teacher => isNewHire(teacher.id)).length,
      sections: sectionsByGrade.map(row=>row.sections.length),
      subjects: [...subjects.values()],
      teachers: [...loads].map(([id, terms]) => ({
        id, name: names.get(id) || id, active: active.has(id), newHire: isNewHire(id), ...terms
      }))
        .sort((a, b) => a.name.localeCompare(b.name)), plannedGroups,gradeCoverage,sectionsByGrade,inputs,
      posts:staffingPosts_(year,saved)});
  }
  return years;
}

function getAllocationYear(year) {
  allocationYear_(year);
  const properties = PropertiesService.getScriptProperties();
  let saved = properties.getProperties();
  if(year===CONTINGENCY_PLAN&&saved['AY-contingency-retired'])return schoolYearState_(year,saved);
  if (year===CONTINGENCY_PLAN && (!saved['AY-contingency-ready'] || !saved['AY-contingency-spread-v1'])) {
    requireSchoolPlannerEditor_();
  }
  if (year === CONTINGENCY_PLAN && !saved['AY-contingency-ready']) {
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      saved = properties.getProperties();
      if (!saved['AY-contingency-ready']) {
        const snapshot = {};
        for (const [key, value] of Object.entries(saved)) {
          const [type, source, ...rest] = key.split('|');
          if (source === String(FIRST_ALLOCATION_YEAR) &&
              ['AY-roster', 'AY-eligibility', 'AY-rows'].includes(type)) {
            snapshot[[type, 'contingency-base', ...rest].join('|')] = value;
          }
        }
        snapshot['AY-contingency-ready'] = 'true';
        properties.setProperties(snapshot);
        Object.assign(saved, snapshot);
      }
    } finally {
      lock.releaseLock();
    }
  }
  if (year === CONTINGENCY_PLAN && !saved['AY-contingency-spread-v1']) {
    applyContingencyStaffSpread_();
    saved = properties.getProperties();
  }
  return schoolYearState_(year, saved);
}

function applyContingencyStaffSpread_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties = PropertiesService.getScriptProperties();
    const saved = properties.getProperties();
    if (saved['AY-contingency-spread-v1']) return;
    const year = CONTINGENCY_PLAN;
    const state = schoolYearState_(year, saved);
    const rosterKey = 'AY-roster|' + year;
    const roster = JSON.parse(saved[rosterKey] || '{}');
    const english = 'contingency:english-backfill', pe = 'contingency:pe';
    roster[english] = {name: 'New English · Karl replacement'};
    roster[pe] = {name: 'New PE · Middle School'};
    const updates = {[rosterKey]: JSON.stringify(roster)};
    const staff = index => typeof index === 'number' ? 'staff:' + index : index;
    for (const [term, sections] of Object.entries(state.semesters)) {
      const overrides = new Map();
      const course = subject => sections.find(section => section.id === subject);
      const assign = (subject, group, teacher) => {
        if (!group) throw new Error('Missing Contingency group in ' + subject + ' (' + term + ').');
        const key = schoolYearSectionKey_(year, term, subject);
        if (!overrides.has(key)) overrides.set(key, JSON.parse(saved[key] || '{}'));
        overrides.get(key)[group.row] = [staff(teacher)];
      };
      const set = (subject, grade, names, teacher) => {
        for (const name of names) assign(subject, course(subject).groups.find(group =>
          group.grade === grade && group.name === String(name)), teacher);
      };
      const spread = (subject, grade, teachers) => teachers.forEach((teacher, index) =>
        set(subject, grade, [index + 1], teacher));

      spread('English', 6, [english, english, english, english, 23, 23]);
      spread('English', 7, [25,25,25,25,23]);
      spread('English', 8, [12,12,12,12,23]);
      spread('Arabic', 6, [6,6,6,6,29,29]);
      spread('Arabic', 7, [29,29,3,3,3]);
      spread('Arabic', 8, [0,0,0,0,3]);
      spread('Science', 6, [11,11,11,11,10,10]);
      spread('Science', 7, [2,2,2,2,10]);
      spread('Science', 8, [1,1,1,1,10]);

      course('PE').groups.filter(group => group.assigned.includes(staff(27)))
        .forEach(group => assign('PE', group, pe));
      set('PE', 6, ['61'], 26);
      set('PE', 6, ['62'], pe);
      set('PE', 7, ['11','21'], pe);

      set('Maths', 6, [6], 16);
      set('Maths Essential', 8, [1], 19);
      const mathsKey = combinationKey_(year, term, 'Maths Essential');
      const combined = JSON.parse(saved[mathsKey] || '[]');
      const pair = ['2','4'].map(name => course('Maths Essential').groups.find(group =>
        group.grade === 8 && group.name === name));
      if (pair.some(group => !group)) throw new Error('Essential Maths groups 2 and 4 must be separate before applying the spread.');
      combined.push({row: 'combined:contingency-essential-2-4', members: pair.map(group => group.row), assigned: [staff(19)]});
      updates[mathsKey] = JSON.stringify(combined);

      set('Visual Art', 6, [6], 18);
      for (const [subject, teacher] of [['Music',28],['Drama',17],['Arabic Social Studies',7],
        ['Islamic Studies',22],['STEM',8],['Life Skills',13]]) {
        set(subject, 6, [subject === 'Music' || subject === 'Drama' ? (term === 'S1' ? '16' : '26') : 6], teacher);
      }
      set(term === 'S1' ? 'Design/Digital Technology' : 'Social Studies English', 6, [6], term === 'S1' ? 8 : 20);
      set('Life Skills', 7, [4,5], 13);
      set('Life Skills', 7, [2], 25);
      set('Life Skills', 8, [1], 13);
      set('Life Skills', 8, [2], 20);
      for (const [key, values] of overrides) updates[key] = JSON.stringify(values);
    }
    roster['staff:15'] = {...roster['staff:15'], deleted: true};
    roster['staff:27'] = {...roster['staff:27'], deleted: true};
    updates[rosterKey] = JSON.stringify(roster);
    const result = schoolYearState_(year, {...saved, ...updates});
    for (const sections of Object.values(result.semesters)) {
      const open = sections.flatMap(section => section.breakDuty ? [] : section.groups.filter(group =>
        group.grade && (!group.assigned.length || group.assigned.some(id => ['staff:15','staff:27'].includes(id)))));
      if (open.length) throw new Error('The Contingency spread still contains ' + open.length + ' unresolved class assignments.');
    }
    updates['AY-contingency-spread-v1'] = 'true';
    properties.setProperties(updates);
  } finally {
    lock.releaseLock();
  }
}

// Published teaching-group rooms and periods from the September 2026 timetable.
const PUBLISHED_ROOM_ASSIGNMENTS = {"S1|Arabic|6|1":"m16","S1|Arabic|6|2":"m16","S1|Arabic|6|3":"m16","S1|Arabic|6|4":"m16","S1|Arabic|6|5":"m18","S1|Arabic Social Studies|6|1":"m21","S1|Arabic Social Studies|6|2":"m21","S1|Arabic Social Studies|6|3":"m21","S1|Arabic Social Studies|6|4":"m21","S1|Arabic Social Studies|6|5":"m21","S1|Design/Digital Technology|6|4":"stem","S1|Design/Digital Technology|6|5":"stem","S1|Drama|6|11":"m15","S1|Drama|6|12":"m15","S1|Drama|6|13":"m15","S1|Drama|6|14":"m15","S1|Drama|6|15":"m15","S1|English|6|1":"m13","S1|English|6|2":"m13","S1|English|6|3":"m13","S1|English|6|4":"m13","S1|English|6|5":"m10","S1|Islamic Studies|6|1":"m20","S1|Islamic Studies|6|2":"m20","S1|Islamic Studies|6|3":"m20","S1|Islamic Studies|6|4":"m20","S1|Islamic Studies|6|5":"m20","S1|Maths|6|1":"m2","S1|Maths|6|2":"m2","S1|Maths|6|3":"m2","S1|Maths|6|4":"m2","S1|Maths|6|5":"m8","S1|Music|6|11":"music","S1|Music|6|12":"music","S1|Music|6|13":"music","S1|Music|6|14":"music","S1|Music|6|15":"music","S1|PE|6|11":"gym-published","S1|PE|6|12":"gym-published","S1|PE|6|21":"gym-published","S1|PE|6|22":"gym-published","S1|PE|6|31":"gym-published","S1|PE|6|32":"gym-published","S1|PE|6|41":"gym-published","S1|PE|6|42":"gym-published","S1|PE|6|51":"gym-published","S1|PE|6|52":"gym-published","S1|STEM|6|1":"stem","S1|STEM|6|2":"stem","S1|STEM|6|3":"stem","S1|STEM|6|4":"stem","S1|STEM|6|5":"stem","S1|Science|6|1":"m7","S1|Science|6|2":"m7","S1|Science|6|3":"m7","S1|Science|6|4":"m7","S1|Science|6|5":"m5","S1|Social Studies English|6|1":"m14","S1|Social Studies English|6|2":"m14","S1|Social Studies English|6|3":"m14","S1|Visual Art|6|1":"art-f","S1|Visual Art|6|2":"art-f","S1|Visual Art|6|3":"art-k","S1|Visual Art|6|4":"art-k","S1|Visual Art|6|5":"art-f","S1|Arabic|7|1":"m18","S1|Arabic|7|2":"m18","S1|Arabic|7|3":"m18","S1|Arabic|7|4":"m17","S1|Arabic|7|5":"m17","S1|Arabic Social Studies|7|1":"m21","S1|Arabic Social Studies|7|2":"m21","S1|Arabic Social Studies|7|3":"m21","S1|Arabic Social Studies|7|4":"m21","S1|Arabic Social Studies|7|5":"m21","S1|Design/Digital Technology|7|3":"m22","S1|Design/Digital Technology|7|4":"m22","S1|Design/Digital Technology|7|5":"m22","S1|Drama|7|11":"m15","S1|Drama|7|12":"m15","S1|Drama|7|13":"m15","S1|Drama|7|14":"m15","S1|Drama|7|15":"m15","S1|English|7|1":"m11","S1|English|7|2":"m11","S1|English|7|3":"m11","S1|English|7|4":"m11","S1|English|7|5":"m10","S1|Islamic Studies|7|1":"m20","S1|Islamic Studies|7|2":"m20","S1|Islamic Studies|7|3":"m20","S1|Islamic Studies|7|4":"m20","S1|Islamic Studies|7|5":"m20","S1|Maths|7|1":"m3","S1|Maths|7|2":"m3","S1|Maths|7|3":"m3","S1|Maths|7|4":"m3","S1|Maths|7|5":"m9","S1|Music|7|11":"music","S1|Music|7|12":"music","S1|Music|7|13":"music","S1|Music|7|14":"music","S1|Music|7|15":"music","S1|PE|7|11":"gym-published","S1|PE|7|12":"gym-published","S1|PE|7|21":"gym-published","S1|PE|7|22":"gym-published","S1|PE|7|31":"gym-published","S1|PE|7|32":"gym-published","S1|PE|7|41":"gym-published","S1|PE|7|42":"gym-published","S1|PE|7|51":"gym-published","S1|PE|7|52":"gym-published","S1|Science|7|1":"m6","S1|Science|7|2":"m6","S1|Science|7|3":"m6","S1|Science|7|4":"m5","S1|Science|7|5":"m5","S1|Social Studies English|7|1":"m14","S1|Social Studies English|7|2":"m14","S1|Visual Art|7|11":"art-f","S1|Visual Art|7|12":"art-k","S1|Visual Art|7|21":"art-f","S1|Visual Art|7|22":"art-k","S1|Visual Art|7|31":"art-f","S1|Visual Art|7|32":"art-k","S1|Visual Art|7|41":"art-f","S1|Visual Art|7|42":"art-k","S1|Visual Art|7|51":"art-f","S1|Visual Art|7|52":"art-k","S1|Arabic|8|1":"m19","S1|Arabic|8|2":"m19","S1|Arabic|8|3":"m19","S1|Arabic|8|4":"m17","S1|Arabic|8|5":"m17","S1|Arabic Social Studies|8|1":"m21","S1|Arabic Social Studies|8|2":"m21","S1|Arabic Social Studies|8|3":"m21","S1|Arabic Social Studies|8|4":"m21","S1|Arabic Social Studies|8|5":"m21","S1|Design/Digital Technology|8|3":"m22","S1|Design/Digital Technology|8|4":"m22","S1|Design/Digital Technology|8|5":"m22","S1|Drama|8|11":"m15","S1|Drama|8|12":"m15","S1|Drama|8|13":"m15","S1|Drama|8|14":"m15","S1|Drama|8|15":"m15","S1|English|8|1":"m12","S1|English|8|2":"m12","S1|English|8|3":"m12","S1|English|8|4":"m12","S1|English|8|5":"m10","S1|Islamic Studies|8|1":"m21","S1|Islamic Studies|8|2":"m21","S1|Islamic Studies|8|3":"m21","S1|Islamic Studies|8|4":"m21","S1|Islamic Studies|8|5":"m21","S1|Maths Enriched|8|1":"m1","S1|Maths Enriched|8|2":"m1","S1|Maths Enriched|8|3":"m8","S1|Maths Essential|8|1":"m8","S1|Maths Essential|8|2":"m9","S1|Maths Essential|8|3":"m8","S1|Maths Essential|8|4":"m9","S1|Maths Essential|8|5":"m9","S1|Music|8|11":"music","S1|Music|8|12":"music","S1|Music|8|13":"music","S1|Music|8|14":"music","S1|Music|8|15":"music","S1|PE|8|11":"gym-published","S1|PE|8|12":"gym-published","S1|PE|8|21":"gym-published","S1|PE|8|22":"gym-published","S1|PE|8|31":"gym-published","S1|PE|8|32":"gym-published","S1|PE|8|41":"gym-published","S1|PE|8|42":"gym-published","S1|PE|8|51":"gym-published","S1|PE|8|52":"gym-published","S1|Science|8|1":"m4","S1|Science|8|2":"m4","S1|Science|8|3":"m4","S1|Science|8|4":"m4","S1|Science|8|5":"m5","S1|Social Studies English|8|1":"m14","S1|Social Studies English|8|2":"m14","S1|Visual Art|8|11":"art-f","S1|Visual Art|8|12":"art-k","S1|Visual Art|8|21":"art-f","S1|Visual Art|8|22":"art-k","S1|Visual Art|8|31":"art-f","S1|Visual Art|8|32":"art-k","S1|Visual Art|8|41":"art-f","S1|Visual Art|8|42":"art-k","S1|Visual Art|8|51":"art-f","S1|Visual Art|8|52":"art-k","S2|Arabic|6|1":"m16","S2|Arabic|6|2":"m16","S2|Arabic|6|3":"m16","S2|Arabic|6|4":"m16","S2|Arabic|6|5":"m18","S2|Arabic Social Studies|6|1":"m21","S2|Arabic Social Studies|6|2":"m21","S2|Arabic Social Studies|6|3":"m21","S2|Arabic Social Studies|6|4":"m21","S2|Arabic Social Studies|6|5":"m21","S2|Design/Digital Technology|6|1":"stem","S2|Design/Digital Technology|6|2":"stem","S2|Design/Digital Technology|6|3":"stem","S2|Drama|6|21":"m15","S2|Drama|6|22":"m15","S2|Drama|6|23":"m15","S2|Drama|6|24":"m15","S2|Drama|6|25":"m15","S2|English|6|1":"m13","S2|English|6|2":"m13","S2|English|6|3":"m13","S2|English|6|4":"m13","S2|English|6|5":"m10","S2|Islamic Studies|6|1":"m20","S2|Islamic Studies|6|2":"m20","S2|Islamic Studies|6|3":"m20","S2|Islamic Studies|6|4":"m20","S2|Islamic Studies|6|5":"m20","S2|Maths|6|1":"m2","S2|Maths|6|2":"m2","S2|Maths|6|3":"m2","S2|Maths|6|4":"m2","S2|Maths|6|5":"m8","S2|Music|6|21":"music","S2|Music|6|22":"music","S2|Music|6|23":"music","S2|Music|6|24":"music","S2|Music|6|25":"music","S2|PE|6|11":"gym-published","S2|PE|6|12":"gym-published","S2|PE|6|21":"gym-published","S2|PE|6|22":"gym-published","S2|PE|6|31":"gym-published","S2|PE|6|32":"gym-published","S2|PE|6|41":"gym-published","S2|PE|6|42":"gym-published","S2|PE|6|51":"gym-published","S2|PE|6|52":"gym-published","S2|STEM|6|1":"stem","S2|STEM|6|2":"stem","S2|STEM|6|3":"stem","S2|STEM|6|4":"stem","S2|STEM|6|5":"stem","S2|Science|6|1":"m7","S2|Science|6|2":"m7","S2|Science|6|3":"m7","S2|Science|6|4":"m7","S2|Science|6|5":"m5","S2|Social Studies English|6|4":"m14","S2|Social Studies English|6|5":"m14","S2|Visual Art|6|1":"art-f","S2|Visual Art|6|2":"art-f","S2|Visual Art|6|3":"art-k","S2|Visual Art|6|4":"art-k","S2|Visual Art|6|5":"art-f","S2|Arabic|7|1":"m18","S2|Arabic|7|2":"m18","S2|Arabic|7|3":"m18","S2|Arabic|7|4":"m17","S2|Arabic|7|5":"m17","S2|Arabic Social Studies|7|1":"m21","S2|Arabic Social Studies|7|2":"m21","S2|Arabic Social Studies|7|3":"m21","S2|Arabic Social Studies|7|4":"m21","S2|Arabic Social Studies|7|5":"m21","S2|Design/Digital Technology|7|1":"m22","S2|Design/Digital Technology|7|2":"m22","S2|Drama|7|21":"m15","S2|Drama|7|22":"m15","S2|Drama|7|23":"m15","S2|Drama|7|24":"m15","S2|Drama|7|25":"m15","S2|English|7|1":"m11","S2|English|7|2":"m11","S2|English|7|3":"m11","S2|English|7|4":"m11","S2|English|7|5":"m10","S2|Islamic Studies|7|1":"m20","S2|Islamic Studies|7|2":"m20","S2|Islamic Studies|7|3":"m20","S2|Islamic Studies|7|4":"m20","S2|Islamic Studies|7|5":"m20","S2|Maths|7|1":"m3","S2|Maths|7|2":"m3","S2|Maths|7|3":"m3","S2|Maths|7|4":"m3","S2|Maths|7|5":"m9","S2|Music|7|21":"music","S2|Music|7|22":"music","S2|Music|7|23":"music","S2|Music|7|24":"music","S2|Music|7|25":"music","S2|PE|7|11":"gym-published","S2|PE|7|12":"gym-published","S2|PE|7|21":"gym-published","S2|PE|7|22":"gym-published","S2|PE|7|31":"gym-published","S2|PE|7|32":"gym-published","S2|PE|7|41":"gym-published","S2|PE|7|42":"gym-published","S2|PE|7|51":"gym-published","S2|PE|7|52":"gym-published","S2|Science|7|1":"m6","S2|Science|7|2":"m6","S2|Science|7|3":"m6","S2|Science|7|4":"m5","S2|Science|7|5":"m5","S2|Social Studies English|7|3":"m14","S2|Social Studies English|7|4":"m14","S2|Social Studies English|7|5":"m14","S2|Visual Art|7|11":"art-f","S2|Visual Art|7|12":"art-k","S2|Visual Art|7|21":"art-f","S2|Visual Art|7|22":"art-k","S2|Visual Art|7|31":"art-f","S2|Visual Art|7|32":"art-k","S2|Visual Art|7|41":"art-f","S2|Visual Art|7|42":"art-k","S2|Visual Art|7|51":"art-f","S2|Visual Art|7|52":"art-k","S2|Arabic|8|1":"m19","S2|Arabic|8|2":"m19","S2|Arabic|8|3":"m19","S2|Arabic|8|4":"m17","S2|Arabic|8|5":"m17","S2|Arabic Social Studies|8|1":"m21","S2|Arabic Social Studies|8|2":"m21","S2|Arabic Social Studies|8|3":"m21","S2|Arabic Social Studies|8|4":"m21","S2|Arabic Social Studies|8|5":"m21","S2|Design/Digital Technology|8|1":"m22","S2|Design/Digital Technology|8|2":"m22","S2|Drama|8|21":"m15","S2|Drama|8|22":"m15","S2|Drama|8|23":"m15","S2|Drama|8|24":"m15","S2|Drama|8|25":"m15","S2|English|8|1":"m12","S2|English|8|2":"m12","S2|English|8|3":"m12","S2|English|8|4":"m12","S2|English|8|5":"m10","S2|Islamic Studies|8|1":"m21","S2|Islamic Studies|8|2":"m21","S2|Islamic Studies|8|3":"m21","S2|Islamic Studies|8|4":"m21","S2|Islamic Studies|8|5":"m21","S2|Maths Enriched|8|1":"m1","S2|Maths Enriched|8|2":"m1","S2|Maths Enriched|8|3":"m8","S2|Maths Essential|8|1":"m8","S2|Maths Essential|8|2":"m9","S2|Maths Essential|8|3":"m8","S2|Maths Essential|8|4":"m9","S2|Maths Essential|8|5":"m9","S2|Music|8|21":"music","S2|Music|8|22":"music","S2|Music|8|23":"music","S2|Music|8|24":"music","S2|Music|8|25":"music","S2|PE|8|11":"gym-published","S2|PE|8|12":"gym-published","S2|PE|8|21":"gym-published","S2|PE|8|22":"gym-published","S2|PE|8|31":"gym-published","S2|PE|8|32":"gym-published","S2|PE|8|41":"gym-published","S2|PE|8|42":"gym-published","S2|PE|8|51":"gym-published","S2|PE|8|52":"gym-published","S2|Science|8|1":"m4","S2|Science|8|2":"m4","S2|Science|8|3":"m4","S2|Science|8|4":"m4","S2|Science|8|5":"m5","S2|Social Studies English|8|3":"m14","S2|Social Studies English|8|4":"m14","S2|Social Studies English|8|5":"m14","S2|Visual Art|8|11":"art-f","S2|Visual Art|8|12":"art-k","S2|Visual Art|8|21":"art-f","S2|Visual Art|8|22":"art-k","S2|Visual Art|8|31":"art-f","S2|Visual Art|8|32":"art-k","S2|Visual Art|8|41":"art-f","S2|Visual Art|8|42":"art-k","S2|Visual Art|8|51":"art-f","S2|Visual Art|8|52":"art-k"};
const PUBLISHED_GROUP_SLOTS = {"S1|Arabic|6|1":[0,12,15,20,29,33],"S1|Arabic|6|2":[7,13,16,19,25,30],"S1|Arabic|6|3":[1,6,11,17,22,27],"S1|Arabic|6|4":[2,8,10,21,31,37],"S1|Arabic|6|5":[2,12,18,22,25,35],"S1|Arabic Social Studies|6|1":[7,10],"S1|Arabic Social Studies|6|2":[2,20],"S1|Arabic Social Studies|6|3":[12,30],"S1|Arabic Social Studies|6|4":[3,16],"S1|Arabic Social Studies|6|5":[5,19],"S1|Design/Digital Technology|6|4":[13,24,35],"S1|Design/Digital Technology|6|5":[9,27,37],"S1|Drama|6|11":[25],"S1|Drama|6|12":[3],"S1|Drama|6|13":[37],"S1|Drama|6|14":[1],"S1|Drama|6|15":[0],"S1|English|6|1":[1,11,18,21,27,36],"S1|English|6|2":[0,6,15,17,31,34],"S1|English|6|3":[3,9,16,23,24,28],"S1|English|6|4":[5,7,14,19,26,33],"S1|English|6|5":[7,17,20,24,29,33],"S1|Islamic Studies|6|1":[5,19],"S1|Islamic Studies|6|2":[23,26],"S1|Islamic Studies|6|3":[4,21],"S1|Islamic Studies|6|4":[0,17],"S1|Islamic Studies|6|5":[6,10],"S1|Life Skills|6|1":[32],"S1|Life Skills|6|2":[32],"S1|Life Skills|6|3":[32],"S1|Life Skills|6|4":[32],"S1|Life Skills|6|5":[32],"S1|Maths|6|1":[2,6,9,16,23,30],"S1|Maths|6|2":[5,10,14,21,24,28],"S1|Maths|6|3":[0,7,13,18,25,36],"S1|Maths|6|4":[4,15,20,22,29,34],"S1|Maths|6|5":[1,4,8,15,23,30],"S1|Music|6|11":[25],"S1|Music|6|12":[3],"S1|Music|6|13":[37],"S1|Music|6|14":[1],"S1|Music|6|15":[0],"S1|PE|6|11":[17,26],"S1|PE|6|12":[17,26],"S1|PE|6|21":[4,35],"S1|PE|6|22":[4,35],"S1|PE|6|31":[2,8],"S1|PE|6|32":[2,8],"S1|PE|6|41":[12,30],"S1|PE|6|42":[12,30],"S1|PE|6|51":[11,28],"S1|PE|6|52":[11,28],"S1|STEM|6|1":[14],"S1|STEM|6|2":[8],"S1|STEM|6|3":[15],"S1|STEM|6|4":[11],"S1|STEM|6|5":[26],"S1|Science|6|1":[3,4,8,22,31,34],"S1|Science|6|2":[1,11,12,18,29,33],"S1|Science|6|3":[5,14,19,20,26,35],"S1|Science|6|4":[6,9,23,27,28,36],"S1|Science|6|5":[3,13,14,16,31,36],"S1|Social Studies English|6|1":[13,24,35],"S1|Social Studies English|6|2":[9,27,37],"S1|Social Studies English|6|3":[10,29,33],"S1|Visual Art|6|1":[28,37],"S1|Visual Art|6|2":[22,36],"S1|Visual Art|6|3":[31,34],"S1|Visual Art|6|4":[18,25],"S1|Visual Art|6|5":[21,34],"S1|Arabic|7|1":[0,6,13,20,27,36],"S1|Arabic|7|2":[5,9,16,26,29,34],"S1|Arabic|7|3":[1,3,10,14,23,24],"S1|Arabic|7|4":[2,15,21,24,30,37],"S1|Arabic|7|5":[0,7,12,20,29,33],"S1|Arabic Social Studies|7|1":[23,37],"S1|Arabic Social Studies|7|2":[8,33],"S1|Arabic Social Studies|7|3":[0,21],"S1|Arabic Social Studies|7|4":[11,17],"S1|Arabic Social Studies|7|5":[15,24],"S1|Design/Digital Technology|7|3":[7,11,17],"S1|Design/Digital Technology|7|4":[1,14,28],"S1|Design/Digital Technology|7|5":[2,8,22],"S1|Drama|7|11":[30,31],"S1|Drama|7|12":[22,23],"S1|Drama|7|13":[34,35],"S1|Drama|7|14":[5,6],"S1|Drama|7|15":[27,28],"S1|English|7|1":[2,8,19,21,24,34],"S1|English|7|2":[0,12,20,25,27,37],"S1|English|7|3":[6,9,15,18,28,36],"S1|English|7|4":[3,13,16,22,26,33],"S1|English|7|5":[4,14,21,25,31,35],"S1|Islamic Studies|7|1":[12,25],"S1|Islamic Studies|7|2":[13,31],"S1|Islamic Studies|7|3":[8,22],"S1|Islamic Studies|7|4":[7,29],"S1|Islamic Studies|7|5":[9,34],"S1|Life Skills|7|1":[32],"S1|Life Skills|7|2":[32],"S1|Life Skills|7|3":[32],"S1|Life Skills|7|4":[32],"S1|Life Skills|7|5":[32],"S1|Maths|7|1":[1,9,16,26,29,33],"S1|Maths|7|2":[6,11,17,21,30,35],"S1|Maths|7|3":[2,4,13,19,25,37],"S1|Maths|7|4":[0,10,18,23,31,36],"S1|Maths|7|5":[1,3,10,18,30,36],"S1|Music|7|11":[30,31],"S1|Music|7|12":[22,23],"S1|Music|7|13":[34,35],"S1|Music|7|14":[5,6],"S1|Music|7|15":[27,28],"S1|PE|7|11":[5,18],"S1|PE|7|12":[5,18],"S1|PE|7|21":[7,10],"S1|PE|7|22":[7,10],"S1|PE|7|31":[20,31],"S1|PE|7|32":[20,31],"S1|PE|7|41":[19,25],"S1|PE|7|42":[19,25],"S1|PE|7|51":[13,23],"S1|PE|7|52":[13,23],"S1|Science|7|1":[3,4,10,22,28,35],"S1|Science|7|2":[2,15,18,19,24,36],"S1|Science|7|3":[5,12,16,26,27,33],"S1|Science|7|4":[4,12,20,27,34,35],"S1|Science|7|5":[5,6,11,19,26,37],"S1|Social Studies English|7|1":[7,11,17],"S1|Social Studies English|7|2":[1,14,28],"S1|Visual Art|7|11":[14,15],"S1|Visual Art|7|12":[14,15],"S1|Visual Art|7|21":[3,4],"S1|Visual Art|7|22":[3,4],"S1|Visual Art|7|31":[29,30],"S1|Visual Art|7|32":[29,30],"S1|Visual Art|7|41":[8,9],"S1|Visual Art|7|42":[8,9],"S1|Visual Art|7|51":[16,17],"S1|Visual Art|7|52":[16,17],"S1|Arabic|8|1":[5,9,15,22,25,37],"S1|Arabic|8|2":[3,7,12,14,18,31],"S1|Arabic|8|3":[2,8,11,21,26,34],"S1|Arabic|8|4":[4,8,16,23,26,36],"S1|Arabic|8|5":[1,6,13,19,31,35],"S1|Arabic Social Studies|8|1":[10,35],"S1|Arabic Social Studies|8|2":[5,21],"S1|Arabic Social Studies|8|3":[6,33],"S1|Arabic Social Studies|8|4":[9,34],"S1|Arabic Social Studies|8|5":[15,23],"S1|Design/Digital Technology|8|3":[4,23,31],"S1|Design/Digital Technology|8|4":[6,15,30],"S1|Design/Digital Technology|8|5":[5,20,36],"S1|Drama|8|11":[18,19],"S1|Drama|8|12":[16,17],"S1|Drama|8|13":[14,15],"S1|Drama|8|14":[10,11],"S1|Drama|8|15":[8,9],"S1|English|8|1":[1,8,11,17,24,30],"S1|English|8|2":[2,9,19,23,27,34],"S1|English|8|3":[7,13,18,22,25,36],"S1|English|8|4":[3,14,21,28,31,37],"S1|English|8|5":[0,12,18,22,28,37],"S1|Islamic Studies|8|1":[14,27],"S1|Islamic Studies|8|2":[22,25],"S1|Islamic Studies|8|3":[3,30],"S1|Islamic Studies|8|4":[2,18],"S1|Islamic Studies|8|5":[4,24],"S1|Life Skills|8|1":[32],"S1|Life Skills|8|2":[32],"S1|Life Skills|8|3":[32],"S1|Life Skills|8|4":[32],"S1|Life Skills|8|5":[32],"S1|Maths Enriched|8|1":[0,13,20,26,28,33],"S1|Maths Enriched|8|2":[5,12,17,24,29,35],"S1|Maths Enriched|8|3":[2,11,16,21,25,34],"S1|Maths Essential|8|1":[0,13,20,26,28,33],"S1|Maths Essential|8|2":[0,13,20,26,28,33],"S1|Maths Essential|8|3":[5,12,17,24,29,35],"S1|Maths Essential|8|4":[5,12,17,24,29,35],"S1|Maths Essential|8|5":[2,11,16,21,25,34],"S1|Music|8|11":[18,19],"S1|Music|8|12":[16,17],"S1|Music|8|13":[14,15],"S1|Music|8|14":[10,11],"S1|Music|8|15":[8,9],"S1|PE|8|11":[16,36],"S1|PE|8|12":[16,36],"S1|PE|8|21":[29,37],"S1|PE|8|22":[29,37],"S1|PE|8|31":[1,9],"S1|PE|8|32":[1,9],"S1|PE|8|41":[22,27],"S1|PE|8|42":[22,27],"S1|PE|8|51":[3,14],"S1|PE|8|52":[3,14],"S1|Science|8|1":[2,3,12,21,29,34],"S1|Science|8|2":[1,4,8,24,35,36],"S1|Science|8|3":[0,10,16,27,28,37],"S1|Science|8|4":[7,13,19,20,25,33],"S1|Science|8|5":[7,10,17,29,30,33],"S1|Social Studies English|8|1":[4,23,31],"S1|Social Studies English|8|2":[6,15,30],"S1|Visual Art|8|11":[6,7],"S1|Visual Art|8|12":[6,7],"S1|Visual Art|8|21":[10,11],"S1|Visual Art|8|22":[10,11],"S1|Visual Art|8|31":[19,20],"S1|Visual Art|8|32":[19,20],"S1|Visual Art|8|41":[0,1],"S1|Visual Art|8|42":[0,1],"S1|Visual Art|8|51":[26,27],"S1|Visual Art|8|52":[26,27],"S2|Arabic|6|1":[0,12,15,20,29,33],"S2|Arabic|6|2":[7,13,16,19,25,30],"S2|Arabic|6|3":[1,6,11,17,22,27],"S2|Arabic|6|4":[2,8,10,21,31,37],"S2|Arabic|6|5":[2,12,18,22,25,35],"S2|Arabic Social Studies|6|1":[7,10],"S2|Arabic Social Studies|6|2":[2,20],"S2|Arabic Social Studies|6|3":[12,30],"S2|Arabic Social Studies|6|4":[3,16],"S2|Arabic Social Studies|6|5":[5,19],"S2|Design/Digital Technology|6|1":[13,24,35],"S2|Design/Digital Technology|6|2":[9,27,37],"S2|Design/Digital Technology|6|3":[10,29,33],"S2|Drama|6|21":[25],"S2|Drama|6|22":[3],"S2|Drama|6|23":[37],"S2|Drama|6|24":[1],"S2|Drama|6|25":[0],"S2|English|6|1":[1,11,18,21,27,36],"S2|English|6|2":[0,6,15,17,31,34],"S2|English|6|3":[3,9,16,23,24,28],"S2|English|6|4":[5,7,14,19,26,33],"S2|English|6|5":[7,17,20,24,29,33],"S2|Islamic Studies|6|1":[5,19],"S2|Islamic Studies|6|2":[23,26],"S2|Islamic Studies|6|3":[4,21],"S2|Islamic Studies|6|4":[0,17],"S2|Islamic Studies|6|5":[6,10],"S2|Life Skills|6|1":[32],"S2|Life Skills|6|2":[32],"S2|Life Skills|6|3":[32],"S2|Life Skills|6|4":[32],"S2|Life Skills|6|5":[32],"S2|Maths|6|1":[2,6,9,16,23,30],"S2|Maths|6|2":[5,10,14,21,24,28],"S2|Maths|6|3":[0,7,13,18,25,36],"S2|Maths|6|4":[4,15,20,22,29,34],"S2|Maths|6|5":[1,4,8,15,23,30],"S2|Music|6|21":[25],"S2|Music|6|22":[3],"S2|Music|6|23":[37],"S2|Music|6|24":[1],"S2|Music|6|25":[0],"S2|PE|6|11":[17,26],"S2|PE|6|12":[17,26],"S2|PE|6|21":[4,35],"S2|PE|6|22":[4,35],"S2|PE|6|31":[2,8],"S2|PE|6|32":[2,8],"S2|PE|6|41":[12,30],"S2|PE|6|42":[12,30],"S2|PE|6|51":[11,28],"S2|PE|6|52":[11,28],"S2|STEM|6|1":[14],"S2|STEM|6|2":[8],"S2|STEM|6|3":[15],"S2|STEM|6|4":[11],"S2|STEM|6|5":[26],"S2|Science|6|1":[3,4,8,22,31,34],"S2|Science|6|2":[1,11,12,18,29,33],"S2|Science|6|3":[5,14,19,20,26,35],"S2|Science|6|4":[6,9,23,27,28,36],"S2|Science|6|5":[3,13,14,16,31,36],"S2|Social Studies English|6|4":[13,24,35],"S2|Social Studies English|6|5":[9,27,37],"S2|Visual Art|6|1":[28,37],"S2|Visual Art|6|2":[22,36],"S2|Visual Art|6|3":[31,34],"S2|Visual Art|6|4":[18,25],"S2|Visual Art|6|5":[21,34],"S2|Arabic|7|1":[0,6,13,20,27,36],"S2|Arabic|7|2":[5,9,16,26,29,34],"S2|Arabic|7|3":[1,3,10,14,23,24],"S2|Arabic|7|4":[2,15,21,24,30,37],"S2|Arabic|7|5":[0,7,12,20,29,33],"S2|Arabic Social Studies|7|1":[23,37],"S2|Arabic Social Studies|7|2":[8,33],"S2|Arabic Social Studies|7|3":[0,21],"S2|Arabic Social Studies|7|4":[11,17],"S2|Arabic Social Studies|7|5":[15,24],"S2|Design/Digital Technology|7|1":[7,11,17],"S2|Design/Digital Technology|7|2":[1,14,28],"S2|Drama|7|21":[30,31],"S2|Drama|7|22":[22,23],"S2|Drama|7|23":[34,35],"S2|Drama|7|24":[5,6],"S2|Drama|7|25":[27,28],"S2|English|7|1":[2,8,19,21,24,34],"S2|English|7|2":[0,12,20,25,27,37],"S2|English|7|3":[6,9,15,18,28,36],"S2|English|7|4":[3,13,16,22,26,33],"S2|English|7|5":[4,14,21,25,31,35],"S2|Islamic Studies|7|1":[12,25],"S2|Islamic Studies|7|2":[13,31],"S2|Islamic Studies|7|3":[8,22],"S2|Islamic Studies|7|4":[7,29],"S2|Islamic Studies|7|5":[9,34],"S2|Life Skills|7|1":[32],"S2|Life Skills|7|2":[32],"S2|Life Skills|7|3":[32],"S2|Life Skills|7|4":[32],"S2|Life Skills|7|5":[32],"S2|Maths|7|1":[1,9,16,26,29,33],"S2|Maths|7|2":[6,11,17,21,30,35],"S2|Maths|7|3":[2,4,13,19,25,37],"S2|Maths|7|4":[0,10,18,23,31,36],"S2|Maths|7|5":[1,3,10,18,30,36],"S2|Music|7|21":[30,31],"S2|Music|7|22":[22,23],"S2|Music|7|23":[34,35],"S2|Music|7|24":[5,6],"S2|Music|7|25":[27,28],"S2|PE|7|11":[5,18],"S2|PE|7|12":[5,18],"S2|PE|7|21":[7,10],"S2|PE|7|22":[7,10],"S2|PE|7|31":[20,31],"S2|PE|7|32":[20,31],"S2|PE|7|41":[19,25],"S2|PE|7|42":[19,25],"S2|PE|7|51":[13,23],"S2|PE|7|52":[13,23],"S2|Science|7|1":[3,4,10,22,28,35],"S2|Science|7|2":[2,15,18,19,24,36],"S2|Science|7|3":[5,12,16,26,27,33],"S2|Science|7|4":[4,12,20,27,34,35],"S2|Science|7|5":[5,6,11,19,26,37],"S2|Social Studies English|7|3":[7,11,17],"S2|Social Studies English|7|4":[1,14,28],"S2|Social Studies English|7|5":[2,8,22],"S2|Visual Art|7|11":[14,15],"S2|Visual Art|7|12":[14,15],"S2|Visual Art|7|21":[3,4],"S2|Visual Art|7|22":[3,4],"S2|Visual Art|7|31":[29,30],"S2|Visual Art|7|32":[29,30],"S2|Visual Art|7|41":[8,9],"S2|Visual Art|7|42":[8,9],"S2|Visual Art|7|51":[16,17],"S2|Visual Art|7|52":[16,17],"S2|Arabic|8|1":[5,9,15,22,25,37],"S2|Arabic|8|2":[3,7,12,14,18,31],"S2|Arabic|8|3":[2,8,11,21,26,34],"S2|Arabic|8|4":[4,8,16,23,26,36],"S2|Arabic|8|5":[1,6,13,19,31,35],"S2|Arabic Social Studies|8|1":[10,35],"S2|Arabic Social Studies|8|2":[5,21],"S2|Arabic Social Studies|8|3":[6,33],"S2|Arabic Social Studies|8|4":[9,34],"S2|Arabic Social Studies|8|5":[15,23],"S2|Design/Digital Technology|8|1":[4,23,31],"S2|Design/Digital Technology|8|2":[6,15,30],"S2|Drama|8|21":[18,19],"S2|Drama|8|22":[16,17],"S2|Drama|8|23":[14,15],"S2|Drama|8|24":[10,11],"S2|Drama|8|25":[8,9],"S2|English|8|1":[1,8,11,17,24,30],"S2|English|8|2":[2,9,19,23,27,34],"S2|English|8|3":[7,13,18,22,25,36],"S2|English|8|4":[3,14,21,28,31,37],"S2|English|8|5":[0,12,18,22,28,37],"S2|Islamic Studies|8|1":[14,27],"S2|Islamic Studies|8|2":[22,25],"S2|Islamic Studies|8|3":[3,30],"S2|Islamic Studies|8|4":[2,18],"S2|Islamic Studies|8|5":[4,24],"S2|Life Skills|8|1":[32],"S2|Life Skills|8|2":[32],"S2|Life Skills|8|3":[32],"S2|Life Skills|8|4":[32],"S2|Life Skills|8|5":[32],"S2|Maths Enriched|8|1":[0,13,20,26,28,33],"S2|Maths Enriched|8|2":[5,12,17,24,29,35],"S2|Maths Enriched|8|3":[2,11,16,21,25,34],"S2|Maths Essential|8|1":[0,13,20,26,28,33],"S2|Maths Essential|8|2":[0,13,20,26,28,33],"S2|Maths Essential|8|3":[5,12,17,24,29,35],"S2|Maths Essential|8|4":[5,12,17,24,29,35],"S2|Maths Essential|8|5":[2,11,16,21,25,34],"S2|Music|8|21":[18,19],"S2|Music|8|22":[16,17],"S2|Music|8|23":[14,15],"S2|Music|8|24":[10,11],"S2|Music|8|25":[8,9],"S2|PE|8|11":[16,36],"S2|PE|8|12":[16,36],"S2|PE|8|21":[29,37],"S2|PE|8|22":[29,37],"S2|PE|8|31":[1,9],"S2|PE|8|32":[1,9],"S2|PE|8|41":[22,27],"S2|PE|8|42":[22,27],"S2|PE|8|51":[3,14],"S2|PE|8|52":[3,14],"S2|Science|8|1":[2,3,12,21,29,34],"S2|Science|8|2":[1,4,8,24,35,36],"S2|Science|8|3":[0,10,16,27,28,37],"S2|Science|8|4":[7,13,19,20,25,33],"S2|Science|8|5":[7,10,17,29,30,33],"S2|Social Studies English|8|3":[4,23,31],"S2|Social Studies English|8|4":[6,15,30],"S2|Social Studies English|8|5":[5,20,36],"S2|Visual Art|8|11":[6,7],"S2|Visual Art|8|12":[6,7],"S2|Visual Art|8|21":[10,11],"S2|Visual Art|8|22":[10,11],"S2|Visual Art|8|31":[19,20],"S2|Visual Art|8|32":[19,20],"S2|Visual Art|8|41":[0,1],"S2|Visual Art|8|42":[0,1],"S2|Visual Art|8|51":[26,27],"S2|Visual Art|8|52":[26,27]};

