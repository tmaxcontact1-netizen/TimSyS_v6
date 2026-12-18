const SCHEDULE_DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
function defaultScheduleSetup_() {
  const blocks = [];
  for (let number = 1; number <= 8; number++) {
    blocks.push({id:'p'+number,type:'period',label:'Period '+number,minutes:43});
    if ([2,5].includes(number)) {
      const n = number === 2 ? 1 : 2;
      blocks.push({id:'b'+n,type:'break',label:'Break '+n,minutes:20});
    }
    if (number < 8) blocks.push({id:'t'+number,type:'transition',label:'Transition',minutes:5});
  }
  return {weekStart:0,days:SCHEDULE_DAYS.slice(0,5).map((_,index) => ({
    weekday:index,mode:index===4?'short':'regular',cutoff:index===4?'p6':'',
    end:index===4?'12:53':''
  })),start:'07:30',end:'14:29',blocks};
}

function scheduleDraftKey_(year, term) {
  if (!/^S[1-9]\d?$/.test(term)) throw new Error('Choose a school year and semester.');
  allocationYear_(year);
  return 'SCHEDULE|' + year + '|' + term;
}

function scheduleVariantKey_(year,term,id=''){
  const base=scheduleDraftKey_(year,term);
  if(!id)return base;
  if(!/^\d{4}$/.test(String(year))||!/^draft-[\w-]{1,65}$/.test(id))
    throw new Error('Choose a valid saved draft.');
  return base+'|'+id;
}

function scheduleVariants_(saved,year,term){
  const base=scheduleDraftKey_(year,term)+'|';
  return Object.entries(saved).filter(([key])=>key.startsWith(base)&&/^draft-[\w-]+\|name$/.test(key.slice(base.length)))
    .map(([key,name])=>({id:key.slice(base.length,-5),name})).sort((a,b)=>a.name.localeCompare(b.name));
}

function timetableAnalysisYears_(saved){
  return schoolCalendarYears_(saved).map(record=>record.year).filter(year=>year===2026||year===2027||
    Object.keys(saved).some(key=>saved[key]&&new RegExp('^SCHEDULE\\|'+year+'\\|S[1-9]\\d?(?:\\|draft-[\\w-]+\\|name)?$').test(key)));
}

function createTimetableDraft(year,term,name,currentId,revision,blank=false,preview=null,destination=null){
  requireSchoolPlannerEditor_();
  const label=String(name||'').trim();
  if(!label||label.length>70)throw new Error('Enter a draft name of up to 70 characters.');
  const source=scheduleVariantKey_(year,term,currentId);
  const targetYear=destination?.year??year, targetTerm=destination?.term??term;
  const id='draft-'+Utilities.getUuid(), key=scheduleVariantKey_(targetYear,targetTerm,id);
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try{
    const store=PropertiesService.getScriptProperties(), saved=store.getProperties();
    if(currentId&&!saved[source+'|name'])throw new Error('This draft was deleted. Choose another timetable.');
    const current=readScheduleDraft_(saved,source);
    if(current.revision!==revision)throw new Error('The timetable changed elsewhere. Reopen it before creating a draft.');
    if(scheduleVariants_(saved,targetYear,targetTerm).some(item=>item.name.toLowerCase()===label.toLowerCase()))
      throw new Error('A draft already uses that name in this year and semester.');
    if(preview&&(preview.revision!==revision||(preview.draftId||'')!==(currentId||'')))
      throw new Error('Run a new preview before saving it as a draft.');
    const sourceDraft=preview?normalizeScheduleDraft_(preview):{setup:current.setup,entries:blank===true?[]:current.entries};
    const policy=timetableHardPolicy_(saved,targetYear,targetTerm);
    if(policy&&(preview||sourceDraft.entries.some(entry=>entry.type==='class'))){
      const issues=timetablePolicyOutputIssues_(sourceDraft,policy,getScheduleDraft(targetYear,targetTerm).catalog);
      if(issues.length)throw Error(issues[0]);
    }
    store.setProperties({...scheduleDraftWrites_(key,sourceDraft,Utilities.getUuid(),true),[key+'|name']:label});
    return {id,name:label,year:targetYear,term:targetTerm};
  }finally{lock.releaseLock();}
}

function deleteTimetableDraft(year,term,id,revision){
  requireSchoolPlannerEditor_();
  if(!/^\d{4}$/.test(String(year)))throw new Error('Choose a school year.');
  const key=scheduleVariantKey_(year,term,id), lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try{
    const store=PropertiesService.getScriptProperties(), saved=store.getProperties();
    if(!revision||saved[key]!==revision||(id&&!saved[key+'|name']))throw new Error('The timetable changed elsewhere. Reload before deleting it.');
    // Hide the draft before removing its payload. A stale editor cannot recreate it.
    store.deleteProperty(key+'|name');
    for(let index=0;index<Number(saved[key+'|count']||0);index++)store.deleteProperty(key+'|'+index);
    store.deleteProperty(key+'|count');
    store.deleteProperty(key);
    return true;
  }finally{lock.releaseLock();}
}

function readScheduleDraft_(saved, key) {
  const revision = saved[key] || '';
  if (!revision) return {revision,setup:saved['SCHEDULE-section-setup']?
    JSON.parse(saved['SCHEDULE-section-setup']):defaultScheduleSetup_(),entries:[]};
  const count = Number(saved[key+'|count']);
  const chunks = Array.from({length:count}, (_,i) => saved[key+'|'+i]);
  const incomplete = !count || chunks.some(chunk=>typeof chunk!=='string');
  if(incomplete&&saved[key+'|archive']){
    const archive=JSON.parse(DriveApp.getFileById(saved[key+'|archive']).getBlob().getDataAsString());
    if(archive[key]?.[key]!==revision||!archive[key]?.[key+'|count'])
      throw new Error('The saved timetable archive could not be verified.');
    return readScheduleDraft_(archive[key],key);
  }
  if (incomplete) {
    throw new Error('The saved timetable draft is incomplete. Ask the portal administrator to check it.');
  }
  const stored = chunks.join('');
  const raw = stored.startsWith('gzip:') ?
    Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(stored.slice(5)),'application/gzip')).getDataAsString('UTF-8') :
    stored;
  const draft=JSON.parse(raw);
  for(const entry of draft.entries)entry.teachers=entry.teachers.map(iqraDisplayName_);
  return {...draft,revision};
}

function saveTimetableSectionSetup(setup,revision){
  requireSchoolPlannerEditor_();
  const next=normalizeScheduleDraft_({setup,entries:[]}).setup;
  // Leader assignments belong to the selected semester, and are resolved when rules run.
  delete next.contactLeaders;
  const key='SCHEDULE-section-setup', lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try{
    const store=PropertiesService.getScriptProperties();
    if((store.getProperty(key+'-revision')||'')!==revision)
      throw new Error('The section setup changed elsewhere. Reopen the timetable before updating it.');
    const version=Utilities.getUuid();
    const json=JSON.stringify(next);
    if(Utilities.newBlob(json).getBytes().length>8500)throw new Error('The section setup is too large. Save these rules on an individual draft.');
    store.setProperties({[key]:json,[key+'-revision']:version});
    return {revision:version,setup:next};
  }finally{lock.releaseLock();}
}

function getBreakDutyTimetable(year) {
  allocationYear_(year);
  const state=schoolYearState_(year,PropertiesService.getScriptProperties().getProperties());
  const names=new Map([...state.teachers||[],...state.deletedTeachers||[]].map(person=>[person.id,person.name]));
  const terms=state.structure.terms.filter(term=>!term.archived);
  const slots=Object.fromEntries(terms.map(({id:term})=>{
    const duty=state.semesters?.[term]?.find(section=>section.id===BREAK_DUTY_ID);
    return [term,(duty?.groups||[]).map(group=>{
      const located=new Set(group.locations.map(location=>location.teacher).filter(Boolean));
      return {name:group.name,locations:group.locations.map(location=>({
        name:location.name,setting:location.setting||'',teacher:names.get(location.teacher)||location.teacher
      })),withoutLocation:group.assigned.filter(id=>!located.has(id)).map(id=>names.get(id)||id)};
    })];
  }));
  return {terms,slots};
}

function resourceStaffPreferences_(saved,year){
  const prefix='RESOURCE-staff|'+year+'|';
  return Object.fromEntries(Object.entries(saved).filter(([key])=>key.startsWith(prefix))
    .map(([key,value])=>[key.slice(prefix.length),JSON.parse(value)]));
}

const HR_EMERGENCY_COVER_ROLE='HR Emergency Cover';

function hrEmergencyCoverProfiles_(saved=PropertiesService.getScriptProperties().getProperties()) {
  return Object.entries(saved).filter(([key])=>key.startsWith('RESOURCE-hr|'))
    .map(([,value])=>JSON.parse(value)).sort((a,b)=>a.name.localeCompare(b.name));
}

function saveHrEmergencyCoverProfile(input) {
  const {store,admin}=reviewWorkflowAccess_();
  if(!admin)throw new Error('Only administrators can edit HR Emergency Cover profiles.');
  const id=String(input.id||('manual:hr:'+Utilities.getUuid())), name=String(input.name||'').trim();
  const availability=input.availability;
  if(!/^manual:hr:[a-f0-9-]{36}$/i.test(id)||!/^[\p{L}][\p{L}\p{M} .’'\-]{0,79}$/u.test(name)||
    !Array.isArray(availability)||availability.length!==5||availability.some((periods,day)=>
      !Array.isArray(periods)||periods.some(period=>!Number.isInteger(period)||period<1||period>(day===4?6:8))))
    throw new Error('Enter a name and choose valid available periods.');
  return withCoverLock_(()=>{
    const key='RESOURCE-hr|'+id, old=JSON.parse(store.getProperty(key)||'null');
    if((input.revision||'')!==(old?.revision||'')||input.id&&!old)throw new Error('This profile changed. Reopen it and try again.');
    if(hrEmergencyCoverProfiles_(store.getProperties()).some(person=>person.id!==id&&person.name.toLowerCase()===name.toLowerCase()))
      throw new Error('An HR Emergency Cover profile already uses this name.');
    const record={id,name,role:HR_EMERGENCY_COVER_ROLE,availability:availability.map(day=>[...new Set(day)].sort((a,b)=>a-b)),
      revision:Utilities.getUuid()};
    store.setProperty(key,JSON.stringify(record));
    return record;
  });
}

function recordedStaffFields_(person){
  return person?.confirmed||['grades','subjects','level'].filter(field=>person&&Object.prototype.hasOwnProperty.call(person,field));
}

function getSchedulingResources(year){
  year=year===CONTINGENCY_PLAN?year:Number(year);
  allocationYear_(year);
  const saved=PropertiesService.getScriptProperties().getProperties();
  const state=schoolYearState_(year,saved), records=resourceStaffPreferences_(saved,year);
  const {admin,config}=reviewWorkflowAccess_();
  const adminProfiles=new Set([config.principal||'tim.maxwell@bayanschool.edu.bh',...(config.admins||[])]
    .map(account=>config.portalProfiles?.[account]).filter(Boolean));
  const subjects=PUBLISHED_TIMETABLE[1].filter(name=>isResourceTeachingSubject_(name));
  const leaders=new Set(Object.values(state.semesters||{}).flatMap(sections=>sections.filter(section=>section.id==='Subject Leader')
    .flatMap(section=>section.groups.flatMap(group=>group.assigned))));
  const roster=(state.teachers||[]).filter(person=>!person.deleted).map(person=>({
    ...(records[person.id]||{}),id:person.id,name:person.name,role:'Teacher',placeholder:/^New \d+$/i.test(person.name),
    label:adminProfiles.has(person.id)?'Admin':leaders.has(person.id)?'Subject Leader':'Teacher',
    confirmed:recordedStaffFields_(records[person.id])
  }));
  roster.push(...Object.values(records).filter(person=>person.role==='Other staff')
    .map(person=>({...person,...(adminProfiles.has(person.id)?{label:'Admin'}:{}),confirmed:recordedStaffFields_(person)})));
  roster.push(...hrEmergencyCoverProfiles_(saved));
  return {staff:roster.sort((a,b)=>a.name.localeCompare(b.name)),subjects,canEditHr:admin};
}

function isResourceTeachingSubject_(name){
  return !['Life Skills','RAIL','Arabic Reading Challenge','Common Planning Time','Data Analysis - Admin',
    'Math Coordinator','Student Activity/Program Coordinator','Subject Leader'].includes(name);
}

function saveSchedulingStaff(year,input){
  requireSchoolPlannerEditor_();
  year=year===CONTINGENCY_PLAN?year:Number(year);
  allocationYear_(year);
  const lock=LockService.getScriptLock();lock.waitLock(10000);
  try{
    const properties=PropertiesService.getScriptProperties(), saved=properties.getProperties();
    const id=String(input.id||('resource:'+Utilities.getUuid()));
    const key='RESOURCE-staff|'+year+'|'+id, old=saved[key]?JSON.parse(saved[key]):null;
    const teacher=(schoolYearState_(year,saved).teachers||[]).find(person=>person.id===id&&!person.deleted);
    if(!teacher&&(!/^resource:[a-f0-9-]{36}$/i.test(id)||input.id&&old?.role!=='Other staff'))
      throw new Error('This staff record is no longer available.');
    if((input.revision||'')!==(old?.revision||''))throw new Error('This record changed. Refresh Resources before saving again.');
    const fields=['grades','subjects','level'], quick=input.quickField||'';
    if(quick&&(!input.id||!fields.includes(quick)))throw new Error('Choose an editable preference.');
    const supplied=input.confirmed??fields;
    if(!Array.isArray(supplied)||supplied.some(field=>!fields.includes(field)))throw new Error('Check the preference fields.');
    const confirmed=quick?[...new Set([...recordedStaffFields_(old).filter(field=>field!==quick),
      ...supplied.filter(field=>field===quick)])]:[...new Set(supplied)];
    const name=teacher?.name||String((quick?old?.name:input.name)||'').trim().slice(0,90);
    const job=teacher?'':String((quick?old?.job:input.job)||'').trim().slice(0,90);
    const value=field=>quick&&quick!==field?old?.[field]:input[field];
    const grades=[...new Set((Array.isArray(value('grades'))?value('grades'):[]).map(Number))];
    const subjects=[...new Set(Array.isArray(value('subjects'))?value('subjects'):[])];
    const level=String(value('level')||'');
    if(!name||!teacher&&!job||grades.some(grade=>![6,7,8].includes(grade))||
      subjects.some(subject=>!PUBLISHED_TIMETABLE[1].includes(subject)||!isResourceTeachingSubject_(subject))||
      !['','Essential','Enriched','Either'].includes(level))throw new Error('Enter a name and role, and choose valid preferences.');
    const record={id,name,job,role:teacher?'Teacher':'Other staff',grades,subjects,level,confirmed,revision:Utilities.getUuid()};
    properties.setProperty(key,JSON.stringify(record));
    return record;
  }finally{lock.releaseLock();}
}

function timetableMathsLinkReference_(draft) {
  const times=new Map();
  for(const entry of draft.entries){
    if(entry.day==null||!/^Maths (Essential|Enriched)$/i.test(entry.title))continue;
    const day=draft.setup.days.find(item=>item.weekday===entry.day);
    if(!day)continue;
    const span=scheduleSpan_(schedulePeriods_(draft.setup,day),entry.start,entry.length,true);
    for(const group of entry.groups){
      const key=entry.title+'|'+group;
      if(!times.has(key))times.set(key,new Set());
      for(const period of span||[])times.get(key).add(entry.day+'|'+period.id);
    }
  }
  return [...times].map(([key,slots])=>[...key.split('|'),[...slots].sort()]);
}

function getScheduleDraft(year, term, id='') {
  const saved = PropertiesService.getScriptProperties().getProperties();
  const structure=schoolStructure_(year,saved);
  if(!id&&!schoolTermIds_(structure).includes(term))term=schoolTermIds_(structure)[0];
  const key = scheduleVariantKey_(year,term,id);
  if(id&&!saved[key+'|name'])throw new Error('This draft was deleted. Choose another timetable.');
  const state = schoolYearState_(year,saved);
  const preferences=resourceStaffPreferences_(saved,year);
  const teachers = [...(state.teachers || []), ...(state.deletedTeachers || [])].map(person=>({
    ...person,preference:preferences[person.id]||null
  }));
  const scenario=roomPlanYear_(year);
  const {rooms,assignments}=roomRegistry_(saved,year);
  const roomDefaultsFile=saved['SCHEDULE-classes-room-defaults|'+year];
  const roomDefaults=roomDefaultsFile?
    JSON.parse(DriveApp.getFileById(roomDefaultsFile).getBlob().getDataAsString())[term]||{}:{};
  const enrolment=Object.fromEntries(studentPlanningData_(year,saved,state).grades.map(g=>[g.grade,g.sections]));
  const subjects = (state.semesters?.[term] || []).flatMap(section => {
    const groups = effectiveGroups_(state,section,term).filter(group => group.grade).map(group => {
      const lane = {'Drama':'A','Music':'B','Maths Enriched':'A','Maths Essential':'B'}[section.id];
      const label = 'Grade '+group.grade+' '+coverGradeGroup_(section.id,group)+
        (lane&&!group.subjectGroup&&!group.members?lane:'');
      const groupKey = [term,section.id,group.grade,group.name].join('|');
      const room=assignments[scenario][groupKey]??'';
      const calculated=allocationGroupEnrollment_(section.id,group,enrolment);
      const override=roomYearSetting_(saved,'size|'+scenario+'|'+groupKey);
      const defaults=roomDefaults[section.id+'|'+label];
      const teachersKey=group.assigned.map(id=>teachers.find(person=>person.id===id)?.name)
        .filter(Boolean).map(scheduleTeacherKey_).sort();
      const pattern=defaults&&defaults.base===room&&defaults.rooms.length===group.periods&&
        JSON.stringify(defaults.teacher)===JSON.stringify(teachersKey)?defaults.rooms:null;
      const planningSize=defaults?.seats!=null?{count:defaults.seats,source:'confirmed group planning size'}:null;
      const savedSize=override&&(!planningSize||override.source!=='estimate')?override:planningSize;
      const {seats,source}=allocationGroupSize_(group,calculated,savedSize);
      return {grade:group.grade,label,assigned:group.assigned,room:pattern?.[0]||room,roomPattern:pattern,periods:group.periods,seats,sizeSource:source,
        combined:Boolean(group.members?.length)};
    });
    return groups.length ? [{id:section.id,label:section.label,groups,teachers:section.teachers}] : [];
  });
  const draft = readScheduleDraft_(saved,key);
  let mathsReference=draft;
  if(id)try{mathsReference=readScheduleDraft_(saved,scheduleVariantKey_(year,term,''));}
  catch(error){if(!/saved timetable (?:draft is incomplete|archive could not be verified)/.test(error.message))throw error;}
  const names = new Map();
  for (const {name} of teachers) for (const alias of scheduleTeacherAliases_(name)) {
    if (!names.has(alias)) names.set(alias,new Set());
    names.get(alias).add(name);
  }
  const resolve = name => {
    const matches = names.get(scheduleTeacherKey_(name));
    return matches?.size === 1 ? [...matches][0] : name;
  };
  const breakDuties = (state.semesters?.[term]?.find(section=>section.id===BREAK_DUTY_ID)?.groups || [])
    .filter(group=>group.assigned.length).map(group=>({
      day:Math.floor((group.row-1)/2),number:(group.row-1)%2+1,assigned:group.assigned,locations:group.locations
    }));
  const leaders=(state.semesters?.[term]||[]).filter(section=>section.id==='Subject Leader')
    .flatMap(section=>section.groups.flatMap(group=>group.assigned));
  const responsibilities=(state.semesters?.[term]||[]).filter(section=>section.id!==BREAK_DUTY_ID)
    .flatMap(section=>section.groups.filter(group=>!group.grade&&group.workingAllocation)
      .map(group=>workingScheduleTitle_(section,group)));
  const hardPolicy=timetableHardPolicy_(saved,year,term);
  return {...draft,structure,term,yearLimits:JSON.parse(saved['SCHEDULE-year-limits|'+year]||'null'),
    hardBuildRules:hardPolicy?{
      lifeDay:hardPolicy.lifeDay,lifeSlot:hardPolicy.lifeSlot,coreSubjects:hardPolicy.coreSubjects,bells:hardPolicy.bells,
      mathsSubjects:hardPolicy.mathsSubjects,afterMathsSlots:hardPolicy.afterMathsSlots,mathsLatestPeriod:hardPolicy.mathsLatestPeriod
    }:null,
    draftId:id,draftName:saved[key+'|name']||'',drafts:scheduleVariants_(saved,year,term),
    sectionSetup:saved['SCHEDULE-section-setup']?{
      revision:saved['SCHEDULE-section-setup-revision']||'',setup:JSON.parse(saved['SCHEDULE-section-setup'])
    }:null,
    entries:draft.entries.map(entry=>({...entry,teachers:entry.teachers.map(resolve)})),
    catalog:{teachers,subjects,rooms,breakDuties,leaders,responsibilities:[...new Set(responsibilities)],
      mathsLinkReference:timetableMathsLinkReference_(mathsReference)}};
}

function getScheduleAnalysis(term) {
  const saved=PropertiesService.getScriptProperties().getProperties();
  const [names, subjects, timetable]=PUBLISHED_TIMETABLE;
  if (!/^S[1-9]\d?$/.test(term)) throw new Error('Choose a semester.');
  const registry = roomRegistry_(saved);
  const rooms = new Map(registry.rooms.map(room=>[room.id,room]));
  const currentRooms = registry.assignments.current;
  const publishedGroups = new Map(roomPlanGroups_('current',term,saved,true).map(group=>[group.id,group]));
  const baseline=(timetable[term]||[]).filter(([grade])=>grade>0).map(([grade,group,course,teacher,periods])=>{
    const subject=subjects[course],key=[term,subject,grade,group].join('|');
    const half=subject==='PE'||(subject==='Visual Art'&&grade>6);
    const rotation=subject==='Drama'||subject==='Music';
    const stream=subject==='Maths Essential'||subject==='Maths Enriched';
    const section=rotation?group.slice(1):half?group.slice(0,-1):group;
    const room=rooms.get(currentRooms[key]);
    const seats=publishedGroups.get(key);
    return {title:subject,subject,grade,group,cohort:stream?'':'Grade '+grade+' '+section,
      lane:half?subject:rotation?'Music/Drama':'',teacher:iqraDisplayName_(names[teacher]),periods,slots:PUBLISHED_GROUP_SLOTS[key]||[],
      room:room?.name||'',roomId:room?.id||'',capacity:room?.practical??room?.capacity??null,
      seatEstimate:seats?.seats??null,estimated:seats?.seatSource==='estimate',
      requiresDouble:grade>6&&rotation};
  });
  const drafts=timetableAnalysisYears_(saved).flatMap(year=>{
    if(!schoolTermIds_(schoolStructure_(year,saved)).includes(term))return [];
    const scenario=year===2026?'current':year===2027?'all':String(year);
    const label=year+'–'+String(year+1).slice(-2);
    const targets = roomPlanGroups_(scenario,term,saved);
    const main={id:'',name:label+' timetable'};
    const variants=scheduleVariants_(saved,year,term);
    if(year<=2027||saved[scheduleDraftKey_(year,term)])variants.unshift(main);
    return variants.map(({id,name})=>{
      const draft=readScheduleDraft_(saved,scheduleVariantKey_(year,term,id));
      return {label:id?label+' · '+name:name,year,draftId:id,scenario,...draft,targets,
        wholeClassRotation:analysisWholeClassRotation_(saved,year,term,id,name,draft),
        roomEvents:roomDraft_(scenario,term,saved,targets,registry.assignments,draft).events};
    });
  });
  const availableTerms=[...new Map(schoolYearChoices_(saved).flatMap(year=>schoolStructure_(year,saved).terms
    .filter(item=>!item.archived).map(item=>[item.id,item]))).values()];
  return JSON.stringify({baseline,drafts,availableTerms,setup:defaultScheduleSetup_(),rooms:registry.rooms,
    inputs:roomAnalysisInputs_(saved),term});
}

function analysisWholeClassRotation_(saved,year,term,id,name,draft){
  const titles=['Social Studies English','Design/Digital Technology'];
  const whole=plan=>plan.entries.filter(row=>row.type==='class'&&
    titles.includes(row.title)&&row.groups.length===1&&/^Grade [0-9]+ [0-9]+$/.test(row.groups[0]));
  const first=whole(draft);
  const locked=draft.setup.straightSwapMode==='locked'||first.length&&first.every(row=>row.locked);
  if(!first.length||!locked)return [];
  const terms=schoolTermIds_(schoolStructure_(year,saved));
  const other=terms.length===2&&terms.find(candidate=>candidate!==term);
  const peer=other&&id?scheduleVariants_(saved,year,other).find(item=>item.name===name):null;
  let second=[];
  if(other&&(!id||peer)){
    const peerKey=scheduleVariantKey_(year,other,peer?.id||'');
    try{second=whole(readScheduleDraft_(saved,peerKey));}
    catch(error){
      if(!/saved timetable draft is incomplete|timetable archive could not be verified|archived timetable revision could not be verified/.test(error.message))throw error;
    }
  }
  const index=rows=>{
    const map=new Map();
    for(const row of rows){
      const group=row.groups[0], values=map.get(group)||[];
      values.push(row);map.set(group,values);
    }
    return map;
  };
  const here=index(first),there=index(second);
  const placements=(rows,swap)=>rows.filter(row=>row.day!=null&&row.start).map(row=>
    JSON.stringify([swap?titles[1-titles.indexOf(row.title)]:row.title,row.day,row.start,row.length])).sort();
  return [...new Set([...here.keys(),...there.keys()])].sort().map(group=>{
    const before=here.get(group)||[],after=there.get(group)||[];
    const slots=placements(before,true),mates=placements(after,false);
    const pass=!second.length?null:before.length===after.length&&slots.length===before.length&&
      mates.length===after.length&&JSON.stringify(slots)===JSON.stringify(mates);
    return {group,pass,detail:pass===null?'The matching semester has no readable saved rotation to compare.':
      pass?slots.length+' same-time blocks. The whole class changes subject.':
        'The opposite subject is missing, unplaced or at a different time in the matching semester.'};
  });
}

function scheduleClock_(value) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error('Enter a valid start and end time.');
  const [hours,minutes] = value.split(':').map(Number);
  return hours*60+minutes;
}

function scheduleDayBlocks_(setup, day) {
  const template = day.mode === 'custom' ? day.blocks : setup.blocks;
  const cutoff = day.mode === 'short' ? template.findIndex(block => block.id===day.cutoff&&block.type==='period') : -1;
  if (day.mode==='short' && cutoff<0) throw new Error('Choose a final period for '+SCHEDULE_DAYS[day.weekday]+'.');
  const blocks = cutoff<0 ? template : template.slice(0,cutoff+1);
  let clock = scheduleClock_(day.mode === 'custom' ? day.start : setup.start);
  return blocks.map(block => {
    const start = clock;
    clock += block.minutes;
    return {...block,start,end:clock};
  });
}

function schedulePeriods_(setup, day) {
  let run = 0;
  return scheduleDayBlocks_(setup,day).flatMap(block => {
    if (block.type==='break') run++;
    return block.type==='period'?[{...block,run}]:[];
  });
}

function scheduleSpan_(periods, start, length, acrossBreak=false) {
  const index = periods.findIndex(block=>block.id===start);
  if (index<0) return [];
  const span = periods.slice(index,index+length);
  return span.length===length && (acrossBreak||span.every(block=>block.run===span[0].run)) ? span : [];
}

const TIMETABLE_RULE_KINDS_=['slot','avoid-slot','before-break','through-after-break','after-break','avoid-final',
  'straddle-break','room','daily-teaching','daily-contact','consecutive-contact','daily-subject','spread','late-balance','pattern',
  'early-day','midday','late-day','weekly-final-core','weekly-contact','daily-work','weekly-work'];

function timetableContactEligible_(title){
  return !/^(?:break (?:monitor )?dut|end of day|pick.?up|common planning(?: time)?$|department meeting$)/i.test(title);
}

const TIMETABLE_STAGE_KINDS_=['locked','doubles','linked','commitments','singles','all'];

function timetableBuildStages_(raw){
  if(!Array.isArray(raw)||raw.length>30)throw new Error('Use at most 30 build stages.');
  const ids=new Set();
  return raw.map(item=>{
    const stage={id:String(item.id||''),kind:String(item.kind||''),name:String(item.name||'').trim().slice(0,70),
      subject:String(item.subject||'').trim().slice(0,100),grade:String(item.grade||'')};
    if(!/^[\w-]{1,80}$/.test(stage.id)||ids.has(stage.id)||!stage.name||
      !TIMETABLE_STAGE_KINDS_.includes(stage.kind)||stage.grade&&!/^\d{1,2}$/.test(stage.grade))
      throw new Error('Each build stage needs a unique ID, a name and a valid lesson type.');
    ids.add(stage.id);
    return stage;
  });
}

function timetableStageAccepts_(stage,entry,rules){
  if(!stage)return true;
  const {kind,subject,grade}=typeof stage==='string'?{kind:stage}:stage;
  if(subject&&entry.title!==subject||grade&&!entry.groups.some(group=>group.startsWith('Grade '+grade+' ')))return false;
  return kind==='all'||kind==='doubles'&&entry.type==='class'&&entry.length>1||
    kind==='singles'&&entry.type==='class'&&entry.length===1&&!entry.linkId||
    kind==='linked'&&Boolean(entry.linkId)||kind==='commitments'&&entry.type!=='class'||
    kind==='locked'&&rules.some(rule=>rule.mode==='locked'&&rule.kind==='slot');
}

function timetableResponsibilityKey_(title){
  return String(title).trim().replace(/\s+/g,' ').toLowerCase();
}

function timetableWork_(setup,entry){
  return entry.type==='class'||!(setup.excludedResponsibilities||[]).some(title=>
    timetableResponsibilityKey_(title)===timetableResponsibilityKey_(entry.title));
}

function timetableContact_(setup,entry){
  if(!timetableWork_(setup,entry))return false;
  if(/^subject leader(?:\s*·|$)/i.test(entry.title)&&entry.type!=='class')return setup.subjectLeaderContact!==false;
  return entry.type==='class'||(timetableContactEligible_(entry.title)&&
    (setup.contactResponsibilities||[]).some(title=>[entry.title,entry.title.split(' · ')[0]].some(label=>timetableResponsibilityKey_(title)===timetableResponsibilityKey_(label))));
}

function timetableCore_(title,subjects){
  return Array.isArray(subjects)?subjects.some(subject=>subject.toLowerCase()===title.toLowerCase()):
    /^(English|Arabic|Maths(?: Essential| Enriched)?|Science)$/i.test(title);
}

function normalizeTimetableRules_(raw, setup){
  if(raw==null)return [];
  if(!Array.isArray(raw)||raw.length>150)throw new Error('Use at most 150 timetable rules.');
  const slotKinds=['slot','avoid-slot'];
  return raw.map(input=>{
    const {mode,kind}=input;
    const text=value=>String(value??'').trim().slice(0,100);
    const day=input.day==null||input.day===''?null:Number(input.day);
    const rule={mode,kind,subject:text(input.subject),grade:text(input.grade),teacher:text(input.teacher),
      role:['teacher','leader'].includes(input.role)?input.role:'',
      group:text(input.group),room:text(input.room),day,slot:text(input.slot),
      amount:kind==='straddle-break'&&(input.amount===0||input.amount==='0')?0:Number(input.amount||1),
      weight:Number(input.weight||1),doubles:Number(input.doubles||0),
      singles:Number(input.singles||0),across:input.across===true,regularOnly:input.regularOnly===true,
      ...(kind==='weekly-final-core'&&setup.coreSubjects?{coreSubjects:setup.coreSubjects}:{})};
    if(!['locked','required','preferred','flexible'].includes(mode)||!TIMETABLE_RULE_KINDS_.includes(kind)||
      !Number.isInteger(rule.amount)||rule.amount<(rule.kind==='straddle-break'?0:1)||rule.amount>60||
      !Number.isInteger(rule.weight)||rule.weight<1||rule.weight>100||
      [rule.singles,rule.doubles].some(n=>!Number.isInteger(n)||n<0||n>38))
      throw new Error('Check the strength, periods and weight on each timetable rule.');
    if(mode==='flexible')return rule;
    if(day!==null&&!setup.days.some(item=>item.weekday===day))throw new Error('A timetable rule refers to a day outside the school week.');
    if(slotKinds.includes(kind)&&(!rule.slot||!setup.days.some(item=>(day===null||day===item.weekday)&&
      schedulePeriods_(setup,item).some(slot=>slot.id===rule.slot))))throw new Error('Choose a teaching period for the fixed or blocked time.');
    if(mode==='locked'&&kind==='slot'&&(day===null||!rule.subject&&!rule.teacher&&!rule.group))
      throw new Error('A locked time needs a day and a subject, group or teacher.');
    if(kind==='room'&&!rule.room)throw new Error('Choose a room for the room rule.');
    if(kind==='pattern'&&(!rule.subject||!rule.doubles&&!rule.singles))throw new Error('A lesson pattern needs a subject and at least one single or double.');
    return rule;
  });
}

function timetableRuleMatches_(rule,entry){
  if(rule.mode==='flexible')return false;
  if(rule.kind==='weekly-final-core'&&!timetableCore_(entry.title,rule.coreSubjects))return false;
  if(['daily-subject','spread','late-balance','pattern'].includes(rule.kind)&&entry.type!=='class')return false;
  const same=(a,b)=>a.toLowerCase()===b.toLowerCase();
  return (!rule.subject||same(rule.subject,entry.title))&&
    (!rule.teacher||entry.teachers.some(name=>scheduleTeacherKey_(name)===scheduleTeacherKey_(rule.teacher)))&&
    (!rule.grade||entry.groups.some(group=>group.startsWith('Grade '+rule.grade+' ')))&&
    (!rule.group||entry.groups.some(group=>same(group,rule.group)));
}

function timetableRuleLabel_(rule){
  return [rule.subject,rule.group||rule.grade&&'Grade '+rule.grade,rule.teacher,
    rule.kind.replaceAll('-',' ')].filter(Boolean).join(' · ');
}

function timetableAllowsBreak_(rules,entry){
  return entry.length===2&&rules.some(rule=>timetableRuleMatches_(rule,entry)&&
    (rule.kind==='pattern'&&rule.across||rule.kind==='straddle-break'));
}

function timetableRuleCost_(rule,entry,day,slots,span,placed,setup={}){
  const index=slots.indexOf(span[0]), end=index+span.length;
  const correctDay=rule.day===null||day===rule.day;
  const breakIndex=slots.findIndex(slot=>slot.run>=rule.amount);
  const onDay=placed.get(day)||[];
  switch(rule.kind){
    case 'slot': return Number(!correctDay||span[0].id!==rule.slot);
    case 'avoid-slot': return Number(correctDay&&span.some(slot=>slot.id===rule.slot));
    case 'before-break': return breakIndex<0?0:Math.max(0,end-Math.max(index,breakIndex));
    case 'through-after-break': return breakIndex<0?0:Math.max(0,end-Math.max(index,breakIndex+1));
    case 'after-break': return breakIndex<0?1:Math.max(0,Math.min(end,breakIndex)-index);
    case 'avoid-final': return Number(end===slots.length);
    case 'early-day':
    case 'midday':
    case 'late-day': {
      const wanted={'early-day':0,midday:1,'late-day':2}[rule.kind];
      return span.filter(slot=>slot.run!==wanted).length;
    }
    case 'weekly-final-core': {
      const excluded=weekday=>rule.regularOnly&&setup.days?.find(item=>item.weekday===weekday)?.mode==='short';
      if(end!==slots.length||excluded(day))return 0;
      const count=[...placed].reduce((sum,[weekday,items])=>sum+(excluded(weekday)?0:
        items.filter(item=>item.final&&item.entry.type==='class'&&timetableCore_(item.entry.title,rule.coreSubjects)).length),0);
      return Math.max(0,count+1-rule.amount);
    }
    case 'late-balance': {
      if(breakIndex<0||end<=breakIndex)return 0;
      const groups=new Set(entry.groups);
      const earlier=[...placed.values()].flat().filter(item=>item.entry.type==='class'&&
        (!rule.subject||item.entry.title===rule.subject)&&item.entry.groups.some(group=>groups.has(group)));
      return earlier.reduce((sum,item)=>sum+item.span.filter(slot=>slot.run>=rule.amount).length,0)*(end-Math.max(index,breakIndex));
    }
    case 'straddle-break': return span.length!==2?0:Number(rule.amount===0?
      span[0].run===span[1].run:span[0].run!==rule.amount-1||span[1].run!==rule.amount);
    case 'room': return Number(entry.roomId!==rule.room);
    case 'daily-teaching':
    case 'daily-contact':
    case 'weekly-contact':
    case 'daily-work':
    case 'weekly-work':
    case 'consecutive-contact': {
      if(!correctDay)return 0;
      const counts=item=>rule.kind==='daily-teaching'?item.type==='class':
        rule.kind.endsWith('-work')?timetableWork_(setup,item):timetableContact_(setup,item);
      if(!counts(entry))return 0;
      const roster=setup.contactLeaders||[];
      const candidates=rule.kind.startsWith('weekly-')?[...placed.values()].flat():onDay;
      return Math.max(0,...entry.teachers.filter(name=>{
        const key=scheduleTeacherKey_(name), leader=roster.includes(key);
        return (!rule.teacher||key===scheduleTeacherKey_(rule.teacher))&&
          (!rule.role||(rule.role==='leader')===leader);
      }).map(name=>{
        const teacher=scheduleTeacherKey_(name);
        const teaching=candidates.filter(item=>counts(item.entry)&&item.entry.teachers.some(person=>scheduleTeacherKey_(person)===teacher));
        if(rule.kind!=='consecutive-contact')return teaching.reduce((sum,item)=>sum+item.span.length,span.length)-rule.amount;
        const occupied=new Set([...span,...teaching.flatMap(item=>item.span)].map(slot=>slot.id));
        let run=0, max=0;
        for(const [i,slot] of slots.entries()){
          if(i&&slot.run!==slots[i-1].run)run=0;
          run=occupied.has(slot.id)?run+1:0;
          max=Math.max(max,run);
        }
        return max-rule.amount;
      }));
    }
    case 'daily-subject':
    case 'spread': {
      if(!correctDay)return 0;
      const count=onDay.filter(item=>item.entry.type==='class'&&item.entry.title===entry.title&&
        item.entry.groups.some(group=>entry.groups.includes(group))).reduce((sum,item)=>sum+item.span.length,0);
      return rule.kind==='spread'?count:Math.max(0,count+span.length-rule.amount);
    }
    default: return 0;
  }
}

function scheduleResources_(entry) {
  const groups=(entry.linkId&&entry.cohortGroups?.length?entry.cohortGroups:entry.groups).flatMap(name=>{
    const label=name.trim().toLowerCase().replace(/\s+/g,' ');
    if(entry.linkId){
      const members=label.match(/^(grade \d+) (\d+[ab]?(?:\s*\+\s*\d+[ab]?)*)$/);
      if(members)return members[2].split(/\s*\+\s*/).flatMap(section=>{
        const half=section.match(/[ab]$/)?.[0];
        const base='group:'+members[1]+' '+section.replace(/[ab]$/,'');
        return half?[base+half]:[base+'a',base+'b'];
      });
    }
    if(entry.title.toLowerCase()==='maths enriched')return ['enriched:'+label.replace(/a$/,'')];
    const homeroom=label.match(/^(grade \d+ \d+)([ab])?$/);
    return homeroom&&!homeroom[2]?['group:'+label+'a','group:'+label+'b']:['group:'+label];
  });
  return [...new Set([...entry.teachers.map(name=>'teacher:'+scheduleTeacherKey_(name)),...groups])];
}

function scheduleTeacherKey_(name) {
  return String(iqraDisplayName_(name)).replace(/^Bilal, Somaira \(Iqra\)$/,'Bilal, Somaira')
    .split(',').reverse().join(' ').trim().toLowerCase().replace(/\s+/g,' ');
}

function scheduleTeacherAliases_(name) {
  const [surname,given] = String(name).split(',').map(part=>part.trim());
  return new Set([scheduleTeacherKey_(name),...(given?
    [scheduleTeacherKey_(given.split(/\s+/)[0]+' '+surname)]:[])]);
}

function scheduleRoomConflict_(entry, other) {
  if (!entry.roomId || entry.roomId !== other.roomId) return false;
  if(entry.linkId&&entry.linkId===other.linkId&&(entry.splitRoomRequired||other.splitRoomRequired))return true;
  if(entry.roomId==='gym-published')return false;
  const splitPE = item => item.title.toLowerCase() === 'pe' && item.groups.length === 1
    ? item.groups[0].match(/^(Grade [678] \d+)[AB]$/i)?.[1].toLowerCase() : null;
  return !(splitPE(entry) && splitPE(entry) === splitPE(other));
}

function scheduleRoomBookings_(bookings,entry,day,span){
  if(!entry.roomId)return [];
  const clashes=[];
  for(const block of span){
    const key=JSON.stringify([day,block.id,entry.roomId]);
    const prior=bookings.get(key)||[];
    for(const other of prior)if(scheduleRoomConflict_(entry,other))clashes.push({other,block});
    prior.push(entry);
    bookings.set(key,prior);
  }
  return clashes;
}

function timetablePlacementIssues_(draft){
  const issues=new Map(), occupied=new Set(), rooms=new Map();
  const days=new Map(draft.setup.days.map(day=>[day.weekday,schedulePeriods_(draft.setup,day)]));
  for(const row of draft.entries){
    if(row.day==null)continue;
    const span=scheduleSpan_(days.get(row.day)||[],row.start,row.length,timetableAllowsBreak_(draft.setup.rules||[],row));
    if(!span.length){issues.set(row.id,row.title+' does not fit the school day.');continue;}
    for(const key of scheduleBusyKeys_(row,row.day,span)){
      if(occupied.has(key))issues.set(key,'Teacher or class clash in '+row.title+' on '+SCHEDULE_DAYS[row.day]+'.');
      occupied.add(key);
    }
    for(const {other,block} of scheduleRoomBookings_(rooms,row,row.day,span)){
      issues.set(JSON.stringify([row.day,block.id,row.roomId]),
        'Room clash in '+row.roomId+' on '+SCHEDULE_DAYS[row.day]+' '+block.label+': '+other.title+' and '+row.title+'.');
    }
  }
  return issues;
}

function scheduleBusyKeys_(entry, day, span) {
  const resources = scheduleResources_(entry);
  return span.flatMap(block=>resources.map(resource=>JSON.stringify([day,block.id,resource])));
}

function normalizeScheduleDraft_(draft,allowUnstaffedLifeSkills=false) {
  const checkBlocks = blocks => {
    if (!Array.isArray(blocks) || !blocks.length || blocks.length>60) throw new Error('Add between 1 and 60 bell blocks.');
    const cleaned = blocks.map(block => ({id:String(block.id),type:String(block.type),
      label:String(block.label||'').trim().slice(0,60),minutes:Number(block.minutes)}));
    if (new Set(cleaned.map(block=>block.id)).size!==cleaned.length ||
        !cleaned.some(block=>block.type==='period') || cleaned.some(block=>
          !/^[\w-]{1,80}$/.test(block.id)||!['period','break','transition'].includes(block.type)||
          !block.label||!Number.isInteger(block.minutes)||block.minutes<1||block.minutes>180)) {
      throw new Error('Every bell template needs uniquely identified blocks and at least one teaching period.');
    }
    return cleaned;
  };
  const raw = draft.setup;
  const weekStart = Number(raw.weekStart);
  if (!Number.isInteger(weekStart)||weekStart<0||weekStart>6||!Array.isArray(raw.days)||!raw.days.length||raw.days.length>7) {
    throw new Error('Set the week start and at least one school day.');
  }
  const setup = {weekStart,start:raw.start,end:raw.end,blocks:checkBlocks(raw.blocks),days:raw.days.map(day=>{
    const weekday=Number(day.weekday),mode=String(day.mode);
    if (!Number.isInteger(weekday)||weekday<0||weekday>6||!['regular','short','custom'].includes(mode)) {
      throw new Error('Choose a valid school day and template.');
    }
    if (mode==='regular') return {weekday,mode};
    scheduleClock_(day.end);
    if (mode==='short') return {weekday,mode,cutoff:String(day.cutoff),end:day.end};
    scheduleClock_(day.start);
    return {weekday,mode,start:day.start,end:day.end,blocks:checkBlocks(day.blocks)};
  })};
  scheduleClock_(setup.start);
  scheduleClock_(setup.end);
  if (new Set(setup.days.map(day=>day.weekday)).size!==setup.days.length) throw new Error('Each school day can appear once.');
  const available = new Map();
  for (const day of setup.days) {
    const blocks=scheduleDayBlocks_(setup,day);
    if (blocks[blocks.length-1].end>=1440) throw new Error('The bell schedule runs past midnight.');
    if(blocks.at(-1).end!==scheduleClock_(day.mode==='regular'?setup.end:day.end)){
      throw new Error(SCHEDULE_DAYS[day.weekday]+' finish time must match the last bell.');
    }
    available.set(day.weekday,schedulePeriods_(setup,day));
  }
  if(Array.isArray(raw.coreSubjects))setup.coreSubjects=[...new Set(raw.coreSubjects
    .filter(title=>typeof title==='string'&&title.trim()).map(title=>title.trim().slice(0,100)))].slice(0,150);
  if(raw.rules!=null)setup.rules=normalizeTimetableRules_(raw.rules,setup);
  if(raw.buildStages!=null)setup.buildStages=timetableBuildStages_(raw.buildStages);
  if(raw.reviewTradeoffs===true)setup.reviewTradeoffs=true;
  if(raw.searchDepth==='extended')setup.searchDepth='extended';
  if(typeof raw.subjectLeaderContact==='boolean')setup.subjectLeaderContact=raw.subjectLeaderContact;
  if(typeof raw.mathsCutoffEnabled==='boolean')setup.mathsCutoffEnabled=raw.mathsCutoffEnabled;
  if(['locked','preferred','open'].includes(raw.straightSwapMode))setup.straightSwapMode=raw.straightSwapMode;
  if(Array.isArray(raw.excludedResponsibilities))setup.excludedResponsibilities=[...new Set(raw.excludedResponsibilities
    .map(title=>String(title).trim().replace(/\s+/g,' ').slice(0,100)).filter(Boolean))].slice(0,100);
  if(Array.isArray(raw.contactResponsibilities))setup.contactResponsibilities=[...new Set(raw.contactResponsibilities
    .filter(title=>typeof title==='string'&&title.trim()).map(title=>title.trim().slice(0,100)))].slice(0,150);
  if(Array.isArray(raw.additionalResponsibilities))setup.additionalResponsibilities=[...new Set(raw.additionalResponsibilities
    .filter(title=>typeof title==='string'&&title.trim()).map(title=>title.trim().replace(/\s+/g,' ').slice(0,100)))].slice(0,150);
  if(Array.isArray(raw.contactLeaders))setup.contactLeaders=[...new Set(raw.contactLeaders.filter(name=>typeof name==='string'))].slice(0,150);
  if(Array.isArray(raw.linkFamilies))setup.linkFamilies=[...new Set(raw.linkFamilies.filter(key=>
    ['art','pe','maths','music-drama','tech-social-studies'].includes(key)))];
  if(Array.isArray(raw.subjectLinks)){
    const claimed=new Set();
    setup.subjectLinks=raw.subjectLinks.map(link=>{
      const title=String(link.title||'').trim().slice(0,100);
      if(!title||!Array.isArray(link.members)||link.members.length<2||link.members.length>20)
        throw new Error('Give each subject link a name and choose between 2 and 20 groups.');
      const members=link.members.map(member=>{
        const subject=String(member.subject||'').trim().slice(0,100),group=String(member.group||'').trim().slice(0,90);
        const key=JSON.stringify([subject,group]);
        if(!subject||!group||claimed.has(key))throw new Error('Choose distinct groups for '+title+'. A group can belong to one subject link.');
        claimed.add(key);
        return {subject,group};
      });
      const splitClass=String(link.splitClass||'').trim();
      if(splitClass&&(!/^Grade \d+ \d+$/.test(splitClass)||members.length!==2))
        throw new Error('A class split needs one home class and exactly two teaching groups.');
      return {title,members,...(splitClass?{splitClass}:{})};
    });
  }
  if (!Array.isArray(draft.entries)||draft.entries.length>1000) throw new Error('A draft supports up to 1,000 lesson or meeting blocks.');
  const list = value => [...new Set((Array.isArray(value)?value:[]).map(x=>String(x).trim().slice(0,90)).filter(Boolean))].slice(0,40);
  if(raw.mathsLinks&&typeof raw.mathsLinks==='object'&&!Array.isArray(raw.mathsLinks))
    setup.mathsLinks=Object.fromEntries(Object.entries(raw.mathsLinks).filter(([label])=>/^Grade 8 [\dAB+ ]+$/i.test(label))
      .map(([label,groups])=>[label,list(groups).filter(group=>/^Grade 8 [\dAB+ ]+$/i.test(group))]));
  const entries = draft.entries.map(item=>({
    id:String(item.id),title:String(item.title||'').trim().slice(0,100),type:String(item.type),
    teachers:list(item.teachers),groups:list(item.groups),length:Number(item.length),
    preference:String(item.preference),locked:item.locked===true,
    ...(/^[\w-]{1,80}$/.test(item.linkId||'')?{linkId:item.linkId}:{}),
    ...(item.linkId&&Array.isArray(item.cohortGroups)?
      {cohortGroups:list(item.cohortGroups).filter(group=>/^Grade \d+ \d+[AB]$/i.test(group))}:{}),
    ...(item.linkId&&item.splitRoomRequired===true?{splitRoomRequired:true}:{}),
    day:item.day==null?null:Number(item.day),start:item.start==null?null:String(item.start),
    ...(item.roomId === undefined ? {} : {roomId:String(item.roomId).trim().slice(0,90)}),
    ...(item.issue ? {issue:String(item.issue).slice(0,180)} : {}),
    ...(item.planningSource && ['Common Planning Time','RAIL'].includes(item.planningSource.subject) &&
      Array.isArray(item.planningSource.rows) ? {planningSource:{
        subject:item.planningSource.subject,
        rows:[...new Set(item.planningSource.rows.filter(Number.isInteger))].slice(0,40),
        title:String(item.planningSource.title || '').slice(0,100)
      }} : {})
  }));
  const taken = new Set(), ids = new Set(), roomBookings = new Map(), links=new Map();
  for (const entry of entries) {
    if (!/^[\w-]{1,80}$/.test(entry.id)||ids.has(entry.id)||!entry.title||
        !['class','planning','meeting'].includes(entry.type)||!['any','beginning','middle','end'].includes(entry.preference)||
        !Number.isInteger(entry.length)||entry.length<1||entry.length>10||
        (entry.day===null)!==(entry.start===null)||(entry.locked&&entry.day===null)) throw new Error('Check the lesson or meeting details.');
    ids.add(entry.id);
    if(entry.linkId){
      const slot=JSON.stringify([entry.day,entry.start,entry.length]);
      if(links.has(entry.linkId)&&links.get(entry.linkId)!==slot)throw new Error('Linked lessons need the same start and duration.');
      links.set(entry.linkId,slot);
    }
    if (entry.type==='class' && !entry.groups.length) throw new Error('Enter a class or group for '+entry.title+'.');
    if (entry.type!=='class' && !entry.teachers.length) throw new Error('Enter the participating teachers for '+entry.title+'.');
    if (entry.day===null) continue;
    if(entry.type==='class'&&!entry.teachers.length&&!(allowUnstaffedLifeSkills&&entry.title==='Life Skills'&&entry.locked))throw new Error('Choose a teacher before placing '+entry.title+'.');
    if(entry.splitRoomRequired&&!entry.roomId)throw new Error('Choose a room for each half of '+entry.title+'.');
    const periods = available.get(entry.day)||[];
    const span = scheduleSpan_(periods,entry.start,entry.length,timetableAllowsBreak_(setup.rules||[],entry));
    if (!span.length) {
      throw new Error(entry.title+' needs consecutive periods without crossing a break.');
    }
    for (const key of scheduleBusyKeys_(entry,entry.day,span)) {
      if (taken.has(key)) throw new Error('Timetable clash for '+JSON.parse(key)[2].replace(/^[^:]+:/,'')+' in '+entry.title+'.');
      taken.add(key);
    }
    const [clash]=scheduleRoomBookings_(roomBookings,entry,entry.day,span);
    if(clash)throw new Error('Room clash between '+clash.other.title+' and '+entry.title+' during '+clash.block.label+'.');
  }
  return {setup,entries};
}

function placeScheduleBlocks_(draft,rearrange,roomBlocks=new Map(),roomChoices=new Map(),teacherBlocks=new Map(),attempt=0,stage='') {
  const {setup,entries}=normalizeScheduleDraft_(draft);
  const preferredSlots=draft.preferredSlots||{};
  const rules=setup.rules||[], placed=new Map();
  const ruleIndex=new Map(rules.map((rule,index)=>[rule,index]));
  const matching=new Map(entries.map(entry=>[entry.id,rules.filter(rule=>timetableRuleMatches_(rule,entry))]));
  const spanFor=(slots,entry,start)=>scheduleSpan_(slots,start,entry.length,timetableAllowsBreak_(matching.get(entry.id),entry));
  const hard=rule=>rule.mode==='required'||rule.mode==='locked';
  const lockedLinks=new Set(entries.filter(entry=>entry.locked&&entry.linkId).map(entry=>entry.linkId));
  const days=[...setup.days].sort((a,b)=>(a.weekday-setup.weekStart+7)%7-(b.weekday-setup.weekStart+7)%7);
  const periods = new Map(days.map(day=>[day.weekday,schedulePeriods_(setup,day)]));
  const taken = new Set(), roomBookings = new Map();
  const roomKey = (entry,day,block)=>JSON.stringify([day,block.id,entry.roomId]);
  const mark = (entry,day,span) => {
    if(!placed.has(day))placed.set(day,[]);
    placed.get(day).push({entry,span,final:span.at(-1)===periods.get(day).at(-1)});
    scheduleBusyKeys_(entry,day,span).forEach(key=>taken.add(key));
    if(entry.roomId)for(const block of span){
      const key=roomKey(entry,day,block), bookings=roomBookings.get(key)||[];
      bookings.push(entry);
      roomBookings.set(key,bookings);
    }
  };
  for (const entry of entries) {
    // Existing split and rotation blocks must move as a unit. Keep their placements during individual reflow.
    const linked=entry.linkId?lockedLinks.has(entry.linkId):rearrange&&!draft.draftId&&rules.length&&entry.type==='class'&&(
      /^(PE|Visual Arts?|Music|Drama|Maths Essential|Maths Enriched|Social Studies English|English Social Studies|Tech|Design\/Digital Technology)$/i.test(entry.title)||
      entry.groups.some(group=>/\d[AB]$/i.test(group)));
    if (rearrange && !entry.locked && !linked) entry.day=entry.start=null;
    if (entry.day!==null) mark(entry,entry.day,spanFor(periods.get(entry.day),entry,entry.start));
  }
  // Individual planning commitments use spare teacher capacity after contact periods.
  const flexiblePlanning=entry=>entry.type==='planning'&&entry.id.startsWith('working-')&&
    entry.teachers.length===1&&!entry.locked&&!timetableContact_(setup,entry)&&!matching.get(entry.id).some(hard);
  const planningBalance=(entry,day)=>{
    const teacher=scheduleTeacherKey_(entry.teachers[0]);
    const commitment=entry.id.slice(0,entry.id.lastIndexOf('-'));
    return (placed.get(day)||[]).reduce((balance,item)=>{
      if(!item.entry.teachers.some(name=>scheduleTeacherKey_(name)===teacher))return balance;
      if(timetableWork_(setup,item.entry))balance.work+=item.span.length;
      if(item.entry.id.startsWith(commitment+'-'))balance.commitment+=item.span.length;
      return balance;
    },{commitment:0,work:0});
  };
  const countHard=entry=>matching.get(entry.id).filter(hard).length;
  const earlyPriority=entry=>Math.max(0,...matching.get(entry.id).filter(rule=>rule.kind==='before-break').map(rule=>rule.weight));
  const queueOrder=new Map(entries.map((entry,i)=>[entry.id,i]));
  const bundles=new Map();
  for(const entry of entries.filter(entry=>entry.day===null)){
    const key=entry.linkId||entry.id;
    if(!bundles.has(key))bundles.set(key,[]);
    bundles.get(key).push(entry);
  }
  const inStage=entry=>timetableStageAccepts_(stage,entry,matching.get(entry.id));
  const queue=[...bundles.values()].filter(bundle=>bundle.every(entry=>entry.teachers.length)&&bundle.some(inStage)).sort((left,right)=>{
    const [a]=left,[b]=right;
    const locked=bundle=>bundle.some(entry=>matching.get(entry.id).some(rule=>rule.mode==='locked'));
    const resources=bundle=>bundle.reduce((sum,entry)=>sum+scheduleResources_(entry).length,0);
    const meetings=Number(b.type!=='class')-Number(a.type!=='class');
    const bundleSize=right.length-left.length;
    return Number(locked(right))-Number(locked(left))||
      Number(flexiblePlanning(a))-Number(flexiblePlanning(b))||
      (attempt>=2?meetings||bundleSize:0)||
      (attempt===3?b.length-a.length:0)||
      countHard(b)-countHard(a)||b.length-a.length||earlyPriority(b)-earlyPriority(a)||
      resources(right)-resources(left)||Number(a.preference==='any')-Number(b.preference==='any')||
      (attempt%2===1?queueOrder.get(b.id)-queueOrder.get(a.id):0);
  });
  const target={beginning:0.13,middle:0.5,end:0.87};
  const loads=new Map();
  let preferenceCost=0;
  for (const entry of entries.filter(item=>item.day!==null)) loads.set(entry.day,(loads.get(entry.day)||0)+entry.length);
  for (const bundle of queue) {
    const choices=[], rejected=new Map();
    for (const [day,slots] of periods) {
      slots.forEach((block,index)=>{
        let score=(loads.get(day)||0)/1000, priority=0, referenceMisses=0;
        const missed=new Set();
        const candidate=[], bundleKeys=new Set();
        for(const entry of bundle){
          const applicable=matching.get(entry.id), span=spanFor(slots,entry,block.id);
          const keys=scheduleBusyKeys_(entry,day,span);
          if(!span.length||keys.some(key=>taken.has(key)||bundleKeys.has(key))||
            entry.teachers.some(teacher=>span.some(slot=>teacherBlocks.get(teacher)?.has(day+':'+slot.id))))return;
          const roomRules=applicable.filter(rule=>rule.kind==='room');
          const rooms=roomChoices.get(entry.id)||[...new Set([...roomRules.map(rule=>rule.room),entry.roomId||''])];
          const reference=preferredSlots[entry.id];
          const roomOrder=reference&&reference.day===day&&reference.start===block.id&&rooms.includes(reference.roomId)?
            [reference.roomId,...rooms.filter(room=>room!==reference.roomId)]:rooms;
          const roomId=roomOrder.find(room=>(room||!entry.splitRoomRequired)&&(!room||span.every(slot=>
            !roomBlocks.get(room)?.has(day+':'+slot.id)&&!(roomBookings.get(roomKey({roomId:room},day,slot))||[])
              .some(other=>scheduleRoomConflict_({...entry,roomId:room},other)))&&
            !candidate.some(other=>scheduleRoomConflict_({...entry,roomId:room},{...other.entry,roomId:other.roomId})))&&
              roomRules.every(rule=>!hard(rule)||room===rule.room));
          if(roomId===undefined)return;
          for(const rule of applicable){
            const cost=timetableRuleCost_(rule,{...entry,roomId},day,slots,span,placed,setup);
            if(cost&&hard(rule)){
              rejected.set(rule,(rejected.get(rule)||0)+1);
              return;
            }
            score+=cost*rule.weight;
            if(cost&&rule.mode==='preferred'){
              priority+=cost*rule.weight;
              missed.add(ruleIndex.get(rule));
            }
          }
          const position=(index+(entry.length-1)/2)/Math.max(1,slots.length-1);
          if(entry.preference!=='any')score+=Math.abs(position-target[entry.preference]);
          if(reference&&(day!==reference.day||block.id!==reference.start||roomId!==reference.roomId))referenceMisses++;
          candidate.push({entry,span,roomId});
          keys.forEach(key=>bundleKeys.add(key));
        }
        choices.push({day,candidate,score,priority,missed,referenceMisses});
      });
    }
    if(bundle.length===1&&flexiblePlanning(bundle[0])){
      for(const choice of choices)choice.balance=planningBalance(bundle[0],choice.day);
      choices.sort((a,b)=>a.balance.commitment-b.balance.commitment||
        a.balance.work-b.balance.work||a.score-b.score);
    }else choices.sort((a,b)=>a.referenceMisses-b.referenceMisses||a.score-b.score);
    const choice=choices[0];
    if (!choice) {
      if(rules.length||bundle[0].linkId)for(const entry of bundle)entry.issue=rejected.size?'No placement meets: '+[...rejected.keys()].map(timetableRuleLabel_).join(', '):
        bundle.some(item=>item.splitRoomRequired&&!item.roomId&&!roomChoices.get(item.id)?.some(Boolean))?
          'Choose a room for both halves of the split class.':'No free slot for the assigned staff, students and room.';
      continue;
    }
    const competing=setup.reviewTradeoffs&&choices.find(option=>option.referenceMisses===choice.referenceMisses&&option.priority===choice.priority&&
      [...choice.missed].some(rule=>!option.missed.has(rule))&&[...option.missed].some(rule=>!choice.missed.has(rule)));
    if(competing){
      const labels=option=>[...option.missed].map(index=>timetableRuleLabel_(rules[index])).join(', ');
      for(const entry of bundle)entry.issue='Choose a priority: '+SCHEDULE_DAYS[choice.day]+' '+choice.candidate[0].span[0].label+
        ' misses '+labels(choice)+'; '+SCHEDULE_DAYS[competing.day]+' '+competing.candidate[0].span[0].label+
        ' misses '+labels(competing)+'.';
      continue;
    }
    preferenceCost+=choice.score;
    for(const {entry,span,roomId} of choice.candidate){
      if(roomChoices.has(entry.id)||roomId!==entry.roomId&&roomId)entry.roomId=roomId;
      entry.day=choice.day;
      entry.start=span[0].id;
      delete entry.issue;
      if(matching.get(entry.id).some(rule=>rule.mode==='locked'&&rule.kind==='slot'))entry.locked=true;
      mark(entry,choice.day,span);
      loads.set(choice.day,(loads.get(choice.day)||0)+entry.length);
    }
  }
  return {revision:draft.revision,setup,entries,preferenceCost};
}

function timetableRequiredIssues_(draft){
  const rules=(draft.setup.rules||[]).filter(rule=>['required','locked'].includes(rule.mode)&&rule.kind!=='pattern');
  if(!rules.length)return new Map();
  const days=new Map(draft.setup.days.map(day=>[day.weekday,schedulePeriods_(draft.setup,day)]));
  const placed=new Map(), issues=new Map();
  for(const entry of draft.entries.filter(item=>item.day!==null)){
    const slots=days.get(entry.day);
    const span=scheduleSpan_(slots,entry.start,entry.length,timetableAllowsBreak_(draft.setup.rules,entry));
    if(!span.length)continue;
    const onDay=placed.get(entry.day)||[];
    onDay.push({entry,span,final:span.at(-1)===slots.at(-1)});
    placed.set(entry.day,onDay);
  }
  for(const [day,items] of placed){
    for(const {entry,span} of items){
      const others=new Map(placed);
      others.set(day,items.filter(item=>item.entry!==entry));
      for(const rule of rules.filter(rule=>timetableRuleMatches_(rule,entry))){
        if(!timetableRuleCost_(rule,entry,day,days.get(day),span,others,draft.setup))continue;
        const label=timetableRuleLabel_(rule);
        issues.set(entry.id+'|'+label,entry.title+' · '+(entry.groups.join(', ')||entry.teachers.join(', '))+
          ' · '+SCHEDULE_DAYS[day]+' '+span[0].label+' · '+label);
      }
    }
  }
  return issues;
}

function timetableLockedSlotIssues_(draft,rearrange){
  const {setup,entries}=normalizeScheduleDraft_(draft);
  const rules=(setup.rules||[]).filter(rule=>['locked','required'].includes(rule.mode)&&rule.kind==='slot'&&rule.day!==null);
  if(!rules.length)return [];
  const slots=new Map(setup.days.map(day=>[day.weekday,schedulePeriods_(setup,day)]));
  const issues=new Set(), bookings=new Map();
  const display=entry=>[entry.title,entry.groups.join(', ')||entry.teachers.join(', ')].filter(Boolean).join(' · ');
  for(const entry of entries){
    const constraints=rules.filter(rule=>timetableRuleMatches_(rule,entry));
    const pinned=entry.day!==null&&(entry.locked||!rearrange);
    const positions=new Map(constraints.map(rule=>[[rule.day,rule.slot].join('|'),{day:rule.day,slot:rule.slot}]));
    if(pinned)positions.set([entry.day,entry.start].join('|'),{day:entry.day,slot:entry.start});
    if(positions.size>1){
      issues.add(display(entry)+' has conflicting fixed times: '+[...positions.values()]
        .map(({day,slot})=>SCHEDULE_DAYS[day]+' '+slot.toUpperCase()).join(', ')+'.');
      continue;
    }
    if(!positions.size)continue;
    const {day,slot}=positions.values().next().value;
    const span=scheduleSpan_(slots.get(day)||[],slot,entry.length,timetableAllowsBreak_(setup.rules,entry));
    if(!span.length){
      issues.add(display(entry)+' cannot fit its full length at '+SCHEDULE_DAYS[day]+' '+slot.toUpperCase()+'.');
      continue;
    }
    for(const key of scheduleBusyKeys_(entry,day,span)){
      const other=bookings.get(key);
      if(other&&other.id!==entry.id){
        const [,period,resource]=JSON.parse(key);
        issues.add([display(other),display(entry)].sort().join(' and ')+' need '+resource.replace(/^[^:]+:/,'')+
          ' at the same time on '+SCHEDULE_DAYS[day]+' '+period.toUpperCase()+'.');
      }else bookings.set(key,entry);
    }
  }
  return [...issues];
}

function workingSchedulePrefix_(row) {
  return 'working-' + row.slice(5).replaceAll(':','-') + '-';
}

function workingScheduleTitle_(section,group) {
  return (section.label + (group.workingGroup || group.name !== 'Individual' ? ' · ' + group.name : '')).slice(0,100);
}

function legacyPlanningSource_(entry, section, state) {
  if (entry.type === 'class' || !['Common Planning Time','RAIL'].includes(section.id) ||
      entry.id.startsWith('working-')) return null;
  if (entry.planningSource) return entry.planningSource.subject === section.id ? entry.planningSource : null;
  if (entry.title !== section.label) return null;
  const names = new Map([...(state.teachers || []), ...(state.deletedTeachers || [])]
    .map(({id,name}) => [id,scheduleTeacherAliases_(name)]));
  const candidates = section.groups.filter(group => !group.grade && !group.workingAllocation);
  const rows = [];
  for (const teacher of entry.teachers) {
    const aliases = scheduleTeacherAliases_(teacher);
    const matches = candidates.filter(group => group.assigned.some(id =>
      [...(names.get(id) || [])].some(alias => aliases.has(alias))));
    if (matches.length !== 1) return null;
    rows.push(matches[0].row);
  }
  return rows.length ? {subject:section.id,rows:[...new Set(rows)],title:entry.title} : null;
}

function relabelLegacyPlanningEntry_(entry, section, state, saved, year, term, row) {
  const source = legacyPlanningSource_(entry,section,state);
  if (!source || row !== undefined && !source.rows.includes(row)) return entry;
  const labels = [...new Set(source.rows.flatMap(id => {
    const label = saved[workingNameKey_(year,term,section.id,id)];
    const original = PUBLISHED_TIMETABLE[2][term]?.[id-1]?.[1] || '—';
    return label && label !== original ? [label] : [];
  }))];
  if (!labels.length && !entry.planningSource) return entry;
  return {...entry,title:(source.title + (labels.length ? ' · ' + labels.join(' / ') : '')).slice(0,100),
    planningSource:source};
}

function workingScheduleEntries_(year, term, saved, existing) {
  const state = schoolYearState_(year,saved);
  const names = new Map([...(state.teachers || []), ...(state.deletedTeachers || [])]
    .map(({id,name}) => [id,name]));
  const pending = new Map();
  for (const section of state.semesters?.[term] || []) {
    for (const group of section.groups) {
      if (!group.workingAllocation || group.placement === 'manual' || !group.assigned.length) continue;
      const teachers = group.assigned.map(id => names.get(id));
      if (teachers.some(name => !name) || new Set(teachers.map(scheduleTeacherKey_)).size !== teachers.length) {
        throw new Error('Check the participants for ' + section.label + ' · ' + group.name + ' in Classes.');
      }
      const cohorts = group.placement === 'together' ? [teachers] : teachers.map(name => [name]);
      for (const [index, participants] of cohorts.entries()) {
        for (let period = 0; period < group.periods; period++) {
          const id = workingSchedulePrefix_(group.row) + index + '-' + period;
          const title = workingScheduleTitle_(section,group);
          pending.set(id,{id,title,type:section.id === 'Common Planning Time' ? 'planning' : 'meeting',
            teachers:participants,groups:[],length:1,day:null,start:null,locked:false,preference:'any'});
        }
      }
    }
  }
  const retained = [];
  for (const entry of existing) {
    if (!entry.id.startsWith('working-')) {
      retained.push(entry);
      continue;
    }
    const expected = pending.get(entry.id);
    const matching = expected && entry.title === expected.title && entry.type === expected.type &&
      entry.length === expected.length && JSON.stringify(entry.teachers.map(scheduleTeacherKey_).sort()) ===
      JSON.stringify(expected.teachers.map(scheduleTeacherKey_).sort());
    if (matching) {
      retained.push(entry);
      pending.delete(entry.id);
    } else if (entry.locked) {
      throw new Error('Unlock or remove the changed planning block "' + entry.title + '" in the timetable before filling slots.');
    }
  }
  return {retained, pending:[...pending.values()]};
}

function autofillScheduleDraft(year,term,draft,rearrange) {
  const preview=previewTimetableRules(year,term,draft,rearrange);
  if(preview.blocked)throw new Error(preview.setupIssues[0]);
  return saveScheduleDraft(year,term,preview);
}

function saveSchoolYearBuildLimits(year,limits,revision){
  requireSchoolPlannerEditor_();
  allocationYear_(year);
  const daily=Number(limits.daily||0), grade=Number(limits.grade||0), breakNumber=Number(limits.breakNumber||0);
  const subjects=Array.isArray(limits.subjects)?[...new Set(limits.subjects.map(s=>String(s).trim()).filter(Boolean))]:[];
  if(!Number.isInteger(daily)||daily<0||daily>30||subjects.length>30||
    (subjects.length&&(!Number.isInteger(grade)||grade<1||!Number.isInteger(breakNumber)||breakNumber<1||breakNumber>10)))
    throw Error('Choose a daily cap and a grade and break for any selected subjects.');
  const lock=LockService.getScriptLock();lock.waitLock(10000);
  try{
    const store=PropertiesService.getScriptProperties(), key='SCHEDULE-year-limits|'+year;
    const previous=JSON.parse(store.getProperty(key)||'null');
    if((previous?.revision||'')!==(revision||''))throw Error('Year build limits changed elsewhere. Reopen and try again.');
    const saved=store.getProperties(), state=schoolYearState_(year,saved);
    if(!state.semesters)throw Error('Set up Classes for this year first.');
    if(subjects.length&&(!schoolGradeIds_(state.structure).includes(grade)||subjects.some(title=>
      !Object.values(state.semesters).some(sections=>sections.some(section=>section.label===title&&section.groups.some(group=>group.grade===grade))))))
      throw Error('Choose subjects taught in this grade.');
    const result={daily,grade,breakNumber,subjects,revision:Utilities.getUuid()};
    store.setProperty(key,JSON.stringify(result));
    return result;
  } finally {lock.releaseLock();}
}

function timetableRulesWithYearLimits_(rules,limits){
  if(!limits)return rules||[];
  const additions=[];
  if(limits.daily)additions.push({kind:'daily-teaching',mode:'required',amount:limits.daily});
  for(const subject of limits.subjects||[])additions.push({kind:'through-after-break',mode:'required',amount:limits.breakNumber,
    grade:String(limits.grade),subject});
  const sameScope=(a,b)=>a.kind===b.kind&&(a.subject||'')===(b.subject||'')&&String(a.grade||'')===String(b.grade||'')&&
    !a.teacher&&!a.role&&!a.group&&a.day==null;
  return [...(rules||[]).filter(rule=>!additions.some(addition=>sameScope(rule,addition))),...additions];
}

function repairTimetableSingles_(result,roomBlocks){
  const {setup,entries}=result, rules=(setup.rules||[]).filter(rule=>rule.mode!=='flexible');
  const staticKinds=new Set(['slot','avoid-slot','before-break','through-after-break','after-break','avoid-final']);
  const hard=rules.filter(rule=>rule.mode==='locked'||rule.mode==='required');
  const daily=hard.filter(rule=>rule.kind==='daily-teaching');
  const supports=rule=>staticKinds.has(rule.kind)||rule.kind==='daily-teaching'&&!rule.subject&&!rule.group&&!rule.grade;
  if(rules.some(rule=>!hard.includes(rule)||!supports(rule))||
    entries.some(entry=>entry.length!==1||!entry.teachers.length))return result;
  const byDay=new Map(setup.days.map(day=>[day.weekday,schedulePeriods_(setup,day)]));
  const slotData=new Map([...byDay].flatMap(([day,periods])=>periods.map(period=>[day+':'+period.id,period])));
  const leaders=new Set(setup.contactLeaders||[]), noBookings=new Map();
  const cap=(teacher,day)=>Math.min(Infinity,...daily.filter(rule=>(rule.day==null||rule.day===day)&&
    (!rule.role||(rule.role==='leader')===leaders.has(teacher))&&(!rule.teacher||scheduleTeacherKey_(rule.teacher)===teacher))
    .map(rule=>rule.amount));
  const slots=setup.days.flatMap(day=>schedulePeriods_(setup,day).map(slot=>({day:day.weekday,start:slot.id})));
  const lookup=new Map(slots.map(({day,start},index)=>[day+':'+start,index]));
  const groups=new Map();
  for(const entry of entries){
    const key=entry.linkId||entry.id;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(entry);
  }
  const units=[...groups.values()].map(rows=>{
    const first=rows[0], original=lookup.get(first.day+':'+first.start)??-1;
    const resources=rows.flatMap(scheduleResources_);
    if(new Set(resources).size!==resources.length||
      rows.some(row=>row.day!==first.day||row.start!==first.start)||
      rows.some((row,index)=>rows.slice(0,index).some(other=>scheduleRoomConflict_(row,other))))return null;
    const rooms=[...new Set(rows.map(row=>row.roomId).filter(Boolean))];
    const teachers=[...new Set(rows.filter(row=>row.type==='class').flatMap(row=>row.teachers.map(scheduleTeacherKey_)))];
    const timing=rows.map(row=>[row,hard.filter(rule=>staticKinds.has(rule.kind)&&timetableRuleMatches_(rule,row))]);
    const available=slots.map(({day,start})=>rooms.every(room=>!roomBlocks.get(room)?.has(day+':'+start))&&
      timing.every(([row,checks])=>checks.every(rule=>!timetableRuleCost_(rule,row,day,byDay.get(day),
        [slotData.get(day+':'+start)],noBookings,setup))));
    return {rows,teachers,original,available,locked:rows.some(row=>row.locked||
      rules.some(rule=>rule.mode==='locked'&&timetableRuleMatches_(rule,row))),
      resources:[...resources,...rooms.filter(room=>room!=='gym-published').map(room=>'room:'+room)]};
  });
  if(units.includes(null)||units.some(unit=>unit.locked&&unit.original<0))return result;
  const assigned=units.map(()=>-1), cells=slots.map(()=>new Map());
  const taughtUnits=new Map(), teacherDay=(teacher,day)=>teacher+'|'+day;
  function place(index,slot){
    const unit=units[index], previous=assigned[index];
    if(previous>=0)for(const resource of unit.resources)cells[previous].delete(resource);
    if(daily.length&&previous>=0)for(const teacher of unit.teachers)
      taughtUnits.get(teacherDay(teacher,slots[previous].day))?.delete(index);
    assigned[index]=slot;
    if(daily.length&&slot>=0)for(const teacher of unit.teachers){
      const key=teacherDay(teacher,slots[slot].day);
      if(!taughtUnits.has(key))taughtUnits.set(key,new Set());
      taughtUnits.get(key).add(index);
    }
    if(slot>=0)for(const resource of unit.resources)cells[slot].set(resource,index);
  }
  for(const [index,unit] of units.entries()){
    if(unit.original>=0&&unit.resources.some(resource=>cells[unit.original].has(resource)))return result;
    place(index,unit.original);
  }
  const todo=new Set(units.flatMap((unit,index)=>unit.original<0?[index]:[]));
  const missing=()=>[...todo].reduce((sum,index)=>sum+units[index].rows.length,0);
  let best=[...assigned], bestCount=missing(), seed=189133;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const tabu=units.map(()=>new Int32Array(slots.length));
  for(let step=0;bestCount&&step<320000;step++){
    if(step%12000===11999){
      units.forEach((_,index)=>place(index,-1));
      todo.clear();
      best.forEach((slot,index)=>{place(index,slot);if(slot<0)todo.add(index);});
    }
    const index=[...todo][Math.floor(random()*todo.size)], unit=units[index];
    let choice=null;
    for(let slot=0;slot<slots.length;slot++){
      if(!unit.available[slot])continue;
      const conflicts=new Set();
      let locked=false;
      for(const resource of unit.resources){
        const owner=cells[slot].get(resource);
        if(owner===undefined)continue;
        if(units[owner].locked){locked=true;break;}
        conflicts.add(owner);
      }
      if(locked)continue;
      if(daily.length)for(const teacher of unit.teachers){
        const day=slots[slot].day, limit=cap(teacher,day), active=taughtUnits.get(teacherDay(teacher,day));
        if(!active||!Number.isFinite(limit))continue;
        const retained=[...active].filter(owner=>!conflicts.has(owner));
        const excess=retained.length+1-limit;
        if(excess<=0)continue;
        const adjustable=retained.filter(owner=>!units[owner].locked);
        if(adjustable.length<excess){locked=true;break;}
        adjustable.sort((a,b)=>units[a].rows.length-units[b].rows.length);
        for(const owner of adjustable.slice(0,excess))conflicts.add(owner);
      }
      if(locked)continue;
      const count=[...conflicts].reduce((sum,owner)=>sum+units[owner].rows.length,0);
      const noise=step%12000<4000?0.8:step%12000<8000?2.4:6;
      const score=count+(slot===unit.original?0:0.06)+random()*noise+(tabu[index][slot]>step?1.8:0);
      if(!choice||score<choice.score)choice={slot,conflicts,score};
    }
    if(!choice)break;
    for(const conflict of choice.conflicts){
      tabu[conflict][choice.slot]=step+12+Math.floor(random()*24);
      place(conflict,-1);
      todo.add(conflict);
    }
    place(index,choice.slot);
    todo.delete(index);
    const count=missing();
    if(count<bestCount){best=[...assigned];bestCount=count;}
  }
  const placements=new Map(units.flatMap((unit,index)=>unit.rows.map(row=>[row.id,slots[best[index]]])));
  const candidate={...result,entries:entries.map(entry=>{
    const slot=placements.get(entry.id);
    if(!slot)return {...entry,day:null,start:null,issue:entry.issue||'No placement found within the repair search.'};
    const placed={...entry,...slot};
    delete placed.issue;
    return placed;
  })};
  return timetableRequiredIssues_(candidate).size?result:candidate;
}

function timetableRoomOptions_(year,term,saved,catalog,entry,policy){
  if(entry.type!=='class'||entry.locked||/^pe$/i.test(entry.title))return [entry.roomId||''];
  const entries=catalog.subjects.find(course=>course.label===entry.title)?.groups||[];
  const groupKey=label=>label.toLowerCase().replace(/(\d)[ab](?=\s*\+|$)/gi,'$1');
  const groups=entry.groups.map(label=>entries.find(group=>group.label===label)||
    entries.find(group=>groupKey(group.label)===groupKey(label)));
  const ruleRooms=(catalog.rules||[]).filter(rule=>rule.kind==='room'&&rule.mode!=='flexible'&&
    timetableRuleMatches_(rule,entry)).map(rule=>rule.room);
  const approved=policy?.rooms[timetablePolicyClassKey_(entry)]||[];
  const requested=[...new Set([entry.roomId||'',...ruleRooms,...approved])];
  return requested.filter(id=>{
    const room=catalog.rooms.find(item=>item.id===id);
    if(!room||room.teaching===false||policy&&!approved.includes(id))return false;
    if(room.shared&&!Array.isArray(roomYearSetting_(saved,'blocked|'+roomPlanYear_(year)+'|'+term+'|'+id)))return false;
    const seats=policy?.seats?.[timetablePolicyClassKey_(entry)]??
      (groups.length&&groups.every(group=>Number.isInteger(group?.seats))?groups.reduce((sum,group)=>sum+group.seats,0):null);
    return id===entry.roomId?(seats==null||room.capacity==null||seats<=room.capacity):
      Number.isInteger(seats)&&Number.isInteger(room.capacity)&&seats<=room.capacity;
  });
}

function timetableImproveRooms_(draft,options,blocked){
  const entries=draft.entries.map(entry=>({...entry}));
  const days=new Map(draft.setup.days.map(day=>[day.weekday,schedulePeriods_(draft.setup,day)]));
  const rules=draft.setup.rules||[];
  const bookings=new Map();
  const overlaps=new Map();
  const blockedAt=(entry,room)=>overlaps.get(entry.id).some(slot=>blocked.get(room)?.has(entry.day+':'+slot.id));
  for(const entry of entries.filter(row=>row.day!==null)){
    const span=scheduleSpan_(days.get(entry.day)||[],entry.start,entry.length,timetableAllowsBreak_(rules,entry));
    overlaps.set(entry.id,span);
    for(const slot of span){
      const key=entry.day+':'+slot.id;
      if(!bookings.has(key))bookings.set(key,[]);
      bookings.get(key).push(entry);
    }
  }
  const conflicts=(entry,room)=>overlaps.get(entry.id).flatMap(slot=>bookings.get(entry.day+':'+slot.id)||[])
    .filter(other=>other!==entry&&scheduleRoomConflict_({...entry,roomId:room},other));
  const roomRules=entry=>rules.filter(rule=>rule.kind==='room'&&timetableRuleMatches_(rule,entry));
  const cost=(entry,room)=>roomRules(entry).filter(rule=>rule.mode==='preferred'&&rule.room!==room)
    .reduce((sum,rule)=>sum+rule.weight,0);
  const moved=[];
  for(const entry of entries){
    if(entry.locked||entry.type!=='class'||entry.day===null||/^pe$/i.test(entry.title))continue;
    const previous=entry.roomId||'';
    const bad=!previous||blockedAt(entry,previous)||conflicts(entry,previous).length>0;
    const hard=roomRules(entry).filter(rule=>['locked','required'].includes(rule.mode));
    const choices=(options.get(entry.id)||[]).filter(room=>room&&room!==previous&&!blockedAt(entry,room)&&
      !conflicts(entry,room).length&&hard.every(rule=>rule.room===room));
    choices.sort((a,b)=>cost(entry,a)-cost(entry,b)||a.localeCompare(b));
    const next=choices[0];
    if(next&&(bad||cost(entry,next)<cost(entry,previous))){
      entry.roomId=next;
      moved.push({id:entry.id,title:entry.title,groups:entry.groups,day:entry.day,start:entry.start,previous,next});
    }
  }
  const roomConflicts=entries.filter(entry=>entry.day!==null&&entry.roomId&&
    (blockedAt(entry,entry.roomId)||conflicts(entry,entry.roomId).length))
    .map(entry=>entry.title+' · '+entry.groups.join(', ')+' has a room clash or is booked when the room is unavailable.');
  return {...draft,entries,moved,roomConflicts};
}

function previewTimetableRoomsOnly(year,term,id){
  requireSchoolPlannerEditor_();
  const saved=PropertiesService.getScriptProperties().getProperties();
  const current=getScheduleDraft(year,term,id), policy=timetableHardPolicy_(saved,year,term);
  const draft=current;
  const {catalog}=current, rules=draft.setup.rules||[];
  const inputs=new Map(draft.entries.map(entry=>[entry.id,timetableRoomOptions_(year,term,saved,{...catalog,rules},entry,policy)]));
  const blocked=new Map(catalog.rooms.map(room=>[room.id,new Set(roomYearSetting_(saved,'blocked|'+roomPlanYear_(year)+'|'+term+'|'+room.id)||[])]));
  const result=timetableImproveRooms_(draft,inputs,blocked);
  return {...result,roomIssues:[...new Set([...result.roomConflicts,...timetableRequiredIssues_(result).values(),
    ...(policy?timetablePolicyOutputIssues_(result,policy,catalog):[])])]};
}

function previewTimetableMove(year,term,id,revision,entryId,day,start){
  requireSchoolPlannerEditor_();
  if(!id)throw Error('Open a named draft to preview a move.');
  const saved=PropertiesService.getScriptProperties().getProperties();
  const current=getScheduleDraft(year,term,id);
  if(current.revision!==revision)throw Error('This draft changed. Reopen it before previewing a move.');
  if(current.setup.straightSwapMode==='locked')
    throw Error('Use Straight Semester Swap to keep changes aligned across terms.');
  const entry=current.entries.find(row=>row.id===entryId&&row.type==='class'&&!row.locked);
  if(!entry)throw Error('Choose a movable lesson.');
  const policy=timetableHardPolicy_(saved,year,term);
  const draft=policy?timetableApplyHardPolicy_(current,policy):current;
  const days=new Map(draft.setup.days.map(item=>[item.weekday,schedulePeriods_(draft.setup,item)]));
  const rules=draft.setup.rules||[];
  const roomBlocks=new Map(current.catalog.rooms.map(room=>[room.id,
    new Set(roomYearSetting_(saved,'blocked|'+roomPlanYear_(year)+'|'+term+'|'+room.id)||[])]));
  const selected=draft.entries.filter(row=>row.id===entry.id||entry.linkId&&row.linkId===entry.linkId);
  const movedIds=new Set(selected.map(row=>row.id));
  if(selected.some(row=>row.locked))throw Error('A linked lesson is fixed.');
  const target=selected.map(row=>({...row,day,start,locked:true}));
  const span=row=>scheduleSpan_(days.get(row.day)||[],row.start,row.length,timetableAllowsBreak_(rules,row));
  const occupied=target.map(row=>({row,slots:new Set(span(row).map(period=>period.id)),resources:new Set(scheduleResources_(row))}));
  if(occupied.some(({row,slots})=>!slots.size||[...slots].some(slot=>roomBlocks.get(row.roomId)?.has(day+':'+slot))))
    throw Error('The full lesson must fit in the selected time and its room must be available.');
  const clashes=draft.entries.filter(row=>!movedIds.has(row.id)&&row.day===day&&occupied.some(item=>
    span(row).some(slot=>item.slots.has(slot.id))&&(scheduleRoomConflict_(row,item.row)||
      scheduleResources_(row).some(resource=>item.resources.has(resource)))));
  const clashIds=new Set(clashes.map(row=>row.id)), clashLinks=new Set(clashes.map(row=>row.linkId).filter(Boolean));
  const displaced=row=>clashIds.has(row.id)||row.linkId&&clashLinks.has(row.linkId);
  const fixed=draft.entries.filter(row=>displaced(row)&&(row.locked||row.type!=='class'));
  if(fixed.length)return {blocked:true,problems:fixed.map(row=>'Fixed clash · '+row.title+' · '+row.groups.join(', '))};
  const proposed={...draft,entries:[...draft.entries.filter(row=>!movedIds.has(row.id)).map(row=>
    displaced(row)?{...row,day:null,start:null}:row),...target]};
  const solved=repairTimetableBlocks_(proposed,roomBlocks);
  const original=new Map(current.entries.map(row=>[row.id,row]));
  const result={...solved,entries:solved.entries.map(row=>movedIds.has(row.id)?{...row,locked:false}:row)};
  const missing=result.entries.filter(row=>row.type==='class'&&row.day===null);
  const problems=[...missing.map(row=>'Still unplaced · '+row.title+' · '+row.groups.join(', ')),
    ...timetableRequiredIssues_(result).values(),...(policy?timetablePolicyOutputIssues_(result,policy,current.catalog):[])];
  try{normalizeScheduleDraft_(result);}catch(error){problems.push(error.message);}
  const changes=result.entries.flatMap(row=>{
    const old=original.get(row.id);
    return old&&(old.day!==row.day||old.start!==row.start)?
      [{title:row.title,groups:row.groups,before:[old.day,old.start],after:[row.day,row.start]}]:[];
  });
  return {...result,changes,blocked:Boolean(problems.length),problems:[...new Set(problems)]};
}

function previewTimetableRules(year,term,draft,rearrange,stage='',allowPartial=false) {
  requireSchoolPlannerEditor_();
  if(draft.setup.straightSwapMode==='locked')return {blocked:true,straightSwapRequired:true,setupIssues:[]};
  scheduleVariantKey_(year,term,draft.draftId);
  const saved = PropertiesService.getScriptProperties().getProperties();
  const yearLimits=JSON.parse(saved['SCHEDULE-year-limits|'+year]||'null');
  if(yearLimits){
    const rules=timetableRulesWithYearLimits_(draft.setup.rules,yearLimits);
    draft={...draft,setup:{...draft.setup,rules:normalizeTimetableRules_(rules,draft.setup)}};
  }
  const policy=timetableHardPolicy_(saved,year,term);
  const policyCatalog=policy?getScheduleDraft(year,term).catalog:null;
  if(policy){
    draft={...draft,setup:{...draft.setup,...policy.bells}};
    const inputIssues=timetablePolicyInputIssues_(draft,policy,policyCatalog);
    if(inputIssues.length)return {blocked:true,setupIssues:inputIssues};
    draft=timetableApplyHardPolicy_(draft,policy);
  }
  const {retained,pending} = workingScheduleEntries_(year,term,saved,draft.entries);
  const stages=draft.setup.buildStages?timetableBuildStages_(draft.setup.buildStages):[];
  const selected=stages.find(item=>item.id===stage);
  if(stage&&!selected&&!TIMETABLE_STAGE_KINDS_.includes(stage))throw new Error('Choose a build stage.');
  if(stage&&rearrange)throw new Error('Choose a fill stage or a whole timetable reflow.');
  const state=schoolYearState_(year,saved);
  const leaders=(state.semesters?.[term]||[]).filter(section=>section.id==='Subject Leader')
    .flatMap(section=>section.groups.flatMap(group=>group.assigned));
  const leaderIds=new Set(leaders);
  const leaderNames=(state.teachers||[]).filter(teacher=>leaderIds.has(teacher.id))
    .map(teacher=>scheduleTeacherKey_(teacher.name));
  const roomCatalog=roomRegistry_(saved,year).rooms;
  const roomBlocks=new Map(roomCatalog.map(room=>[room.id,
    new Set(roomYearSetting_(saved,'blocked|'+roomPlanYear_(year)+'|'+term+'|'+room.id)||[])]));
  const entries=[...retained,...pending], roomChoices=new Map();
  const rules=draft.setup.rules||[];
  if(rules.some(rule=>rule.kind==='room'&&rule.mode!=='flexible')){
    const {catalog}=getScheduleDraft(year,term);
    for(const entry of entries){
      const choices=rules.filter(rule=>rule.kind==='room'&&timetableRuleMatches_(rule,entry));
      if(!choices.length)continue;
      const suitable=timetableRoomOptions_(year,term,saved,{...catalog,rules},entry,policy);
      if(suitable.length)roomChoices.set(entry.id,suitable);
    }
  }
  const reference=draft.preferSavedSlots===true?readScheduleDraft_(saved,scheduleVariantKey_(year,term,draft.draftId||'')).entries:[];
  const preferredSlots=Object.fromEntries(reference.filter(entry=>entry.type==='class'&&entry.day!==null)
    .map(({id,day,start,roomId})=>[id,{day,start,roomId:roomId||''}]));
  const candidate={...draft,preferredSlots,setup:{...draft.setup,contactLeaders:leaderNames},entries};
  const setupIssues=timetableLockedSlotIssues_(candidate,rearrange);
  if(setupIssues.length&&(policy||allowPartial!==true))return {blocked:true,setupIssues};
  const staged=!stage&&!rearrange&&stages.length;
  const build=attempt=>{
    if(!staged)return {...placeScheduleBlocks_(candidate,rearrange,roomBlocks,roomChoices,new Map(),attempt,selected||stage),stageSummary:[]};
    let preview=candidate;
    const stageSummary=[];
    for(const step of stages){
      const placed=new Set(preview.entries.filter(entry=>entry.day!==null).map(entry=>entry.id));
      preview=placeScheduleBlocks_({...preview,preferredSlots},false,roomBlocks,roomChoices,new Map(),attempt,step);
      stageSummary.push({name:step.name,periods:preview.entries.filter(entry=>entry.day!==null&&!placed.has(entry.id))
        .reduce((sum,entry)=>sum+entry.length,0)});
      if(preview.entries.some(entry=>entry.day===null&&entry.issue?.startsWith('Choose a priority:')))break;
    }
    return {...preview,stageSummary};
  };
  const refineTiming=policy&&draft.refineTiming===true&&!stage&&!rearrange&&
    candidate.entries.every(entry=>entry.day!=null)&&!roomChoices.size;
  let result=refineTiming?repairTimetableBlocks_(candidate,roomBlocks):build(0);
  const unplaced=trial=>trial.entries.reduce((sum,entry)=>sum+(entry.day===null?entry.length:0),0);
  const needsDecision=trial=>trial.entries.some(entry=>entry.day===null&&entry.issue?.startsWith('Choose a priority:'));
  const extended=!stage&&draft.setup.searchDepth==='extended';
  if(!refineTiming&&((extended&&!needsDecision(result))||(rearrange&&rules.length))){
    for(const attempt of (extended||draft.draftId?[1,2,3]:[1])){
      const alternative=build(attempt);
      if(extended&&needsDecision(alternative))continue;
      if(unplaced(alternative)<unplaced(result)||unplaced(alternative)===unplaced(result)&&
        alternative.preferenceCost<result.preferenceCost)result=alternative;
    }
  }
  if(!stage&&!roomChoices.size&&!draft.preferSavedSlots&&!needsDecision(result)&&
    draft.entries.every(entry=>entry.day==null||entry.locked)&&unplaced(result)){
    result=policy?repairTimetableBlocks_(result,roomBlocks):repairTimetableSingles_(result,roomBlocks);
  }
  return {...result,draftId:draft.draftId||'',coreByPeriod:policy?timetableCoreByPeriod_(result,policy.coreSubjects):[],
    ruleIssues:[...timetableRequiredIssues_(result).values(),
    ...(policy?timetablePolicyOutputIssues_(result,policy,policyCatalog):[])]};
}

function previewTimetableTeacherAlternatives(year,term,draftId,entryId){
  requireSchoolPlannerEditor_();
  const draft=getScheduleDraft(year,term,draftId);
  const selected=draft.entries.find(entry=>entry.id===entryId&&entry.type==='class'&&entry.day===null);
  if(!selected||selected.teachers.length!==1)throw new Error('Choose an unplaced class with one assigned teacher.');
  const course=draft.catalog.subjects.find(item=>item.label===selected.title);
  const teacherIds=new Set(course?.teachers||[]);
  const names=draft.catalog.teachers.filter(teacher=>teacherIds.has(teacher.id)&&!teacher.deleted&&
    scheduleTeacherKey_(teacher.name)!==scheduleTeacherKey_(selected.teachers[0]));
  const cohort=JSON.stringify([...selected.groups].sort());
  const lessons=draft.entries.filter(entry=>entry.type==='class'&&entry.title===selected.title&&
    JSON.stringify([...entry.groups].sort())===cohort);
  const expected=course?.groups.find(group=>cohort===JSON.stringify([group.label]))?.periods;
  const periods=lessons.reduce((sum,entry)=>sum+entry.length,0);
  if(lessons.some(entry=>entry.locked||entry.linkId)||expected!==periods||
    lessons.some(entry=>entry.teachers.length!==1||scheduleTeacherKey_(entry.teachers[0])!==scheduleTeacherKey_(selected.teachers[0]))){
    return {periods,alternatives:[],reason:'Review this assignment in Classes. Its full weekly load must have one teacher and a complete, unlocked queue before testing alternatives.'};
  }
  const ids=new Set(lessons.map(entry=>entry.id));
  const retained=draft.entries.filter(entry=>entry.day!==null&&!ids.has(entry.id));
  const saved=PropertiesService.getScriptProperties().getProperties(), scope=roomPlanYear_(year);
  const blocked=new Map(draft.catalog.rooms.map(room=>[room.id,
    new Set(roomYearSetting_(saved,'blocked|'+scope+'|'+term+'|'+room.id)||[])]));
  const alternatives=names.slice(0,12).map(teacher=>{
    const queue=lessons.map(entry=>({...entry,teachers:[teacher.name],day:null,start:null}));
    const trial=placeScheduleBlocks_({...draft,entries:[...retained,...queue]},false,blocked);
    const own=trial.entries.filter(entry=>ids.has(entry.id));
    return {name:teacher.name,placed:own.filter(entry=>entry.day!==null).reduce((sum,entry)=>sum+entry.length,0),
      provisional:own.some(entry=>entry.day!==null&&!entry.roomId)};
  }).sort((a,b)=>b.placed-a.placed||a.name.localeCompare(b.name));
  return {periods,alternatives,reason:alternatives.length?'':'Classes has no other eligible teachers for this subject.'};
}

function timetableCombinationFacts_(first,second,room){
  const notes=[], blocks=[];
  const seats=Number.isInteger(first.seats)&&Number.isInteger(second.seats)?first.seats+second.seats:null;
  const capacity=room?.practical??room?.capacity??null;
  if(first.combined||second.combined)blocks.push('Choose two separate groups. An existing combination must be reviewed in Classes.');
  if(first.grade!==second.grade||first.periods!==second.periods||!first.periods)
    blocks.push('Choose two groups in the same grade with the same weekly periods.');
  if(seats===null)notes.push('Combined headcount is unconfirmed.');
  if(!room)notes.push('Choose or confirm a room before accepting a combination.');
  else if(capacity===null)notes.push('Room capacity is unconfirmed.');
  if(room?.teaching===false)blocks.push('The selected room is marked non-teaching.');
  if(seats!==null&&capacity!==null&&seats>capacity)blocks.push('The combined group exceeds room capacity.');
  return {seats,capacity,notes,blocks,periods:first.periods};
}

function previewTimetableGroupCombination(year,term,draftId,request){
  requireSchoolPlannerEditor_();
  const draft=getScheduleDraft(year,term,draftId||'');
  const course=draft.catalog.subjects.find(item=>item.id===request.subject);
  const [first,second]=[request.first,request.second].map(label=>course?.groups.find(group=>group.label===label));
  if(!first||!second||first===second)throw new Error('Choose two different groups from the selected subject.');
  const room=draft.catalog.rooms.find(item=>item.id===request.room);
  const facts=timetableCombinationFacts_(first,second,room);
  const teacher=draft.catalog.teachers.find(item=>item.id===request.teacher&&!item.deleted&&
    [...(course.teachers||[]),...first.assigned,...second.assigned].includes(item.id));
  const assigned=[...new Set([...first.assigned,...second.assigned])];
  if(!teacher)facts.notes.push(assigned.length>1?'Choose which teacher would take the combined group.':'Choose the teacher for the trial.');
  const comparable=label=>/^(Maths Essential|Maths Enriched|Music|Drama|Design\/Digital Technology|Social Studies English)$/i.test(course.label)?
    label.replace(/(\d)[AB](?=\s*\+|$)/gi,'$1'):label;
  const names=new Set([first.label,second.label].map(comparable));
  const matches=(entry)=>entry.type==='class'&&entry.title===course.label&&entry.groups.some(group=>names.has(comparable(group)));
  const affected=draft.entries.filter(matches);
  if(affected.some(entry=>entry.locked))facts.blocks.push('One of the current blocks is locked. Decide whether to release it in a draft.');
  if(affected.some(entry=>entry.groups.length>1))
    facts.blocks.push('The timetable already has a block spanning multiple groups. Review the existing combination in Classes.');
  const ids=new Set(affected.map(entry=>entry.linkId).filter(Boolean));
  const partners=draft.entries.filter(entry=>ids.has(entry.linkId)&&!matches(entry));
  if(partners.some(entry=>entry.locked))facts.blocks.push('A linked partner is locked. Decide whether to release it in a draft.');
  if(/^(Maths Essential|Maths Enriched|PE|Visual Arts?)$/i.test(course.label)&&
    [first,second].some(group=>/[AB]$/i.test(group.label)))
    facts.notes.push('Confirm that the matching halves or levels can run alongside the proposed group.');
  const saved=PropertiesService.getScriptProperties().getProperties(), scope=roomPlanYear_(year);
  const blocked=room&&roomYearSetting_(saved,'blocked|'+scope+'|'+term+'|'+room.id);
  if(room?.shared&&!Array.isArray(blocked))facts.notes.push('Shared room availability is unconfirmed.');
  const result={...facts,assigned,affected:affected.filter(entry=>entry.day!==null).reduce((n,entry)=>n+entry.length,0),
    linked:[...new Set(partners.map(entry=>entry.title+' · '+entry.groups.join(', ')))],slots:[],placed:null};
  if(!teacher||facts.blocks.length)return result;
  const pattern=(draft.setup.rules||[]).find(rule=>rule.kind==='pattern'&&rule.mode!=='flexible'&&
    rule.subject===course.label&&(!rule.grade||rule.grade===String(first.grade))&&!rule.group&&!rule.teacher);
  if(pattern&&pattern.singles+2*pattern.doubles!==facts.periods){
    result.blocks.push('The selected teaching pattern does not match the weekly periods for these groups.');
    return result;
  }
  const existingLengths=(group)=>affected.filter(entry=>entry.groups.some(label=>comparable(label)===comparable(group.label)))
    .map(entry=>entry.length).sort((a,b)=>b-a);
  const firstLengths=existingLengths(first),secondLengths=existingLengths(second);
  if(partners.length&&(!firstLengths.length||JSON.stringify(firstLengths)!==JSON.stringify(secondLengths)||
    firstLengths.reduce((sum,length)=>sum+length,0)!==facts.periods)){
    result.blocks.push('The linked groups need the same complete pattern of singles and doubles before they can be trialled together.');
    return result;
  }
  const lengths=partners.length?firstLengths:pattern?
    [...Array(pattern.doubles).fill(2),...Array(pattern.singles).fill(1)]:Array(facts.periods).fill(1);
  const byGroup=[first,second].map(group=>affected.filter(entry=>entry.groups.some(label=>comparable(label)===comparable(group.label)))
    .sort((a,b)=>b.length-a.length||a.id.localeCompare(b.id)));
  const queue=lengths.flatMap((length,index)=>{
    const linkedIds=new Set(byGroup.map(entries=>entries[index]?.linkId).filter(Boolean));
    const companions=partners.filter(entry=>linkedIds.has(entry.linkId));
    const linkId=companions.length?'combination-link-'+index:'';
    const groups=[first,second].map((group,i)=>byGroup[i][index]?.groups[0]||group.label);
    return [{id:'combination-trial-'+index,title:course.label,type:'class',
      teachers:[teacher.name],groups,length,preference:'any',roomId:room?.id||'',day:null,start:null,locked:false,
      ...(linkId?{linkId}:{})},...companions.map(entry=>({...entry,day:null,start:null,linkId}))];
  });
  if(new Set(queue.map(entry=>entry.id)).size!==queue.length||partners.some(entry=>!queue.some(item=>item.id===entry.id))){
    result.blocks.push('Some partners span more than one proposed block. Review the full linked group in Classes.');
    return result;
  }
  const partnerIds=new Set(partners.map(entry=>entry.id));
  const retained=draft.entries.filter(entry=>entry.day!==null&&!matches(entry)&&!partnerIds.has(entry.id));
  const unavailable=new Map(draft.catalog.rooms.map(item=>[item.id,
    new Set(roomYearSetting_(saved,'blocked|'+scope+'|'+term+'|'+item.id)||[])]));
  const trial=placeScheduleBlocks_({...draft,entries:[...retained,...queue]},false,unavailable);
  result.slots=trial.entries.filter(entry=>entry.id.startsWith('combination-trial-')&&entry.day!==null)
    .map(({day,start,length})=>({day:SCHEDULE_DAYS[day],start,length}));
  result.placed=result.slots.reduce((sum,slot)=>sum+slot.length,0);
  if(!retained.length)result.notes.push('No other lessons were placed in this draft, so this is an initial availability check.');
  return result;
}

function previewStaffProjection(sourceYear,targetYear,term,rows){
  const source=JSON.parse(getStaffingPlanningData(sourceYear));
  if(!source.active)throw new Error('Open a saved starting plan first.');
  const setup=readScheduleDraft_(PropertiesService.getScriptProperties().getProperties(),scheduleDraftKey_(targetYear,term)).setup;
  const saved=PropertiesService.getScriptProperties().getProperties();
  const roomBlocks=new Map(), roomChoices=new Map(), teacherBlocks=new Map(), queue=[], output=[];
  const knownAvailability=roomPlanYear_(targetYear);
  if(!Array.isArray(rows)||rows.length>1000)throw new Error('The trial accepts up to 1,000 groups.');
  const linked=/^(PE|Drama|Music|Maths Essential|Maths Enriched|Design\/Digital Technology|Social Studies English|Life Skills)$/i;
  for(const room of source.rooms){
    const blocked=roomYearSetting_(saved,'blocked|'+knownAvailability+'|'+term+'|'+room.id);
    if(Array.isArray(blocked))roomBlocks.set(room.id,new Set(blocked));
  }
  for(const row of rows){
    const {subject,grade,name,teachers,members,seats,singles,doubles}=row;
    const issues=[], ids=[];
    if(!Array.isArray(teachers)||teachers.length!==1)issues.push('Needs one assigned teacher');
    if(teachers?.length===1&&Array.isArray(row.unavailable))teacherBlocks.set(teachers[0],new Set(row.unavailable));
    if(!Array.isArray(members)||!members.length)issues.push('Needs section membership');
    if(!Number.isInteger(singles)||!Number.isInteger(doubles))issues.push('Confirm weekly singles and doubles');
    if(row.split||linked.test(subject))issues.push('Needs linked group and rotation setup');
    if(!Number.isInteger(seats)||seats<1)issues.push('Needs group headcount or planning size');
    const fixed=row.roomRule==='flexible'?'':row.roomRule||row.room;
    const suitable=source.rooms.filter(room=>(fixed?room.id===fixed:room.subjects.includes(subject))&&room.capacity>=seats);
    const rooms=suitable.filter(room=>!room.shared||roomBlocks.has(room.id)).map(room=>room.id);
    if(!rooms.length)issues.push(suitable.length?'Shared room availability unconfirmed for this year':'No suitable room with confirmed capacity');
    if(!issues.length){
      for(const [length,count] of [[1,singles],[2,doubles]]){
        for(let i=0;i<count;i++){
          if(queue.length>=1000)throw new Error('The trial exceeds 1,000 lesson blocks. Run a smaller scenario.');
          const id='staff-trial-'+queue.length;
          ids.push(id);roomChoices.set(id,rooms);
          queue.push({id,title:subject,type:'class',teachers,groups:members.map(n=>'Grade '+grade+' '+n),
            length,preference:row.preference||'any',day:null,start:null,locked:false,roomId:''});
        }
      }
    }
    output.push({subject,grade,name,issues,ids,periods:row.periods});
  }
  const trial=placeScheduleBlocks_({setup,entries:queue},false,roomBlocks,roomChoices,teacherBlocks);
  const placed=new Map(trial.entries.filter(entry=>entry.day!==null).map(entry=>[entry.id,entry.length]));
  return output.map(({ids,...row})=>({...row,placed:ids.reduce((n,id)=>n+(placed.get(id)||0),0),
    issues:row.issues.length?row.issues:ids.some(id=>!placed.has(id))?['No clash-free slot found in this trial']:[]}));
}

function previewScheduleFromClasses(year,term){
  const draft=getScheduleDraft(year,term);
  const saved=PropertiesService.getScriptProperties().getProperties();
  const scenario=roomPlanYear_(year);
  const students=getStudentPlanning(year);
  const {subjects,rooms,teachers}=draft.catalog;
  const roomById=new Map(rooms.map(room=>[room.id,room]));
  const names=new Map(teachers.filter(person=>!person.deleted).map(person=>[person.id,person.name]));
  const aliases=new Map(subjects.flatMap(course=>[[course.id.toLowerCase(),course.id],[course.label.toLowerCase(),course.id]]));
  const key=(subject,label)=>{
    const course=aliases.get(subject.toLowerCase())||subject;
    const group=label.trim().toLowerCase().replace(/\s*\+\s*/g,' + ');
    return course.toLowerCase().replace(/^visual arts$/,'visual art')+'|'+(
      /^(drama|music|maths essential|maths enriched)$/i.test(course)?group.replace(/^(grade [678] \d+)[ab]$/,'$1'):group);
  };
  const counts=new Map();
  for(const entry of draft.entries.filter(item=>item.type==='class'))for(const group of entry.groups){
    const id=key(entry.title,group);
    counts.set(id,(counts.get(id)||0)+entry.length);
  }
  const linked=new Set(['PE','Drama','Music','Maths Essential','Maths Enriched','Design/Digital Technology','Social Studies English','Life Skills']);
  const queue=[], rows=[];
  for(const course of subjects)for(const group of course.groups){
    const periods=group.periods-(counts.get(key(course.id,group.label))||0);
    if(periods<=0)continue;
    const room=roomById.get(group.room), capacity=room?.capacity??null;
    const assigned=group.assigned.map(id=>names.get(id)).filter(Boolean);
    const manual=linked.has(course.id)||(course.id==='Visual Art'&&group.grade>6)||/\d[ab]$/i.test(group.label);
    const ceiling=year===FIRST_ALLOCATION_YEAR&&/^Grade [678] \d+$/.test(group.label)&&!manual?22:null;
    const seats=group.seats??ceiling;
    const issues=[];
    if(!room)issues.push(group.room?'Room record missing':'Room assignment missing');
    else if(capacity===null)issues.push('Room capacity missing');
    if(group.seats==null)issues.push(ceiling===null?'Group size missing':'Actual section count missing');
    if(room?.shared&&!Array.isArray(roomYearSetting_(saved,'blocked|'+scenario+'|'+term+'|'+room.id)))
      issues.push('Shared room availability unconfirmed');
    if(assigned.length!==1)issues.push(assigned.length?'Multiple teachers need review':'Teacher assignment missing');
    if(room?.teaching===false)issues.push('Room is marked non-teaching');
    if(capacity!==null&&seats!==null&&seats>capacity)issues.push(group.seats==null?'Below the 22-student planning ceiling':'Room is too small');
    if(manual)issues.push('Linked or fixed-slot lesson');
    const ids=[];
    if(!manual&&assigned.length===1&&room?.teaching!==false&&!(capacity!==null&&seats!==null&&seats>capacity)){
      for(let index=0;index<periods;index++){
        const id='preview-'+queue.length;
        ids.push(id);
        queue.push({id,title:course.label,type:'class',teachers:assigned,groups:[group.label],length:1,
          roomId:room?.id||'',day:null,start:null,locked:false,preference:'any'});
      }
    }
    rows.push({subject:course.label,group:group.label,periods,room:room?.name||'',capacity,
      seats:group.seats,ceiling,issues,ids});
  }
  const roomBlocks=new Map(rooms.map(room=>[room.id,new Set(roomYearSetting_(saved,'blocked|'+scenario+'|'+term+'|'+room.id)||[])]));
  const {retained,pending} = workingScheduleEntries_(year,term,saved,draft.entries);
  for (const entry of pending) {
    rows.push({subject:entry.title,group:entry.teachers.join(', '),periods:1,
      room:'',capacity:null,seats:null,ceiling:null,issues:[],ids:[entry.id]});
  }
  queue.push(...pending);
  const result=placeScheduleBlocks_({...draft,entries:[...retained,...queue]},false,roomBlocks);
  const placed=new Set(result.entries.filter(entry=>entry.day!==null).map(entry=>entry.id));
  return {students,rows:rows.map(({ids,...row})=>({...row,queued:ids.length,placed:ids.filter(id=>placed.has(id)).length})),
    queued:queue.length,placed:queue.filter(entry=>placed.has(entry.id)).length};
}

function scheduleDraftWrites_(key, draft, revision, compress = false) {
  let payload = JSON.stringify(draft);
  if (compress && payload.length > 2200) {
    const compressed = 'gzip:' + Utilities.base64Encode(
      Utilities.gzip(Utilities.newBlob(payload,'application/json')).getBytes());
    if (compressed.length < payload.length) payload = compressed;
  }
  const updates = {[key]:revision};
  let count = 0;
  for (let start = 0; start < payload.length;) {
    let end = Math.min(start + 2200,payload.length);
    // Keep a UTF-16 surrogate pair together when storing separate properties.
    if (end < payload.length && /[\uD800-\uDBFF]/.test(payload[end-1])) end--;
    updates[key+'|'+count++] = payload.slice(start,end);
    start = end;
  }
  updates[key+'|count'] = String(count);
  return updates;
}

function removeSupersededScheduleDraftChunks_(store, saved, updates, key) {
  const countKey = key+'|count';
  for (let index = Number(updates[countKey]); index < Number(saved[countKey] || 0); index++) {
    store.deleteProperty(key+'|'+index);
  }
}

function saveScheduleDraft(year, term, draft) {
  requireSchoolPlannerEditor_();
  const {draftId=''}=draft;
  const key = scheduleVariantKey_(year,term,draftId);
  const next = normalizeScheduleDraft_(draft);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties = PropertiesService.getScriptProperties(), saved = properties.getProperties();
    if(draftId&&!saved[key+'|name'])throw new Error('This draft was deleted. Choose another timetable.');
    const current = readScheduleDraft_(saved,key);
    if (current.revision!==draft.revision) throw new Error('This draft changed elsewhere. Reopen Scheduler before editing.');
    const protectedDraft=draftId&&(next.entries.some(entry=>entry.type==='class')||current.entries.some(entry=>entry.type==='class'));
    const hardPolicy=protectedDraft?timetableHardPolicy_(saved,year,term):null;
    if(hardPolicy){
      const issues=timetablePolicyOutputIssues_(next,hardPolicy,getScheduleDraft(year,term,draftId).catalog);
      if(issues.length)throw new Error('Fix the hard rules before saving: '+issues.slice(0,5).join(' '));
    }
    if(next.setup.rules?.length){
      const comparable={setup:next.setup,entries:current.entries.filter(entry=>entry.day!==null&&
        next.setup.days.some(day=>day.weekday===entry.day))};
      const previousIssues=timetableRequiredIssues_(comparable);
      const nextIssues=timetableRequiredIssues_(next);
      const changed=new Set(next.entries.filter(entry=>{
        const previous=current.entries.find(item=>item.id===entry.id);
        return !previous||['day','start','length','roomId','title'].some(key=>entry[key]!==previous[key])||
          JSON.stringify(entry.teachers)!==JSON.stringify(previous.teachers)||JSON.stringify(entry.groups)!==JSON.stringify(previous.groups);
      }).map(entry=>entry.id));
      for(const [issue,message] of nextIssues){
        if(changed.has(issue.split('|')[0])&&!previousIssues.has(issue))throw new Error('Required rule conflict: '+message);
      }
    }
    if(year===CONTINGENCY_PLAN)validateContingencyTimetable_(next,term,saved);
    const revision = Utilities.getUuid();
    const updates = scheduleDraftWrites_(key,next,revision,Boolean(draftId)||saved['SCHEDULE-storage-format']==='gzip');
    if(draftId&&saved[key+'|archive']&&!saved[key+'|count']){
      const payload=JSON.stringify({[key]:updates});
      const file=DriveApp.createFile('Periodic Table timetable draft '+year+' '+revision+'.json',payload,MimeType.PLAIN_TEXT);
      try{
        if(file.getBlob().getDataAsString()!==payload)throw Error('Drive did not verify the draft file.');
        properties.setProperties({[key]:revision,[key+'|archive']:file.getId()});
      }catch(error){
        file.setTrashed(true);
        throw error;
      }
    }else{
      properties.setProperties(updates);
      removeSupersededScheduleDraftChunks_(properties,saved,updates,key);
    }
    return {revision,...next,draftId,draftName:saved[key+'|name']||'',drafts:scheduleVariants_(saved,year,term)};
  } finally { lock.releaseLock(); }
}

function buildContingencyTimetable(term, revision) {
  const year=CONTINGENCY_PLAN, key=scheduleDraftKey_(year,term);
  const saved=PropertiesService.getScriptProperties().getProperties();
  const draft=readScheduleDraft_(saved,key);
  if(draft.revision!==revision)throw new Error('The Contingency draft changed elsewhere. Reopen Timetable.');
  const state=schoolYearState_(year,saved);
  if(!state.semesters)throw new Error('Open Contingency in Classes first to set up its staffing plan.');
  return saveScheduleDraft(year,term,{...draft,entries:bestContingencyEntries_(term,draft.setup,state,saved)});
}

function bestContingencyEntries_(term,setup,state,saved) {
  let entries=[],best=Infinity;
  for(let variant=0;variant<10;variant++){
    const result=planContingencyTimetable_(term,setup,state,saved,variant);
    const unfinished=result.reduce((sum,entry)=>sum+(entry.day===null?entry.length:0),0);
    if(unfinished<best){entries=result;best=unfinished;}
    if(!best)break;
  }
  return entries;
}

function rebuildContingencyLifeSkills() {
  const caller = Session.getActiveUser().getEmail();
  if (!caller || caller!==Session.getEffectiveUser().getEmail()) {
    throw new Error('The project owner must run this maintenance operation.');
  }
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties=PropertiesService.getScriptProperties();
    const saved=properties.getProperties(), year=CONTINGENCY_PLAN;
    const state=schoolYearState_(year,saved);
    const current=schoolYearState_(FIRST_ALLOCATION_YEAR,saved);
    const staff=contingencyTimetableStaff_(state);
    const updates={}, reports={};
    for(const term of ['S1','S2']){
      const sections=state.semesters[term];
      const life=sections.find(section=>section.id==='Life Skills');
      const incumbent='staff:13';
      const owned=life.groups.filter(group=>group.assigned.includes(incumbent));
      const keep=owned.find(group=>group.grade===7&&group.name==='4');
      if(!keep)throw new Error('Thushara’s Grade 7 Section 4 Life Skills allocation is missing.');
      const destinations=owned.filter(group=>group!==keep);
      if(destinations.length!==0&&destinations.length!==3)throw new Error('Review Thushara’s Life Skills assignments before rebuilding.');
      const occupied=new Set(life.groups.flatMap(group=>group.assigned));
      const previouslyListed=new Set(current.semesters[term].find(section=>section.id==='Life Skills')
        .groups.flatMap(group=>group.assigned));
      const leaders=new Set(sections.filter(section=>/subject leader/i.test(section.id))
        .flatMap(section=>section.groups.flatMap(group=>group.assigned)));
      const arabicTeam=new Set(sections.filter(section=>/^(Arabic|Arabic Social Studies|Islamic Studies)$/.test(section.id))
        .flatMap(section=>section.groups.flatMap(group=>group.assigned)));
      const loads=new Map();
      for(const section of sections)for(const group of effectiveGroups_(state,section,term)){
        if(!group.grade)continue;
        for(const teacher of group.assigned)loads.set(teacher,(loads.get(teacher)||0)+group.periods);
      }
      const candidates=life.teachers.filter(id=>staff.has(id)&&id.startsWith('staff:')&&!occupied.has(id)&&
        (!arabicTeam.has(id)||previouslyListed.has(id))&&(loads.get(id)||0)<27)
        .sort((a,b)=>Number(leaders.has(a))-Number(leaders.has(b))||
          (loads.get(a)||0)-(loads.get(b)||0)||staff.get(a).localeCompare(staff.get(b)));
      if(candidates.length<destinations.length)throw new Error('Too few eligible current teachers can take Thursday Period 1 in '+term+'.');
      const allocationKey=schoolYearSectionKey_(year,term,life.id);
      const overrides=JSON.parse(saved[allocationKey]||'{}');
      const changes=destinations.map((group,index)=>{
        const teacher=candidates[index];
        overrides[group.row]=[teacher];
        group.assigned=[teacher];
        return {grade:group.grade,section:group.name,teacher:staff.get(teacher),load:(loads.get(teacher)||0)+group.periods};
      });
      updates[allocationKey]=JSON.stringify(overrides);
      const pe=balanceContingencyPE_(term,state,staff,saved,updates);
      const key=scheduleDraftKey_(year,term), draft=readScheduleDraft_(saved,key);
      const next=normalizeScheduleDraft_({...draft,entries:bestContingencyEntries_(term,draft.setup,state,{...saved,...updates})});
      validateContingencyTimetable_(next,term,{...saved,...updates});
      Object.assign(updates,scheduleDraftWrites_(key,next,Utilities.getUuid(),saved['SCHEDULE-storage-format']==='gzip'));
      const unplaced=next.entries.filter(entry=>entry.day===null).map(({title,groups,length,issue})=>({title,groups,length,issue}));
      const placedLoads=new Map();
      for(const entry of next.entries)if(entry.day!==null&&entry.type==='class'){
        for(const teacher of entry.teachers)placedLoads.set(teacher,(placedLoads.get(teacher)||0)+entry.length);
      }
      reports[term]={changes,pe,unplaced,highestLoad:Math.max(...placedLoads.values()),
        lifeSkills:next.entries.filter(entry=>entry.title==='Life Skills'&&entry.locked).length,
        provisionalPE:next.entries.filter(entry=>entry.issue==='PE resource and High School availability unconfirmed')
          .reduce((total,entry)=>total+entry.length,0)};
    }
    properties.setProperties(updates);
    for (const term of ['S1','S2']) {
      removeSupersededScheduleDraftChunks_(properties,saved,updates,scheduleDraftKey_(year,term));
    }
    console.log(JSON.stringify(reports));
    return reports;
  } finally {
    lock.releaseLock();
  }
}

function balanceContingencyPE_(term,state,staff,saved,updates) {
  const section=state.semesters[term].find(row=>row.id==='PE');
  const groups=effectiveGroups_(state,section,term);
  const replacement='contingency:pe', donors=['staff:5','staff:26'];
  const periods=(id,grade)=>groups.filter(group=>group.assigned.includes(id)&&(!grade||group.grade===grade))
    .reduce((total,group)=>total+group.periods,0);
  const key=schoolYearSectionKey_(CONTINGENCY_PLAN,term,section.id);
  const overrides=JSON.parse(saved[key]||'{}');
  const changes=[];
  for(const [donor,target] of [['staff:5',20],['staff:26',22]])while(periods(donor)>target){
    const candidates=groups.filter(group=>group.periods===2&&group.assigned.length===1&&
      group.assigned[0]===donor&&splitPair_(section,group)&&
      !groups.some(other=>splitPair_(section,other)===splitPair_(section,group)&&other.assigned.includes(replacement)));
    candidates.sort((a,b)=>periods(replacement,b.grade)-periods(replacement,a.grade)||
      periods(donor,a.grade)-periods(donor,b.grade)||a.grade-b.grade||Number(a.name)-Number(b.name));
    const group=candidates[0];
    if(!group)throw new Error('No whole two-period PE group can move from '+staff.get(donor)+' in '+term+'.');
    group.assigned=[replacement];
    overrides[group.row]=group.assigned;
    changes.push({from:staff.get(donor),grade:group.grade,group:coverGradeGroup_('PE',group)});
  }
  updates[key]=JSON.stringify(overrides);
  return {changes,loads:[replacement,...donors].map(id=>[staff.get(id),periods(id)])};
}

function contingencyTimetableStaff_(state) {
  const scenarioStaff=new Set(['contingency:english-backfill','contingency:pe','science:yasmine']);
  return new Map((state.teachers||[]).filter(t=>scenarioStaff.has(t.id)||
    (/^staff:\d+$/.test(t.id)&&!['staff:15','staff:27'].includes(t.id))).map(t=>[t.id,t.name]));
}

function contingencyContactLimits_(term,state,saved) {
  const leaders=new Set(state.semesters[term].filter(section=>section.id==='Subject Leader')
    .flatMap(section=>section.groups.flatMap(group=>group.assigned)));
  const approved=JSON.parse(saved['CONTINGENCY-contact-exceptions|'+term]||'{}');
  return new Map([...contingencyTimetableStaff_(state)].map(([id,name])=>
    [scheduleTeacherKey_(name),leaders.has(id)?22:Math.max(27,Number(approved[id])||27)]));
}

function validateContingencyTimetable_(draft,term,saved) {
  const limits=contingencyContactLimits_(term,schoolYearState_(CONTINGENCY_PLAN,saved),saved);
  const loads=new Map();
  const periods=new Map(draft.setup.days.map(day=>[day.weekday,schedulePeriods_(draft.setup,day)]));
  for(const entry of draft.entries){
    if(entry.day===null)continue;
    if(entry.title==='Life Skills'&&(entry.day!==4||entry.start!=='p1'||!entry.locked)){
      throw new Error('Contingency Life Skills must be locked to Thursday Period 1.');
    }
    for(const teacher of entry.teachers){
      const key=scheduleTeacherKey_(teacher);
      if(!limits.has(key))throw new Error(teacher+' is outside the Contingency roster.');
      if(entry.type!=='class')continue;
      const load=(loads.get(key)||0)+entry.length;
      if(load>limits.get(key))throw new Error(teacher+' would exceed '+limits.get(key)+' teaching and Life Skills periods.');
      loads.set(key,load);
    }
    const blocked=roomYearSetting_(saved,'blocked|one|'+term+'|'+entry.roomId)||[];
    const span=scheduleSpan_(periods.get(entry.day)||[],entry.start,entry.length);
    if(span.some(slot=>blocked.includes(entry.day+':'+slot.id)))throw new Error(entry.title+' uses a room that is unavailable at that time.');
  }
}

function planContingencyTimetable_(term, setup, state, saved, variant=0) {
  const staff=contingencyTimetableStaff_(state);
  const limits=contingencyContactLimits_(term,state,saved);
  const {catalog}=scheduleContingencyRooms_(saved);
  const occupied=new Set(), roomBookings=new Map(), loads=new Map(), placementCount=new Map();
  const days=setup.days.map(day=>[day.weekday,schedulePeriods_(setup,day)]);
  const bundles=new Map();
  const roomsBySubject={
    'Arabic Social Studies':['m21'],'Islamic Studies':['m20','m21'],'Social Studies English':['m14'],
    Arabic:['m16','m17','m18','m19'],English:['m10','m11','m12','m13'],
    Maths:['m1','m2','m3','m8','m9'],Science:['m4','m5','m6','m7'],
    STEM:['stem'],'Design/Digital Technology':['m22','stem'],
    'Visual Art':['art-k','art-f'],Drama:['m15'],Music:['music']
  };
  const classroom=(subject,grade,group)=>{
    const key=[term,subject,grade,group.name].join('|');
    return saved['ROOM-assignment|one|'+key]??saved['ROOM-assignment|current|'+key]??PUBLISHED_ROOM_ASSIGNMENTS[key]??'';
  };
  let id=0;
  for(const section of state.semesters[term])for(const group of effectiveGroups_(state,section,term)){
    if(!group.grade)continue;
    const subject=section.id, grade=group.grade;
    const rotation=!group.subjectGroup&&['Drama','Music'].includes(subject);
    const split=!group.subjectGroup&&!group.members&&(subject==='PE'||subject==='Visual Art'&&grade>6);
    const lane=({'Drama':'A','Music':'B','Maths Essential':'B','Maths Enriched':'A'})[subject]||'';
    const labels=(group.members||[group.name]).map(name=>'Grade '+grade+' '+coverGradeGroup_(subject,{...group,name,members:undefined})+
      (group.subjectGroup?'':lane));
    const sectionName=group.name.slice(rotation?1:0,split?-1:undefined);
    const paired=rotation?'Music and Drama':split?subject:'';
    const length=grade>6&&(rotation||subject==='Visual Art')&&group.periods%2===0?2:1;
    const preferred=classroom(subject,grade,group);
    const subjects=subject.startsWith('Maths ')?'Maths':subject;
    const available=subject==='PE'?[...catalog.values()].filter(room=>room.subject==='PE'&&room.id!=='gym-published'&&
      Array.isArray(roomYearSetting_(saved,'blocked|one|'+term+'|'+room.id))).map(room=>room.id):
      [preferred,...(roomsBySubject[subjects]||[])].filter(Boolean);
    if(subject==='PE')available.push('gym-published');
    const needsRoom=subject!=='Life Skills'||Boolean(preferred);
    const seats=group.seats??(rotation||split||lane&&/^Maths /.test(subject)?11:22);
    const rooms=[...new Set(available)].filter(room=>catalog.has(room)&&catalog.get(room).teaching!==false&&
      (catalog.get(room).capacity==null||catalog.get(room).capacity>=seats));
    if(!needsRoom)rooms.push('');
    const teachers=[...new Set(group.assigned)].filter(teacher=>staff.has(teacher)).map(teacher=>staff.get(teacher));
    const baseline=PUBLISHED_GROUP_SLOTS[[term,subject,grade,group.name].join('|')]||[];
    for(let n=0;n<group.periods/length;n++){
      const pair=[paired,grade,sectionName,n].join('|');
      const key=paired?pair:'single-'+id;
      const entry={id:'cont-'+term+'-'+id++,title:subject,type:'class',teachers,groups:labels,
        length,day:null,start:null,locked:false,preference:'any',roomId:''};
      const plan={entry,rooms,baseline:baseline[n*length],paired};
      if(!bundles.has(key))bundles.set(key,[]);
      bundles.get(key).push(plan);
    }
  }
  const order=(seed)=>{let x=(seed+1)*2654435761^variant*1597334677;x=Math.imul(x^(x>>>16),2246822507);return (x^(x>>>13))>>>0;};
  const jobs=[...bundles.values()].sort((a,b)=>
    Number(b[0].entry.title==='Life Skills')-Number(a[0].entry.title==='Life Skills')||
    Math.min(...a.map(x=>x.rooms.length))-Math.min(...b.map(x=>x.rooms.length))||
    b.length-a.length||b[0].entry.length-a[0].entry.length||
    (variant?order(Number(a[0].entry.id.split('-').at(-1)))-order(Number(b[0].entry.id.split('-').at(-1))):0));
  const roomKey=(room,day,slot)=>[room,day,slot].join('|');
  const blocked=new Map([...catalog.keys()].map(room=>[room,new Set(roomYearSetting_(saved,'blocked|one|'+term+'|'+room)||[])]));
  const result=[];
  for(const job of jobs){
    const additions=new Map();
    for(const {entry} of job)for(const name of entry.teachers)additions.set(name,(additions.get(name)||0)+entry.length);
    const over=[...additions].filter(([name,count])=>(loads.get(name)||0)+count>limits.get(scheduleTeacherKey_(name)))
      .map(([name])=>name+' ('+limits.get(scheduleTeacherKey_(name))+')');
    let issue=job.some(({entry})=>entry.teachers.length!==1)?'No single eligible teacher assigned':
      over.length?'Contact limit: '+over.join(', '):'';
    let compatibleTime=false;
    const choices=[];
    if(!issue)for(const [day,periods] of days)for(const [index,period] of periods.entries()){
      if(job[0].entry.title==='Life Skills'&&(day!==4||period.id!=='p1'))continue;
      const spans=job.map(({entry})=>scheduleSpan_(periods,period.id,entry.length));
      if(spans.some(span=>!span.length))continue;
      const keys=job.flatMap(({entry},i)=>scheduleBusyKeys_(entry,day,spans[i]));
      if(keys.some(key=>occupied.has(key))||new Set(keys).size!==keys.length)continue;
      compatibleTime=true;
      const rooms=[];
      const chooseRoom=i=>{
        if(i===job.length)return true;
        const {entry}=job[i];
        for(const room of job[i].rooms){
          const placed={...entry,roomId:room};
          if(room&&spans[i].some(block=>blocked.get(room)?.has(day+':'+block.id)||
            (roomBookings.get(roomKey(room,day,block.id))||[]).some(other=>scheduleRoomConflict_(placed,other))))continue;
          if(rooms.some((selected,j)=>selected===room&&scheduleRoomConflict_(placed,{...job[j].entry,roomId:selected})))continue;
          rooms.push(room);
          if(chooseRoom(i+1))return true;
          rooms.pop();
        }
        return false;
      };
      if(!chooseRoom(0))continue;
      const baselineCost=job.reduce((sum,item)=>sum+(item.baseline===day*8+index?0:2),0);
      const repeats=job.reduce((sum,{entry})=>sum+(placementCount.get([entry.title,...entry.groups,day].join('|'))||0),0);
      choices.push({day,period,spans,keys,rooms,score:baselineCost+repeats*4+(variant?order(day*60+index)/2**32:0)});
    }
    choices.sort((a,b)=>a.score-b.score);
    const choice=choices[0];
    if(!choice){
      issue=issue||(!job.every(x=>x.rooms.length)||compatibleTime?'No verified room fits or is available':'No common teacher/class slot');
      result.push(...job.map(({entry})=>({...entry,issue})));
      continue;
    }
    choice.keys.forEach(key=>occupied.add(key));
    for(const [name,count] of additions)loads.set(name,(loads.get(name)||0)+count);
    job.forEach(({entry},index)=>{
      const roomId=choice.rooms[index],placed={...entry,roomId,day:choice.day,start:choice.period.id,
        locked:entry.title==='Life Skills'};
      const countKey=[entry.title,...entry.groups,choice.day].join('|');
      placementCount.set(countKey,(placementCount.get(countKey)||0)+1);
      for(const block of choice.spans[index]){
        const key=roomKey(roomId,choice.day,block.id);
        const bookings=roomBookings.get(key)||[];
        bookings.push(placed);
        roomBookings.set(key,bookings);
      }
      if(roomId==='gym-published')placed.issue='PE resource and High School availability unconfirmed';
      if(!roomId)placed.issue='Room unconfirmed';
      result.push(placed);
    });
  }
  return repairContingencyTimetable_(jobs,result,days,blocked,limits);
}

function repairContingencyTimetable_(jobs, entries, days, blocked, limits) {
  const byId=new Map(entries.map(entry=>[entry.id,entry]));
  const placed=new Map(), occupancy=new Map(), weekly=new Map();
  const slotKey=(room,day,slot)=>[room,day,slot].join('|');
  const add=(job,choice)=>{
    if(!choice)return;
    placed.set(job,choice);
    for(const key of choice.keys)occupancy.set(key,job);
  };
  const remove=job=>{
    const choice=placed.get(job);
    if(choice)for(const key of choice.keys)occupancy.delete(key);
    placed.delete(job);
    return choice;
  };
  const candidates=(job,only)=>{
    const options=[];
    for(const [day,periods] of days)for(const period of periods){
      if(job[0].entry.title==='Life Skills'&&(day!==4||period.id!=='p1'))continue;
      if(only&&(day!==only.day||period.id!==only.start))continue;
      const spans=job.map(({entry})=>scheduleSpan_(periods,period.id,entry.length));
      if(spans.some(span=>!span.length))continue;
      const resources=job.flatMap(({entry},i)=>scheduleBusyKeys_(entry,day,spans[i]));
      if(new Set(resources).size!==resources.length)continue;
      const pick=(i,rooms)=>{
        if(i===job.length){
          const keys=new Set(resources);
          rooms.forEach((room,j)=>{
            if(!room||room==='gym-published')return;
            for(const block of spans[j]){
              keys.add('room|'+slotKey(room,day,block.id));
            }
          });
          options.push({day,start:period.id,rooms,keys:[...keys]});
          return;
        }
        const choices=only?[byId.get(job[i].entry.id).roomId]:job[i].rooms;
        for(const room of choices){
          if(room&&spans[i].some(block=>blocked.get(room)?.has(day+':'+block.id)))continue;
          if(rooms.some((picked,j)=>picked===room&&scheduleRoomConflict_({...job[i].entry,roomId:room},{...job[j].entry,roomId:picked})))continue;
          pick(i+1,[...rooms,room]);
        }
      };
      pick(0,[]);
    }
    return options;
  };
  for(const job of jobs){
    const first=byId.get(job[0].entry.id);
    if(first.day===null)continue;
    add(job,candidates(job,first)[0]);
    for(const {entry} of job)for(const name of entry.teachers)weekly.set(name,(weekly.get(name)||0)+entry.length);
  }
  const cache=new Map();
  const optionsFor=job=>{
    if(!cache.has(job))cache.set(job,candidates(job));
    return cache.get(job);
  };
  const missing=jobs.filter(job=>!placed.has(job)&&job.every(({entry})=>entry.teachers.length===1));
  for(const job of missing){
    const needs=new Map();
    for(const {entry} of job)for(const name of entry.teachers)needs.set(name,(needs.get(name)||0)+entry.length);
    if([...needs].some(([name,length])=>(weekly.get(name)||0)+length>limits.get(scheduleTeacherKey_(name))))continue;
    const trail=[];
    const change=(target,choice)=>{trail.push([target,remove(target)]);add(target,choice);};
    const undo=point=>{
      while(trail.length>point){const [target,choice]=trail.pop();remove(target);add(target,choice);}
    };
    let budget=360;
    const fit=(target,protectedJobs,depth)=>{
      if(--budget<0)return false;
      const choices=optionsFor(target).map(choice=>({choice,blockers:[...new Set(choice.keys.map(key=>occupancy.get(key)).filter(Boolean))]}))
        .filter(({blockers})=>blockers.length<=Math.min(depth,2)&&!blockers.some(blocker=>protectedJobs.has(blocker)));
      choices.sort((a,b)=>a.blockers.length-b.blockers.length);
      for(const {choice,blockers} of choices){
        if(budget<0)return false;
        const point=trail.length;
        blockers.forEach(blocker=>change(blocker,null));
        change(target,choice);
        const nextProtected=new Set([...protectedJobs,target]);
        if(blockers.every(blocker=>fit(blocker,nextProtected,depth-1)))return true;
        undo(point);
      }
      return false;
    };
    if(fit(job,new Set(),5))for(const [name,length] of needs)weekly.set(name,(weekly.get(name)||0)+length);
  }
  return jobs.flatMap(job=>{
    const choice=placed.get(job);
    return job.map(({entry},i)=>{
      if(!choice)return byId.get(entry.id);
      const roomId=choice.rooms[i],placedEntry={...entry,roomId,day:choice.day,start:choice.start,
        locked:entry.title==='Life Skills'};
      if(roomId==='gym-published')placedEntry.issue='PE resource and High School availability unconfirmed';
      if(!roomId)placedEntry.issue='Room unconfirmed';
      return placedEntry;
    });
  });
}

function scheduleContingencyRooms_(saved) {
  const catalog=new Map(defaultRooms_().map(room=>[room.id,room]));
  for(const [key,value] of Object.entries(saved))if(key.startsWith('ROOM-resource|')){
    const room=JSON.parse(value);
    catalog.set(room.id,{...catalog.get(room.id),...room});
  }
  return {catalog};
}

function buildMasterSemesterOne(revision) {
  const year=2026, term='S1';
  const draft=getScheduleDraft(year,term);
  if(draft.revision!==revision)throw new Error('The draft changed elsewhere. Reopen Timetable and try again.');
  const saved = PropertiesService.getScriptProperties().getProperties();
  const state = schoolYearState_(year,saved);
  const sections = state.semesters[term];
  const entries=masterSemesterOne_(draft.setup).map(entry => {
    const section = sections.find(item => item.label === entry.title);
    return section ? relabelLegacyPlanningEntry_(entry,section,state,saved,year,term) : entry;
  });
  const signature=entry=>JSON.stringify([entry.planningSource?.title || entry.title,entry.day,entry.start,entry.length,
    [...entry.groups].sort(),entry.teachers.map(scheduleTeacherKey_).sort()]);
  const published=new Set(entries.map(signature));
  const existing=new Map(draft.entries.map(entry=>[signature(entry),entry]));
  const extras=draft.entries.filter(entry=>!published.has(signature(entry)));
  const matched=entries.map(entry=>{
    const prior=existing.get(signature(entry));
    return prior?{...entry,id:prior.id,locked:prior.locked}:entry;
  });
  const result=saveScheduleDraft(year,term,{revision,setup:draft.setup,entries:[...matched,...extras]});
  return {...result,masterEntries:matched.length,retainedEntries:extras.length};
}

const MASTER_S1_DUTIES = [["Subject Leader","A. Rasool, Jameela",0,"m19"],["Student Activity/Program Coordinator","A. Rasool, Jameela",1,"m19"],["Subject Leader","A. Rasool, Jameela",16,"m19"],["Arabic Reading Challenge","A. Rasool, Jameela",17,"m19"],["Student Activity/Program Coordinator","A. Rasool, Jameela",19,"m19"],["Subject Leader","A. Rasool, Jameela",28,"m19"],["Student Activity/Program Coordinator","A. Rasool, Jameela",29,"m19"],["Subject Leader","A. Rasool, Jameela",33,"m19"],["Subject Leader","A. Rasool, Jameela",36,"m19"],["Math Coordinator","Merabi, Khaled",1,"admin141"],["Math Coordinator","Merabi, Khaled",2,"admin141"],["Subject Leader","Merabi, Khaled",3,"m1"],["Data Analysis - Admin","Merabi, Khaled",4,"admin141"],["Math Coordinator","Merabi, Khaled",8,"admin141"],["Data Analysis - Admin","Merabi, Khaled",9,"admin141"],["Subject Leader","Merabi, Khaled",10,"m1"],["Data Analysis - Admin","Merabi, Khaled",16,"admin141"],["Math Coordinator","Merabi, Khaled",18,"admin141"],["Subject Leader","Merabi, Khaled",19,"m1"],["Math Coordinator","Merabi, Khaled",25,"admin141"],["Subject Leader","Merabi, Khaled",27,"m1"],["Math Coordinator","Merabi, Khaled",34,"admin141"],["Subject Leader","Merabi, Khaled",36,"m1"],["Data Analysis - Admin","Merabi, Khaled",37,"admin141"],["Subject Leader","Chaaban, Layal",0,"m7"],["Subject Leader","Chaaban, Layal",10,"m7"],["Subject Leader","Chaaban, Layal",16,"m7"],["Subject Leader","Chaaban, Layal",24,"m7"],["Subject Leader","Chaaban, Layal",37,"m7"],["RAIL","Kilani, Fatima",8,""],["RAIL","Kilani, Fatima",38,""],["Common Planning Time","Kilani, Farah",33,""],["Common Planning Time","Kilani, Farah",35,""],["Common Planning Time","Domingues, Filipa",33,""],["Common Planning Time","Domingues, Filipa",35,""],["Subject Leader","Pearson, Amy Louise",3,"m10"],["Subject Leader","Pearson, Amy Louise",10,"m10"],["Subject Leader","Pearson, Amy Louise",19,"m10"],["Subject Leader","Pearson, Amy Louise",27,"m10"],["Subject Leader","Pearson, Amy Louise",34,"m10"]];

function masterSemesterOne_(setup) {
  const [names, subjects, timetable]=PUBLISHED_TIMETABLE;
  const periods=new Map(setup.days.map(day=>[day.weekday,schedulePeriods_(setup,day)]));
  const make=(title,type,people,groups,roomId,slot,id)=> {
    const day=Math.floor(slot/8), start=periods.get(day)?.[slot%8]?.id;
    return {id,title,type,teachers:people,groups,roomId,day:start?day:null,start:start||null,
      length:1,preference:'any',locked:false};
  };
  const room21=new Set(timetable.S1.filter(([grade,,subject])=>grade===8&&
    ['Arabic Social Studies','Islamic Studies'].includes(subjects[subject]))
    .flatMap(([grade,group,subject])=>PUBLISHED_GROUP_SLOTS[['S1',subjects[subject],grade,group].join('|')]||[]));
  const entries=timetable.S1.flatMap(([grade,group,index,teacher],row)=>{
    if(!grade)return [];
    const subject=subjects[index],key=['S1',subject,grade,group].join('|');
    const lane={'Drama':'A','Music':'B','Maths Enriched':'A','Maths Essential':'B'}[subject]||'';
    const label='Grade '+grade+' '+coverGradeGroup_(subject,{name:group,grade})+lane;
    const blocks=[];
    for(const slot of [...(PUBLISHED_GROUP_SLOTS[key]||[])].sort((a,b)=>a-b)){
      const room=subject==='Arabic Social Studies'&&grade<8&&room21.has(slot)?'':
        subject==='Life Skills'&&grade===8&&group==='4'?'m21':PUBLISHED_ROOM_ASSIGNMENTS[key]||'';
      const entry=make(subject,'class',[iqraDisplayName_(names[teacher])],[label],room,slot,'master-s1-'+row+'-'+slot);
      if(entry.day===null)throw new Error('The bell schedule has no slot for '+subject+' · '+label+'.');
      const previous=blocks.at(-1),dayPeriods=periods.get(entry.day);
      const span=previous?.day===entry.day&&previous.roomId===room?
        scheduleSpan_(dayPeriods,previous.start,previous.length+1):[];
      if(span.length&&span.at(-1).id===entry.start)previous.length++;
      else blocks.push(entry);
    }
    return blocks;
  });
  for (const [index,[title,teacher,slot,room]] of MASTER_S1_DUTIES.entries()) {
    const parallel = title==='Common Planning Time' && entries.find(entry=>entry.title===title&&
      entry.day===Math.floor(slot/8)&&entry.start===periods.get(entry.day)?.[slot%8]?.id);
    if(parallel){parallel.teachers.push(teacher);continue;}
    entries.push(make(title,title==='Common Planning Time'?'planning':'meeting',[teacher],[],room,slot,'master-s1-duty-'+index));
  }
  return entries;
}



// Teacher Cover workflow and shared cover workbook.

function analyseDraftSetupRules_(draft){
  const setup=draft.setup||{}, rules=normalizeTimetableRules_(setup.rules,setup).filter(rule=>rule.mode!=='flexible');
  const days=new Map(setup.days.map(day=>[day.weekday,schedulePeriods_(setup,day)]));
  const placed=new Map(), checks=[];
  const result=(rule,penalty,reference,status=penalty?'miss':'pass')=>checks.push({
    mode:rule.mode,kind:rule.kind,weight:rule.weight,reference,status,penalty,detail:timetableRuleLabel_(rule)
  });
  for(const entry of draft.entries){
    if(entry.day==null)continue;
    const slots=days.get(entry.day)||[], index=slots.findIndex(slot=>slot.id===entry.start);
    if(index<0||!Number.isInteger(entry.length)||entry.length<1||index+entry.length>slots.length)continue;
    const entrySpan=slots.slice(index,index+entry.length), list=placed.get(entry.day)||[];
    list.push({entry,span:entrySpan,final:entrySpan.at(-1)===slots.at(-1)});placed.set(entry.day,list);
  }
  const entries=[...placed.values()].flat();
  for(const rule of rules){
    const matched=entries.filter(item=>timetableRuleMatches_(rule,item.entry));
    if(!matched.length){result(rule,0,timetableRuleLabel_(rule),'unverified');continue;}
    if(rule.kind==='pattern'){
      const groups=new Map();
      for(const item of matched)for(const group of item.entry.groups){
        const list=groups.get(group)||[];list.push(item);groups.set(group,list);
      }
      for(const [group,rows] of groups){
        const singles=rows.filter(item=>item.span.length===1).length;
        const doubles=rows.filter(item=>item.span.length===2&&(!rule.across||item.span[0].run!==item.span[1].run)).length;
        result(rule,Math.abs(rule.singles-singles)+Math.abs(rule.doubles-doubles)+rows.filter(item=>item.span.length>2).length,group);
      }
      continue;
    }
    for(const item of matched){
      const {entry,span}=item, day=entry.day;
      const remaining=new Map(placed);
      remaining.set(day,placed.get(day).filter(other=>other!==item));
      const cost=timetableRuleCost_(rule,entry,day,days.get(day),span,remaining,setup);
      result(rule,cost,entry.title+' · '+(entry.groups.join(', ')||entry.teachers.join(', '))+' · '+SCHEDULE_DAYS[day]+' '+entry.start.toUpperCase());
    }
  }
  const hard=checks.filter(row=>row.mode==='locked'||row.mode==='required');
  const preferences=checks.filter(row=>row.mode==='preferred');
  return {hard,preferences,penalty:preferences.reduce((n,row)=>n+row.penalty*row.weight,0)};
}

function checkTimetableSetupRuleOptions(options){
  requireSchoolPlannerEditor_();
  if(!Array.isArray(options)||!options.length||options.length>3||options.some(pair=>!Array.isArray(pair)||!pair.length||pair.length>2||
    pair.some(draft=>!draft?.setup||!Array.isArray(draft.entries)||draft.entries.length>1000)))
    throw new Error('Choose up to three timetable options to analyse.');
  return options.map(pair=>pair.map(analyseDraftSetupRules_));
}
