function requirePlanTransferOwner_(){
  requireSchoolPlannerEditor_();
  const caller=Session.getActiveUser().getEmail();
  if(!caller||caller.toLowerCase()!==Session.getEffectiveUser().getEmail().toLowerCase())
    throw new Error('The portal owner must export or import a school-year plan.');
}

function planTransferRecord_(key,year){
  const parts=key.split('|');
  if(['SCHEDULE-year-limits','AY-link','AY-setup','AY-structure','AY-roster','AY-classes','AY-eligibility','AY-rows',
    'AY-combinations','AY-subject-groups','AY-working-group','AY-pitch-duty','AY-duty-locations',
    'AY-pickup-locations','ROOM-resource','ROOM-assignment','RESOURCE-staff'].includes(parts[0]))
    return parts[1]===String(year);
  return parts[0]==='ANALYTICS'&&['size','blocked','enrollment','cap'].includes(parts[1])&&parts[2]===String(year);
}

function planTransferMainKey_(key,year){
  const [kind,scope,term,part,...rest]=key.split('|');
  return kind==='SCHEDULE'&&scope===String(year)&&/^S[1-9]\d?$/.test(term||'')&&!rest.length&&
    (part===undefined||/^(?:count|archive|\d+)$/.test(part));
}

function planTransferRecords_(saved,year,includeMain=false){
  return Object.fromEntries(Object.entries(saved).filter(([key])=>planTransferRecord_(key,year)||
    includeMain&&(planTransferMainKey_(key,year)||key==='SCHEDULE-classes-room-defaults|'+year))
    .sort(([a],[b])=>a.localeCompare(b)));
}

function planTransferHash_(value){
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,value));
}

function planTransferClassShape_(state){
  return planTransferCanonicalClasses_(Object.fromEntries(Object.entries(state.semesters||{}).map(([term,subjects])=>
    [term,subjects.map(subject=>[subject.id,subject.groups.map(group=>
      [group.row,group.grade,group.name,group.periods,group.assigned,group.members||[]])])])));
}

function planTransferCanonicalClasses_(semesters){
  return Object.fromEntries(Object.entries(semesters).map(([term,subjects])=>[term,subjects.map(([subject,groups])=>
    [subject,groups.filter(([,grade,,,assigned])=>grade||assigned.length)
      .map(([row,grade,name,periods,assigned,members])=>[row,grade,name,periods,[...assigned].sort(),[...members].sort()])
      .sort((a,b)=>String(a[0]).localeCompare(String(b[0])))])
    .sort((a,b)=>a[0].localeCompare(b[0]))]));
}

function exportSchoolYearPlan(year){
  requirePlanTransferOwner_();
  const saved=PropertiesService.getScriptProperties().getProperties();
  const state=schoolYearState_(year,saved), terms=schoolTermIds_(state.structure);
  if(!state.semesters)throw new Error('Set up this school year before exporting.');
  const plan={version:1,year,records:planTransferRecords_(saved,year),
    classes:planTransferClassShape_(state),mains:{},roomDefaults:null,buildPolicies:{}};
  for(const term of terms){
    const policy=timetableHardPolicy_(saved,year,term);
    if(policy)plan.buildPolicies[term]=policy;
    const draft=readScheduleDraft_(saved,scheduleVariantKey_(year,term,''));
    if(!draft.revision||!draft.entries.length)throw new Error('Save a Main Timetable for '+term+' before exporting.');
    plan.mains[term]={setup:draft.setup,entries:draft.entries};
  }
  const file=saved['SCHEDULE-classes-room-defaults|'+year];
  if(file)plan.roomDefaults=JSON.parse(DriveApp.getFileById(file).getBlob().getDataAsString());
  return JSON.stringify(plan);
}

function importTimetableBuildSetup(year,raw){
  requirePlanTransferOwner_();
  if(typeof raw!=='string'||raw.length>4000000)throw Error('Choose a plan file under 4 MB.');
  const plan=JSON.parse(raw);
  if(plan.version!==1||String(plan.year)!==String(year)||Number(year)<=FIRST_ALLOCATION_YEAR)
    throw Error('Choose a setup export for the selected planning year.');
  const lock=LockService.getScriptLock();lock.waitLock(10000);
  try{
    const store=PropertiesService.getScriptProperties(),saved=store.getProperties();
    const state=schoolYearState_(year,saved),terms=schoolTermIds_(state.structure);
    if(!plan.classes||JSON.stringify(planTransferCanonicalClasses_(plan.classes))!==JSON.stringify(planTransferClassShape_(state)))
      throw Error('Classes differ between the export and this year. Reconcile the allocations before importing build rules.');
    if(terms.length<2||terms.some(term=>!plan.buildPolicies?.[term]))
      throw Error('The export must include validated build rules for every semester.');
    const payloads={};
    for(const term of terms){
      const policy=plan.buildPolicies[term],source=plan.mains?.[term];
      if(!source?.entries?.length||!policy.bells||!policy.rooms||!policy.linked||!policy.seats||!Array.isArray(policy.meetings)||
        !Array.isArray(policy.coreSubjects)||!Array.isArray(policy.contactResponsibilities)||!Array.isArray(policy.mathsSubjects)||
        !Array.isArray(policy.afterMathsSlots))throw Error(term+' is missing build setup or its validation timetable.');
      const draft=getScheduleDraft(year,term,'');
      const accepted=normalizeScheduleDraft_(source);
      const meetings=accepted.entries.filter(entry=>entry.type!=='class');
      const identity=entry=>JSON.stringify([entry.id,entry.title,entry.type,entry.length,entry.roomId||'',
        entry.teachers.map(scheduleTeacherKey_).sort()]);
      const expected=new Set(policy.meetings.map(identity));
      const present=new Set(meetings.map(identity));
      const omitted=policy.meetings.filter(entry=>!present.has(identity(entry)));
      if(meetings.some(entry=>!expected.has(identity(entry))||entry.day==null)||
        omitted.some(entry=>entry.title!=='RAIL · RAIL OG')||
        (omitted.length&&meetings.filter(entry=>entry.title==='RAIL · RAIL OG').length!==1))
        throw Error(term+' · The validation timetable has different commitments or attendees.');
      const {rules,linkFamilies,subjectLinks,mathsLinks,mathsCutoffEnabled}=accepted.setup;
      const validated={...policy,meetings,setupRules:rules,
        linkedSetup:{linkFamilies,subjectLinks,mathsLinks,mathsCutoffEnabled}};
      const issues=timetablePolicyOutputIssues_(accepted,validated,draft.catalog);
      if(issues.length)throw Error(term+' · '+issues[0]);
      payloads['SCHEDULE-hard-policy|'+year+'|'+term]=validated;
    }
    if(plan.roomDefaults)payloads['SCHEDULE-classes-room-defaults|'+year]=plan.roomDefaults;
    const writes={},files=[];
    try{
      for(const [key,payload] of Object.entries(payloads)){
        const data=JSON.stringify(payload),file=DriveApp.createFile('Timetable Setup '+key+'.json',data,MimeType.PLAIN_TEXT);
        files.push(file);
        if(file.getBlob().getDataAsString()!==data)throw Error('Drive could not verify the build setup.');
        writes[key]=file.getId();
      }
      store.setProperties(writes);
    }catch(error){
      for(const key of Object.keys(writes)){
        if(Object.hasOwn(saved,key))store.setProperty(key,saved[key]);else store.deleteProperty(key);
      }
      for(const file of files)file.setTrashed(true);
      throw error;
    }
    return {terms};
  }finally{lock.releaseLock();}
}

function planTransferInspect_(year,raw,saved){
  if(typeof raw!=='string'||raw.length>4000000)throw new Error('Choose a plan file under 4 MB.');
  const plan=JSON.parse(raw);
  if(plan.version!==1||String(plan.year)!==String(year)||!plan.records||!plan.mains||!plan.classes)
    throw new Error('This file does not contain a plan for the selected school year.');
  if(Number(year)<=FIRST_ALLOCATION_YEAR)throw new Error('Choose a planning year after the base year.');
  const before=planTransferRecords_(saved,year,true);
  const after={...saved};
  for(const key of Object.keys(before))delete after[key];
  for(const [key,value] of Object.entries(plan.records)){
    if(!planTransferRecord_(key,year)||typeof value!=='string'||Utilities.newBlob(value).getBytes().length>8500)
      throw new Error('The file contains an unsupported setup record.');
    if(key.startsWith('ROOM-assignment|')){
      if(value&&!/^[\w-]{1,100}$/.test(value))throw new Error('The file has an invalid room assignment.');
    }else if(!key.startsWith('AY-link|'))JSON.parse(value);
    after[key]=value;
  }
  const state=schoolYearState_(year,after), terms=schoolTermIds_(state.structure);
  if(planTransferHash_(JSON.stringify(planTransferClassShape_(state)))!==
    planTransferHash_(JSON.stringify(planTransferCanonicalClasses_(plan.classes))))
    throw new Error('The Classes allocations differ on this portal. Check the existing year structure and roster before importing.');
  if(Object.keys(plan.mains).length!==terms.length||terms.some(term=>!plan.mains[term]))
    throw new Error('The plan needs a Main Timetable for each active semester.');
  const mains=Object.fromEntries(terms.map(term=>[term,normalizeScheduleDraft_(plan.mains[term])]));
  const report=terms.map(term=>{
    const draft=mains[term], expected=(state.semesters[term]||[]).filter(s=>!s.breakDuty)
      .reduce((sum,s)=>sum+effectiveGroups_(state,s,term).filter(group=>group.grade&&group.assigned.length)
        .reduce((n,group)=>n+group.periods,0),0);
    const unplaced=draft.entries.filter(entry=>entry.day==null).reduce((sum,entry)=>sum+entry.length,0);
    if(!draft.entries.length||unplaced||timetableRequiredIssues_(draft).size)
      throw new Error(term+' has an unplaced block or a required-rule conflict.');
    const mainKey=scheduleVariantKey_(year,term,'');
    return {term,teaching:draft.entries.filter(entry=>entry.type==='class').reduce((sum,entry)=>sum+entry.length,0),
      total:draft.entries.reduce((sum,entry)=>sum+entry.length,0),expected,
      meetings:draft.entries.filter(entry=>entry.id.startsWith('working-')&&entry.teachers.length>1).length,
      previous:readScheduleDraft_(saved,mainKey).entries.length};
  });
  return {plan,before,mains,report,state,
    token:planTransferHash_(raw+'\n'+JSON.stringify(before))};
}

function previewSchoolYearPlanImport(year,raw){
  requirePlanTransferOwner_();
  const {before,plan,report,state,token}=planTransferInspect_(year,raw,PropertiesService.getScriptProperties().getProperties());
  return {year,token,semesters:report,staff:state.teachers.length,existingRecords:Object.keys(before).length,
    incomingRecords:Object.keys(plan.records).length,roomGroups:Object.values(plan.roomDefaults||{})
      .reduce((sum,groups)=>sum+Object.keys(groups).length,0)};
}

function importSchoolYearPlan(year,raw,token){
  requirePlanTransferOwner_();
  const lock=LockService.getScriptLock();lock.waitLock(10000);
  try{
    const store=PropertiesService.getScriptProperties();
    const {plan,before,mains,report,token:expected}=planTransferInspect_(year,raw,store.getProperties());
    if(token!==expected)throw new Error('The saved plan or import file changed. Preview it again.');
    const folder=DriveApp.createFolder('Periodic Table plan transfer '+year+' '+Utilities.getUuid());
    const saveFile=(name,data)=>{
      const value=JSON.stringify(data);
      const file=folder.createFile(name,value,MimeType.PLAIN_TEXT);
      if(file.getBlob().getDataAsString()!==value)throw new Error('Drive did not verify the transfer file.');
      return file.getId();
    };
    saveFile('Previous school year records.json',before);
    const writes={...plan.records};
    if(plan.roomDefaults)writes['SCHEDULE-classes-room-defaults|'+year]=saveFile('Classes room defaults.json',plan.roomDefaults);
    const mainPayloads={};
    for(const [term,draft] of Object.entries(mains)){
      const key=scheduleVariantKey_(year,term,''), revision=Utilities.getUuid();
      writes[key]=revision;
      mainPayloads[key]=scheduleDraftWrites_(key,draft,revision,true);
    }
    const archive=saveFile('Main Timetables.json',mainPayloads);
    for(const key of Object.keys(mainPayloads))writes[key+'|archive']=archive;
    try{
      for(const key of Object.keys(before))if(!Object.hasOwn(writes,key))store.deleteProperty(key);
      store.setProperties(writes);
      const readback=store.getProperties();
      for(const item of report){
        const draft=readScheduleDraft_(readback,scheduleVariantKey_(year,item.term,''));
        if(draft.entries.length!==mains[item.term].entries.length)throw new Error('Main Timetable readback failed.');
      }
    }catch(error){
      for(const key of Object.keys(writes))if(!Object.hasOwn(before,key))store.deleteProperty(key);
      store.setProperties(before);
      throw error;
    }
    return {year,semesters:report,backup:folder.getUrl()};
  }finally{lock.releaseLock();}
}

function listTimetableReviewDrafts(year,term){
  requireSchoolPlannerEditor_();
  const saved=PropertiesService.getScriptProperties().getProperties();
  requireSchoolTerm_(year,term,saved);
  return scheduleVariants_(saved,year,term);
}

function importTimetableReviewDrafts(year,raw,name){
  requirePlanTransferOwner_();
  const label=String(name||'').trim(), targetYear=Number(year);
  if(!/^\d{4}$/.test(String(year))||!label||label.length>70||typeof raw!=='string'||raw.length>1000000)
    throw new Error('Choose a school year, draft name and valid timetable file.');
  const bundle=JSON.parse(raw);
  if(bundle.format!=='timetable-review-pair'||bundle.year!==targetYear||
      !Array.isArray(bundle.terms)||bundle.terms.length!==2||
      new Set(bundle.terms.map(item=>item.term)).size!==2||
      !Array.isArray(bundle.rotation)||bundle.rotation.length!==2||new Set(bundle.rotation).size!==2)
    throw new Error('Choose a paired timetable review file for this year.');
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try{
    const store=PropertiesService.getScriptProperties(), saved=store.getProperties(), payload={}, pointers={};
    const records=bundle.terms.map(({term,draft:input})=>{
      requireSchoolTerm_(targetYear,term,saved);
      if(scheduleVariants_(saved,targetYear,term).some(item=>item.name.toLowerCase()===label.toLowerCase()))
        throw new Error('A draft already uses that name in '+term+'.');
      const draft=normalizeScheduleDraft_(input,true);
      if(draft.entries.some(row=>row.day===null)||timetableRequiredIssues_(draft).size)
        throw new Error('The review file contains unplaced blocks or required rule failures.');
      const life=draft.entries.filter(row=>row.title==='Life Skills');
      const meetings=draft.entries.filter(row=>row.type!=='class');
      if(life.length!==18||new Set(life.flatMap(row=>row.groups)).size!==18||
        life.some(row=>row.day!==0||row.start!=='p2'||!row.locked)||
        meetings.length!==9||meetings.some(row=>row.day===0&&row.start==='p2'))
        throw new Error('The review file must contain the 18 locked Sunday P02 Life Skills blocks and nine meetings.');
      const tally=timetableCoreByPeriod_(draft,['english','maths','maths essential','maths enriched','science','arabic']);
      if(tally.map(row=>row.total).join()!=='90,90,90,90,90,90,72,72')
        throw new Error('The review file does not cover all class slots.');
      const p08=tally[7].subjects;
      if(Object.entries({Arabic:12,Science:10,English:6,Maths:6}).some(([subject,cap])=>(p08[subject]||0)>cap))
        throw new Error('The review file exceeds a P08 subject cap.');
      const id='draft-'+Utilities.getUuid(), key=scheduleVariantKey_(targetYear,term,id), revision=Utilities.getUuid();
      payload[key]=scheduleDraftWrites_(key,draft,revision,true);
      pointers[key]=revision;
      pointers[key+'|name']=label;
      return {term,id,key,draft,p08};
    });
    if(!timetableRotationPlanSignature_(records.map(record=>record.draft),bundle.rotation))
      throw new Error('The two semesters do not preserve the locked rotations.');
    const file=DriveApp.createFile('Timetable review drafts '+targetYear+' '+Utilities.getUuid()+'.json',
      JSON.stringify(payload),MimeType.PLAIN_TEXT);
    try{
      for(const {key} of records)pointers[key+'|archive']=file.getId();
      for(const {key,draft} of records){
        const restored=readScheduleDraft_(pointers,key);
        if(restored.entries.length!==draft.entries.length)throw new Error('Could not verify the draft archive.');
      }
      store.setProperties(pointers);
    }catch(error){
      for(const key of Object.keys(pointers))store.deleteProperty(key);
      file.setTrashed(true);
      throw error;
    }
    return records.map(({term,id,p08})=>({term,id,name:label,p08}));
  }finally{lock.releaseLock();}
}
