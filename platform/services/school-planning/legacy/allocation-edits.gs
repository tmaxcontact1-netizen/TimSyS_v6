function addWorkingAllocation(year, input) {
  requireSchoolPlannerEditor_();
  allocationYear_(year);
  const {subject, mode, requestId, placement = 'manual'} = input || {};
  const name = String(input?.name || '').trim();
  const periods = Number(input?.periods);
  const terms = [...new Set(Array.isArray(input?.terms) ? input.terms : [])];
  const members = [...new Set(Array.isArray(input?.members) ? input.members : [])];
  if (typeof subject !== 'string' || isResourceTeachingSubject_(subject) || subject === 'Life Skills' ||
      !['individuals','group'].includes(mode) || !workingPlacementModes_().includes(placement) ||
      (mode === 'group' && placement === 'together' && members.length > 40) ||
      !/^[\da-f-]{36}$/i.test(requestId || '') ||
      !name || name.length > 80 || !Number.isInteger(periods) || periods < 1 || periods > 38 ||
      !terms.length || terms.some(term => !['S1','S2'].includes(term)) || !members.length || members.length > 100) {
    throw new Error('Choose a responsibility, a name, participants, semesters and weekly periods.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties = PropertiesService.getScriptProperties();
    const saved = properties.getProperties();
    const key = 'AY-working-group|' + year + '|' + requestId;
    if (saved[key]) return schoolYearState_(year, saved);
    const state = schoolYearState_(year, saved);
    if (!state.semesters || terms.some(term => !state.semesters[term].some(section => section.id === subject))) {
      throw new Error('This responsibility is unavailable in the selected year or semester.');
    }
    const roster = new Set(state.teachers.map(teacher => teacher.id));
    if (members.some(id => !roster.has(id))) throw new Error('Refresh and choose active staff for this year.');
    const participants = mode === 'individuals' ? members.map(id => [id]) : [members];
    const writes = {[key]: JSON.stringify({subject, terms, groups: participants.map((assigned, index) => ({
      row:'work:' + requestId + ':' + index, grade:0,
      name:mode === 'group' ? name : 'Individual',
      periods, assigned, placement, workingAllocation:true, workingGroup:mode === 'group'
    }))})};
    if (Utilities.newBlob(writes[key]).getBytes().length > 8500) throw new Error('Choose fewer participants for one save.');
    properties.setProperties(writes);
    return schoolYearState_(year, {...saved,...writes});
  } finally {
    lock.releaseLock();
  }
}

function copySemesterOneAllocations(year, subject, expected) {
  requireSchoolPlannerEditor_();
  allocationYear_(year);
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const store=PropertiesService.getScriptProperties(), saved=store.getProperties();
    const state=schoolYearState_(year,saved);
    if(!state.semesters)throw new Error('Set up the school year first.');
    const writes={}, skipped=[];
    let copied=0, replacements=0;
    const signature=(section,group,term)=>{
      if(group.workingAllocation)return String(group.row);
      if(!group.grade&&!section.breakDuty){
        return 'staff-row:'+String(PUBLISHED_TIMETABLE[2][term][group.row-1]?.[1]||group.name);
      }
      const names=group.members||[group.name];
      return JSON.stringify([group.grade,names.map(name=>/^(Drama|Music)$/.test(section.id)
        ?String(name).replace(/^[12](?=\d+$)/,''):String(name)).sort()]);
    };
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    const copy=(before,after)=>{
      if(same(before,after))return false;
      copied++;
      if(before.length)replacements++;
      return true;
    };
    for(const section of state.semesters.S1.filter(section=>!subject||section.id===subject||
      subject===BREAK_DUTY_ID&&section.dismissalDuty)){
      const target=state.semesters.S2.find(item=>item.id===section.id);
      if(!target){skipped.push(section.label+' has no Semester 2 rows.');continue;}
      const available=new Map();
      for(const group of target.groups){
        const key=signature(target,group,'S2');
        if(!available.has(key))available.set(key,[]);
        available.get(key).push(group);
      }
      const sectionKey=schoolYearSectionKey_(year,'S2',section.id);
      const overrides=JSON.parse(saved[sectionKey]||'{}');
      const unmatched=[];
      for(const source of section.groups){
        const dest=available.get(signature(section,source,'S1'))?.shift();
        if(dest){
          if(copy(dest.assigned,source.assigned))overrides[dest.row]=source.assigned;
          if(section.breakDuty){
            const key=breakDutyLocationsKey_(year,'S2',section.id)+'|'+dest.row;
            if(!same(dest.locations,source.locations))writes[key]=JSON.stringify(source.locations);
          }
          continue;
        }
        if(source.workingAllocation&&saved[removedPlanningKey_(year,'S2',section.id,source.row)]!=='true'){
          const key='AY-working-group|'+year+'|semester-copy:'+source.row;
          writes[key]=JSON.stringify({subject:section.id,terms:['S2'],groups:[source]});
          copy([],source.assigned);
        } else unmatched.push(source);
      }
      if(section.id==='Social Studies English'||section.id==='Design/Digital Technology'){
        // These courses swap sections. Copy the same course to the corresponding
        // rotation slots, keeping the target semester's section numbers.
        const remaining=[...available.values()].flat();
        const order=(a,b)=>Number(a.name)-Number(b.name);
        for(const grade of [6,7,8]){
          const from=unmatched.filter(group=>group.grade===grade&&!group.members).sort(order);
          const to=remaining.filter(group=>group.grade===grade&&!group.members).sort(order);
          for(let i=0;i<Math.min(from.length,to.length);i++){
            const source=from[i],dest=to[i];
            if(copy(dest.assigned,source.assigned))overrides[dest.row]=source.assigned;
            unmatched.splice(unmatched.indexOf(source),1);
          }
        }
      }
      if(unmatched.length)skipped.push(section.label+' · '+unmatched.length+' Semester 1 rows without a matching Semester 2 group.');
      if(Object.keys(overrides).length && !same(overrides,JSON.parse(saved[sectionKey]||'{}')))
        writes[sectionKey]=JSON.stringify(overrides);
    }
    for(const [key,plan] of Object.entries(state.subjectGroups)){
      const [term,encoded,grade]=key.split('|'), id=decodeURIComponent(encoded);
      if(term!=='S1'||!plan.active||subject&&id!==subject)continue;
      const second=state.subjectGroups[['S2',encoded,grade].join('|')];
      if(!second?.active){
        skipped.push(id+' · Grade '+grade+' has no active Semester 2 subject groups.');
        continue;
      }
      const groups=second.groups.map(group=>{
        const match=plan.groups.find(item=>item.name===group.name);
        if(!match)return group;
        copy(group.teacher?[group.teacher]:[],match.teacher?[match.teacher]:[]);
        return {...group,teacher:match.teacher||''};
      });
      if(!same(groups,second.groups))writes[subjectGroupPlanKey_(year,'S2',id,Number(grade))]=JSON.stringify({...second,groups});
    }
    const token=Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
      JSON.stringify({year,subject,writes,before:Object.keys(writes).map(key=>saved[key]??null),copied,replacements,skipped})));
    const summary={token,copied,replacements,skipped,updates:Object.keys(writes).length};
    if(expected==null)return summary;
    if(expected!==token)throw new Error('Allocations changed after preview. Open the copy again.');
    if(Object.values(writes).some(value=>Utilities.newBlob(value).getBytes().length>9000))
      throw new Error('A copied section exceeds the storage limit. Copy a smaller set of allocations.');
    if(summary.updates)store.setProperties(writes);
    return {...summary,state:schoolYearState_(year,{...saved,...writes})};
  } finally {
    lock.releaseLock();
  }
}

function workingPlacementModes_() {
  return ['manual','individual','together'];
}

function workingPlacementKey_(year, term, row) {
  return ['AY-working-placement',year,term,row].join('|');
}

function workingNameKey_(year, term, subject, row) {
  return ['AY-working-name',year,term,subject,row].join('|');
}

function removedPlanningKey_(year,term,subject,row) {
  return ['AY-removed-planning',year,term,subject,row].join('|');
}

function setPlanningGroupRemoved(year,term,subject,row,removed) {
  requireSchoolPlannerEditor_();
  allocationYear_(year);
  if(!['S1','S2'].includes(term)||typeof removed!=='boolean')
    throw new Error('Choose a planning group and semester.');
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const store=PropertiesService.getScriptProperties(), saved=store.getProperties();
    const state=schoolYearState_(year,saved), section=state.semesters?.[term]?.find(item=>item.id===subject);
    if(!section||section.breakDuty||isResourceTeachingSubject_(subject)||subject==='Life Skills')
      throw new Error('Choose a planning group in this semester.');
    const group=removed?section.groups.find(item=>item.row===row):
      state.removedPlanning[term].find(item=>item.subject===subject&&item.group.row===row)?.group;
    if(!group||group.grade)throw new Error('The group changed. Refresh Planning Settings and try again.');
    const key=removedPlanningKey_(year,term,subject,row);
    if(removed){
      store.setProperty(key,'true');
      saved[key]='true';
    } else {
      store.deleteProperty(key);
      delete saved[key];
    }
    return schoolYearState_(year,saved);
  } finally {
    lock.releaseLock();
  }
}

function workingLinkContext_(year,term,subject,row,saved) {
  const state = schoolYearState_(year,saved), key = scheduleDraftKey_(year,term);
  const section = state.semesters?.[term].find(item => item.id === subject);
  const group = section?.groups.find(item => item.row === row);
  if (!['Common Planning Time','RAIL'].includes(subject) || !group || group.grade || group.workingAllocation) {
    throw new Error('Choose an older Common Planning Time or RAIL row.');
  }
  return {state, key, section, draft:readScheduleDraft_(saved,key)};
}

function getWorkingTimetableLinks(year,term,subject,row) {
  requireSchoolPlannerEditor_();
  const saved = PropertiesService.getScriptProperties().getProperties();
  const {state,section,draft} = workingLinkContext_(year,term,subject,row,saved);
  return {revision:draft.revision, blocks:draft.entries.flatMap(entry => {
    if (entry.type === 'class' || entry.id.startsWith('working-') ||
        entry.planningSource && entry.planningSource.subject !== subject) return [];
    const source = legacyPlanningSource_(entry,section,state);
    const day = draft.setup.days.find(day => day.weekday === entry.day);
    const period = day && schedulePeriods_(draft.setup,day).find(period => period.id === entry.start);
    return [{id:entry.id,title:entry.title,teachers:entry.teachers,periods:entry.length,
      when:day ? SCHEDULE_DAYS[day.weekday] + ' · ' + (period?.label || entry.start) : 'Unplaced',
      linked:entry.planningSource?.rows.includes(row) || false,
      matched:source?.rows.includes(row) || false, unmatched:!source && entry.title === section.label}];
  })};
}

function linkWorkingTimetableBlocks(year,term,subject,row,revision,ids) {
  requireSchoolPlannerEditor_();
  if (!Array.isArray(ids) || ids.length > 100 || !ids.every(id => typeof id === 'string')) {
    throw new Error('Choose up to 100 timetable blocks.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const store = PropertiesService.getScriptProperties(), saved = store.getProperties();
    const {state,key,section,draft} = workingLinkContext_(year,term,subject,row,saved);
    if (draft.revision !== revision) throw new Error('The timetable changed. Close and reopen Link Timetable Blocks.');
    const selected = new Set(ids);
    const entries = draft.entries.map(entry => {
      if (!selected.has(entry.id)) return entry;
      selected.delete(entry.id);
      if (entry.type === 'class' || entry.id.startsWith('working-') ||
          entry.planningSource && entry.planningSource.subject !== subject) {
        throw new Error('A selected block is already linked elsewhere or is a lesson.');
      }
      const source = legacyPlanningSource_(entry,section,state) || {subject,rows:[],title:entry.title};
      const planningSource = {...source,rows:[...new Set([...source.rows,row])]};
      return relabelLegacyPlanningEntry_({...entry,planningSource},section,state,saved,year,term,row);
    });
    if (selected.size) throw new Error('A selected block is missing. Reopen the link picker.');
    if (!ids.length) return 0;
    const updates = scheduleDraftWrites_(key,{setup:draft.setup,entries},Utilities.getUuid(),
      saved['SCHEDULE-storage-format'] === 'gzip');
    store.setProperties(updates);
    removeSupersededScheduleDraftChunks_(store,saved,updates,key);
    return new Set(ids).size;
  } finally {
    lock.releaseLock();
  }
}

function renameWorkingAllocation(year, term, subject, row, previous, value) {
  requireSchoolPlannerEditor_();
  const draftKey = scheduleDraftKey_(year,term);
  const name = String(value || '').trim();
  if (!name || name.length > 80 || /[\r\n]/.test(name)) throw new Error('Enter a name of up to 80 characters.');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const store = PropertiesService.getScriptProperties(), saved = store.getProperties();
    const state = schoolYearState_(year,saved);
    const section = state.semesters?.[term].find(item => item.id === subject);
    const group = section?.groups.find(item => item.row === row);
    if (!group || group.grade || section.breakDuty || isResourceTeachingSubject_(subject) || subject === 'Life Skills') {
      throw new Error('Choose a staff responsibility row in Classes.');
    }
    if (group.name !== previous && group.name !== name) throw new Error('This name changed elsewhere. Refresh Classes and try again.');
    if (group.name === name) return name;
    const updates = {[workingNameKey_(year,term,subject,row)]:name};
    let draftUpdates;
    if (group.workingAllocation || ['Common Planning Time','RAIL'].includes(subject)) {
      const draft = readScheduleDraft_(saved,draftKey);
      const renamed = {...saved,...updates};
      const entries = draft.entries.map(entry => {
        if (!group.workingAllocation) return relabelLegacyPlanningEntry_(entry,section,state,renamed,year,term,row);
        return entry.id.startsWith(workingSchedulePrefix_(row))
          ? {...entry,title:workingScheduleTitle_(section,{...group,name})} : entry;
      });
      if (entries.some((entry,index) => entry !== draft.entries[index])) {
        const revision = Utilities.getUuid();
        draftUpdates = scheduleDraftWrites_(draftKey,{setup:draft.setup,entries},revision,
          saved['SCHEDULE-storage-format'] === 'gzip');
        Object.assign(updates,draftUpdates);
      }
    }
    store.setProperties(updates);
    if (draftUpdates) removeSupersededScheduleDraftChunks_(store,saved,draftUpdates,draftKey);
    return name;
  } finally {
    lock.releaseLock();
  }
}

function setWorkingAllocationPlacement(year, term, subject, row, previous, placement) {
  requireSchoolPlannerEditor_();
  allocationYear_(year);
  if (!['S1','S2'].includes(term) || !workingPlacementModes_().includes(placement)) {
    throw new Error('Choose a semester and a placement option.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const store = PropertiesService.getScriptProperties(), saved = store.getProperties();
    const group = schoolYearState_(year,saved).semesters?.[term]
      .find(section => section.id === subject)?.groups.find(group => group.row === row);
    if (!group?.workingAllocation || (group.placement || 'manual') !== previous) {
      throw new Error('This allocation changed. Refresh Classes and try again.');
    }
    if (placement === 'together' && group.assigned.length > 40) throw new Error('Shared blocks support up to 40 participants.');
    store.setProperty(workingPlacementKey_(year,term,row),placement);
    return placement;
  } finally {
    lock.releaseLock();
  }
}

function addAllocationClass(year, grade, number) {
  requireSchoolPlannerEditor_();
  allocationYear_(year);
  if (year === CONTINGENCY_PLAN) throw new Error('Contingency has a fixed set of sections.');
  if (!Number.isInteger(grade) || !Number.isInteger(number) || number < 1 || number > 99) {
    throw new Error('Choose a grade and a valid section number.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties = PropertiesService.getScriptProperties();
    const saved = properties.getProperties();
    const state = schoolYearState_(year, saved);
    if (!state.semesters) throw new Error('Duplicate the previous year first.');
    if(!schoolGradeIds_(state.structure).includes(grade))throw new Error('Choose an active grade.');
    const next = state.setup ? (state.setup.counts[grade]||0)+1 : 6 + state.extraClasses.filter(section => section.grade === grade).length;
    if (number < next) return state;
    if (number !== next) throw new Error('The next section has changed. Refresh and try again.');
    // Reserve inherited section numbers already in use in later linked plans.
    if (state.linkedYears.some(later => later > year &&
        JSON.parse(saved['AY-classes|' + later] || '[]').some(section =>
          section.grade === grade && section.number === number))) {
      throw new Error('That section already exists in a later year. Add new sections in that plan.');
    }
    const key = 'AY-classes|' + year;
    const writes={};
    if(number>=6)writes[key]=JSON.stringify([...JSON.parse(saved[key]||'[]'),{grade,number}]);
    if(state.setup){
      state.setup.counts[grade]=number;
      writes['AY-setup|'+year]=JSON.stringify(state.setup);
    }
    const updated=schoolYearState_(year,{...saved,...writes});
    properties.setProperties(writes);
    return updated;
  } finally {
    lock.releaseLock();
  }
}

function yearSetupOptions(year,editing=false){
  allocationYear_(year);
  if(!Number.isInteger(year)||year===FIRST_ALLOCATION_YEAR)throw new Error('Choose a new school year.');
  const saved=PropertiesService.getScriptProperties().getProperties();
  const sourceYear=schoolYearChoices_(saved).filter(value=>value<year&&
    (value===FIRST_ALLOCATION_YEAR||saved['AY-link|'+value])).at(-1);
  const previous=sourceYear?schoolYearState_(sourceYear,saved):{semesters:null};
  const source=editing?schoolYearState_(year,saved):previous;
  const structure=saved['AY-structure|'+year]?schoolStructure_(year,saved):previous.structure||schoolStructure_(year,saved);
  const terms=schoolTermIds_(structure), grades=schoolGradeIds_(structure);
  const curriculum=yearSetupCurriculum_(source);
  if(editing){
    const known=new Set(curriculum.map(row=>row.grade+'|'+row.subject));
    for(const row of [...yearSetupCurriculum_(previous),...(source.setup?.patterns||[])]){
      const key=row.grade+'|'+row.subject;
      if(!known.has(key)){curriculum.push({grade:row.grade,subject:row.subject,S1:[],S2:[]});known.add(key);}
    }
  }
  const labels=[...new Set(PUBLISHED_TIMETABLE[1].filter(isResourceTeachingSubject_).concat('Life Skills'))];
  for(const grade of grades)for(const subject of labels)
    if(!curriculum.some(row=>row.grade===grade&&row.subject===subject))curriculum.push({grade,subject});
  return {sourceYear,structure,ready:!!source.semesters,revision:JSON.stringify(source.setup?.patterns||[]),curriculum,
    subjects:labels,counts:Object.fromEntries(grades.map(grade=>[grade,source.setup?.counts[grade]??
      ([6,7,8].includes(grade)&&source.semesters?5+(source.extraClasses||[]).filter(g=>g.grade===grade).length:0)])),
    teachers:(source.teachers||[]).map(t=>({id:t.id,name:t.name,leader:terms.some(term=>
      source.semesters?.[term]?.find(s=>s.id==='Subject Leader')?.groups.some(g=>g.assigned.includes(t.id)))}))};
}

function yearSetupCurriculum_(source){
  if(!source.semesters)return [];
  const index=new Map();
  for(const [term,sections] of Object.entries(source.semesters))for(const section of sections){
    for(const group of effectiveGroups_(source,section,term)){
      if(!group.grade||!group.periods)continue;
      const key=[group.grade,section.id].join('|');
      if(!index.has(key))index.set(key,{grade:group.grade,subject:section.id});
      if(!index.get(key)[term])index.get(key)[term]=new Set();
      index.get(key)[term].add(group.periods);
    }
  }
  return [...index.values()].map(({grade,subject,...terms})=>({grade,subject,
    ...Object.fromEntries(Object.entries(terms).map(([term,counts])=>[term,[...counts].sort((a,b)=>a-b)]))}))
    .sort((a,b)=>a.grade-b.grade||a.subject.localeCompare(b.subject));
}

function completeYearSetup(year,input,preview=false){
  requireSchoolPlannerEditor_();
  allocationYear_(year);
  if(!Number.isInteger(year)||year===FIRST_ALLOCATION_YEAR)throw new Error('Choose a new school year.');
  const lock=LockService.getScriptLock();lock.waitLock(10000);
  try{
    const store=PropertiesService.getScriptProperties(), saved=store.getProperties(), options=yearSetupOptions(year);
    const scratch=input.scratch===true;
    const structure=options.structure, terms=schoolTermIds_(structure), grades=schoolGradeIds_(structure);
    if(saved['AY-link|'+year]||!scratch&&!options.ready)
      throw new Error('Choose an empty target year. Copying or reusing classes needs a completed previous year.');
    const counts={}, roster={}, extra=[], additions=[], rules=input.rules||{};
    for(const grade of grades){
      const count=Number(input.counts?.[grade]);
      if(!Number.isInteger(count)||count<0||count>12)throw new Error('Enter 0 to 12 sections for each grade.');
      counts[grade]=count;
      for(let number=6;number<=count;number++)extra.push({grade,number});
    }
    const cap=Number(rules.cap), leaderCap=Number(rules.leaderCap);
    if(!Number.isInteger(cap)||cap<1||cap>40||!Number.isInteger(leaderCap)||leaderCap<1||leaderCap>cap)throw new Error('Check the teaching limits.');
    const departures=!scratch&&Array.isArray(input.departures)?input.departures:[];
    for(const item of departures){
      const person=options.teachers.find(t=>t.id===item.id);
      if(!person)throw new Error('A departing teacher is no longer in the previous year.');
      roster[person.id]={name:person.name,deleted:true};
      if(String(item.replacement||'').trim())additions.push({name:item.replacement,kind:'replacement',replaces:person.id});
    }
    for(const name of String(input.hires||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean))additions.push({name,kind:'expansion'});
    if(additions.length>35)throw new Error('Enter up to 35 new staff or vacancy names.');
    const names=new Set(scratch?[]:options.teachers.filter(t=>!roster[t.id]).map(t=>t.name.toLowerCase()));
    for(const post of additions){
      post.name=String(post.name).trim().slice(0,80);
      if(!post.name||names.has(post.name.toLowerCase()))throw new Error('Use a distinct name for '+post.name+'.');
      names.add(post.name.toLowerCase());
      post.id='teacher:'+Utilities.getUuid();
      roster[post.id]={name:post.name,hireKind:post.kind};
    }
    const patterns=[], keys=new Set();
    if(!Array.isArray(input.patterns)||input.patterns.length>120)throw new Error('Enter up to 120 teaching-load changes.');
    for(const item of input.patterns){
      if(!grades.includes(item.grade)||!options.subjects.includes(item.subject)||!['both',...terms].includes(item.term)||
        !Number.isInteger(item.periods)||item.periods<0||item.periods>38)
        throw new Error('Check the subject, grade, semester and weekly lessons for each pattern.');
      for(const term of item.term==='both'?terms:[item.term]){
        const key=[item.grade,item.subject,term].join('|');
        if(keys.has(key))throw new Error('Use one pattern per subject, grade and semester.');
        keys.add(key);patterns.push({grade:item.grade,subject:item.subject,term,periods:item.periods});
      }
    }
    const inherited=scratch?[]:JSON.parse(saved['AY-setup|'+options.sourceYear]||'null')?.patterns||[];
    patterns.unshift(...inherited.filter(item=>!keys.has([item.grade,item.subject,item.term].join('|'))));
    const setup={copy:!scratch&&input.copy===true,scratch,counts,departures,additions,patterns,rules:{cap,leaderCap,
      maths:String(rules.maths||'review').slice(0,25),notes:String(rules.notes||'').trim().slice(0,1800)}};
    const setupJson=JSON.stringify(setup);
    if(Utilities.newBlob(setupJson).getBytes().length>8500)throw new Error('Shorten the setup notes or reduce the number of subject overrides.');
    const writes={['AY-link|'+year]:scratch?'scratch':String(options.sourceYear),['AY-setup|'+year]:setupJson,['AY-classes|'+year]:JSON.stringify(extra),
      ['AY-roster|'+year]:JSON.stringify(roster),['ANALYTICS|cap|'+year]:JSON.stringify(cap)};
    if(!saved['AY-structure|'+year]&&options.sourceYear&&saved['AY-structure|'+options.sourceYear]&&!scratch)
      writes['AY-structure|'+year]=JSON.stringify({...structure,revision:Utilities.getUuid()});
    for(const teacher of (scratch?[]:options.teachers.filter(t=>t.leader)))for(const term of terms)
      writes['ANALYTICS|allowance|'+year+'|'+term+'|'+teacher.id]=JSON.stringify(leaderCap);
    const planned=schoolYearState_(year,{...saved,...writes});
    for(const [term,sections] of Object.entries(planned.semesters))for(const section of sections){
      const changed={};
      for(const group of section.groups){
        const assigned=group.assigned.filter(id=>!roster[id]?.deleted);
        if(assigned.length!==group.assigned.length)changed[group.row]=assigned;
      }
      if(Object.keys(changed).length)writes[schoolYearSectionKey_(year,term,section.id)]=JSON.stringify(changed);
    }
    const result=schoolYearState_(year,{...saved,...writes});
    if(preview===true)return {staff:result.teachers.length,periods:Object.fromEntries(Object.entries(result.semesters)
      .map(([term,sections])=>[term,sections.reduce((total,section)=>total+
        effectiveGroups_(result,section,term).filter(group=>group.grade&&group.assigned.length)
          .reduce((sum,group)=>sum+group.periods,0),0)]))};
    store.setProperties(writes);
    return result;
  }finally{lock.releaseLock();}
}

function updateYearTeachingRules(year,input){
  requireSchoolPlannerEditor_();
  allocationYear_(year);
  if(!Number.isInteger(year)||year===FIRST_ALLOCATION_YEAR)throw new Error('Choose a configured planning year.');
  const lock=LockService.getScriptLock();lock.waitLock(10000);
  try{
    const store=PropertiesService.getScriptProperties(),saved=store.getProperties(),key='AY-setup|'+year;
    const setup=JSON.parse(saved[key]||'null');
    if(!setup||!saved['AY-link|'+year])throw new Error('Complete school year setup first.');
    if(input.revision!==JSON.stringify(setup.patterns||[]))throw new Error('Teaching rules changed elsewhere. Reopen the editor and try again.');
    if(!Array.isArray(input.patterns)||input.patterns.length>120)throw new Error('Check the teaching rule changes.');
    const allowed=new Set(yearSetupOptions(year,true).curriculum.map(row=>row.grade+'|'+row.subject));
    const patterns=new Map((setup.patterns||[]).map(item=>[[item.grade,item.subject,item.term].join('|'),item]));
    for(const row of input.patterns){
      if(!allowed.has(row.grade+'|'+row.subject)||!schoolTermIds_(schoolStructure_(year,saved)).includes(row.term)||
        !Number.isInteger(row.periods)||row.periods<0||row.periods>38)
        throw new Error('Enter a whole number from 0 to 38 for weekly periods.');
      patterns.set([row.grade,row.subject,row.term].join('|'),{grade:row.grade,subject:row.subject,term:row.term,periods:row.periods});
    }
    setup.patterns=[...patterns.values()];
    const raw=JSON.stringify(setup);
    if(Utilities.newBlob(raw).getBytes().length>8500)throw new Error('These changes exceed the storage capacity for year setup.');
    const result=schoolYearState_(year,{...saved,[key]:raw});
    if(input.patterns.length)store.setProperty(key,raw);
    return result;
  }finally{lock.releaseLock();}
}

function resetExpansionPlans(){
  const caller=Session.getActiveUser().getEmail();
  if(!caller||caller!==Session.getEffectiveUser().getEmail())throw new Error('The project owner must run this reset.');
  const lock=LockService.getScriptLock();lock.waitLock(10000);
  try{
    const store=PropertiesService.getScriptProperties(), saved=store.getProperties();
    if(saved['AY-expansion-reset-complete'])return {alreadyReset:true};
    if(saved['AY-link|2028'])throw new Error('A later year inherits 2027–28. Review that dependency before resetting.');
    const removed={};
    for(const [key,value] of Object.entries(saved)){
      if(/^(?:AY-[^|]+|SCHEDULE|RESOURCE-staff)\|(?:2027|contingency|contingency-base)(?:\||$)/.test(key)||
        /^AY-contingency-(?:ready|spread-v1)$/.test(key)||
        /^ANALYTICS\|[^|]+\|(?:2027|contingency)(?:\||$)/.test(key)||
        /^(?:ROOM-assignment|ANALYTICS\|(?:blocked|size))\|(?:one|all)\|/.test(key))removed[key]=value;
    }
    const zip=Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(removed),'application/json')).getBytes());
    const parts=zip.match(/.{1,7000}/g)||[];
    if(!saved['ARCHIVE-expansion-v1|count'])store.setProperties(Object.fromEntries(parts.map((part,index)=>['ARCHIVE-expansion-v1|'+index,part]).concat([['ARCHIVE-expansion-v1|count',String(parts.length)]])));
    store.setProperty('AY-contingency-retired','true');
    for(const key of Object.keys(removed))store.deleteProperty(key);
    store.setProperty('AY-expansion-reset-complete','true');
    return {archived:Object.keys(removed).length};
  }finally{lock.releaseLock();}
}

function duplicateAllocationYear(year) {
  requireSchoolPlannerEditor_();
  allocationYear_(year);
  allocationYear_(year + 1);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties = PropertiesService.getScriptProperties();
    const state = schoolYearState_(year, properties.getProperties());
    if (!state.semesters) throw new Error('Set up this year before duplicating it.');
    throw new Error('Open the next year and complete School year setup.');
  } finally {
    lock.releaseLock();
  }
}

function breakDutyLocationsKey_(year, term, subject = BREAK_DUTY_ID) {
  return (subject === 'End of Day Duty' ? 'AY-pickup-locations|' : 'AY-duty-locations|') + year + '|' + term;
}

function dutyLocationSetting_(value) {
  if (!['inside','outside'].includes(value)) throw new Error('Choose Inside or Outside.');
  return value;
}

function setDutyLocationSetting(year, name, value) {
  requireSchoolPlannerEditor_();
  const setting = dutyLocationSetting_(value);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const store = PropertiesService.getScriptProperties(), saved = store.getProperties();
    const {state} = dutyPlanningContext_(year, saved);
    const writes = {};
    const keyName = String(name).toLowerCase();
    for (const [term, sections] of Object.entries(state.semesters)) {
      for (const section of sections.filter(item => item.breakDuty)) {
        for (const group of section.groups) {
          if (!group.locations.some(location => location.name.toLowerCase() === keyName)) continue;
          writes[breakDutyLocationsKey_(year,term,section.id)+'|'+group.row] = JSON.stringify(
            group.locations.map(location => location.name.toLowerCase() === keyName ? {...location, setting} : location));
        }
      }
    }
    if (!Object.keys(writes).length) throw new Error('This location is no longer on the rota.');
    store.setProperties(writes);
    return schoolYearState_(year, {...saved,...writes});
  } finally { lock.releaseLock(); }
}

function addBreakDutyLocationToAll(year, value, setting) {
  requireSchoolPlannerEditor_();
  setting = dutyLocationSetting_(setting);
  allocationYear_(year);
  const name=String(value||'').trim().replace(/\s+/g,' ');
  if(!name||name.length>60)throw new Error('Enter a location name of up to 60 characters.');
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try{
    const store=PropertiesService.getScriptProperties(), saved=store.getProperties();
    const state=schoolYearState_(year,saved), writes={}, id=Utilities.getUuid();
    if(!state.semesters)throw new Error('Select an active school year.');
    for(const term of ['S1','S2']){
      const duty=state.semesters[term].find(section=>section.id===BREAK_DUTY_ID);
      for(const group of duty.groups){
        if(group.locations.some(location=>location.name.toLowerCase()===name.toLowerCase()))continue;
        if(group.locations.length>=30)throw new Error('One of the breaks already has 30 locations.');
        writes[breakDutyLocationsKey_(year,term)+'|'+group.row]=
          JSON.stringify([...group.locations,{id,name,teacher:'',setting}]);
      }
    }
    if(Object.keys(writes).length)store.setProperties(writes);
    return {state:schoolYearState_(year,{...saved,...writes}),added:Object.keys(writes).length};
  }finally{lock.releaseLock();}
}

function saveBreakDutyLocation(year, term, row, previous, change, subject = BREAK_DUTY_ID) {
  requireSchoolPlannerEditor_();
  allocationYear_(year);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties = PropertiesService.getScriptProperties(), saved = properties.getProperties();
    const state = schoolYearState_(year,saved), duty = state.semesters?.[term]?.find(section=>section.breakDuty&&section.id===subject);
    const group = duty?.groups.find(item=>item.row===row);
    const snapshot=(assigned,locations)=>JSON.stringify([
      assigned.slice().sort(),locations.map(({id,name,teacher,setting})=>[id,name,teacher,setting||''])
    ]);
    if(!group||!Array.isArray(previous?.[0])||!Array.isArray(previous?.[1])||
      snapshot(group.assigned,group.locations)!==snapshot(...previous)){
      throw new Error('This break changed elsewhere. Refresh before editing it.');
    }
    const locations = group.locations.slice();
    let assigned = group.assigned.slice();
    if(change.action==='add'){
      if(locations.length>=30)throw new Error('This break already has 30 locations.');
      const name = String(change.name||'').trim().replace(/\s+/g,' ');
      if(!name||name.length>60)throw new Error('Enter a location name of up to 60 characters.');
      if(locations.some(location=>location.name.toLowerCase()===name.toLowerCase())){
        throw new Error('That location is already on this break.');
      }
      locations.push({id:Utilities.getUuid(),name,teacher:'',setting:dutyLocationSetting_(change.setting)});
    }else{
      const index = locations.findIndex(location=>location.id===change.id);
      if(index<0)throw new Error('This location was removed. Refresh and try again.');
      if(change.action==='remove')locations.splice(index,1);
      else if(change.action==='assign'){
        const teacher = String(change.teacher||''), current = locations[index].teacher;
        if(teacher&&(!duty.teachers.includes(teacher)||!state.teachers.some(person=>person.id===teacher)||
          locations.some((location,i)=>i!==index&&location.teacher===teacher))){
          throw new Error('Choose a teacher who is available for this location.');
        }
        if (teacher) {
          const error = checkManualDutyExemption_(saved, year, state, term, group, teacher, locations[index]);
          if (error) throw new Error(error);
        }
        assigned = [...new Set([...assigned.filter(id=>id!==current),...(teacher?[teacher]:[])])];
        locations[index] = {...locations[index],teacher};
      }else throw new Error('Choose a valid location action.');
    }
    const key = breakDutyLocationsKey_(year,term,duty.id) + '|' + row;
    const rowsKey = schoolYearSectionKey_(year,term,duty.id), rows = JSON.parse(saved[rowsKey]||'{}');
    rows[row]=assigned;
    properties.setProperties({[key]:JSON.stringify(locations),[rowsKey]:JSON.stringify(rows)});
    return {assigned,locations};
  }finally{lock.releaseLock();}
}

function saveAllocationYear(year, edits) {
  requireSchoolPlannerEditor_();
  allocationYear_(year);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties = PropertiesService.getScriptProperties();
    const saved = properties.getProperties();
    const state = schoolYearState_(year, saved);
    if (!state.semesters) throw new Error('Duplicate the previous year first.');
    const changed = new Map();
    const failed = new Set();
    const results = edits.map(change => {
      const section = state.semesters[change.semester]?.find(item => item.id === change.section);
      const group = section?.groups.find(item => item.row === change.row);
      const key = schoolYearSectionKey_(year, change.semester, change.section);
      const rowKey = key + '|' + change.row;
      if (failed.has(rowKey)) return {error: 'An earlier edit to this row failed.'};
      if (!group || group.grade !== change.grade || group.name !== change.name ||
          JSON.stringify(group.assigned) !== JSON.stringify(change.previous)) {
        failed.add(rowKey);
        return {error: 'That allocation changed elsewhere. Refresh and try again.'};
      }
      const planning = !group.grade && !section.breakDuty && section.id !== 'Life Skills' &&
        !isResourceTeachingSubject_(section.id);
      const multiPlanning=planning&&(!group.workingAllocation||group.workingGroup);
      if (change.teacher && ((!planning && !section.teachers.includes(change.teacher)) ||
          !state.teachers.some(t => t.id === change.teacher))) {
        failed.add(rowKey);
        return {error: 'That teacher is unavailable for this subject.'};
      }
      if (section.breakDuty && change.teacher && !group.assigned.includes(change.teacher)) {
        const error = checkManualDutyExemption_(saved,year,state,change.semester,group,change.teacher,null);
        if (error) {
          failed.add(rowKey);
          return {error,dutyRestriction:true};
        }
      }
      const pair=splitPair_(section,group);
      if(change.teacher&&pair&&section.groups.some(other=>other!==group&&splitPair_(section,other)===pair&&
        other.assigned.includes(change.teacher))){
        failed.add(rowKey);
        return {error:'Choose different teachers for the two halves of this class.'};
      }
      const assigned = section.breakDuty || multiPlanning && (change.teacher || change.remove)
        ? [...new Set([...group.assigned.filter(id => id !== change.remove), ...(change.teacher ? [change.teacher] : [])])]
        : change.teacher ? [change.teacher] : [];
      if (group.placement === 'together' && assigned.length > 40) {
        failed.add(rowKey);
        return {error:'Shared blocks support up to 40 participants.'};
      }
      if (!changed.has(key)) changed.set(key, JSON.parse(saved[key] || '{}'));
      changed.get(key)[group.row] = assigned;
      group.assigned = assigned;
      return {row: group.row, assigned};
    });
    if (changed.size) properties.setProperties(Object.fromEntries([...changed].map(([k,v]) => [k,JSON.stringify(v)])));
    return results;
  } finally {
    lock.releaseLock();
  }
}

function updateAllocationYearDirectory(year, change) {
  requireSchoolPlannerEditor_();
  allocationYear_(year);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const props = PropertiesService.getScriptProperties();
    const saved = props.getProperties();
    const state = schoolYearState_(year, saved);
    if (!state.semesters) throw new Error('Duplicate the previous year first.');
    const active = new Set(state.teachers.map(t => t.id));
    const archived = new Set(state.deletedTeachers.map(t => t.id));
    const id = change.id;
    if (change.action === 'swap' || change.action === 'transfer') {
      const swap = change.action === 'swap';
      if (id === change.target || !active.has(change.target) ||
          !(active.has(id) || (!swap && archived.has(id)))) throw new Error('Choose two eligible teachers.');
      const replacements = new Map([[id, change.target]]);
      if (swap) replacements.set(change.target, id);
      const writes = {};
      const eligibilityKey = 'AY-eligibility|' + year;
      const eligibility = JSON.parse(saved[eligibilityKey] || '{}');
      for (const [term, sections] of Object.entries(state.semesters)) {
        for (const section of sections) {
          const key = schoolYearSectionKey_(year, term, section.id);
          const rows = JSON.parse(saved[key] || '{}');
          let changed = false;
          for (const group of section.groups) {
            if (!group.assigned.some(teacher => replacements.has(teacher))) continue;
            const assigned = group.assigned.map(teacher => {
              if (!replacements.has(teacher)) return teacher;
              const target = replacements.get(teacher);
              eligibility[JSON.stringify([section.id,target])] = true;
              return target;
            });
            rows[group.row] = [...new Set(assigned)];
            changed = true;
          }
          if(changed)for(const group of section.groups){
            const pair=splitPair_(section,group);
            if(!pair||!rows[group.row])continue;
            if(section.groups.some(other=>other!==group&&splitPair_(section,other)===pair&&
              (rows[other.row]||other.assigned).some(id=>rows[group.row].includes(id)))){
              throw new Error('This change gives both halves of a split class to one teacher.');
            }
          }
          if (changed) writes[key] = JSON.stringify(rows);
        }
      }
      for(const [key,plan] of Object.entries(state.subjectGroups)){
        if(!plan.groups.some(group=>replacements.has(group.teacher)))continue;
        writes['AY-subject-groups|'+year+'|'+key]=JSON.stringify({...plan,groups:plan.groups.map(group=>({
          ...group,teacher:replacements.get(group.teacher)||group.teacher
        }))});
      }
      if (!Object.keys(writes).length) throw new Error('There are no allocations to exchange.');
      writes[eligibilityKey] = JSON.stringify(eligibility);
      props.setProperties(writes);
    } else if (change.action === 'addToSubject' || change.action === 'removeFromSubject') {
      const sections = Object.values(state.semesters).map(list => list.find(s => s.id === change.section)).filter(Boolean);
      if (!active.has(id) || !sections.length) throw new Error('Choose a teacher and subject.');
      const include = change.action === 'addToSubject';
      if (!include && (sections.some(s => s.groups.some(group => group.assigned.includes(id)))||
        Object.entries(state.subjectGroups).some(([key,plan])=>key.split('|')[1]===encodeURIComponent(change.section)&&
          plan.active&&plan.groups.some(group=>group.teacher===id)))) {
        throw new Error('Reassign this teacher’s classes before removing them from the subject.');
      }
      const key = 'AY-eligibility|' + year;
      const list = JSON.parse(saved[key] || '{}');
      list[JSON.stringify([change.section,id])] = include;
      props.setProperty(key, JSON.stringify(list));
    } else {
      const key = 'AY-roster|' + year;
      const roster = JSON.parse(saved[key] || '{}');
      if (change.action === 'create' || change.action === 'rename') {
        const name = String(change.name || '').trim();
        if (!name || name.length > 80) throw new Error('Enter a teacher name of 1 to 80 characters.');
        if (change.action === 'rename' && !active.has(id)) throw new Error('Choose an active teacher.');
        if (state.teachers.some(t => t.id !== id && t.name.toLowerCase() === name.toLowerCase())) {
          throw new Error('That teacher name is already in the list.');
        }
        const keyId = change.action === 'create' ? 'teacher:' + Utilities.getUuid() : id;
        roster[keyId] = {...roster[keyId], name};
      } else if (change.action === 'delete' || change.action === 'restore') {
        const deleting = change.action === 'delete';
        if (!(deleting ? active : archived).has(id)) throw new Error('Choose a teacher.');
        roster[id] = {...roster[id], deleted: deleting};
      } else {
        throw new Error('Select a valid teacher action.');
      }
      props.setProperty(key, JSON.stringify(roster));
    }
    return getAllocationYear(year);
  } finally {
    lock.releaseLock();
  }
}

