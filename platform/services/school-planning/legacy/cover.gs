const COVER_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
const COVER_SHEETS = {
  'Cover setup': ['Setting', 'Value', 'Instructions'],
  'Teachers': ['Teacher ID', 'Teacher', 'Department', 'Role', 'S1 load', 'S2 load', 'Source note'],
  'Timetable': ['Teacher ID', 'Semester', 'Day', 'Period', 'Type', 'Class or commitment', 'Section', 'Room'],
  'Absences': ['Date', 'Teacher ID', 'Period (blank = all)'],
  'Availability': ['Date', 'Teacher ID', 'Period (blank = all)', 'Status'],
  'Cover proposal': ['Date', 'Period', 'Absent teacher', 'Class', 'Section', 'Room', 'Cover teacher', 'Weekly load before', 'Weekly load after', 'Reason', 'Review flag'],
  'Cover log': ['Date', 'Week of', 'Semester', 'Period', 'Absent ID', 'Absent teacher', 'Class', 'Section', 'Room', 'Cover ID', 'Cover teacher', 'Weekly load after', 'Reason', 'Review flag', 'Confirmed at', 'Status'],
  'Weekly load': ['Teacher', 'Department', 'Role', 'Scheduled', 'Confirmed cover', 'Proposed cover', 'Projected total', 'All-time confirmed cover']
};

function writeRows_(sheet, start, rows) {
  if (!rows.length) return;
  const last = start + rows.length - 1;
  if (last > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), last - sheet.getMaxRows());
  // Text IDs retain leading zeroes in the roster, timetable, and ledger.
  const idColumns = {'Teachers': [1], 'Timetable': [1], 'Cover log': [5, 10], 'Portal cover records': [2]}[sheet.getName()] || [];
  for (const column of idColumns) sheet.getRange(start, column, rows.length, 1).setNumberFormat('@');
  const safe = rows.map(row => row.map(value => typeof value === 'string' && value.startsWith('=') ? "'" + value : value));
  sheet.getRange(start, 1, rows.length, rows[0].length).setValues(safe);
}

function coverSheet_(name) {
  const sheet = coverStore_.getSheetByName(name);
  if (!sheet) throw new Error('Cover storage is missing the '+name+' table.');
  return sheet;
}

function coverWorkbookRows_(name) {
  const sheet = coverSheet_(name);
  const count = sheet.getLastRow() - 1;
  return count > 0 ? sheet.getRange(2, 1, count, COVER_SHEETS[name].length).getValues() : [];
}

const COVER_PORTAL_EVENTS='Portal cover records';
let coverEventCache_;

function coverEvents_(){
  if(coverEventCache_)return coverEventCache_;
  const sheet=coverStore_.getSheetByName(COVER_PORTAL_EVENTS);
  const count=sheet?sheet.getLastRow()-1:0;
  coverEventCache_=count>0?sheet.getRange(2,1,count,5).getValues().map(([kind,key,transaction,by,value])=>
    {
      const row=JSON.parse(value);
      return {kind,key:kind==='Teachers'&&row?coverRecordKey_(kind,row):String(key),transaction,by,row};
    }):[];
  return coverEventCache_;
}

function coverRecordKey_(kind,row){
  if(kind==='Teachers')return String(row[0]);
  if(kind==='Timetable')return coverKey_(row[0],row[1],row[2],row[3]);
  const date=coverDate_(row[0]);
  return kind==='Cover log'?coverKey_(date,row[2],row[3],row[4],row[9]):coverKey_(date,row[1],row[2]);
}

function coverRows_(name){
  const rows=coverWorkbookRows_(name);
  if(!['Absences','Availability','Cover log','Teachers','Timetable'].includes(name))return rows;
  const records=new Map(rows.filter(row=>row[0]).map(row=>[coverRecordKey_(name,row),row]));
  for(const item of coverEvents_()){
    if(item.kind!==name)continue;
    if(item.row)records.set(item.key,item.row);
    else records.delete(item.key);
  }
  return [...records.values()].map(row=>['Teachers','Cover log'].includes(name)?row.map(iqraDisplayName_):row);
}

function writeCoverEvents_(records,transaction){
  if(!records.length)return;
  let sheet=coverStore_.getSheetByName(COVER_PORTAL_EVENTS);
  if(!sheet)sheet=coverStore_.insertSheet(COVER_PORTAL_EVENTS);
  if(!sheet.getLastRow())writeRows_(sheet,1,[['Record type','Record key','Confirmation ID','Changed by','Record']]);
  const email=Session.getActiveUser().getEmail().toLowerCase();
  writeRows_(sheet,sheet.getLastRow()+1,records.map(({kind,key,row})=>
    [kind,key,transaction,email,JSON.stringify(row)]));
  coverEventCache_=null;
}

function withCoverLock_(work) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const result = work();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

function coverDate_(value) {
  const iso = value instanceof Date ? Utilities.formatDate(value, 'Asia/Bahrain', 'yyyy-MM-dd') : String(value).trim();
  const date = new Date(iso + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
    throw new Error('Enter a valid date in YYYY-MM-DD format.');
  }
  return iso;
}

function dateWithOffset_(iso, offset) {
  const date = new Date(iso + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function coverKey_(...parts) {
  return parts.join('|');
}

function manualCoverProvider_(selection, teachers) {
  if(typeof selection!=='string')return null;
  if(selection.startsWith('manual:hr:'))return teachers.get(selection)?.hrProfile?{id:selection,kind:'other'}:null;
  let name, id, kind;
  if(selection==='manual:self'){
    const email=Session.getActiveUser().getEmail().toLowerCase();
    if(!email||!email.includes('@'))return null;
    name=email.split('@')[0].split(/[._-]+/).filter(Boolean).map(part=>part[0].toUpperCase()+part.slice(1)).join(' ');
    id='manual:self:'+Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,email));
    kind='self';
  }else if(selection.startsWith('manual:other:')){
    name=selection.slice('manual:other:'.length).normalize('NFKC').trim().replace(/ +/g,' ');
    if(!/^[\p{L}][\p{L}\p{M} .’'\-]{0,79}$/u.test(name))throw new Error('Enter a valid cover provider name of up to 80 characters.');
    id='manual:other:'+encodeURIComponent(name.toLowerCase());
    kind='other';
  }else return null;
  const words=value=>String(value).normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}]+/gu)?.sort().join(' ');
  const match=[...teachers.values()].find(person=>(!person.manual||kind==='other'&&(person.manual==='self'||person.hrProfile))&&words(person.name)===words(name));
  if(match)return {id:match.id,kind};
  if(!teachers.has(id))teachers.set(id,{id,name,department:'',departmentLabel:'',role:'Regular',scheduled:0,load:0,confirmed:0,history:0,manual:kind});
  return {id,kind};
}

function coverSplitIdentity_(slot, detail) {
  const subject=String(detail?.subject||slot?.label||'').toLowerCase().replace(/\s+[678]$/,'');
  const group=String(detail?.group??slot?.section??'').trim();
  const published=detail?.group!=null;
  const grade=Number(detail?.grade||group.match(/^Grade ([678])\b/i)?.[1]||String(slot?.label||'').match(/\s([678])$/)?.[1]);
  const section=group.replace(/^Grade [678]\s+/i,'');
  if(/^visual arts?$/.test(subject)&&grade>6){
    const half=section.match(published?/^([1-6])([12])$/:/^([1-6])([AB])$/i);
    if(half)return {key:'art:'+grade+':'+half[1],half:half[2].toUpperCase()};
  }
  if(/^(pe|physical education)$/.test(subject)&&grade>=6&&grade<=8){
    const half=section.match(published||/^\d{2}$/.test(section)?/^([1-6])([12])$/:/^([1-6])([AB])$/i);
    if(half)return {key:'pe:'+grade+':'+half[1],half:half[2].toUpperCase()};
  }
  if(/^(music|drama)$/.test(subject)&&grade>=6&&grade<=8){
    const number=section.match(published?/^[12]([1-6])$/:/^([1-6])[AB]?$/i);
    if(number)return {key:'rotation:'+grade+':'+number[1],half:subject};
  }
  return null;
}

function readCoverPlan_(options = {}) {
  const settings = coverRows_('Cover setup');
  const week = coverDate_(options.week || settings[0][1]);
  const semester = Number(options.semester || settings[1][1]);
  if (new Date(week + 'T00:00:00Z').getUTCDay() !== 0 ||
      (!options.requireSchedule&&!options.roster?![1,2].includes(semester):!Number.isInteger(semester)||semester<1||semester>99)) {
    throw new Error('Choose a Sunday and an available semester in Cover setup.');
  }
  const dates = COVER_DAYS.map((day, index) => dateWithOffset_(week, index));
  const teachers = new Map();
  for (const [rawId, name, department, role, s1, s2] of options.roster||coverRows_('Teachers')) {
    if ([rawId, name, department, role, s1, s2].every(value => value === '')) continue;
    const id = String(rawId).trim();
    const scheduled = semester === 1 ? s1 : s2;
    if (!id || !name || teachers.has(id) || !['Cover', 'Regular', 'Leader', 'Principal', 'Excluded', 'Inactive'].includes(role)
        || !Number.isInteger(scheduled) || scheduled < 0) {
      throw new Error('Check the teacher ID, role and semester load for ' + (name || id || 'a blank roster entry') + '.');
    }
    teachers.set(id, {id, name, department: String(department).trim().toLowerCase(), departmentLabel: department,
      role, scheduled, load: scheduled, confirmed: 0, history: 0});
  }

  for(const person of options.hrProfiles||[])teachers.set(person.id,{id:person.id,name:person.name,department:'',departmentLabel:'',
    role:'Regular',scheduled:0,load:0,confirmed:0,history:0,manual:'other',hrProfile:person});
  const manualSelf=manualCoverProvider_('manual:self',teachers);
  const manualSelections=new Map((options.nominations||[]).map(([key,id])=>[key,
    id.startsWith('manual:combine:')?id:manualCoverProvider_(id,teachers)?.id||id]));
  const manualReplacement=manualCoverProvider_(options.manualReplacement,teachers);
  const resolveProvider=selection=>manualCoverProvider_(selection,teachers)?.id||selection;
  const outsideHelpers=[...new Set((options.outsideHelpers||[]).map(resolveProvider))]
    .map(id=>teachers.get(id)).filter(teacher=>teacher?.manual==='other');
  const handovers=new Map([...(options.handovers||[]).map(([absent,provider,limit])=>[absent,{provider:resolveProvider(provider),limit}]),
    ...(options.savedHandovers||[]).map(([absent,provider,limit])=>[absent,{provider,limit}])]);
  const periodBlocks=new Map();
  for(const [provider,periods] of options.periodBlocks||[]){
    const id=resolveProvider(provider);
    periodBlocks.set(id,new Set([...(periodBlocks.get(id)||[]),...periods]));
  }
  for(const [id,periods] of options.savedPeriodBlocks||[])
    periodBlocks.set(id,new Set([...(periodBlocks.get(id)||[]),...periods]));
  const timetable = new Map();
  for (const [id, term, day, period, type, label, section, room] of options.timetable||coverRows_('Timetable')) {
    if (Number(term) !== semester) continue;
    const key = coverKey_(id, day, period);
    if (!teachers.has(String(id)) || !COVER_DAYS.includes(day) || !Number.isInteger(period) || period < 1 || period > 8
        || !['Class', 'Blocked', 'SL duty'].includes(type) || timetable.has(key)) {
      throw new Error('Check the timetable entry for ' + [id, day, period].join(' / ') + '.');
    }
    timetable.set(key, {type, label, section, room});
  }

  function datedEntries(name) {
    const result = new Map();
    for (const [rawDate, rawId, period, status] of coverRows_(name).concat(options[name] || [])) {
      if ([rawDate, rawId, period, status].every(value => value === '' || value === undefined)) continue;
      const date = coverDate_(rawDate);
      if (date < week || date > dates[4]) continue;
      const id = String(rawId).trim();
      if (!teachers.has(id) || (period !== '' && (!Number.isInteger(period) || period < 1 || period > 8))
          || (name === 'Availability' && !['Available', 'Unavailable'].includes(status))) {
        throw new Error('Check the ' + name + ' entry for ' + date + ' / ' + id + '.');
      }
      for (const slot of period === '' ? [1, 2, 3, 4, 5, 6, 7, 8] : [period]) {
        const key = coverKey_(date, slot, id);
        const value = name === 'Absences' ? 'Absent' : status;
        if (result.has(key) && result.get(key) !== value) throw new Error('Conflicting availability for ' + key + '.');
        result.set(key, value);
      }
    }
    return result;
  }

  const absences = datedEntries('Absences');
  const availability = datedEntries('Availability');
  const booked = new Map();
  const covered = new Set();
  const inherited=new Map();
  const dailyCounts = new Map();
  if (options.date) {
    const day = COVER_DAYS[dates.indexOf(options.date)];
    for (const [key,slot] of timetable) {
      const [id,slotDay] = key.split('|');
      if (slotDay===day && slot.type==='Class') dailyCounts.set(id,(dailyCounts.get(id)||0)+1);
    }
  }
  for (const row of coverRows_('Cover log')) {
    if (row[15] !== 'Confirmed') continue;
    if(options.replacing&&coverRecordKey_('Cover log',row)===coverRecordKey_('Cover log',options.replacing))continue;
    const date = coverDate_(row[0]);
    const [, , term, period, absentId, , , , , coverId] = row;
    const teacher = teachers.get(String(coverId));
    if (teacher) teacher.history++;
    if (!dates.includes(date)) continue;
    if (Number(term) !== semester) throw new Error('This week already has confirmed cover in a different semester.');
    const key = coverKey_(date, period, coverId);
    const absentKey = coverKey_(date, period, absentId);
    const pair=row[16]?.pair||'';
    if ((booked.has(key)&&(!pair||booked.get(key)!==pair)) || covered.has(absentKey)) throw new Error('Duplicate confirmed cover for ' + date + ' P' + period + '.');
    const day = COVER_DAYS[dates.indexOf(date)];
    const commitment = timetable.get(coverKey_(coverId, day, period));
    const combined=row[16]?.combined===true;
    if (!options.replacing&&(absences.has(key) || availability.get(key) === 'Unavailable' ||
        (commitment && !combined && !(teacher && teacher.role === 'Leader' && commitment.type === 'SL duty')))) {
      throw new Error('Confirmed cover conflicts with availability for ' + key + '. Void the affected Cover log row and rebuild.');
    }
    const firstCoverAtTime = !booked.has(key);
    booked.set(key,pair);
    covered.add(absentKey);
    const absent=String(absentId);
    if(date===options.date&&handovers.get(absent)?.provider===String(coverId))
      inherited.set(absent,(inherited.get(absent)||0)+1);
    if (teacher&&!combined) {
      if (date===options.date && firstCoverAtTime) {
        dailyCounts.set(teacher.id,(dailyCounts.get(teacher.id)||0)+1);
      }
      teacher.confirmed++;
      teacher.load++;
    }
  }

  const jobs = [];
  if(options.replacing){
    const [rawDate,,,period,id,,label,section,room]=options.replacing;
    const date=coverDate_(rawDate), teacher=teachers.get(String(id));
    if(!teacher)throw new Error('The absent teacher is missing from the cover roster.');
    jobs.push({date,day:COVER_DAYS[dates.indexOf(date)],period:Number(period),teacher,department:teacher.department,label,section,room});
  }else{
  dates.forEach((date, index) => {
    if(options.date&&date!==options.date)return;
    const day = COVER_DAYS[index];
    for (let period = 1; period <= 8; period++) {
      for (const teacher of teachers.values()) {
        const key = coverKey_(date, period, teacher.id);
        if (!absences.has(key) || covered.has(key)) continue;
        const slot = timetable.get(coverKey_(teacher.id, day, period));
        if (slot && slot.type === 'Class') jobs.push({date, day, period, teacher, department: teacher.department, ...slot});
      }
    }
  });
  }

  const roster = Array.from(teachers.values()).filter(teacher => !teacher.manual&&!['Inactive','Excluded'].includes(teacher.role))
    .sort((a, b) => a.history - b.history || a.name.localeCompare(b.name));
  const scheduledIds=new Set([...timetable.keys()].map(key=>key.split('|')[0]));
  const departmentKey=job=>coverKey_(job.teacher.id,job.period);
  const departmentRequired=job=>options.departmentOnly?.has(departmentKey(job))===true;
  function companion(job,teacher){
    const absentKey=coverKey_(job.teacher.id,job.day,job.period), availableKey=coverKey_(teacher.id,job.day,job.period);
    const slot=timetable.get(availableKey);
    if(slot?.type!=='Class')return null;
    const first=coverSplitIdentity_(job,options.details?.get(absentKey));
    const second=coverSplitIdentity_(slot,options.details?.get(availableKey));
    return first&&second&&first.key===second.key&&first.half!==second.half?slot:null;
  }
  function exclusion(job,teacher,combine=false,selfSelected=false) {
    const key = coverKey_(job.date, job.period, teacher.id);
    const slot = timetable.get(coverKey_(teacher.id, job.day, job.period));
    if(teacher.role==='Excluded')return {kind:'Teachers',reason:'Excluded from taking cover in the cover roster.'};
    if(teacher.role==='Inactive')return {kind:'Teachers',reason:'Inactive in the cover roster.'};
    if(teacher.id===job.teacher.id)return {kind:'Absences',reason:'This is the absent teacher.'};
    if(options.excluded?.has(teacher.id))return {kind:'Date exclusion',reason:'Excluded from taking cover for this date.'};
    if(teacher.hrProfile&&!teacher.hrProfile.availability[COVER_DAYS.indexOf(job.day)]?.includes(job.period))
      return {kind:'Availability',reason:'This period is outside the HR helper’s saved availability.'};
    if(periodBlocks.get(teacher.id)?.has(job.period))return {kind:'Cover setup',reason:'Blocked from taking cover in this period.'};
    if(departmentRequired(job)&&(!job.department||teacher.department!==job.department))
      return {kind:'Department',reason:job.department?
        'This lesson requires cover from '+job.teacher.departmentLabel+'.':'The absent teacher has no department recorded.'};
    if(absences.has(key))return {kind:'Absences',reason:'Recorded absent during this period.'};
    if(booked.has(key))return {kind:'Cover log',reason:'Already confirmed to cover another lesson in this period.'};
    if(availability.get(key)==='Unavailable')return {kind:'Availability',reason:'Marked unavailable during this period.'};
    const explicitlyAvailable=availability.get(key)==='Available'||periodBlocks.has(teacher.id);
    if(!selfSelected&&teacher.role==='Principal'&&!explicitlyAvailable)return {kind:'Availability',reason:'The Principal needs an explicit availability record for this period.'};
    if(!selfSelected&&options.requireSchedule&&!teacher.manual&&!scheduledIds.has(teacher.id)&&!explicitlyAvailable)
      return {kind:'Availability',reason:'No entries in the approved timetable for this teacher. Explicit availability is required.'};
    if(combine)return companion(job,teacher)?null:{kind:'Timetable',reason:'No matching split class in this period.'};
    if(slot&&!(slot.type==='SL duty'&&teacher.role==='Leader'))return {kind:'Timetable',
      reason:(slot.type==='Class'?'Teaching ':slot.type==='Blocked'?'Protected commitment: ':'Subject leader duty: ')+slot.label+'.'};
    if(teacher.dailyRemaining===0) return {kind:'Load',reason:'This teacher has reached their daily contact limit.'};
    if(teacher.loadAtStart>=27&&['Cover','Leader'].includes(teacher.role))
      return {kind:'Load',reason:'This teacher has reached the 27-period cover limit.'};
    return null;
  }
  for(const teacher of teachers.values()){
    teacher.loadAtStart=teacher.load;
    teacher.deficit=options.deficits?.get(teacher.id)||0;
    const dailyCap=teacher.manual==='other'?(COVER_DAYS[dates.indexOf(options.date)]==='Thu'?6:8):teacher.deficit>0?7:6;
    teacher.dailyRemaining=options.date ? Math.max(0,dailyCap-(dailyCounts.get(teacher.id)||0)) : Infinity;
  }
  const jobsByKey=new Map(jobs.map(job=>[departmentKey(job),job]));
  const peSets=new Map(), primary=new Map(), pairKeys=new Map();
  if(options.combinePE){
    for(const job of jobs){
      const split=coverSplitIdentity_(job,options.details?.get(coverKey_(job.teacher.id,job.day,job.period)));
      if(!split?.key.startsWith('pe:'))continue;
      const key=coverKey_(job.date,job.period,split.key);
      if(!peSets.has(key))peSets.set(key,[]);
      peSets.get(key).push({job,half:split.half});
    }
    for(const [key,items] of peSets)if(items.length===2&&items[0].half!==items[1].half){
      primary.set(items[1].job,items[0].job);pairKeys.set(items[0].job,key);
    }
  }
  const leaders=jobs.filter(job=>!primary.has(job));
  const fixed=new Map(), reserved=new Map(), manualLoads=new Map(), rejected=[], accepted=[];
  const timeKey=(job,teacher)=>coverKey_(job.date,job.period,teacher.id);
  const siblings=new Map([...primary].map(([sibling,first])=>[first,sibling]));
  const requestsFor=(job,provider)=>[job,siblings.get(job)].filter(other=>other&&handovers.get(other.teacher.id)?.provider===provider);
  const meetsLimit=(job,provider)=>requestsFor(job,provider).every(other=>
    (inherited.get(other.teacher.id)||0)<handovers.get(other.teacher.id).limit);
  const markInherited=(job,provider)=>{for(const other of requestsFor(job,provider))
    inherited.set(other.teacher.id,(inherited.get(other.teacher.id)||0)+1);};
  for(const [key,selection] of [...manualSelections].reverse()){
    const combine=selection.startsWith('manual:combine:'),id=combine?selection.slice('manual:combine:'.length):selection;
    const selfSelected=(options.nominations||[]).some(pair=>pair[0]===key&&pair[1]==='manual:self');
    const nominatedJob=jobsByKey.get(key), job=primary.get(nominatedJob)||nominatedJob, teacher=teachers.get(id);
    if(!job||!teacher||fixed.has(job))continue;
    const time=timeKey(job,teacher);
    const sibling=siblings.get(job);
    const block=exclusion(job,teacher,combine,selfSelected)||(sibling?exclusion(sibling,teacher,combine,selfSelected):null);
    if(block||reserved.has(time)||!meetsLimit(job,id)||(!combine&&(manualLoads.get(id)||0)>=teacher.dailyRemaining)||(!combine&&['Cover','Leader'].includes(teacher.role)&&
      teacher.loadAtStart+(manualLoads.get(id)||0)>=27)){
      rejected.push(teacher.name+' · period '+job.period+': '+(block?.reason||'A conflicting assignment, cover limit or handover limit prevents this selection.'));
      continue;
    }
    const companionSlot=combine?companion(job,teacher):null;
    fixed.set(job,{teacher,combined:combine,room:companionSlot?.room||'',reason:combine?
      'Combined with '+companionSlot.label+(companionSlot.room?' in '+companionSlot.room:''):
      teacher.manual?'External availability confirmed manually':'Selected manually'});
    reserved.set(time,job);
    if(!combine)manualLoads.set(id,(manualLoads.get(id)||0)+1);
    markInherited(job,id);
    accepted.push(key);
  }
  if(options.combinePE)for(const job of leaders){
    if(fixed.has(job)||pairKeys.has(job))continue;
    const split=coverSplitIdentity_(job,options.details?.get(coverKey_(job.teacher.id,job.day,job.period)));
    if(!split?.key.startsWith('pe:'))continue;
    const teacher=roster.find(t=>!reserved.has(timeKey(job,t))&&!exclusion(job,t,true)&&meetsLimit(job,t.id));
    if(!teacher)continue;
    const slot=companion(job,teacher);
    fixed.set(job,{teacher,combined:true,room:slot.room,reason:'Combined with '+slot.label});
    reserved.set(timeKey(job,teacher),job);
    markInherited(job,teacher.id);
  }
  for(const job of leaders){
    if(fixed.has(job))continue;
    const sibling=siblings.get(job);
    for(const id of new Set([handovers.get(job.teacher.id)?.provider,handovers.get(sibling?.teacher.id)?.provider])){
      const teacher=teachers.get(id);
      if(!teacher||reserved.has(timeKey(job,teacher))||!meetsLimit(job,id)||exclusion(job,teacher)||sibling&&exclusion(sibling,teacher)||(manualLoads.get(id)||0)>=teacher.dailyRemaining||
        (['Cover','Leader'].includes(teacher.role)&&teacher.loadAtStart+(manualLoads.get(id)||0)>=27))continue;
      fixed.set(job,{teacher,reason:'Schedule handover'});
      reserved.set(timeKey(job,teacher),job);
      manualLoads.set(id,(manualLoads.get(id)||0)+1);
      markInherited(job,id);
      break;
    }
  }
  const automaticJobs=leaders.filter(job=>!fixed.has(job));
  for(const [id,count] of manualLoads)teachers.get(id).load+=count;
  const automatic=optimizeCover_(automaticJobs,roster,(job,teacher)=>!exclusion(job,teacher)&&!reserved.has(timeKey(job,teacher))&&
    !requestsFor(job,teacher.id).length&&
    ![...primary].some(([sibling,leader])=>leader===job&&exclusion(sibling,teacher)),manualLoads);
  for(const [id,count] of manualLoads)teachers.get(id).load-=count;
  const choices=new Map(automaticJobs.map((job,index)=>[job,automatic[index]]));
  const openJobs=automaticJobs.filter(job=>!choices.get(job));
  const outsideJobs=openJobs.filter(job=>!departmentRequired(job)&&!(siblings.has(job)&&departmentRequired(siblings.get(job))));
  const outsideByDay=new Map();
  for(const job of outsideJobs){
    if(!outsideByDay.has(job.date))outsideByDay.set(job.date,new Map());
    const periods=outsideByDay.get(job.date);
    periods.set(job.period,(periods.get(job.period)||0)+1);
  }
  const outsideNeed=[...outsideByDay].map(([date,periods])=>{
    const jobs=[...periods.values()].reduce((sum,count)=>sum+count,0);
    const simultaneous=Math.max(...periods.values());
    return {date,jobs,simultaneous,minimum:simultaneous};
  });
  const external=outsideHelpers.length?optimizeCover_(outsideJobs,outsideHelpers,(job,teacher)=>
    !exclusion(job,teacher)&&!reserved.has(timeKey(job,teacher))&&!requestsFor(job,teacher.id).length&&
    !(siblings.has(job)&&exclusion(siblings.get(job),teacher)),manualLoads):[];
  outsideJobs.forEach((job,index)=>{
    if(external[index])choices.set(job,{...external[index],reason:'Outside helper · available period'});
  });

  const proposals = jobs.map(job => {
    const leader=primary.get(job)||job,pair=pairKeys.get(leader)||'';
    const choice = fixed.get(leader)||choices.get(leader);
    const teacher = choice && choice.teacher;
    const before = teacher ? teacher.load : '';
    if(teacher&&!choice.combined&&job===leader)teacher.load++;
    const after = teacher ? teacher.load : '';
    const flags = [];
    if (!teacher) flags.push('UNFILLED');
    if (after === 27 && teacher?.manual!=='other'&&!choice?.combined&&job===leader) flags.push('AT 27');
    if (after > 27 && teacher?.manual!=='other'&&!choice?.combined&&job===leader) flags.push('OVER 27');
    if (teacher && teacher.role === 'Principal') flags.push('PRINCIPAL');
    if(choice?.combined||pair)flags.push('COMBINED');

    return {job, teacher, before, after, pair, pairFollower:job!==leader, combined:Boolean(choice?.combined),combinedRoom:choice?.room||'',reason: choice ? (pair?'Combined PE halves':choice.reason) : departmentRequired(job)?
      'No eligible cover in '+(job.teacher.departmentLabel||'the required department')+'.':'No eligible cover', flag: flags.join(' / ')};
  });
  function evidence(index){
    const {job,teacher,reason}=proposals[index];
    return {date:job.date,day:job.day,period:job.period,label:job.label,section:job.section,
      absent:{id:job.teacher.id,name:job.teacher.name},chosen:teacher?.name||'',reason,
      teachers:[...teachers.values()].filter(person=>!person.manual||person.id===teacher?.id||person.id===manualReplacement?.id).map(person=>{
        const block=candidateBlock(job,person);
        const competing=block?null:proposals.find((proposal,n)=>n!==index&&proposal.job.date===job.date&&
          proposal.job.period===job.period&&proposal.teacher?.id===person.id);
        return {id:person.id,name:person.name,...(block||(competing?
          {kind:'Proposal',reason:'Proposed for '+competing.job.label+' in this period.'}:
          {kind:'Eligible',reason:'Eligible for this period.'}))};
      }).sort((a,b)=>a.name.localeCompare(b.name))};
  }
  function candidateBlock(job,teacher){
    const reservedJob=reserved.get(timeKey(job,teacher));
    const otherManual=(manualLoads.get(teacher.id)||0)-(reservedJob&&!fixed.get(reservedJob)?.combined?1:0);
    const leader=primary.get(job)||job;
    return exclusion(job,teacher)||[...primary].filter(([sibling,first])=>first===leader&&sibling!==job).map(([sibling])=>exclusion(sibling,teacher)).find(Boolean)||
      (otherManual>=teacher.dailyRemaining?{kind:'Load',reason:'This teacher has reached their daily contact limit.'}:null)||
      (!meetsLimit(leader,teacher.id)&&fixed.get(leader)?.teacher.id!==teacher.id?{kind:'Cover setup',reason:'This provider has reached the schedule handover limit.'}:null)||(['Cover','Leader'].includes(teacher.role)&&teacher.loadAtStart+otherManual>=27?
      {kind:'Load',reason:'This teacher has reached the 27-period cover limit with other manual selections.'}:null);
  }
  const candidates=proposals.map(({job},index)=>evidence(index).teachers
    .filter(person=>(person.kind==='Eligible'||person.kind==='Proposal')&&(!teachers.get(person.id).manual||person.id===proposals[index].teacher?.id||person.id===manualReplacement?.id))
    .map(person=>({id:person.id,name:person.name,competing:person.kind==='Proposal'})));
  const combinedCandidates=proposals.map(({job})=>roster.flatMap(teacher=>{
    const slot=companion(job,teacher);
    return slot&&!exclusion(job,teacher,true)?[{id:'manual:combine:'+teacher.id,teacherId:teacher.id,name:teacher.name,lesson:slot.label,room:slot.room}]:[];
  }));
  return {week, semester, mode:options.deficits?'deficit':'productive', date:options.date||'', excluded:[...(options.excluded||[])].sort(),
    departmentOnly:[...(options.departmentOnly||[])].sort(), departmentKey, proposals, roster:roster.concat(outsideHelpers), evidence,candidates,combinedCandidates,rejected,
    outsideNeed, outsideRestricted:openJobs.length-outsideJobs.length,
    manualSelf:proposals.map(({job})=>Boolean(manualSelf&&!exclusion(job,teachers.get(manualSelf.id),false,true))),
    manualReplacement:manualReplacement&&teachers.get(manualReplacement.id),
    pairLeaders:proposals.map(({job})=>departmentKey(primary.get(job)||job)),
    handovers:options.handovers||[],periodBlocks:options.periodBlocks||[],
    savedHandovers:[...handovers].map(([absent,{provider,limit}])=>[absent,provider,limit]),
    savedPeriodBlocks:[...periodBlocks].map(([provider,periods])=>[provider,[...periods]]),
    handoverResults:[...handovers].map(([absent,{provider,limit}])=>({absent:teachers.get(absent)?.name||absent,
      provider:teachers.get(provider)?.name||provider,limit,assigned:proposals.filter(p=>p.job.teacher.id===absent&&p.teacher?.id===provider).length,
      lessons:jobs.filter(job=>job.teacher.id===absent).length})),
    nominations:(options.nominations||[]).filter(([key])=>accepted.includes(key))};
}

function proposalValues_(plan) {
  return plan.proposals.map(({job, teacher, before, after, reason, flag, combined, combinedRoom}) =>
    [job.date, job.period, job.teacher.name, job.label, String(job.section), String(combined?combinedRoom:job.room), teacher ? teacher.name : '', before, after, reason, flag]
  );
}

function planToken_(plan) {
  const rows = plan.proposals.map(({job, teacher, before, after, reason, flag}) =>
    [job.date, job.period, job.teacher.id, job.teacher.name, job.label, job.section, job.room,
      teacher ? teacher.id : '', teacher ? teacher.name : '', before, after, reason, flag]
  );
  return JSON.stringify([plan.week, plan.semester, plan.date, plan.mode, plan.excluded, plan.departmentOnly, plan.nominations,plan.handovers,plan.periodBlocks, rows, plan.dutyProposals||[]]);
}

function proposalDigest_(plan) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, planToken_(plan)));
}

/** Minimum-cost flow schedules the whole week, including competing classes in the same period. */
function optimizeCover_(jobs, roster, eligible, manualLoads = new Map()) {
  const graph = [[], []];
  const source = 0;
  const sink = 1;
  const zero = () => [0, 0, 0, 0, 0, 0, 0, 0];
  // Compare counts of unfilled, principal, overload, leader, outside-department,
  // and same-department assignments in that order, then compare overall load.
  const cost = (index, amount = 1) => zero().map((value, i) => i === index ? amount : value);
  const vertex = () => graph.push([]) - 1;
  function edge(from, to, price) {
    const forward = {to, remaining: 1, price, reverse: graph[to].length};
    graph[to].push({to: from, remaining: 0, price: price.map(x => -x), reverse: graph[from].length});
    graph[from].push(forward);
    return forward;
  }

  const teacherNodes = new Map(roster.map(teacher => [teacher.id, vertex()]));
  const timeNodes = new Map();
  const opportunities = new Map(roster.map(teacher => [teacher.id, 0]));
  const choices = jobs.map(job => {
    const node = vertex();
    edge(source, node, zero());
    edge(node, sink, cost(0));
    return roster.filter(teacher => eligible(job, teacher)).map(teacher => {
      const key = [teacher.id, job.date, job.period].join('|');
      if (!timeNodes.has(key)) {
        const timeNode = vertex();
        timeNodes.set(key, timeNode);
        edge(timeNode, teacherNodes.get(teacher.id), zero());
        opportunities.set(teacher.id, opportunities.get(teacher.id) + 1);
      }
      const same = job.department && job.department === teacher.department;
      const tier = {Principal: [1, 'Principal'], Leader: [3, 'Subject leader'],
        Cover: [-1, 'Designated cover']}[teacher.role] ||
        (same ? [5, 'Same department'] : [4, 'Other department']);
      const price=cost(tier[0]);
      price[7]=price[6];
      for(let index=6;index>2;index--) price[index]=price[index-1];
      price[2]=teacher.deficit>0?-1:0;
      return {teacher, reason:teacher.deficit>0?'Outstanding deficit · '+tier[1]:tier[1],
        edge: edge(node, timeNodes.get(key), price)};
    });
  });

  for (const teacher of roster) {
    for (let index = 0; index < Math.min(opportunities.get(teacher.id),(teacher.dailyRemaining??Infinity)-(manualLoads.get(teacher.id)||0)); index++) {
      const before = teacher.load + index;
      if (before >= 27 && ['Cover', 'Leader'].includes(teacher.role)) break;
      const price = cost(7, before);
      if (before >= 27 && teacher.role === 'Regular' && teacher.manual!=='other') price[3] = 1;
      edge(teacherNodes.get(teacher.id), sink, price);
    }
  }

  function isLower(left, right) {
    if (!right) return true;
    for (let i = 0; i < left.length; i++) {
      if (left[i] !== right[i]) return left[i] < right[i];
    }
    return false;
  }

  for (let remaining = jobs.length; remaining > 0; remaining--) {
    const distance = [];
    const parent = [];
    const queued = new Set([source]);
    const queue = [source];
    distance[source] = zero();
    // Residual edges allow a tentative assignment to move when it blocks a better solution.
    for (let head = 0; head < queue.length; head++) {
      const from = queue[head];
      queued.delete(from);
      if (from === sink) continue;
      graph[from].forEach((arc, index) => {
        if (!arc.remaining || arc.to === source) return;
        const candidate = distance[from].map((value, i) => value + arc.price[i]);
        if (!isLower(candidate, distance[arc.to])) return;
        distance[arc.to] = candidate;
        parent[arc.to] = [from, index];
        if (!queued.has(arc.to)) {
          queued.add(arc.to);
          queue.push(arc.to);
        }
      });
    }
    for (let node = sink; node !== source;) {
      const [from, index] = parent[node];
      const arc = graph[from][index];
      arc.remaining--;
      graph[node][arc.reverse].remaining++;
      node = from;
    }
  }
  return choices.map(options => options.find(option => !option.edge.remaining));
}

let coverStore_;

function coverAccess_() {
  const email=Session.getActiveUser().getEmail().toLowerCase();
  if (!email) throw new Error('Open Cover with your school account.');
  const raw=PropertiesService.getScriptProperties().getProperty('COVER_PORTAL_STORE');
  if(!raw)throw new Error('Cover storage has not been set up.');
  const config=JSON.parse(raw);
  if(!Array.isArray(config.editors)||!config.editors.includes(email))throw new Error('Cover edit access is required.');
  return config;
}

function openCoverWorkbook_() {
  coverStore_=SpreadsheetApp.openById(coverAccess_().id);
  coverEventCache_=null;
}

const COVER_LEAVE_TYPES = [
  ['compensation','Compensation leave / time off in lieu'],
  ['annual','Annual leave'], ['personal','Personal leave'], ['unpaid','Unpaid leave'],
  ['sick','Sick leave'], ['medical','Medical appointment or treatment'],
  ['occupational','Work injury or occupational illness'],
  ['compassionate','Compassionate or bereavement leave'],
  ['emergency','Emergency leave'], ['family','Family or dependent care leave'],
  ['maternity','Maternity leave'], ['paternity','Paternity leave'],
  ['parental','Parental or adoption leave'], ['pregnancy-loss','Pregnancy loss leave'],
  ['marriage','Marriage leave'], ['religious','Religious observance or pilgrimage leave'],
  ['study','Study or examination leave'], ['professional','Professional development leave'],
  ['official','Official school business'], ['field-trip','Field trip'], ['competition','School competition'],
  ['jury','Court, jury or civic duty'],
  ['military','Military or national service leave'], ['sabbatical','Sabbatical or career break'],
  ['administrative','Administrative leave'], ['other','Other authorised leave']
];

const COVER_DEFICIT_EXEMPT = new Set(['official','field-trip','competition']);

function coverDeficitPolicy_() {
  const saved = PropertiesService.getScriptProperties().getProperty('COVER-deficit-policy');
  const policy = JSON.parse(saved || '{}');
  const selected = Array.isArray(policy) ? policy : policy.included || [];
  const included = COVER_LEAVE_TYPES.map(([id])=>id)
    .filter(id=>selected.includes(id)&&!COVER_DEFICIT_EXEMPT.has(id));
  return {types:COVER_LEAVE_TYPES, included, exempt:[...COVER_DEFICIT_EXEMPT],
    baseline:Array.isArray(policy) ? {} : policy.baseline || {}, coverCredit:1, dutyCredit:0.5};
}

function saveCoverDeficitLeaveTypes(included, baseline) {
  coverAccess_();
  if (!Array.isArray(included)) throw new Error('Choose the leave categories to save.');
  const allowed = new Set(COVER_LEAVE_TYPES.map(([id])=>id));
  if (included.some(id=>!allowed.has(id))) throw new Error('Check the selected leave categories.');
  if (!baseline || typeof baseline !== 'object') throw new Error('Reload Cover setup before saving.');
  const weeklyCount = value => {
    if (value === '' || value == null) return null;
    const count = Number(value);
    if (!Number.isSafeInteger(count) || count < 0) throw new Error('Enter a whole number of duties, zero or more.');
    return count;
  };
  PropertiesService.getScriptProperties().setProperty('COVER-deficit-policy',JSON.stringify({
    included:[...new Set(included)].filter(id=>!COVER_DEFICIT_EXEMPT.has(id)),
    baseline:{teacher:weeklyCount(baseline.teacher),leader:weeklyCount(baseline.leader)}
  }));
  return coverDeficitPolicy_();
}

function loadPlannerCover() {
  openCoverWorkbook_();
  const settings = coverRows_('Cover setup');
  const today = Utilities.formatDate(new Date(), 'Asia/Bahrain', 'yyyy-MM-dd');
  const offset = new Date(today + 'T00:00:00Z').getUTCDay();
  return {
    today,
    deficitPolicy:coverDeficitPolicy_(),
    hrHelpers:hrEmergencyCoverProfiles_(),
    week: settings[0][1] ? coverDate_(settings[0][1]) : dateWithOffset_(today, -offset),
    semester: Number(settings[1][1]) === 2 ? 2 : 1,
    teachers: coverOperationalData_(Number(settings[1][1])===2?2:1).roster.filter(row => row[0]&&row[3]!=='Inactive').map(row => [String(row[0]), row[1], row[2]])
      .sort((a, b) => a[1].localeCompare(b[1]))
  };
}

const PUBLISHED_COVER_STAFF_IDS = ['0103','1005','2526','9702','1857','1752','1720','1411','2514','2421','2520','1629','2623',
    '1315','2525','2417','1858','2627','2418','2112','2259','1310','1601','2614','2602','2523','2522','2501','2503','2323'];

function coverOperationalData_(semester){
  const saved=PropertiesService.getScriptProperties().getProperties(),term='S'+semester;
  const [names,subjects,records]=PUBLISHED_TIMETABLE;
  const ids=PUBLISHED_COVER_STAFF_IDS;
  const state=schoolYearState_(FIRST_ALLOCATION_YEAR,saved);
  const directory=new Map([...state.teachers,...state.deletedTeachers].map(teacher=>[teacher.id,teacher]));
  const roster=coverRows_('Teachers').filter(row=>row[0]).map(row=>{
    const [id,name]=row,staff=directory.get('staff:'+ids.indexOf(String(id)));
    return staff?[id,staff.name||name,row[2],staff.deleted?'Inactive':row[3],...row.slice(4)]:row;
  });
  const rosterIds=new Set(roster.map(row=>String(row[0])));
  const timetable=new Map(coverRows_('Timetable').filter(row=>Number(row[1])===semester&&row[0]).map(row=>[
    coverKey_(row[0],row[2],row[3]),row.slice()
  ]));
  const rooms=new Map(defaultRooms_().map(room=>[room.id,room]));
  for(const [key,value] of Object.entries(saved))if(key.startsWith('ROOM-resource|')){
    const room=JSON.parse(value);rooms.set(room.id,{...room,...numberedRoomManifestFields_(room)});
  }
  const details=new Map();
  const excluded=new Set();
  for(const item of coverEvents_())if(item.kind==='Timetable'){
    if(item.row)excluded.delete(item.key);else excluded.add(item.key);
  }
  let added=0,outside=0;
  for(const [grade,group,subjectIndex,teacher] of records[term]){
    if(!grade||!rosterIds.has(ids[teacher]))continue;
    const subject=subjects[subjectIndex],groupKey=[term,subject,grade,group].join('|');
    const roomId=saved['ROOM-assignment|current|'+groupKey]??PUBLISHED_ROOM_ASSIGNMENTS[groupKey];
    const room=rooms.get(roomId)?.name||'';
    for(const slot of PUBLISHED_GROUP_SLOTS[groupKey]||[]){
      const day=COVER_DAYS[Math.floor(slot/8)],period=slot%8+1,key=coverKey_(ids[teacher],day,period);
      const existing=timetable.get(key);
      if(!existing&&excluded.has(coverKey_(ids[teacher],semester,day,period)))continue;
      if(existing&&existing[4]!=='Class')continue;
      if(!existing){timetable.set(key,[ids[teacher],semester,day,period,'Class',subject+' '+grade,group,room]);added++;}
      else if(!existing[7]&&room)existing[7]=room;
      details.set(key,{grade,subject,group});
    }
  }
  for(const [key,row] of timetable)if(row[2]==='Thu'&&Number(row[3])>6){timetable.delete(key);outside++;}
  return {roster,timetable:[...timetable.values()],details,added,outside};
}

function approvedCoverSchedules_(){
  return coverEvents_().filter(item=>item.kind==='Approved timetable').map(item=>item.row);
}

function coverSourceForDate_(semester,date){
  const approved=approvedCoverSchedules_().filter(plan=>plan.semester===semester&&plan.start<=date&&plan.end>=date).at(-1);
  if(!approved)return [1,2].includes(semester)&&date>='2026-08-30'&&date<='2027-08-28'?coverOperationalData_(semester):null;
  const items=coverEvents_().filter(item=>item.kind==='Approved lesson'&&item.transaction===approved.transaction);
  const base=coverRows_('Teachers'),byId=new Map(base.map(row=>[String(row[0]),row]));
  const details=new Map(items.filter(item=>item.row.grade).map(item=>[
    coverKey_(item.row.slot[0],item.row.slot[2],item.row.slot[3]),{grade:item.row.grade,subject:item.row.subject}
  ]));
  const counts=new Map();
  for(const {row:{slot}} of items)if(slot[4]==='Class')counts.set(slot[0],(counts.get(slot[0])||0)+1);
  const roster=approved.roster.map(([id,name,department,role])=>{
    const existing=byId.get(id);
    const load=counts.get(id)||0;
    return [id,iqraDisplayName_(name),existing?.[2]||department,existing?.[3]||role,load,load];
  });
  for(const row of base)if(!roster.some(person=>person[0]===String(row[0])))roster.push([
    String(row[0]),row[1],row[2],row[3],0,0
  ]);
  return {roster,timetable:items.map(item=>item.row.slot),details,approved,added:0,outside:0};
}

function getCoverSemesterChoices(date){
  requireSchoolPlannerEditor_();
  openCoverWorkbook_();
  const saved=PropertiesService.getScriptProperties().getProperties(), day=coverDate_(date);
  const approved=approvedCoverSchedules_().filter(plan=>plan.start<=day&&plan.end>=day);
  const years=[...new Set(approved.map(plan=>plan.year))];
  const calendarYear=Number(day.slice(0,4));
  const year=years[0]??(Number(day.slice(5,7))>=8?calendarYear:calendarYear-1);
  return schoolStructure_(year,saved).terms.filter(term=>!term.archived&&
    (!approved.length||approved.some(plan=>plan.year===year&&plan.semester===Number(term.id.slice(1)))))
    .map(term=>[Number(term.id.slice(1)),term.name]);
}

function publishTimetableForCover(year,term,start,end){
  openCoverWorkbook_();
  allocationYear_(year);
  if(year===CONTINGENCY_PLAN)throw new Error('Choose a school year for the live timetable.');
  return withCoverLock_(()=>{
    start=coverDate_(start);end=coverDate_(end);
    const saved=PropertiesService.getScriptProperties().getProperties();
    requireSchoolTerm_(year,term,saved);
    if(start>end||new Date(start+'T00:00:00Z').getUTCDay()!==0||
      new Date(end+'T00:00:00Z').getUTCDay()!==4)throw new Error('Choose a Sunday start date and a Thursday finish date.');
    const semester=Number(term.slice(1));
    if(approvedCoverSchedules_().some(plan=>plan.semester===semester&&plan.start<=end&&plan.end>=start)){
      throw new Error('An approved timetable already covers these dates.');
    }
    const draft=readScheduleDraft_(saved,scheduleDraftKey_(year,term));
    const state=schoolYearState_(year,saved);
    if(!state.semesters||!draft.entries.length||draft.entries.some(entry=>entry.day===null))throw new Error('Place all lessons and meetings in the draft first.');
    const normal=normalizeScheduleDraft_(draft);
    const ruleIssues=timetableRequiredIssues_(normal);
    if(ruleIssues.size)throw new Error('Resolve required timetable rules first. '+ruleIssues.values().next().value);
    if(normal.setup.days.some(day=>day.weekday>4||schedulePeriods_(normal.setup,day).length>8)){
      throw new Error('Cover currently supports Sunday to Thursday and up to eight periods a day.');
    }
    const existing=coverRows_('Teachers');
    const publishedNames=PUBLISHED_TIMETABLE[0];
    const canonical=name=>String(iqraDisplayName_(name)).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
    const current=new Map();
    const portalRoster=state.teachers.filter(teacher=>!/^New\s+\d+$/i.test(teacher.name));
    const people=portalRoster.map(teacher=>{
      const original=publishedNames[Number(teacher.id.split(':')[1])];
      const match=existing.find(row=>[teacher.name,original].filter(Boolean).some(name=>canonical(name)===canonical(row[1])));
      const id=match?String(match[0]):teacher.id;
      const source=state.semesters[term].filter(section=>effectiveGroups_(state,section,term).some(group=>group.assigned.includes(teacher.id)));
      const department=match?.[2]||source.find(section=>section.groups.some(group=>group.grade))?.label||'';
      current.set(canonical(teacher.name),id);
      current.set(canonical(scheduleTeacherKey_(teacher.name)),id);
      if(original){
        current.set(canonical(original),id);
        current.set(canonical(scheduleTeacherKey_(original)),id);
      }
      return [id,teacher.name,department,match?.[3]||'Regular'];
    });
    for(const [id,name] of existing)if(id&&!current.has(canonical(name)))current.set(canonical(name),String(id));
    const scenario=roomPlanYear_(year);
    const {rooms,assignments} = roomRegistry_(saved);
    const roomNames = new Map(rooms.map(room=>[room.id,room.name]));
    const roomEvents = roomDraft_(scenario,term,saved,roomPlanGroups_(scenario,term,saved),assignments,normal).events;
    const roomByEntry = new Map(roomEvents.map(entry=>[entry.id,roomNames.get(entry.room)||'']));
    const transaction=Utilities.getUuid(),events=[];
    const expected=new Map(),placed=new Map();
    for(const section of state.semesters[term])for(const group of effectiveGroups_(state,section,term)){
      if(group.grade)expected.set(coverKey_(canonical(section.label),canonical('Grade '+group.grade+' '+coverGradeGroup_(section.id,group))),group.periods);
    }
    for(const entry of normal.entries){
      const day=normal.setup.days.find(day=>day.weekday===entry.day);
      const periods=schedulePeriods_(normal.setup,day);
      const span=scheduleSpan_(periods,entry.start,entry.length);
      const group=entry.groups.join(', ');
      const grade=Number(group.match(/^Grade (\d+)\b/i)?.[1])||null;
      if(entry.type==='class')for(const name of entry.groups){
        const groupName=/^(Music|Drama|Maths Essential|Maths Enriched)$/i.test(entry.title)?
          name.replace(/^(Grade [678] \d+)[AB]$/i,'$1'):name;
        const key=coverKey_(canonical(entry.title),canonical(groupName));
        placed.set(key,(placed.get(key)||0)+entry.length);
      }
      for(const teacher of entry.teachers){
        const id=current.get(canonical(teacher));
        if(!id)throw new Error('Match '+teacher+' to a teacher in the portal or Cover roster first.');
        for(const block of span){
          const period=periods.indexOf(block)+1;
          const slot=[id,semester,COVER_DAYS[entry.day],period,entry.type==='class'?'Class':'Blocked',
            entry.title,group,roomByEntry.get(entry.id)||''];
          events.push({kind:'Approved lesson',key:coverKey_(transaction,id,entry.day,period),row:{slot,grade,subject:entry.title}});
        }
      }
    }
    for(const [key,periods] of expected)if(placed.get(key)!==periods){
      throw new Error('The draft does not match the planned weekly periods for every teaching group. Check the Timetable report before approving it.');
    }
    if([...placed.keys()].some(key=>!expected.has(key)))throw new Error('The draft has lessons without a matching class or group.');
    events.push({kind:'Approved timetable',key:transaction,row:{transaction,year,semester,start,end,roster:people,setup:normal.setup}});
    writeCoverEvents_(events,transaction);
    return {year,semester,start,end,entries:events.length-1};
  });
}

function coverGradeGroup_(subject,group){
  if(group.subjectGroup)return group.name;
  if((subject==='PE'||subject==='Visual Art'&&group.grade>6)&&!group.members)return group.name.replace(/^(\d+)([12])$/,
    (_match,number,half)=>number+(half==='1'?'A':'B'));
  if(subject==='Music'||subject==='Drama')return group.name.replace(/^[12](\d+)$/,'$1');
  return group.name;
}

function coverPlannerWorkspace(week,semester){
  openCoverWorkbook_();
  const start=coverDate_(week),end=dateWithOffset_(start,4);
  if(!Number.isInteger(semester)||semester<1||semester>99)throw new Error('Choose a semester.');
  const data=coverSourceForDate_(semester,start)||([1,2].includes(semester)?coverOperationalData_(semester):null);
  const dated=kind=>coverRows_(kind).filter(row=>row[0]&&coverDate_(row[0])>=start&&coverDate_(row[0])<=end)
    .map(row=>[coverDate_(row[0]),...row.slice(1)]);
  return {absence:dated('Absences'),availability:dated('Availability'),
    roster:(data?.roster||[]).map(row=>row.slice(0,6)),timetable:data?.timetable||[],
    added:data?.added||0,outside:data?.outside||0,approved:data?.approved||null,
    history:dated('Cover log').map(row=>({key:coverRecordKey_('Cover log',row),row:row.slice(0,14).concat(row[15])}))};
}

function savePlannerCoverRecord(kind,previous,record){
  openCoverWorkbook_();
  return withCoverLock_(()=>{
    if(!['Absences','Availability','Teachers','Timetable','Cover log'].includes(kind)||(!record&&!previous)){
      throw new Error('Choose a cover record.');
    }
    const normalize=row=>['Absences','Availability','Cover log'].includes(kind)?[coverDate_(row[0]),...row.slice(1)]:row;
    const published=kind==='Teachers'?coverOperationalData_(1).roster:kind==='Timetable'?
      coverOperationalData_(Number((previous||record)[1])).timetable:null;
    const rows=(published||coverRows_(kind)).map(normalize);
    const previousKey=previous?coverRecordKey_(kind,previous):null;
    const prior=rows.find(row=>coverRecordKey_(kind,row)===previousKey);
    const comparable=row=>kind==='Cover log'?row.slice(0,14).concat(row[15]):kind==='Teachers'?row.slice(0,6):row;
    if(previous&&(!prior||JSON.stringify(comparable(prior))!==JSON.stringify(previous)))throw new Error('This record changed. Refresh before saving.');
    if(kind==='Cover log'){
      if(!prior||prior[15]!=='Confirmed'||record)throw new Error('Choose confirmed cover to void.');
      const row=prior.slice();row[15]='Voided';
      writeCoverEvents_([{kind,key:previousKey,row}],Utilities.getUuid());
      return true;
    }
    if(kind==='Teachers'&&!record)throw new Error('Set the teacher to Inactive to keep their history.');
    if(record){
      const roster=new Set(coverRows_('Teachers').map(row=>String(row[0])));
      if(kind==='Teachers'){
        const [id,name,department,role,s1,s2]=record;
        if(!/^[\w:-]{1,50}$/.test(id)||!String(name).trim()||String(name).length>100||String(department).length>90||
          !['Cover','Regular','Leader','Principal','Excluded','Inactive'].includes(role)||
          ![s1,s2].every(load=>Number.isInteger(load)&&load>=0&&load<=60)){
          throw new Error('Enter a teacher ID, name, role and two weekly loads.');
        }
      if(previous&&id!==String(previous[0]))throw new Error('Keep the teacher ID so cover history stays linked.');
      }else if(kind==='Timetable'){
        const [id,term,day,period,type,label,section,room]=record;
        if(!roster.has(id)||![1,2].includes(term)||!COVER_DAYS.includes(day)||!Number.isInteger(period)||
          period<1||period>(day==='Thu'?6:8)||!['Class','Blocked','SL duty'].includes(type)||
          !String(label).trim()||[label,section,room].some(value=>String(value).length>120))throw new Error('Check the teacher, day, period and lesson or duty.');
      }else{
        const [rawDate,id,period,status]=record,date=coverDate_(rawDate);
        const day=new Date(date+'T00:00:00Z').getUTCDay();
        if(day>4||!roster.has(id)||(period!==''&&(!Number.isInteger(period)||period<1||period>(day===4?6:8)))||
          (kind==='Availability'&&!['Available','Unavailable'].includes(status)))throw new Error('Check the date, teacher, period and status.');
      }
    }
    const key=record?coverRecordKey_(kind,record):null;
    if(key!==previousKey&&key&&rows.some(row=>coverRecordKey_(kind,row)===key))throw new Error('A record already exists for this teacher and time.');
    const events=[];
    if(previousKey&&previousKey!==key)events.push({kind,key:previousKey,row:null});
    if(record)events.push({kind,key,row:record});
    writeCoverEvents_(events,Utilities.getUuid());
    return true;
  });
}

function getCoverAnalytics(start,end,semester){
  openCoverWorkbook_();
  start=coverDate_(start);end=coverDate_(end);
  if(!Number.isInteger(semester)||semester<1||semester>99||start>end||end>dateWithOffset_(start,370)){
    throw new Error('Choose a semester and a date range of up to 371 days.');
  }
  const roster=new Map(coverOperationalData_(semester).roster.map(row=>[String(row[0]),row]));
  const sources=new Map();
  function sourceFor(date){
    const week=dateWithOffset_(date,-new Date(date+'T00:00:00Z').getUTCDay());
    if(!sources.has(week)){
      const data=coverSourceForDate_(semester,week);
      if(data)for(const row of data.roster)roster.set(String(row[0]),row);
      sources.set(week,data?{...data,lessons:new Map(data.timetable.filter(row=>row[4]==='Class')
        .map(row=>[coverKey_(row[0],row[2],row[3]),row]))}:null);
    }
    return sources.get(week);
  }
  const dates=(row)=>row[0]&&coverDate_(row[0])>=start&&coverDate_(row[0])<=end;
  const demand=new Map(),absences=coverRows_('Absences').filter(dates);
  const classKey=(date,period,id)=>coverKey_(date,period,String(id));
  for(const [rawDate,id,period] of absences){
    const date=coverDate_(rawDate),day=COVER_DAYS[new Date(date+'T00:00:00Z').getUTCDay()];
    const data=sourceFor(date);
    if(!data)continue;
    for(const slot of period===''?[1,2,3,4,5,6,7,8]:[Number(period)]){
      const key=coverKey_(id,day,slot),session=data.lessons.get(key);
      if(!session)continue;
      demand.set(classKey(date,slot,id),{date,id:String(id),period:slot,label:session[5],
        grade:data.details.get(key)?.grade||Number(String(session[5]).match(/(?:^|\s)([678])(?:\s|$)/)?.[1])||null,
        cause:period===''?'Whole-day absence':'Part-day absence',cover:'',flags:''});
    }
  }
  const logged=coverRows_('Cover log').filter(row=>dates(row)&&Number(row[2])===semester);
  const activeAbsences=new Set(absences.flatMap(([rawDate,id,period])=>
    (period===''?[1,2,3,4,5,6,7,8]:[Number(period)]).map(slot=>classKey(coverDate_(rawDate),slot,id))));
  const snapshots=new Map(coverEvents_().filter(item=>item.kind==='Demand'&&item.row&&
    item.row.semester===semester&&item.row.date>=start&&item.row.date<=end).map(item=>[item.key,item.row]));
  for(const [key,item] of snapshots)if(activeAbsences.has(key)){
    demand.set(key,{...item,cover:'',flags:''});
  }
  const voidedRecords=[];
  for(const row of logged){
    if(row[15]==='Voided'){
      voidedRecords.push({recordKey:coverRecordKey_('Cover log',row),date:coverDate_(row[0]),period:row[3],
        absentId:String(row[4]),absent:row[5],lesson:row[6],coverId:String(row[9]),teacher:row[10],flags:String(row[13]||'')});
      continue;
    }
    if(row[15]!=='Confirmed')continue;
    const date=coverDate_(row[0]),day=COVER_DAYS[new Date(date+'T00:00:00Z').getUTCDay()];
    const key=classKey(date,row[3],row[4]),match=demand.get(key)||snapshots.get(key);
    demand.set(key,{date,id:String(row[4]),period:row[3],label:row[6],
      grade:match?.grade||sourceFor(date)?.details.get(coverKey_(row[4],day,row[3]))?.grade||null,
      cause:match?.cause||'Confirmed without matching absence record',cover:String(row[9]),flags:String(row[13]||''),
      absentName:row[5],coverName:row[10],recordKey:coverRecordKey_('Cover log',row)});
  }
  const dimensions={teachers:new Map(),coverTeachers:new Map(),departments:new Map(),providerDepartments:new Map(),
    grades:new Map(),school:new Map(),weeks:new Map(),causes:new Map(),periods:new Map(),subjects:new Map()};
  const add=(dimension,label,covered)=>{
    const set=dimensions[dimension],row=set.get(label)||[label,0,0];
    row[1]++;if(covered)row[2]++;
    set.set(label,row);
  };
  let filled=0,cross=0,above=0,principal=0;
  const decisions=[];
  for(const item of demand.values()){
    const absent=roster.get(item.id),provider=roster.get(item.cover),covered=Boolean(item.cover);
    const dept=absent?.[2]||'Department unknown',providerDept=provider?.[2]||'Department unknown';
    const day=new Date(item.date+'T00:00:00Z').getUTCDay();
    add('teachers',absent?.[1]||item.absentName||item.id,covered);
    add('departments',dept,covered);
    add('grades',item.grade?'Grade '+item.grade:'Grade unknown',covered);
    add('school','Middle School Cover',covered);
    add('weeks',dateWithOffset_(item.date,-day),covered);
    add('causes',item.cause,covered);
    add('periods',(COVER_DAYS[day]||'Other')+' P'+item.period,covered);
    add('subjects',item.label||'Subject unknown',covered);
    decisions.push({date:item.date,period:item.period,lesson:item.label,grade:item.grade?'Grade '+item.grade:'Grade unknown',
      absentId:item.id,coverId:item.cover||'',recordKey:item.recordKey||'',
      absent:absent?.[1]||item.absentName||item.id,department:dept,
      teacher:provider?.[1]||item.coverName||item.cover,providerDepartment:providerDept,cause:item.cause,
      covered,crossDepartment:covered&&Boolean(absent?.[2]&&provider?.[2]&&dept!==providerDept),flags:item.flags});
    if(covered){
      filled++;add('coverTeachers',provider?.[1]||item.coverName||item.cover,true);add('providerDepartments',providerDept,true);
      if(absent?.[2]&&provider?.[2]&&dept!==providerDept)cross++;
      if(item.flags.includes('OVER 27'))above++;
      if(item.flags.includes('PRINCIPAL'))principal++;
    }
  }
  return {required:demand.size,filled,open:demand.size-filled,voided:voidedRecords.length,
    voidedRecords:voidedRecords.sort((a,b)=>b.date.localeCompare(a.date)||a.period-b.period).slice(0,2000),cross,above,principal,
    decisions:decisions.sort((a,b)=>b.date.localeCompare(a.date)||a.period-b.period).slice(0,2000),
    decisionTotal:decisions.length,
    weeksWithoutSource:[...sources.values()].filter(source=>!source).length,
    groups:Object.fromEntries(Object.entries(dimensions).map(([key,set])=>[key,[...set.values()]
      .sort((a,b)=>key==='weeks'?a[0].localeCompare(b[0]):b[1]-a[1]||a[0].localeCompare(b[0]))]))};
}

function coverTimetableCheck_(semester) {
  const term='S'+semester;
  const [names,subjects,timetable]=PUBLISHED_TIMETABLE;
  const normalize=name=>String(name).toLowerCase().replace(/[^a-z0-9]/g,'');
  const published=new Set();
  for(const [grade,group,subject,teacher] of timetable[term]||[]){
    if(!grade)continue;
    for(const slot of PUBLISHED_GROUP_SLOTS[[term,subjects[subject],grade,group].join('|')]||[]){
      published.add(coverKey_(normalize(names[teacher]),COVER_DAYS[Math.floor(slot/8)],slot%8+1));
    }
  }
  const roster=new Map(coverRows_('Teachers').map(row=>[String(row[0]),normalize(row[1])]));
  const workbook=new Set(coverRows_('Timetable').filter(row=>Number(row[1])===semester&&row[4]==='Class')
    .map(([id,,day,period])=>coverKey_(roster.get(String(id)),day,period)));
  const shared=[...workbook].filter(slot=>published.has(slot)).length;
  return {shared,workbookOnly:workbook.size-shared,publishedOnly:published.size-shared};
}

function webCoverPlan_(input) {
  const date = input.date ? coverDate_(input.date) : '';
  const weekday = date ? new Date(date+'T00:00:00Z').getUTCDay() : 0;
  if(date&&weekday>4)throw new Error('Choose a school day from Sunday to Thursday.');
  const week = date ? dateWithOffset_(date,-weekday) : coverDate_(input.week);
  const semester = Number(input.semester);
  if (!Number.isInteger(semester)||semester<1||semester>99) throw new Error('Choose a semester.');
  let absences = input.absences || [];
  if (!Array.isArray(absences) || absences.length > 250) throw new Error('Enter up to 250 absences per proposal.');
  for (const row of absences) {
    if(!Array.isArray(row)||row.length!==3) throw new Error('Check each absence date, teacher and period.');
    const absenceDate = coverDate_(row[0]);
    if (date&&absenceDate!==date) throw new Error('Every absence must use the selected cover date.');
    if (absenceDate < week || absenceDate > dateWithOffset_(week, 4)) throw new Error('Every absence must fall within the selected school week.');
  }
  if (date) {
    const store=PropertiesService.getScriptProperties();
    const approved=reviewWorkflowRecords_(store,'REVIEW-leave|').filter(item=>
      item.date===date && ['Approved','HR approved'].includes(item.status) && item.cover?.input?.semester===semester);
    const keys=new Set(absences.map(row=>JSON.stringify(row)));
    absences=absences.slice();
    for(const item of approved)for(const row of item.cover.input.absences){
      const key=JSON.stringify(row);
      if(!keys.has(key)){absences.push(row);keys.add(key);}
    }
  }
  const data=coverSourceForDate_(semester,date || week);
  if(!data)throw new Error('Approve a timetable for the selected date before building cover.');
  const exclude=input.exclude??[];
  const roster=new Set(data.roster.map(row=>String(row[0])));
  const hrProfiles=hrEmergencyCoverProfiles_();
  const hrIds=new Set(hrProfiles.map(person=>person.id));
  const {handovers,periodBlocks}=validateCoverSetup_(input,roster,weekday===4?6:8,hrIds);
  if(!Array.isArray(exclude)||exclude.length>roster.size||exclude.some(id=>!roster.has(id))||exclude.length&&!date)
    throw new Error('Choose valid teachers to exclude for the selected date.');
  const departmentOnly=input.departmentOnly??[];
  const validKeys=new Set([...roster].flatMap(id=>Array.from({length:8},(_,i)=>coverKey_(id,i+1))));
  if(!Array.isArray(departmentOnly)||departmentOnly.length>validKeys.size||
    departmentOnly.some(key=>!validKeys.has(key))||departmentOnly.length&&!date)
    throw new Error('Choose valid periods for department cover.');
  const nominations=input.nominations??[];
  if(!Array.isArray(nominations)||nominations.length>validKeys.size||nominations.length&&!date||
    nominations.some(pair=>!Array.isArray(pair)||pair.length!==2||!validKeys.has(pair[0])||
      !(roster.has(pair[1])||hrIds.has(pair[1])||pair[1]==='manual:self'||typeof pair[1]==='string'&&(
        pair[1].startsWith('manual:other:')&&pair[1].length<=160||pair[1].startsWith('manual:combine:')&&roster.has(pair[1].slice('manual:combine:'.length)))))||
    new Set(nominations.map(pair=>pair[0])).size!==nominations.length)
    throw new Error('Choose valid teachers and periods for manual cover.');
  if(input.mode && !['productive','deficit'].includes(input.mode))throw new Error('Choose Productive or Deficit cover.');
  const outsideHelpers=input.outsideHelpers??[];
  if(!Array.isArray(outsideHelpers)||outsideHelpers.length>60||outsideHelpers.length&&!date||
    outsideHelpers.some(id=>!hrIds.has(id)&&(typeof id!=='string'||!id.startsWith('manual:other:')||id.length>160)))
    throw new Error('Choose up to 60 outside helpers for the selected date.');
  const store=PropertiesService.getScriptProperties();
  const deficits=input.mode==='deficit'?new Map(calculateReviewDeficits_(reviewWorkflowRecords_(store,'REVIEW-credit|'))
    .map(({staff,periods})=>[staff,periods])):undefined;
  const plan=readCoverPlan_({week,semester,date,excluded:new Set(exclude),Absences:absences,deficits,outsideHelpers,hrProfiles,
    departmentOnly:new Set(departmentOnly),nominations,handovers,periodBlocks,combinePE:input.combinePE===true,roster:data.roster,timetable:data.timetable,details:data.details,requireSchedule:Boolean(data.approved)});
  plan.dutyProposals=planDutyCover_(store,data,plan,absences,deficits);
  return plan;
}

function dutyAbsenceWindows_(setup, day) {
  let period=0, breakNumber=0;
  const blocks=scheduleDayBlocks_(setup,day);
  const windows=new Map();
  for(const [index,block] of blocks.entries()){
    if(block.type==='period')period++;
    if(block.type==='break'){
      breakNumber++;
      if(period&&blocks.slice(index+1).some(next=>next.type==='period')){
        windows.set('Break '+breakNumber,[period,period+1]);
      }
    }
  }
  return windows;
}

function dutyTimeMissed_(periods, window) {
  return Boolean(periods&&(periods.has('')||window?.every(period=>periods.has(period))));
}

function dutyCoverRecords_() {
  const records=new Map();
  for(const event of coverEvents_())if(event.kind==='Duty cover')records.set(event.key,event.row);
  return records;
}

function planDutyCover_(store, data, plan, absences, deficits, editKey='') {
  if (!data.approved) return [];
  const year=data.approved.year, term='S'+plan.semester, saved=store.getProperties();
  const {state,people,rules}=dutyPlanningContext_(year,saved);
  const groups=state.semesters[term].filter(section=>section.breakDuty).flatMap(section=>section.groups);
  const places=new Map(groups.flatMap(group=>group.locations.map(location=>[coverKey_(group.name,location.name),location])));
  const rosterByName=new Map(data.roster.map(([id,name,,role])=>[scheduleTeacherKey_(name),{id:String(id),role}]));
  const roster=people.flatMap(person=>{
    const cover=rosterByName.get(scheduleTeacherKey_(person.name));
    return cover?[{...person,cover}]:[];
  });
  const byId=new Map(roster.map(person=>[person.id,person]));
  const weekKey=coverKey_('REVIEW-duty',year,term,plan.week);
  const weekly=JSON.parse(saved[weekKey]||'null');
  const weeklyRows=weekly?.status==='Ready to post'?Array.from({length:weekly.chunks},(_,i)=>JSON.parse(saved[weekKey+'#'+i]||'[]')).flat():null;
  const rows=weeklyRows||groups.flatMap(group=>group.locations.map(location=>({slot:group.name,location:location.name,teacher:location.teacher})));
  const duties=rows.concat(groups.flatMap(group=>group.assigned.filter(id=>!group.locations.some(location=>location.teacher===id))
    .map(teacher=>({slot:group.name,location:'Unspecified location',teacher}))));
  const counts=new Map(), occupied=new Set(), existing=dutyCoverRecords_();
  const assign=(id,slot)=>{counts.set(id,(counts.get(id)||0)+1);occupied.add(coverKey_(id,slot));};
  for(const row of duties)if(row.teacher)assign(row.teacher,row.slot);
  for(const [key,row] of existing)if(key!==editKey&&row?.week===plan.week)assign(row.teacherId,row.slot);
  const periodIndex=records=>{
    const index=new Map();
    for(const [date,id,period] of records){
      if(!date) continue;
      const key=coverKey_(coverDate_(date),id);
      if(!index.has(key))index.set(key,new Set());
      index.get(key).add(period===''?'':Number(period));
    }
    return index;
  };
  const missed=periodIndex(coverRows_('Absences').concat(absences));
  const unavailable=periodIndex(coverRows_('Availability').filter(row=>row[3]==='Unavailable'));
  // Earlier approved snapshots have no bell setup. Use their saved timetable's setup.
  const setup=data.approved.setup||readScheduleDraft_(saved,scheduleDraftKey_(year,term)).setup;
  const windows=new Map(setup.days.map(day=>[day.weekday,dutyAbsenceWindows_(setup,day)]));
  const weekdayNames=['Sunday','Monday','Tuesday','Wednesday','Thursday'];
  const proposals=[];
  for(const row of duties) {
    const absent=byId.get(row.teacher);
    const [dayName,duty]=row.slot.split(' · ');
    const index=weekdayNames.indexOf(dayName);
    if(!absent||index<0)continue;
    const date=dateWithOffset_(plan.week,index);
    const key=coverKey_(date,row.slot,row.location,row.teacher);
    const window=windows.get(index)?.get(duty);
    if((plan.date&&date!==plan.date)||(editKey?key!==editKey:
      !dutyTimeMissed_(missed.get(coverKey_(date,absent.cover.id)),window)||existing.get(key)))continue;
    const location=places.get(coverKey_(row.slot,row.location));
    const eligible=roster.filter(person=>{
      const rule=rules[person.id], dateKey=coverKey_(date,person.cover.id);
      return !['Inactive','Excluded'].includes(person.cover.role)&&!plan.excluded.includes(person.cover.id)&&
        !dutyTimeMissed_(missed.get(dateKey),window)&&!dutyTimeMissed_(unavailable.get(dateKey),window)&&!occupied.has(coverKey_(person.id,row.slot))&&
        !rule.excluded&&!rule.blocked?.includes(row.location)&&(!rule.only?.length||rule.only.includes(row.location))&&
        !dutyExemptionError_(rule,location,counts.get(person.id)||0,false);
    }).sort((a,b)=>(deficits?.get(b.cover.id)||0)-(deficits?.get(a.cover.id)||0)||
      (counts.get(a.id)||0)-(counts.get(b.id)||0)||a.name.localeCompare(b.name));
    const teacher=eligible[0];
    if(teacher)assign(teacher.id,row.slot);
    proposals.push({key,week:plan.week,date,semester:plan.semester,slot:row.slot,location:row.location,absent:absent.name,
      ...(editKey?{candidates:eligible.map(person=>({id:person.id,name:person.name,coverId:person.cover.id}))}:{}),
      teacher:teacher?.name||'',teacherId:teacher?.id||'',coverId:teacher?.cover.id||''});
  }
  return proposals;
}

function validateCoverSetup_(input,roster,maxPeriod,hrIds=new Set()){
  const handovers=input?.handovers??[],periodBlocks=input?.periodBlocks??[];
  const provider=id=>roster.has(id)||hrIds.has(id)||id==='manual:self'||typeof id==='string'&&id.startsWith('manual:other:')&&id.length<=160;
  if(!Array.isArray(handovers)||handovers.length>roster.size||handovers.some(r=>!Array.isArray(r)||r.length!==3||
    !roster.has(r[0])||r[0]===r[1]||!provider(r[1])||!Number.isInteger(r[2])||r[2]<1||r[2]>maxPeriod)||
    new Set(handovers.map(r=>r[0])).size!==handovers.length)throw new Error('Choose one valid cover provider and period limit for each schedule handover.');
  if(!Array.isArray(periodBlocks)||periodBlocks.length>100||periodBlocks.some(r=>!Array.isArray(r)||r.length!==2||!provider(r[0])||
    !Array.isArray(r[1])||r[1].length>maxPeriod||r[1].some(p=>!Number.isInteger(p)||p<1||p>maxPeriod)))
    throw new Error('Check the cover provider and blocked periods in Cover setup.');
  return {handovers,periodBlocks};
}

function previewPlannerCover(input) {
  openCoverWorkbook_();
  return withCoverLock_(() => {
    const plan = webCoverPlan_(input);
    return {
      token: proposalDigest_(plan),
      rows: proposalValues_(plan),
      duties:plan.dutyProposals,
      outsideNeed:plan.outsideNeed,outsideRestricted:plan.outsideRestricted,
      departmentKeys:plan.proposals.map(({job})=>plan.departmentKey(job)),
      teacherIds:plan.proposals.map(({teacher})=>teacher?.id||''),pairLeaders:plan.pairLeaders,
      candidates:plan.candidates,nominations:plan.nominations,rejected:plan.rejected,manualSelf:plan.manualSelf,combinedCandidates:plan.combinedCandidates,handoverResults:plan.handoverResults,
      timetableCheck:coverTimetableCheck_(plan.semester),
      loads: plan.roster.map(t => [t.name, t.scheduled, t.confirmed, t.load - t.scheduled - t.confirmed, t.load,
        t.manual==='other'?'':t.load>27?'Compensation review':t.load===27?'At limit':''])
    };
  });
}

function inspectPlannerCover(input,token,index) {
  openCoverWorkbook_();
  return withCoverLock_(()=>{
    const plan=webCoverPlan_(input);
    if(proposalDigest_(plan)!==token)throw new Error('Cover or availability changed. Build a fresh proposal.');
    if(!Number.isInteger(index)||index<0||index>=plan.proposals.length)throw new Error('Choose a lesson in the proposal.');
    return plan.evidence(index);
  });
}

function confirmPlannerCover(input, token) {
  openCoverWorkbook_();
  return withCoverLock_(() => {
    const transaction='confirm:'+String(token);
    const prior=coverEvents_().find(item=>item.transaction===transaction&&item.kind==='Confirmation');
    if(prior)return prior.row;
    const plan = webCoverPlan_(input);
    if (proposalDigest_(plan) !== token) throw new Error('Cover or availability changed. Build and review a fresh proposal.');
    const assigned = plan.proposals.filter(row => row.teacher);
    const duties=plan.dutyProposals.filter(row=>row.teacherId);
    if (!assigned.length&&!duties.length) throw new Error('There are no assignments to confirm.');
    if(assigned.some(row=>row.flag.includes('OVER 27')&&!row.combined&&!row.pairFollower)&&input.over27Consent!==true)
      throw new Error('Record the teachers’ acceptance of the above-limit lessons before confirming.');
    const events=[];
    const saved=new Set(coverRows_('Absences').map(row=>coverRecordKey_('Absences',row)));
    for (const row of input.absences||[]){
      const key=coverRecordKey_('Absences',row);
      if(!saved.has(key))events.push({kind:'Absences',key,row});
      saved.add(key);
    }
    const now = new Date().toISOString();
    const metadata=coverSourceForDate_(plan.semester,plan.date || plan.week).details;
    const knownAbsences=coverRows_('Absences').concat(input.absences||[]);
    for(const {job} of plan.proposals){
      const key=coverKey_(job.date,job.period,job.teacher.id);
      const detail=metadata.get(coverKey_(job.teacher.id,job.day,job.period));
      const allDay=knownAbsences.some(row=>row[0]&&coverDate_(row[0])===job.date&&String(row[1])===job.teacher.id&&row[2]==='');
      events.push({kind:'Demand',key,row:{date:job.date,id:job.teacher.id,period:job.period,
        semester:plan.semester,label:job.label,grade:detail?.grade||null,
        cause:allDay?'Whole-day absence':'Part-day absence'}});
    }
    for(const {job,teacher,after,reason,flag,combined,combinedRoom,pair,pairFollower} of assigned){
      const row=
      [job.date, plan.week, plan.semester, job.period, job.teacher.id, job.teacher.name, job.label,
        job.section, combined?combinedRoom:job.room, teacher.id, teacher.name, after, reason, flag, now, 'Confirmed',
        {departmentOnly:plan.departmentOnly.includes(plan.departmentKey(job)),excluded:plan.excluded,combined:combined||pairFollower,pair,originalRoom:job.room,
          handovers:plan.savedHandovers,periodBlocks:plan.savedPeriodBlocks,
          ...(flag.includes('OVER 27')&&!combined&&!pairFollower?{over27Consent:true}:{})}];
      events.push({kind:'Cover log',key:coverRecordKey_('Cover log',row),row});
    }
    for(const row of duties)events.push({kind:'Duty cover',key:row.key,row:{...row,revision:Utilities.getUuid(),excluded:plan.excluded}});
    const result={count:assigned.length+duties.length,open:plan.proposals.length-assigned.length+plan.dutyProposals.length-duties.length};
    events.push({kind:'Confirmation',key:transaction,row:result});
    writeCoverEvents_(events,transaction);
    return result;
  });
}

function coverChangeKey_(row){
  return coverKey_(coverDate_(row[0]),row[2],row[3],row[4]);
}

function coverRevision_(row){
  return row[14] instanceof Date?row[14].toISOString():String(row[14]||'');
}

function coverReplacementPlan_(key,revision,rules,manualReplacement){
  const row=coverRows_('Cover log').find(item=>coverRecordKey_('Cover log',item)===key);
  if(!row||row[15]!=='Confirmed'||coverRevision_(row)!==revision)
    throw new Error('This assignment changed. Refresh Cover history and try again.');
  if(row[16]?.pair)throw new Error('This PE assignment is linked to the other half. Void both halves before rebuilding the pair.');
  const date=coverDate_(row[0]),semester=Number(row[2]);
  const week=dateWithOffset_(date,-new Date(date+'T00:00:00Z').getUTCDay());
  const data=coverSourceForDate_(semester,date);
  if(!data)throw new Error('No timetable is available for checking cover on this date.');
  const saved=row[16]||null;
  const rosterIds=new Set(data.roster.map(person=>String(person[0])));
  const requested=Array.isArray(rules?.exclude)?rules.exclude.filter(id=>rosterIds.has(id)):[];
  const excluded=[...new Set([...(saved?.excluded||[]),...requested])];
  const departmentOnly=saved?.departmentOnly===true||rules?.departmentOnly===true;
  const hrProfiles=hrEmergencyCoverProfiles_();
  const {periodBlocks}=validateCoverSetup_({periodBlocks:rules?.periodBlocks},
    rosterIds,new Date(date+'T00:00:00Z').getUTCDay()===4?6:8,new Set(hrProfiles.map(person=>person.id)));
  const plan=readCoverPlan_({week,semester,date,replacing:row,excluded:new Set(excluded),manualReplacement,hrProfiles,
    savedHandovers:saved?.handovers,savedPeriodBlocks:saved?.periodBlocks,periodBlocks,
    departmentOnly:new Set(departmentOnly?[coverKey_(row[4],row[3])]:[]),roster:data.roster,timetable:data.timetable,details:data.details,
    requireSchedule:Boolean(data.approved)});
  return {row,plan,saved,departmentOnly,excluded};
}

function getConfirmedCoverOptions(key,revision,rules){
  openCoverWorkbook_();
  return withCoverLock_(()=>{
    const {row,plan,saved,departmentOnly}=coverReplacementPlan_(key,revision,rules);
    return {departmentOnly,departmentLocked:saved?.departmentOnly===true,originalRulesKnown:Boolean(saved),manualSelf:plan.manualSelf[0],
      candidates:plan.candidates[0].filter(person=>person.id!==String(row[9])),
      combinedCandidates:plan.combinedCandidates[0].filter(person=>person.teacherId!==String(row[9])||!saved?.combined),
      changes:coverEvents_().filter(event=>event.kind==='Cover change'&&event.key===coverChangeKey_(row))
        .map(event=>({...event.row,changedBy:event.by}))};
  });
}

function replaceConfirmedCover(key,revision,id,rules,note){
  openCoverWorkbook_();
  return withCoverLock_(()=>{
    const {row,plan,saved,departmentOnly,excluded}=coverReplacementPlan_(key,revision,rules,id);
    const selfSelected=id==='manual:self'&&plan.manualSelf[0];
    const combined=plan.combinedCandidates[0].find(person=>person.id===id);
    const teacher=plan.manualReplacement||plan.roster.find(person=>person.id===(combined?.teacherId||id));
    id=teacher?.id;
    if((id===String(row[9])&&Boolean(combined)===Boolean(saved?.combined))||!combined&&!selfSelected&&!plan.candidates[0].some(person=>person.id===id))
      throw new Error('That teacher is no longer eligible. Refresh the available teachers and choose again.');
    const load=teacher.loadAtStart+(combined?0:1);
    const threshold=teacher.manual!=='other'&&!combined?(load>27?'OVER 27':load===27?'AT 27':''):'';
    if(threshold==='OVER 27'&&rules?.over27Consent!==true)
      throw new Error('Record the teacher’s acceptance before saving this above-limit lesson.');
    const flags=[threshold,...(teacher.role==='Principal'?['PRINCIPAL']:[]),...(combined?['COMBINED']:[])].filter(Boolean).join(' / ');
    const now=new Date().toISOString();
    const originalRoom=saved?.originalRoom??row[8];
    const next=[...row.slice(0,8),combined?combined.room:originalRoom,id,teacher.name,load,
      combined?'Combined with '+combined.lesson:'Changed in Cover history',flags,now,'Confirmed',
      {departmentOnly,excluded,combined:Boolean(combined),originalRoom,handovers:plan.savedHandovers,periodBlocks:plan.savedPeriodBlocks,
        ...(threshold==='OVER 27'?{over27Consent:true}:{})}];
    const previous=row.slice();
    next[0]=previous[0]=coverDate_(row[0]);
    next[1]=previous[1]=plan.week;
    previous[15]='Replaced';
    writeCoverEvents_([
      {kind:'Cover log',key,row:previous},
      {kind:'Cover log',key:coverRecordKey_('Cover log',next),row:next},
      {kind:'Cover change',key:coverChangeKey_(row),row:{at:now,from:row[10],fromId:String(row[9]),to:teacher.name,toId:id,
        note:String(note||'').trim().slice(0,240)}}
    ],Utilities.getUuid());
    return {teacher:teacher.name};
  });
}

function readPlannerCoverHistory(week,withDetails=false) {
  openCoverWorkbook_();
  const start = coverDate_(week);
  const end = dateWithOffset_(start, 4);
  const changes=new Map();
  for(const event of coverEvents_())if(event.kind==='Cover change')changes.set(event.key,(changes.get(event.key)||0)+1);
  const lessons=coverRows_('Cover log')
    .filter(row => row[0] && coverDate_(row[0]) >= start && coverDate_(row[0]) <= end)
    .map(row => ({cells:[coverDate_(row[0]),row[3],row[5],row[6],row[10],row[11],row[15]],
      key:coverRecordKey_('Cover log',row),revision:coverRevision_(row),changes:changes.get(coverChangeKey_(row))||0}))
  if(!withDetails)return lessons.sort((a,b)=>a.cells[0].localeCompare(b.cells[0])||a.cells[1]-b.cells[1]).map(item=>item.cells);
  const duties=[...dutyCoverRecords_().values()].filter(row=>row?.week===start).map(row=>({
    kind:'duty',key:row.key,revision:row.revision||'',changes:row.changes||0,
    cells:[row.date,row.slot.split(' · ')[1],row.absent,row.location,row.teacher,'','Confirmed']
  }));
  return lessons.concat(duties).sort((a,b)=>a.cells[0].localeCompare(b.cells[0])||
    Number(a.kind==='duty')-Number(b.kind==='duty')||a.cells[1]-b.cells[1]);
}

function weeklyCoverCompensation_(week,semester,store) {
  if(![1,2].includes(semester)||new Date(week+'T00:00:00Z').getUTCDay()!==0)
    throw new Error('Choose a Sunday and semester.');
  const source=coverSourceForDate_(semester,week);
  if(!source)return {rows:[],timetableAvailable:false};
  const saved=new Map();
  for(const event of coverEvents_())if(event.kind==='Teaching compensation'&&event.row?.week===week&&event.row.semester===semester)
    saved.set(event.row.staff,event.row);
  const end=dateWithOffset_(week,4);
  const counts=new Map(), seen=new Set();
  const reviewed=new Set(reviewWorkflowRecords_(store,'REVIEW-credit|').filter(row=>row.kind==='cover').map(row=>row.id));
  for(const row of coverRows_('Cover log')){
    if(row[15]!=='Confirmed'||Number(row[2])!==semester||row[16]?.combined)continue;
    const date=coverDate_(row[0]),staff=String(row[9]);
    if(date<week||date>end||staff.startsWith('manual:'))continue;
    const ref=row[16]?.pair?'pair:'+row[16].pair:coverRecordKey_('Cover log',row);
    const id=coverKey_('cover',staff,date,ref);
    if(seen.has(id))continue;
    seen.add(id);
    const tally=counts.get(staff)||{confirmed:0,completed:0};
    tally.confirmed++;
    if(reviewed.has(id))tally.completed++;
    counts.set(staff,tally);
  }
  const rows=source.roster.flatMap(([staff,name,,,s1,s2])=>{
    const scheduled=semester===1?s1:s2;
    const {confirmed=0,completed=0}=counts.get(String(staff))||{};
    const record=saved.get(String(staff)), verified=record?.verified??null, settled=record?.settled??0;
    if(scheduled+confirmed<27&&verified===null)return [];
    const payable=verified===null?null:Math.max(0,verified+completed-27);
    return [{staff:String(staff),name,scheduled,confirmed,completed,verified,settled,payable,
      outstanding:payable===null?null:Math.max(0,payable-settled),revision:record?.revision||''}];
  });
  return {rows,timetableAvailable:true};
}

function getWeeklyTeachingCompensation(week,semester) {
  const {store,admin}=reviewWorkflowAccess_();
  if(!admin)return {restricted:true};
  openCoverWorkbook_();
  return withCoverLock_(()=>weeklyCoverCompensation_(coverDate_(week),semester,store));
}

function saveWeeklyTeachingCompensation(input) {
  const {store,admin}=reviewWorkflowAccess_();
  if(!admin)throw new Error('Only administrators can record teaching compensation.');
  const week=coverDate_(input.week),semester=Number(input.semester), staff=String(input.staff);
  const {verified,settled}=input;
  if(!Number.isInteger(verified)||verified<0||verified>40||!Number.isInteger(settled)||settled<0)
    throw new Error('Enter whole teaching period counts.');
  openCoverWorkbook_();
  return withCoverLock_(()=>{
    const result=weeklyCoverCompensation_(week,semester,store);
    const row=result.rows.find(item=>item.staff===staff);
    if(!row||row.revision!==input.revision)throw new Error('This record changed. Refresh and try again.');
    if(settled>Math.max(0,verified+row.completed-27))throw new Error('Compensated periods cannot exceed verified periods above 27.');
    const key=coverKey_(week,semester,staff), revision=Utilities.getUuid();
    writeCoverEvents_([{kind:'Teaching compensation',key,row:{week,semester,staff,verified,settled,revision}}],revision);
    return weeklyCoverCompensation_(week,semester,store);
  });
}

function confirmedDutyCoverOptions_(key,revision) {
  const row=dutyCoverRecords_().get(key);
  if(!row||(row.revision||'')!==revision)throw new Error('This assignment changed. Refresh Cover history.');
  const semester=row.semester||[1,2].find(term=>coverSourceForDate_(term,row.date)?.approved);
  const source=semester&&coverSourceForDate_(semester,row.date);
  if(!source?.approved)throw new Error('No approved timetable covers this duty date.');
  const options=planDutyCover_(PropertiesService.getScriptProperties(),source,
    {week:row.week,date:row.date,semester,excluded:row.excluded||[]},[],undefined,key)[0];
  if(!options)throw new Error('This duty no longer matches the rota.');
  return {row,candidates:options.candidates.filter(person=>person.id!==row.teacherId)};
}

function getConfirmedDutyCoverOptions(key,revision) {
  openCoverWorkbook_();
  return withCoverLock_(()=>({candidates:confirmedDutyCoverOptions_(key,revision).candidates}));
}

function replaceConfirmedDutyCover(key,revision,id) {
  openCoverWorkbook_();
  return withCoverLock_(()=>{
    const {row,candidates}=confirmedDutyCoverOptions_(key,revision);
    const teacher=candidates.find(person=>person.id===id);
    if(!teacher)throw new Error('That staff member is no longer eligible for this duty. Refresh the list.');
    const next={...row,teacher:teacher.name,teacherId:teacher.id,coverId:teacher.coverId,
      revision:Utilities.getUuid(),changes:(row.changes||0)+1};
    writeCoverEvents_([{kind:'Duty cover',key,row:next},{kind:'Duty cover change',key,
      row:{from:row.teacher,to:teacher.name,at:new Date().toISOString()}}],next.revision);
    return {teacher:teacher.name};
  });
}


function dutyPlanningContext_(year, saved) {
  allocationYear_(year);
  const state = schoolYearState_(year, saved);
  if (!state.semesters) throw new Error('Set up this school year first.');
  const people = state.teachers;
  const rules = Object.fromEntries(people.map(({id}) => [
    id, JSON.parse(saved['DUTY-rule|' + year + '|' + id] || '{}')
  ]));
  return {state, people, rules};
}

