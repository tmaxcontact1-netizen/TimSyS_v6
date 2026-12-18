const REVIEW_WORKFLOW_CONFIG = 'REVIEW-workflow-config';

function reviewWorkflowAccess_() {
  const email = String(Session.getActiveUser().getEmail()).toLowerCase();
  if (!email.endsWith('@bayanschool.edu.bh')) throw new Error('Sign in with your school account.');
  const store = PropertiesService.getScriptProperties();
  const config = JSON.parse(store.getProperty(REVIEW_WORKFLOW_CONFIG) || '{}');
  const principal = email === (config.principal || 'tim.maxwell@bayanschool.edu.bh');
  const admin = principal || (config.admins || []).includes(email);
  return {store, config, email, principal, admin};
}

function reviewWorkflowRecords_(store, prefix) {
  return Object.entries(store.getProperties()).filter(([key]) => key.startsWith(prefix) && !key.includes('#'))
    .map(([, value]) => JSON.parse(value));
}

function getReviewWorkflow() {
  const {store, email, principal, admin, config} = reviewWorkflowAccess_();
  return {principal, admin, linked:Boolean(config.staff?.[email]), types:COVER_LEAVE_TYPES,
    requests:reviewWorkflowRecords_(store,'REVIEW-leave|').filter(item => admin || item.email === email)
      .sort((a,b) => b.date.localeCompare(a.date)),
    duties:admin ? reviewWorkflowRecords_(store,'REVIEW-duty|').map(({week,year,term,status,total,open}) =>
      ({week,year,term,status,total,open})).sort((a,b)=>b.week.localeCompare(a.week)) : []};
}

function submitReviewLeave(input) {
  const {store, config, email} = reviewWorkflowAccess_();
  const staff = config.staff?.[email];
  if (!staff) throw new Error('Ask an administrator to link your profile to your Cover roster ID.');
  const date = coverDate_(input.date);
  const weekday = new Date(date+'T00:00:00Z').getUTCDay();
  if (weekday > 4) throw new Error('Choose a school day.');
  const type = String(input.type);
  if (!COVER_LEAVE_TYPES.some(([id])=>id===type)) throw new Error('Choose a leave type.');
  const max = weekday === 4 ? 6 : 8;
  const periods = input.allDay === true ? [''] : [...new Set(Array.isArray(input.periods) ? input.periods.map(Number) : [])].sort((a,b)=>a-b);
  if (!periods.length || (periods[0] !== '' && periods.some(period => !Number.isInteger(period) || period < 1 || period > max)))
    throw new Error('Choose valid periods for this school day.');
  return withCoverLock_(() => {
    const duplicate = reviewWorkflowRecords_(store,'REVIEW-leave|').find(item =>
      item.email===email && item.date===date && item.status!=='Rejected' &&
      (item.periods.includes('') || periods.includes('') || periods.some(period=>item.periods.includes(period))));
    if (duplicate) throw new Error('You already have a request for one or more of these periods.');
    const item = {id:Utilities.getUuid(),email,staff:String(staff),date,type,periods,status:'Pending',revision:1};
    store.setProperty('REVIEW-leave|'+item.id,JSON.stringify(item));
    return item;
  });
}

function reviewCoverInput_(item) {
  const approved = approvedCoverSchedules_().filter(plan => plan.start <= item.date && plan.end >= item.date);
  const terms = [...new Set(approved.map(plan => plan.semester))];
  if (terms.length !== 1) throw new Error(terms.length ? 'Two semesters have published timetables for this date.' :
    'Publish the timetable for this leave date before preparing cover.');
  const semester = terms[0], source = coverSourceForDate_(semester,item.date);
  if (!source?.approved || !source.approved.roster.some(([id])=>String(id)===item.staff))
    throw new Error('The staff profile is missing from the published timetable for this date.');
  return {date:item.date,semester,absences:item.periods.map(period=>[item.date,item.staff,period])};
}

function reviewLeaveDecision(id, revision, action) {
  const {store, email, principal, admin} = reviewWorkflowAccess_();
  if (!['Approve','Reject','HR approve','Retry draft'].includes(action)) throw new Error('Choose a valid action.');
  if (['HR approve','Retry draft'].includes(action) ? !admin : !principal)
    throw new Error('You do not have permission for this decision.');
  return withCoverLock_(() => {
    const key = 'REVIEW-leave|'+id, item = JSON.parse(store.getProperty(key) || 'null');
    if (!item || item.revision !== revision) throw new Error('This request changed. Refresh and try again.');
    if (action === 'HR approve' && !['Pending','Rejected','Approved'].includes(item.status) ||
        ['Approve','Reject'].includes(action) && item.status !== 'Pending' ||
        action === 'Retry draft' && !['Approved','HR approved'].includes(item.status))
      throw new Error('This action is unavailable for the current request status.');
    if (action === 'HR approve' && reviewWorkflowRecords_(store,'REVIEW-leave|').some(other=>
      other.id!==item.id && other.staff===item.staff && other.date===item.date &&
      ['Approved','HR approved'].includes(other.status) &&
      (other.periods.includes('') || item.periods.includes('') || item.periods.some(period=>other.periods.includes(period)))))
      throw new Error('An approved request already covers one or more periods in this request.');
    if (action !== 'Retry draft') {
      item.status = {'Approve':'Approved','Reject':'Rejected','HR approve':'HR approved'}[action];
      item.history = [...(item.history || []), {action,by:email,at:new Date().toISOString()}];
    }
    if (item.status !== 'Rejected') {
      try {
        openCoverWorkbook_();
        const input = reviewCoverInput_(item);
        const sameDay = reviewWorkflowRecords_(store,'REVIEW-leave|').filter(other=>
          other.id!==item.id && other.date===item.date && ['Approved','HR approved'].includes(other.status));
        const plan = webCoverPlan_({...input,absences:[...input.absences,...sameDay.flatMap(other=>
          other.periods.map(period=>[other.date,other.staff,period]))]});
        const duties=plan.dutyProposals||[];
        item.cover = {input, token:proposalDigest_(plan), rows:plan.proposals.length,
          open:plan.proposals.filter(row=>!row.teacher).length,duties:duties.length,
          openDuties:duties.filter(row=>!row.teacherId).length};
      } catch (error) {
        item.cover = {issue:error.message};
      }
    }
    item.revision++;
    store.setProperty(key,JSON.stringify(item));
    return item;
  });
}

function getReviewLeaveCover(id) {
  const {store, admin} = reviewWorkflowAccess_();
  if (!admin) throw new Error('Cover review access is required.');
  const item = JSON.parse(store.getProperty('REVIEW-leave|'+id) || 'null');
  if (!item?.cover?.input || !['Approved','HR approved'].includes(item.status))
    throw new Error('This request has no cover draft yet.');
  // Regenerate against current availability. The existing Cover screen is the confirmation boundary.
  return item.cover.input;
}

function calculateReviewDeficits_(records) {
  const balances = new Map(), seen = new Set();
  for (const row of records.slice().sort((a,b)=>a.date.localeCompare(b.date)||a.sequence-b.sequence)) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    const previous=balances.get(row.staff)||0;
    balances.set(row.staff,Math.max(0,previous+row.units));
  }
  return [...balances].map(([staff,halfPeriods])=>({staff,periods:halfPeriods/2}));
}

function previewWeeklyDutyReview(year, term, week) {
  const {store, admin} = reviewWorkflowAccess_();
  if (!admin) throw new Error('Duty review access is required.');
  week = coverDate_(week);
  if (new Date(week+'T00:00:00Z').getUTCDay() !== 0 || !['S1','S2'].includes(term))
    throw new Error('Choose a Sunday and semester.');
  return withCoverLock_(() => draftWeeklyDutyReview_(store,year,term,week));
}

function draftWeeklyDutyReview_(store,year,term,week) {
  const key = ['REVIEW-duty',year,term,week].join('|');
  const current = JSON.parse(store.getProperty(key) || 'null');
  const saved=store.getProperties(), coverConfig=JSON.parse(saved.COVER_PORTAL_STORE||'{}');
  const warnings=[];
  const override={};
  if (coverConfig.id) {
    coverStore_=SpreadsheetApp.openById(coverConfig.id);
    coverEventCache_=null;
    const plan=approvedCoverSchedules_().filter(item=>item.semester===Number(term.slice(1)) &&
      item.year===year && item.start<=week && item.end>=dateWithOffset_(week,4)).at(-1);
    if (plan) {
      const savedDraft=readScheduleDraft_(saved,scheduleDraftKey_(year,term));
      const names=new Map(plan.roster.map(([id,name])=>[String(id),name]));
      const entries=coverEvents_().filter(event=>event.kind==='Approved lesson' && event.transaction===plan.transaction)
        .flatMap(({row:{slot}})=>{
          const day=COVER_DAYS.indexOf(slot[2]), person=names.get(String(slot[0]));
          const daySetup=savedDraft.setup.days.find(item=>item.weekday===day);
          const block=daySetup&&schedulePeriods_(savedDraft.setup,daySetup)[Number(slot[3])-1];
          return person && slot[4]==='Class' && block ?
            [{type:'class',day,start:block.id,length:1,teachers:[person]}] : [];
        });
      override[term]={setup:savedDraft.setup,revision:plan.transaction,entries};
    }
  }
  if (!override[term]) warnings.push('No published timetable covers this week. Timing preferences use the saved planning timetable where available.');
  const weeklyTargets=new Map();
  if (override[term]) {
    const plan=approvedCoverSchedules_().find(row=>row.transaction===override[term].revision);
    const policy=coverDeficitPolicy_();
    const names=new Map(plan.roster.map(([id,name,,role])=>[scheduleTeacherKey_(name),{id:String(id),role}]));
    for (const {id,name} of schoolYearState_(year,saved).teachers) {
      const person=names.get(scheduleTeacherKey_(name));
      if (!person) continue;
      weeklyTargets.set(id,{baseline:policy.baseline[person.role==='Leader'?'leader':'teacher'],
        deficit:0});
    }
  }
  const proposal = buildDutyRoster_(year,saved,override,weeklyTargets);
  const rows = proposal.preview.filter(row=>row.term===term);
  const base = schoolYearState_(year,store.getProperties()).semesters[term]
    .filter(section=>section.breakDuty).flatMap(section=>section.groups.flatMap(group=>
      group.locations.filter(location=>location.teacher).map(location=>
        ({term,slot:group.name,location:location.name,teacher:location.teacher}))));
  const result = {week,year,term,status:'Draft for review',total:base.length+rows.length,
    open:rows.filter(row=>!row.teacher).length,warnings:[...warnings,...proposal.warnings],revision:(current?.revision||0)+1};
  // Store individual rows in chunks to stay below the Apps Script property value limit.
  const combined = [...base,...rows];
  const writes = {[key]:JSON.stringify({...result,chunks:Math.ceil(combined.length/25)})};
  for(let index=0;index<combined.length;index+=25) writes[key+'#'+index/25]=JSON.stringify(combined.slice(index,index+25));
  store.setProperties(writes);
  return {...result,rows:combined};
}

function prepareNextWeekDutyReview_() {
  const store=PropertiesService.getScriptProperties();
  const config=JSON.parse(store.getProperty(REVIEW_WORKFLOW_CONFIG)||'{}');
  const today=Utilities.formatDate(new Date(),'Asia/Bahrain','yyyy-MM-dd');
  if (new Date(today+'T00:00:00Z').getUTCDay()!==4 || !config.weeklyDuty?.enabled) return;
  const {year,term}=config.weeklyDuty;
  const week=dateWithOffset_(today,3);
  const key=['REVIEW-duty',year,term,week].join('|');
  return withCoverLock_(()=>store.getProperty(key) ? null : draftWeeklyDutyReview_(store,year,term,week));
}

function configureReviewStaff(email, staffId, administrator) {
  const {store, principal} = reviewWorkflowAccess_();
  if (!principal) throw new Error('Only the principal can link profiles or configure administrators.');
  email = String(email).trim().toLowerCase();
  staffId = String(staffId).trim();
  if (!/^[a-z0-9._-]+@bayanschool\.edu\.bh$/.test(email)) throw new Error('Enter a school email address.');
  openCoverWorkbook_();
  return withCoverLock_(() => {
    const config=JSON.parse(store.getProperty(REVIEW_WORKFLOW_CONFIG)||'{}');
    const staff=config.staff||{};
    if (staffId && !coverRows_('Teachers').some(row=>String(row[0])===staffId && row[3]!=='Inactive'))
      throw new Error('Choose an active Cover roster ID.');
    if (staffId && Object.entries(staff).some(([account,id])=>account!==email && String(id)===staffId))
      throw new Error('This staff profile is already linked to another account.');
    if (staffId) staff[email]=staffId;
    else delete staff[email];
    const admins=new Set(config.admins||[]);
    if (administrator===true) admins.add(email);
    else admins.delete(email);
    store.setProperty(REVIEW_WORKFLOW_CONFIG,JSON.stringify({...config,staff,admins:[...admins]}));
    return true;
  });
}

function reviewDeficitTotals() {
  const {store, admin}=reviewWorkflowAccess_();
  if (!admin) throw new Error('Only administrators can review deficit balances.');
  return calculateReviewDeficits_(reviewWorkflowRecords_(store,'REVIEW-credit|'));
}

function recordReviewedDeficitEntry(input) {
  const {store, admin, email}=reviewWorkflowAccess_();
  if (!admin) throw new Error('Only administrators can record reviewed credits.');
  const date=coverDate_(input.date), reference=String(input.reference||'').trim();
  const staff=String(input.staff||'').trim(), kind=String(input.kind||'');
  if (!staff || !reference || reference.length>160 || !['cover','duty','leave'].includes(kind))
    throw new Error('Provide the staff ID and a unique reference for the completed work.');
  openCoverWorkbook_();
  return withCoverLock_(() => {
    const roster=coverRows_('Teachers').find(row=>String(row[0])===staff);
    if (!roster) throw new Error('Choose a staff member from the Cover roster.');
    const id = coverKey_(kind,staff,date,reference), key='REVIEW-credit|'+id;
    if (store.getProperty(key)) throw new Error('This entry has already been recorded.');
    const policy=coverDeficitPolicy_();
    let units=kind==='cover'?-2:kind==='duty'?-1:2;
    if (kind==='leave') {
      const request=JSON.parse(store.getProperty('REVIEW-leave|'+reference)||'null');
      const period=Number(input.period);
      if (!request || request.staff!==staff || request.date!==date ||
          !['Approved','HR approved'].includes(request.status) || !policy.included.includes(request.type) ||
          !(request.periods.includes('')||request.periods.includes(period)) ||
          !coverRows_('Cover log').some(row=>row[15]==='Confirmed' && coverDate_(row[0])===date &&
            String(row[4])===staff && row[3]===period))
        throw new Error('Only a covered period on an eligible approved leave request can create a deficit.');
      const lessonKey='REVIEW-credit|leave|'+staff+'|'+date+'|'+period;
      if (store.getProperty(lessonKey)) throw new Error('This leave period is already recorded.');
      store.setProperty(lessonKey,JSON.stringify({id:lessonKey,date,staff,units:2,kind:'leave',
        leaveType:request.type,request:reference,sequence:Date.now(),by:email}));
      return reviewDeficitTotals();
    }
    if (kind==='cover') {
      const completed=coverRows_('Cover log').find(row=>row[15]==='Confirmed' &&
        coverDate_(row[0])===date && String(row[9])===staff &&
        (row[16]?.pair ? 'pair:'+row[16].pair : coverRecordKey_('Cover log',row))===reference);
      if (!completed) throw new Error('Choose a currently confirmed cover record and verify it was completed.');
    } else {
      const baseline=policy.baseline[roster[3]==='Leader'?'leader':'teacher'];
      if (baseline == null) throw new Error('Set the weekly duty baseline for this role first.');
      const completed=Number(input.completedThisWeek);
      if (!Number.isSafeInteger(completed) || completed<=baseline)
        throw new Error('Only completed duties above the weekly baseline earn credit.');
      const week=dateWithOffset_(date,-new Date(date+'T00:00:00Z').getUTCDay());
      const already=reviewWorkflowRecords_(store,'REVIEW-credit|').filter(row=>
        row.staff===staff && row.week===week && row.kind==='duty').length;
      if (already>=completed-baseline) throw new Error('All eligible extra duties for this week already have credit.');
    }
    const week=dateWithOffset_(date,-new Date(date+'T00:00:00Z').getUTCDay());
    store.setProperty(key,JSON.stringify({id,date,week,kind,staff,units,sequence:Date.now(),by:email}));
    return reviewDeficitTotals();
  });
}

function configureWeeklyDutyReview(year, term, enabled) {
  const {store, principal}=reviewWorkflowAccess_();
  if (!principal) throw new Error('Only the principal can configure weekly preparation.');
  allocationYear_(year);
  if (!['S1','S2'].includes(term)) throw new Error('Choose a semester.');
  return withCoverLock_(() => {
    const config=JSON.parse(store.getProperty(REVIEW_WORKFLOW_CONFIG)||'{}');
    const triggers=ScriptApp.getProjectTriggers().filter(trigger=>trigger.getHandlerFunction()==='prepareNextWeekDutyReview_');
    if (enabled && !triggers.length)
      ScriptApp.newTrigger('prepareNextWeekDutyReview_').timeBased().onWeekDay(ScriptApp.WeekDay.THURSDAY)
        .atHour(7).inTimezone('Asia/Bahrain').create();
    if (!enabled) triggers.forEach(trigger=>ScriptApp.deleteTrigger(trigger));
    store.setProperty(REVIEW_WORKFLOW_CONFIG,JSON.stringify({...config,weeklyDuty:{year,term,enabled:enabled===true}}));
    return true;
  });
}

function getWeeklyDutyReview(year, term, week) {
  const {store, admin}=reviewWorkflowAccess_();
  if (!admin) throw new Error('Duty review access is required.');
  const key=['REVIEW-duty',year,term,coverDate_(week)].join('|');
  const record=JSON.parse(store.getProperty(key)||'null');
  if (!record) throw new Error('Prepare this week’s duty draft first.');
  const rows=Array.from({length:record.chunks},(_,index)=>JSON.parse(store.getProperty(key+'#'+index)||'[]')).flat();
  return {...record,rows};
}

function getWeeklyStaffWorkload(year, term, date) {
  allocationYear_(year);
  if (!['S1','S2'].includes(term)) throw new Error('Choose a semester.');
  openCoverWorkbook_();
  const day=coverDate_(date), week=dateWithOffset_(day,-new Date(day+'T00:00:00Z').getUTCDay());
  const end=dateWithOffset_(week,4), semester=Number(term.slice(1));
  const saved=PropertiesService.getScriptProperties().getProperties();
  const state=schoolYearState_(year,saved);
  if(!state.semesters)throw new Error('This school year has no allocation plan yet.');
  const timetable=approvedCoverSchedules_().filter(plan=>plan.year===year && plan.semester===semester &&
    plan.start<=week && plan.end>=end).at(-1);
  const coverAvailable=Boolean(timetable)||year===FIRST_ALLOCATION_YEAR&&week>='2026-08-30'&&end<='2027-08-28';
  const dutyKey=coverKey_('REVIEW-duty',year,term,week), weekly=JSON.parse(saved[dutyKey]||'null');
  const approvedDuty=weekly?.status==='Ready to post';
  const rota=approvedDuty?Array.from({length:weekly.chunks},(_,i)=>JSON.parse(saved[dutyKey+'#'+i]||'[]')).flat():null;
  const duty=rota||state.semesters[term].filter(section=>section.breakDuty).flatMap(section=>section.groups.flatMap(group=>
    [...group.locations.filter(location=>location.teacher).map(location=>({teacher:location.teacher,slot:group.name,location:location.name})),
      ...group.assigned.filter(id=>!group.locations.some(location=>location.teacher===id))
        .map(teacher=>({teacher,slot:group.name,location:'Unspecified location'}))]));
  const directory=new Map([...state.teachers,...state.deletedTeachers].map(person=>[person.id,person]));
  const names=new Map([...directory.values()].map(({id,name})=>[scheduleTeacherKey_(name),id]));
  const idByCover=new Map(PUBLISHED_COVER_STAFF_IDS.map((id,index)=>[id,'staff:'+index]));
  for(const [rawId,name] of (coverAvailable?(timetable?.roster||coverRows_('Teachers')):[])){
    const id=String(rawId), match=directory.has(id)?id:names.get(scheduleTeacherKey_(name));
    if(match)idByCover.set(id,match);
  }
  const loads=new Map();
  const load=(id,name)=>{
    if(!loads.has(id))loads.set(id,{id,name:directory.get(id)?.name||name||id,breaks:0,pickup:0,
      dutyCover:0,cover:0,missed:0,byTitle:[],records:[]});
    return loads.get(id);
  };
  const inWeek=date=>date>=week&&date<=end;
  const logs=coverAvailable?coverRows_('Cover log').filter(row=>Number(row[2])===semester &&
    row[15]==='Confirmed' && inWeek(coverDate_(row[0]))):[];
  const missed=new Set(), taken=new Set();
  const markMissed=(person,date,period,row)=>{
    const key=coverKey_(person.id,date,period);
    if(missed.has(key))return;
    missed.add(key);person.missed++;
    person.records.push({kind:'Missed lesson',date,period,label:row});
  };
  const absences=new Map();
  const addAbsence=(date,id,period)=>{
    if(!inWeek(date))return;
    const key=coverKey_(String(id),date);
    if(!absences.has(key))absences.set(key,new Set());
    absences.get(key).add(period===''?'':Number(period));
  };
  if(timetable) {
    for(const [date,id,period] of coverRows_('Absences')){
      addAbsence(coverDate_(date),id,period);
    }
    for(const request of reviewWorkflowRecords_(PropertiesService.getScriptProperties(),'REVIEW-leave|'))
      if(inWeek(request.date)&&['Approved','HR approved'].includes(request.status))
        for(const period of request.periods)addAbsence(request.date,request.staff,period);
    for(const item of coverEvents_().filter(event=>event.kind==='Approved lesson'&&event.transaction===timetable.transaction)){
      const [id,,weekday,period,type,title]=item.row.slot, date=dateWithOffset_(week,COVER_DAYS.indexOf(weekday));
      const person=load(idByCover.get(String(id))||String(id));
      const contact=type==='Class';
      const away=absences.get(coverKey_(String(id),date));
      if(contact&&(away?.has('')||away?.has(Number(period))))
        markMissed(person,date,period,title);
      person.byTitle.push({title,contact});
    }
  }
  for(const row of logs){
    const date=coverDate_(row[0]), absent=String(row[4]), provider=String(row[9]), period=row[3];
    markMissed(load(idByCover.get(absent)||absent,row[5]),date,period,row[6]);
    const person=load(idByCover.get(provider)||provider,row[10]);
    const slot=coverKey_(person.id,date,period);
    if(taken.has(slot))continue;
    taken.add(slot);
    person.cover++;
    person.records.push({kind:'Lesson cover',date,period,label:row[6],key:coverRecordKey_('Cover log',row)});
  }
  const coveredDuties=new Map((coverAvailable?[...dutyCoverRecords_()]:[])
    .filter(([,row])=>row&&Number(row.semester||semester)===semester&&row.week===week&&inWeek(row.date)));
  const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday'];
  const coverById=new Map([...idByCover].map(([cover,id])=>[id,cover]));
  const windows=new Map((timetable?.setup?.days||[]).map(day=>[day.weekday,dutyAbsenceWindows_(timetable.setup,day)]));
  for(const row of duty) {
    if(!row.teacher)continue;
    const field=/pickup/i.test(row.slot)?'pickup':'breaks';
    const [weekday,slot]=row.slot.split(' · ');
    const dayIndex=weekdays.indexOf(weekday), date=dateWithOffset_(week,dayIndex);
    const replacement=dayIndex>=0&&coveredDuties.get(coverKey_(date,row.slot,row.location,row.teacher));
    const away=absences.get(coverKey_(coverById.get(row.teacher)||row.teacher,date));
    const missed=dutyTimeMissed_(away,windows.get(dayIndex)?.get(slot));
    if(!replacement&&!missed)load(row.teacher)[field]++;
    load(row.teacher).records.push({kind:replacement?'Duty covered by somebody else':missed?'Missed duty':'Rota duty',
      label:row.slot+' · '+row.location});
  }
  for(const row of coveredDuties.values()){
    const id=idByCover.get(String(row.coverId))||row.teacherId;
    if(!id)continue;
    const person=load(id,row.teacher);
    person.dutyCover++;
    person.records.push({kind:'Duty cover',date:row.date,label:row.slot+' · '+row.location});
  }
  return {year,term,week,end,timetable:Boolean(timetable),coverAvailable,
    dutyStatus:approvedDuty?'Reviewed weekly rota':weekly?'Draft rota pending review · using semester rota':'Semester rota · no reviewed weekly rota',
    rows:[...loads.values()]};
}

function saveWeeklyDutyReview(year, term, week, revision, index, teacher) {
  const {store, admin}=reviewWorkflowAccess_();
  if (!admin) throw new Error('Duty review access is required.');
  return withCoverLock_(() => {
    const record=getWeeklyDutyReview(year,term,week);
    if (record.revision!==revision) throw new Error('This duty draft changed. Reopen the draft.');
    const row=record.rows[index];
    if (!row) throw new Error('Choose a duty row.');
    const {state,people,rules}=dutyPlanningContext_(year,store.getProperties());
    const sections=state.semesters[term].filter(section=>section.breakDuty);
    const group=sections.flatMap(section=>section.groups).find(group=>group.name===row.slot);
    const place=group?.locations.find(location=>location.name===row.location);
    if (!place) throw new Error('This location has changed. Prepare a new draft.');
    if (teacher) {
      if (!people.some(person=>person.id===teacher)) throw new Error('Choose an active staff member.');
      if (record.rows.some((other,i)=>i!==index&&other.slot===row.slot&&other.teacher===teacher))
        throw new Error('This staff member already has a location in this slot.');
      const slots=new Set(record.rows.filter(other=>other.teacher===teacher).map(other=>other.slot));
      for(const duty of sections.flatMap(section=>section.groups))
        if (duty.assigned.includes(teacher)&&!duty.locations.some(location=>location.teacher===teacher))slots.add(duty.name);
      const error=dutyExemptionError_(rules[teacher],place,slots.size,slots.has(row.slot));
      if (error) throw new Error(error);
    }
    row.teacher=teacher||'';
    const {rows,...meta}=record;
    meta.open=rows.filter(item=>!item.teacher).length;
    meta.status='Draft for review';
    delete meta.reviewedBy;
    delete meta.reviewedAt;
    meta.revision++;
    const key=['REVIEW-duty',year,term,record.week].join('|');
    const chunk=Math.floor(index/25);
    store.setProperties({[key]:JSON.stringify(meta),[key+'#'+chunk]:JSON.stringify(rows.slice(chunk*25,chunk*25+25))});
    return {...meta,rows};
  });
}

function approveWeeklyDutyReview(year, term, week, revision) {
  const {store, admin,email}=reviewWorkflowAccess_();
  if (!admin) throw new Error('Duty review access is required.');
  return withCoverLock_(() => {
    const record=getWeeklyDutyReview(year,term,week);
    if (record.revision!==revision) throw new Error('This duty draft changed. Reopen the draft.');
    if (record.open) throw new Error('Fill or resolve the open duty locations before marking this rota ready.');
    const {state,rules}=dutyPlanningContext_(year,store.getProperties());
    const groups=state.semesters[term].filter(section=>section.breakDuty).flatMap(section=>section.groups);
    const counts=new Map(), assigned=new Set();
    for(const row of record.rows) {
      const place=groups.find(group=>group.name===row.slot)?.locations.find(location=>location.name===row.location);
      const rule=rules[row.teacher];
      const key=coverKey_(row.slot,row.teacher);
      if (!place || !rule || assigned.has(key)) throw new Error('Check the assignment for '+row.slot+' · '+row.location+'.');
      assigned.add(key);
      const count=counts.get(row.teacher)||0;
      const issue=dutyExemptionError_(rule,place,count,false);
      if (issue) throw new Error(row.slot+' · '+row.location+' · '+issue);
      counts.set(row.teacher,count+1);
    }
    const {rows,...metadata}=record;
    const result={...metadata,status:'Ready to post',reviewedBy:email,
      reviewedAt:new Date().toISOString(),revision:record.revision+1};
    store.setProperty(['REVIEW-duty',year,term,record.week].join('|'),JSON.stringify(result));
    return {...result,rows};
  });
}

function createLeaveIntakeForm() {
  const {store, principal}=reviewWorkflowAccess_();
  if (!principal) throw new Error('Only the principal can create the leave form.');
  return withCoverLock_(() => {
    const saved=store.getProperty('REVIEW-leave-form');
    const form=saved ? FormApp.openById(saved) : FormApp.create('Bahrain Bayan School · Staff leave request',false);
    if (!saved) {
      store.setProperty('REVIEW-leave-form',form.getId());
      form.setDescription('Submit a separate request for each school day. A submission is sent for review.');
      form.setCollectEmail(true);
      form.setAllowResponseEdits(false);
      form.setPublishingSummary(false);
      form.addDateItem().setTitle('Leave date').setIncludesYear(true).setRequired(true);
      form.addListItem().setTitle('Leave type').setChoiceValues(COVER_LEAVE_TYPES.map(([,label])=>label)).setRequired(true);
      form.addMultipleChoiceItem().setTitle('Time away').setChoiceValues(['All day','Selected periods']).setRequired(true);
      form.addCheckboxItem().setTitle('Periods missed').setChoiceValues(Array.from({length:8},(_,index)=>'P'+(index+1)));
      form.setConfirmationMessage('Your request was submitted for review.');
    }
    const typeField=form.getItems(FormApp.ItemType.LIST).find(item=>item.getTitle()==='Leave type');
    if(!typeField)throw new Error('The connected form is missing its Leave type dropdown.');
    const typeList=typeField.asListItem();
    const labels=COVER_LEAVE_TYPES.map(([,label])=>label);
    if(JSON.stringify(typeList.getChoices().map(choice=>choice.getValue()))!==JSON.stringify(labels))
      typeList.setChoiceValues(labels);
    const installed=ScriptApp.getProjectTriggers().some(trigger=>trigger.getHandlerFunction()==='receiveLeaveFormResponse_' &&
      trigger.getTriggerSourceId()===form.getId());
    if (!installed) ScriptApp.newTrigger('receiveLeaveFormResponse_').forForm(form).onFormSubmit().create();
    const links={editUrl:form.getEditUrl(),respondUrl:form.getPublishedUrl()};
    store.setProperty('REVIEW-leave-form-links',JSON.stringify(links));
    return links;
  });
}

function receiveLeaveFormResponse_(event) {
  const store=PropertiesService.getScriptProperties();
  if (!event?.source || event.source.getId()!==store.getProperty('REVIEW-leave-form')) return;
  const response=event.response, id=response.getId();
  const email=String(response.getRespondentEmail()||'').trim().toLowerCase();
  const config=JSON.parse(store.getProperty(REVIEW_WORKFLOW_CONFIG)||'{}');
  if (!email.endsWith('@bayanschool.edu.bh') || !config.staff?.[email]) return;
  const fields=new Map(response.getItemResponses().map(item=>[item.getItem().getTitle(),item.getResponse()]));
  const rawDate=fields.get('Leave date');
  if(!rawDate)return;
  const date=coverDate_(rawDate);
  const weekday=new Date(date+'T00:00:00Z').getUTCDay();
  const type=COVER_LEAVE_TYPES.find(([,label])=>label===fields.get('Leave type'))?.[0];
  const allDay=fields.get('Time away')==='All day';
  const periods=allDay?['']:[...new Set((fields.get('Periods missed')||[]).map(value=>Number(String(value).slice(1))))].sort((a,b)=>a-b);
  if (!type || weekday>4 || !periods.length || (!allDay && periods.some(period=>!Number.isInteger(period)||period<1||period>(weekday===4?6:8)))) return;
  return withCoverLock_(() => {
    const key='REVIEW-leave|form:'+id;
    if(store.getProperty(key))return;
    const duplicate=reviewWorkflowRecords_(store,'REVIEW-leave|').some(item=>item.email===email && item.date===date &&
      item.status!=='Rejected' && (item.periods.includes('') || allDay || periods.some(period=>item.periods.includes(period))));
    if(duplicate)return;
    store.setProperty(key,JSON.stringify({id:'form:'+id,email,staff:String(config.staff[email]),date,type,periods,
      status:'Pending',revision:1,source:'Google Form'}));
  });
}

function getLeaveIntakeLinks() {
  const {store,principal}=reviewWorkflowAccess_();
  const id=store.getProperty('REVIEW-leave-form');
  if (!id) return {principal,respondUrl:''};
  const links=JSON.parse(store.getProperty('REVIEW-leave-form-links')||'{}');
  return {principal,respondUrl:links.respondUrl||'',editUrl:principal?(links.editUrl||''):''};
}

function reviewedLoadTotals_(store, staffIds) {
  const totals=new Map();
  const seen=new Set();
  for(const item of reviewWorkflowRecords_(store,'REVIEW-credit|')) {
    if((staffIds && !staffIds.has(String(item.staff))) || seen.has(item.id))continue;
    seen.add(item.id);
    if(!totals.has(String(item.staff)))totals.set(String(item.staff),{leave:0,cover:0,duty:0});
    const row=totals.get(String(item.staff));
    if(item.units>0)row.leave+=item.units/2;
    else if(item.kind==='duty')row.duty-=item.units/2;
    else row.cover-=item.units/2;
  }
  return totals;
}

function reviewedLoadBalance_(row) {
  const net=row.leave-row.cover-row.duty;
  return {...row,deficit:Math.max(0,net),surplus:Math.max(0,-net)};
}

function getTeacherProfileBalance(year, teacherId) {
  const {store,admin}=reviewWorkflowAccess_();
  if(!admin)return {restricted:true};
  const state=schoolYearState_(allocationYear_(year===CONTINGENCY_PLAN?year:Number(year)),store.getProperties());
  if(!state.teachers?.some(teacher=>teacher.id===teacherId))throw new Error('Choose a teacher in this school year.');
  const ids=new Set([teacherId]);
  const original=String(teacherId).match(/^staff:(\d+)$/);
  const coverId=original && PUBLISHED_COVER_STAFF_IDS[Number(original[1])];
  if(coverId)ids.add(coverId);
  const rows=[...reviewedLoadTotals_(store,ids).values()];
  const combined={leave:0,cover:0,duty:0};
  for(const row of rows)for(const key of Object.keys(combined))combined[key]+=row[key];
  return {...reviewedLoadBalance_(combined),hasActivity:rows.length>0};
}

function getCoverBalanceAnalytics() {
  const {store,admin}=reviewWorkflowAccess_();
  if (!admin) throw new Error('Only administrators can view balance analytics.');
  openCoverWorkbook_();
  const people=new Map(coverRows_('Teachers').map(row=>[String(row[0]),row[1]]));
  return [...reviewedLoadTotals_(store)].map(([id,row])=>({
    name:people.get(id)||id,...reviewedLoadBalance_(row)
  })).sort((a,b)=>a.name.localeCompare(b.name));
}

function profileObservationStaff_(year,personId) {
  const email=String(Session.getActiveUser().getEmail()||'').toLowerCase();
  if(!email.endsWith('@bayanschool.edu.bh'))throw new Error('Sign in with your school account.');
  const state=schoolYearState_(allocationYear_(Number(year)),PropertiesService.getScriptProperties().getProperties());
  if(!state.teachers?.some(teacher=>teacher.id===personId))throw new Error('Choose a teacher in this school year.');
}

