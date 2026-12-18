    const scheduleDays = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
    let schedule, scheduleBusy=false, bellEdit, entryEdit, timetableDraftPreview;
    const scheduleClashes = new Set();
    const scheduleStatus = text => { byId('schedule-status').textContent=text; };
    const scheduleClock = minutes => [Math.floor(minutes/60),minutes%60].map(n=>String(n).padStart(2,'0')).join(':');
    const scheduleId = () => 's-' + (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2));
    const scheduleOrder = setup => [...setup.days].sort((a,b)=>
      (a.weekday-setup.weekStart+7)%7-(b.weekday-setup.weekStart+7)%7);
    const timetableYears=[[2026,'2026/27'],[2027,'2027/28']];
    const selectedScheduleYear = () => Number(byId('schedule-year').value)||2026;
    function scheduleBlocks(setup,day) {
      const blocks=day.mode==='custom'?day.blocks:setup.blocks;
      const limit=day.mode==='short'?blocks.findIndex(block=>block.id===day.cutoff)+1:blocks.length;
      const [h,m]=(day.mode==='custom'?day.start:setup.start).split(':').map(Number);
      let time=h*60+m;
      return blocks.slice(0,limit).map(block=>{
        const start=time;
        time += Number(block.minutes);
        return {...block,start,end:time};
      });
    }
    function scheduleOptions(select,options,value) {
      select.replaceChildren(...options.map(([id,name])=>{
        const option=element('option',name);
        option.value=id;
        return option;
      }));
      select.value=value;
    }
    function setScheduleBusy(value) {
      scheduleBusy=value;
      for(const id of ['schedule-year','schedule-term','schedule-draft','schedule-new-draft','schedule-delete-draft','schedule-draft-save',
        'schedule-setup','schedule-build-new','schedule-add','schedule-prepare','schedule-fill',
        'schedule-reflow','schedule-entry-save','schedule-entry-delete','schedule-setup-save']) byId(id).disabled=value;
    }
    function normalizeScheduleResponse(draft) {
      return {...draft,entries:draft.entries.map(entry=>entry.start&&entry.day!=null?
        entry:{...entry,day:null,start:null})};
    }
    function renderTimetableDraftPicker(){
      scheduleOptions(byId('schedule-draft'),[['','Main Timetable'],...(schedule.drafts||[]).map(draft=>[draft.id,draft.name])],schedule.draftId||'');
      const remove=byId('schedule-delete-draft');
      remove.hidden=!schedule.revision;
      remove.textContent=schedule.draftId?'Delete Draft':'Delete Main Timetable';
      byId('schedule-publish-cover').hidden=Boolean(schedule.draftId);
    }
    function loadSchedule(afterLoad,draftId='') {
      if(scheduleBusy)return;
      if([...byId('schedule-year').options].map(option=>Number(option.value)).join()!==timetableYears.map(([year])=>year).join()) {
        const requested=selectedScheduleYear();
        scheduleOptions(byId('schedule-year'),timetableYears,
          timetableYears.some(([year])=>year===requested)&&byId('schedule-year').options.length?requested:allocationYear);
      }
      setScheduleBusy(true);
      scheduleStatus('Loading schedule…');
      google.script.run.withSuccessHandler(draft=>{
        schedule=normalizeScheduleResponse(draft);
        if(draft.structure)scheduleOptions(byId('schedule-term'),draft.structure.terms.filter(term=>!term.archived)
          .map(term=>[term.id,term.name]),draft.term);
        scheduleClashes.clear();
        setScheduleBusy(false);
        renderSchedule();
        renderTimetableDraftPicker();
        scheduleStatus('');
        if(typeof afterLoad==='function')afterLoad();
        if(!byId('reports-view').hidden&&byId('report-type').value==='timetable')loadScheduleAnalysis();
      }).withFailureHandler(error=>{
        schedule=null;
        byId('scheduler-grid').replaceChildren();
        byId('schedule-queue').replaceChildren();
        setScheduleBusy(false);
        scheduleStatus(error.message);
        if(!draftId&&/saved timetable (?:draft is incomplete|archive could not be verified)/.test(error.message)){
          const year=selectedScheduleYear(),term=byId('schedule-term').value;
          google.script.run.withSuccessHandler(drafts=>{
            if(!schedule&&year===selectedScheduleYear()&&term===byId('schedule-term').value)
              scheduleOptions(byId('schedule-draft'),[['','Main Timetable'],...drafts.map(draft=>[draft.id,draft.name])],'');
          }).listTimetableReviewDrafts(year,term);
        }
      }).getScheduleDraft(selectedScheduleYear(),byId('schedule-term').value,draftId);
    }
    function openCoverSourceBlock(year,term,lesson,teacher){
      showPage('scheduler');
      const yearSelect=byId('schedule-year');
      if(!yearSelect.options.length)scheduleOptions(yearSelect,timetableYears,year);
      yearSelect.value=String(year);byId('schedule-term').value=term;
      loadSchedule(()=>{
        const weekday=['Sun','Mon','Tue','Wed','Thu'].indexOf(lesson.day);
        const day=schedule.setup.days.find(d=>d.weekday===weekday);
        const periods=day?scheduleBlocks(schedule.setup,day).filter(b=>b.type==='period'):[];
        const normalize=name=>name.split(',').reverse().join(' ').toLowerCase().replace(/\s+/g,' ').trim();
        const entry=schedule.entries.find(item=>{
          if(item.day!==weekday||!item.teachers.some(name=>normalize(name)===normalize(teacher.name)))return false;
          const start=periods.findIndex(block=>block.id===item.start);
          return start>=0&&start<=lesson.period-1&&start+item.length>lesson.period-1;
        });
        if(entry)openScheduleEntry(entry);
        else scheduleStatus('The source block is no longer in the saved timetable. Check this teacher before approving a new copy.');
      });
    }
    function persistSchedule(draft,{autofill=false,rearrange=false,dialog,errorId}={}) {
      if(scheduleBusy)return;
      setScheduleBusy(true);
      scheduleStatus(autofill?'Placing blocks…':'Saving schedule…');
      const runner=google.script.run.withSuccessHandler(result=>{
        schedule=normalizeScheduleResponse({...result,catalog:schedule.catalog,sectionSetup:schedule.sectionSetup});
        scheduleClashes.clear();
        if(dialog)byId(dialog).close();
        setScheduleBusy(false);
        renderSchedule();
        renderTimetableDraftPicker();
        if(!byId('reports-view').hidden&&byId('report-type').value==='timetable')loadScheduleAnalysis();
        const remaining=schedule.entries.filter(item=>item.day===null).length;
        scheduleStatus(autofill ? (remaining?remaining+' blocks still need a slot.':'All blocks are placed.'):'Schedule saved.');
      }).withFailureHandler(error=>{
        setScheduleBusy(false);
        scheduleStatus(error.message);
        if(errorId)byId(errorId).textContent=error.message;
      });
      const year=selectedScheduleYear(),term=byId('schedule-term').value;
      if(autofill)runner.autofillScheduleDraft(year,term,draft,rearrange);
      else runner.saveScheduleDraft(year,term,draft);
    }
    function scheduleTeacherBreakDuties(name) {
      const ids=new Set((schedule.catalog?.teachers||[]).filter(teacher=>teacher.name===name).map(teacher=>teacher.id));
      const placed=new Map(),unplaced=[];
      for(const duty of schedule.catalog?.breakDuties||[]){
        if(!duty.assigned.some(id=>ids.has(id)))continue;
        const day=schedule.setup.days.find(item=>item.weekday===duty.day);
        const slot=day?scheduleBlocks(schedule.setup,day).filter(block=>block.type==='break')[duty.number-1]:null;
        const location=duty.locations?.find(item=>ids.has(item.teacher));
        if(slot)placed.set(duty.day+'|'+slot.id,location?'Break Duty · '+location.name:'Break Duty');
        else unplaced.push(scheduleDays[duty.day]+' Break '+duty.number);
      }
      return {placed,unplaced};
    }
    function scheduleVisibleEntries() {
      const mode=byId('schedule-view-mode').value, filter=byId('schedule-view-filter');
      const label=byId('schedule-view-label');
      byId('schedule-view-person').hidden=mode==='master';
      byId('schedule-master-filters').hidden=mode!=='master';
      if(mode==='master'){
        const classes=byId('schedule-show-classes').checked, other=byId('schedule-show-other').checked;
        const breaks=byId('schedule-show-breaks').checked;
        const entries=schedule.entries.filter(entry=>entry.type==='class'?classes:other);
        const placed=entries.reduce((sum,entry)=>sum+(entry.day===null?0:entry.length),0);
        byId('schedule-view-total').textContent=[
          classes||other?placed+' scheduled periods':'',
          breaks?(schedule.catalog?.breakDuties||[]).reduce((sum,duty)=>sum+duty.assigned.length,0)+' break duty assignments':''
        ].filter(Boolean).join(' · ');
        return entries;
      }
      label.textContent=mode==='teacher'?'Teacher':'Class or group';
      const roster=schedule.catalog?.teachers||[];
      const asClass=(title,group)=>{
        const sections=currentMathsSections(title,group,selectedScheduleYear());
        if(sections)return sections.map(section=>'Grade 8 '+section);
        return [title==='Maths Enriched'?'Maths Enriched · '+group:group.replace(/^(Grade [678] \d+)[AB]$/i,'$1')];
      };
      const entries=schedule.entries;
      const options=mode==='teacher'?[...new Set([...roster.filter(t=>!t.deleted).map(t=>t.name),
        ...entries.flatMap(entry=>entry.teachers)])]:
        [...new Set([...(schedule.catalog?.subjects||[]).flatMap(course=>course.groups.flatMap(group=>asClass(course.label,group.label))),
          ...entries.flatMap(entry=>entry.groups.flatMap(group=>asClass(entry.title,group)))])];
      options.sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
      const selected=options.includes(filter.value)?filter.value:options[0]||'';
      scheduleOptions(filter,options.map(name=>[name,name]),selected);
      let visible=entries.filter(entry=>mode==='teacher'?entry.teachers.includes(selected):
        entry.groups.some(group=>asClass(entry.title,group).includes(selected)));
      const breaks=mode==='teacher'?scheduleTeacherBreakDuties(selected):null;
      if(mode==='teacher')visible=filterTeacherCommitments(visible,breaks);
      const lessons=visible.filter(entry=>entry.day!==null&&entry.type==='class');
      const teaching=mode==='teacher'?lessons.reduce((sum,entry)=>sum+entry.length,0):
        new Set(lessons.flatMap(entry=>{
          const day=schedule.setup.days.find(day=>day.weekday===entry.day);
          const periods=day?scheduleBlocks(schedule.setup,day).filter(block=>block.type==='period'):[];
          const start=periods.findIndex(block=>block.id===entry.start);
          return start<0?[]:periods.slice(start,start+entry.length).map(period=>entry.day+'|'+period.id);
        })).size;
      const duties=visible.reduce((sum,entry)=>sum+(entry.day!==null&&entry.type!=='class'?entry.length:0),0);
      const breakCount=breaks?.placed.size||0;
      byId('schedule-view-total').textContent=teaching+' lesson periods'+(duties?' · '+duties+' other '+(duties===1?'period':'periods'):'')+
        (breakCount?' · '+breakCount+' break '+(breakCount===1?'duty':'duties'):'')+
        (breaks?.unplaced.length?' · No bell slot for '+breaks.unplaced.join(', '):'')+
        (visible.some(entry=>entry.day===null)?' · '+visible.filter(entry=>entry.day===null).length+' without a time':'');
      return visible;
    }
    let teacherScheduleBreaks=new Map(), breakTimetableRequest=0;
    function filterTeacherCommitments(entries,breaks) {
      const filter=byId('schedule-commitment');
      const categories=new Map([['classes',['Classes',0]],['breaks',['Break duties',0]],['other',['Other commitments',0]]]);
      const individual=new Map();
      const entryLabel=entry=>[entry.title,...entry.groups].join(' · ');
      const entryCategory=entry=>entry.type==='class'?'classes':'other';
      const entryKey=entry=>'entry:'+entryCategory(entry)+':'+entryLabel(entry);
      const count=(key,label,category,weight)=>{
        categories.get(category)[1]+=weight;
        if(!individual.has(key))individual.set(key,[label,0]);
        individual.get(key)[1]+=weight;
      };
      for(const entry of entries)count(entryKey(entry),entryLabel(entry),entryCategory(entry),entry.day===null?0:entry.length);
      for(const label of breaks.placed.values())count('break:'+label,label,'breaks',0.5);
      const total=[...categories.values()].reduce((sum,[,n])=>sum+n,0);
      const percent=n=>total?Math.round(n*1000/total)/10:0;
      const options=[['','All commitments'+(total?' (100%)':'')],
        ...[...categories].filter(([,caption])=>caption[1]>0).map(([key,[label,n]])=>[key,label+' ('+percent(n)+'%)']),
        ...[...individual].sort(([,a],[,b])=>b[1]-a[1]||a[0].localeCompare(b[0]))
          .map(([key,[label,n]])=>[key,label+' ('+percent(n)+'%)'])];
      const selected=options.some(([key])=>key===filter.value)?filter.value:'';
      scheduleOptions(filter,options,selected);
      const showBreak=label=>!selected||selected==='breaks'||selected==='break:'+label;
      teacherScheduleBreaks=new Map([...breaks.placed].filter(([,label])=>showBreak(label)));
      breaks.placed=teacherScheduleBreaks;
      if(selected&&selected!=='breaks')breaks.unplaced=[];
      return entries.filter(entry=>!selected||selected===entryCategory(entry)||selected===entryKey(entry));
    }
    function renderBreakDutyTimetable() {
      const request=++breakTimetableRequest, grid=byId('scheduler-grid');
      const year=selectedScheduleYear();
      grid.replaceChildren(element('p','Loading break duties…','muted'));
      byId('schedule-view-total').textContent='';
      google.script.run.withSuccessHandler(data=>{
        if(request!==breakTimetableRequest||byId('schedule-view-mode').value!=='duty'||year!==selectedScheduleYear())return;
        const slots=new Map();
        const columns=()=>Array(data.terms.length).fill(null);
        const labels=data.terms.map(term=>term.name);
        for(const [index,term] of data.terms.entries())for(const slot of data.slots[term.id]){
          if(!slots.has(slot.name))slots.set(slot.name,columns());
          slots.get(slot.name)[index]=slot;
        }
        const open=columns().fill(0);
        const rows=[];
        for(const [name,terms] of slots){
          const locations=new Map();
          for(const [index,slot] of terms.entries())for(const location of slot?.locations||[]){
            const key=location.name.toLowerCase();
            if(!locations.has(key))locations.set(key,{name:location.name,teachers:columns()});
            locations.get(key).teachers[index]=location.teacher;
          }
          for(const {name:location,teachers} of locations.values()){
            teachers.forEach((teacher,index)=>{if(teacher==='')open[index]++;});
            rows.push([name,location,...teachers.map(teacher=>teacher===null?'—':teacher||'Unassigned')]);
          }
          const missingLocation=terms.map(slot=>slot?.withoutLocation.join(', ')||'—');
          if(!locations.size||missingLocation.some(value=>value!=='—'))rows.push([name,'No location assigned',...missingLocation]);
        }
        const table=workforceTable('Break duty by location',['Day / break','Location',...labels],rows);
        for(const cell of table.querySelectorAll('tbody td'))if(cell.textContent==='Unassigned')cell.classList.add('issue');
        grid.replaceChildren(slots.size?table:element('p','No break duty plan for this year.'));
        byId('schedule-view-total').textContent='Unassigned locations · '+labels.map((label,index)=>label+': '+open[index]).join(' · ');
      }).withFailureHandler(error=>{
        if(request===breakTimetableRequest&&byId('schedule-view-mode').value==='duty')grid.replaceChildren(element('p',error.message,'issue'));
      }).getBreakDutyTimetable(year);
    }
    function scheduleGridIssues(){
      const key=scheduleGroupKey_;
      const assigned=new Map(), pending=new Map(), gaps=[];
      const scheduled=schedule.entries.filter(entry=>entry.type==='class'&&entry.day!==null);
      for(const entry of schedule.entries.filter(entry=>entry.type==='class')){
        for(const group of entry.groups){
          const id=key(entry.title,group);
          if(entry.day===null){
            if(!pending.has(id))pending.set(id,[]);
            pending.get(id).push(entry);
          }else if(entry.teachers.length)assigned.set(id,(assigned.get(id)||0)+entry.length);
        }
      }
      for(const course of schedule.catalog?.subjects||[])for(const group of course.groups){
        const id=key(course.id,group.label), placed=assigned.get(id)||0;
        if(placed<group.periods)gaps.push({course,group,placed,pending:pending.get(id)||[]});
      }
      const conflicts=new Map(), byDay=new Map();
      for(const day of schedule.setup.days)byDay.set(day.weekday,{entries:[],
        periods:scheduleBlocks(schedule.setup,day).filter(block=>block.type==='period')});
      for(const entry of schedule.entries)byDay.get(entry.day)?.entries.push(entry);
      for(const entry of schedule.entries.filter(entry=>entry.day!==null)){
        const matches=scheduleEntryConflicts(entry,byDay.get(entry.day));
        if(matches.length)conflicts.set(entry.id,matches);
      }
      return {gaps,conflicts,rooms:scheduled.filter(entry=>!entry.roomId&&!/^pe$/i.test(entry.title))};
    }
    const timetableLinkFamilies={
      art:'Split Visual Arts',pe:'Split PE',maths:'Grade 08 Essential And Enriched Maths',
      'music-drama':'Music And Drama Rotation','tech-social-studies':'Tech And English Social Studies Rotation'
    };
    function timetableMathsSuggestions(catalog){
      const reference=catalog.mathsLinkReference||[];
      const courses=catalog.subjects;
      const groups=title=>courses.find(course=>course.id===title)?.groups.filter(group=>group.grade===8&&group.periods)||[];
      const slots=(title,group)=>reference.find(([subject,label])=>subject===title&&label===group.label)?.[2]||[];
      const enriched=groups('Maths Enriched'), essential=groups('Maths Essential');
      const links={};
      for(const group of enriched){
        const times=slots('Maths Enriched',group);
        if(times.length!==group.periods||enriched.some(other=>other!==group&&
          slots('Maths Enriched',other).some(slot=>times.includes(slot))))continue;
        const matches=essential.filter(other=>{
          const otherTimes=slots('Maths Essential',other);
          return otherTimes.length===other.periods&&otherTimes.length===times.length&&otherTimes.every(slot=>times.includes(slot));
        });
        if(matches.length)links[group.label]=matches.map(item=>item.label).sort();
      }
      return links;
    }
    byId('schedule-prepare').onclick=()=>{
      if(!schedule||scheduleBusy)return;
      const draft=schedule,{pending,skipped,roomsToCheck}=timetablePreparedLessons_(draft,scheduleId);
      const actions=pending.length?[['Add to timetable queue',()=>{
        if(schedule===draft)persistSchedule({...draft,entries:[...draft.entries,...pending]});
      }]]:[];
      showGridIssue('Prepare lessons from Classes',[
        pending.reduce((sum,entry)=>sum+entry.length,0)+' new periods ready to queue. Existing blocks keep their times.',
        ...(roomsToCheck?[roomsToCheck+' queued periods have an unconfirmed room, capacity or class size.']:[]),
        ...[...skipped].map(([reason,count])=>count+' '+reason+' need review before placement.')
      ],[...actions,['Check class allocations',()=>openScenarioSource('Classes',{year:selectedScheduleYear(),term:byId('schedule-term').value})]]);
    };
    function openScheduleGridGap({course,group,placed,pending}){
      const catalog=schedule.catalog, labels=new Map(catalog.teachers.map(t=>[t.id,t.name]));
      const remaining=group.periods-placed;
      showGridIssue(course.label+' · '+group.label,[
        placed+' of '+group.periods+' required weekly periods are placed with a teacher.',
        pending.length?pending.length+' matching block'+(pending.length===1?' is':'s are')+' already in the unscheduled queue.':
          'No matching block is waiting in the unscheduled queue.'
      ],[...(pending.length?pending.map((entry,i)=>['Place queued block '+(i+1)+' · '+entry.length+'p',()=>openScheduleEntry(entry)]):[
        ['Add missing lesson',()=>openScheduleEntry({type:'class',title:course.id,groups:[group.label],
          teachers:group.assigned.map(id=>labels.get(id)).filter(Boolean),roomId:group.room,length:Math.min(remaining,10),day:null})]
      ]),...(pending.some(entry=>entry.teachers.length===1)?[['Review Alternative Teachers',
        ()=>reviewTimetableTeacherAlternatives(course,group,pending.find(entry=>entry.teachers.length===1))]]:[]),
      ['Open class allocation',()=>openScenarioSource('Classes',{year:selectedScheduleYear(),subject:course.id,term:byId('schedule-term').value})]
      ]);
    }
    function reviewTimetableTeacherAlternatives(course,group,entry){
      const year=selectedScheduleYear(),term=byId('schedule-term').value;
      const title=course.label+' · '+group.label;
      const open=()=>openScenarioSource('Classes',{year,term,subject:course.id,groupGrade:group.grade,
        groupName:group.label.replace(/^Grade \d+ /,'')});
      showGridIssue(title,'Checking which eligible teachers could take the entire assignment…');
      const dialog=byId('grid-issue-dialog'), request=scheduleId();
      dialog.dataset.teacherTrial=request;
      google.script.run.withSuccessHandler(result=>{
        if(!dialog.open||dialog.dataset.teacherTrial!==request)return;
        showGridIssue(title,result.reason||[
          'Trial periods that fit with the other placements held in place.',
          ...result.alternatives.map(person=>person.name+' · '+person.placed+' of '+result.periods+
            (person.provisional?' · Room unconfirmed':''))
        ],[['Open Class Allocation',open]]);
      }).withFailureHandler(error=>{
        if(dialog.open&&dialog.dataset.teacherTrial===request)showGridIssue(title,error.message,[['Open Class Allocation',open]]);
      }).previewTimetableTeacherAlternatives(year,term,schedule.draftId||'',entry.id);
    }
    function openScheduleGridClash(item,matches){
      showGridIssue(item.title+' · timetable clash',matches.map(match=>match.text),[
        ['Edit this block',()=>openScheduleEntry(item)],
        ...matches.flatMap(match=>{
          const other=schedule.entries.find(entry=>entry.id===match.id);
          return other?[['Edit conflicting '+other.title,()=>openScheduleEntry(other)]]:[];
        })
      ]);
    }
    function renderScheduleGridFlags(issues){
      let area=byId('schedule-grid-flags');
      if(!area){area=element('div',undefined,'planning-controls');area.id='schedule-grid-flags';byId('schedule-status').after(area);}
      area.replaceChildren();
      if(!issues)return;
      const summary=(title,items,open,label)=>gridIssueButton(title+' ('+items.length+')',title,()=>{
        showGridIssue(title,'Choose a record to see the cause and edit the affected block.',items.map(item=>[label(item),()=>open(item)]));
      });
      if(issues.gaps.length)area.append(summary('Class gaps',issues.gaps,openScheduleGridGap,
        item=>item.course.label+' · '+item.group.label+' · '+(item.group.periods-item.placed)+' periods missing'));
      if(issues.rooms.length)area.append(summary('Rooms unassigned',issues.rooms,
        entry=>showGridIssue(entry.title+' · '+entry.groups.join(', '),
          'This scheduled lesson has no assigned room.',[['Set lesson room',()=>openScheduleEntry(entry)]]),
        entry=>entry.title+' · '+entry.groups.join(', ')));
      if(issues.conflicts.size){
        const entries=schedule.entries.filter(entry=>issues.conflicts.has(entry.id));
        area.append(summary('Clashing blocks',entries,item=>openScheduleGridClash(item,issues.conflicts.get(item.id)),
          item=>item.title+' · '+item.groups.join(', ')));
      }
    }
    function renderSchedule() {
      const days=scheduleOrder(schedule.setup);
      timetableCategories.select(byId('schedule-view-mode').value);
      const mode=byId('schedule-view-mode').value, masterView=mode==='master', dutyView=mode==='duty';
      byId('schedule-commitment-label').hidden=mode!=='teacher';
      byId('scheduler-view').classList.toggle('duty-timetable-view',dutyView);
      byId('schedule-open').hidden=dutyView;
      if(dutyView){
        renderScheduleGridFlags();
        byId('schedule-view-person').hidden=true;
        byId('schedule-master-filters').hidden=true;
        byId('scheduler-view').classList.remove('focused-timetable');
        renderBreakDutyTimetable();
        return;
      }
      ++breakTimetableRequest;
      const gridIssues=scheduleGridIssues();
      renderScheduleGridFlags(gridIssues);
      byId('schedule-publish-cover').hidden=Boolean(schedule.draftId);
      const showEmptySlots=masterView&&byId('schedule-show-classes').checked&&byId('schedule-show-other').checked;
      const visible=scheduleVisibleEntries();
      const masterBreaks=masterView&&byId('schedule-show-breaks').checked;
      const masterPeriods=!masterView||byId('schedule-show-classes').checked||byId('schedule-show-other').checked;
      const dutyNames=new Map((schedule.catalog?.teachers||[]).map(teacher=>[teacher.id,teacher.name]));
      const breakDuties=mode==='teacher'?teacherScheduleBreaks:new Map();
      byId('scheduler-view').classList.toggle('focused-timetable',!masterView);
      const table=element('table');
      table.setAttribute('aria-label','Weekly schedule');
      if(!masterView)table.classList.add('focused-week');
      const header=table.createTHead().insertRow();
      if(!masterView)header.append(element('th','Period'));
      for(const day of days)header.append(element('th',scheduleDays[day.weekday]));
      const body=table.createTBody();
      const bellDays=days.map(day=>scheduleBlocks(schedule.setup,day).filter(block=>!masterView?
        block.type!=='transition':block.type==='break'?masterBreaks:block.type==='period'&&masterPeriods));
      for(let index=0;index<Math.max(...bellDays.map(blocks=>blocks.length));index++){
        const row=body.insertRow();
        const reference=bellDays.find(blocks=>blocks[index])?.[index];
        if(!masterView){
          const label=row.insertCell();
          const heading=element('div',undefined,'bell-heading');
          heading.append(element('strong',reference.label),
            element('span',scheduleClock(reference.start)+'–'+scheduleClock(reference.end),'bell-time'));
          label.append(heading);
          if(reference.type==='break')label.classList.add('schedule-gap');
        }
        days.forEach((day,column)=>{
          const block=bellDays[column][index],cell=row.insertCell();
          if(!block)return;
          const periods=bellDays[column].filter(item=>item.type==='period');
          const periodIndex=periods.findIndex(item=>item.id===block.id);
          const heading=element('div',undefined,'bell-heading');
          heading.append(element('strong',block.label),
            element('span',scheduleClock(block.start)+'–'+scheduleClock(block.end),'bell-time'));
          if(masterView||block.label!==reference.label||block.start!==reference.start||block.end!==reference.end)cell.append(heading);
          if(block.type!=='period'){
            cell.className='schedule-gap';
            if(block.type==='break'&&breakDuties.has(day.weekday+'|'+block.id)){
              cell.append(element('span',breakDuties.get(day.weekday+'|'+block.id),'break-duty-card'));
            }
            if(block.type==='break'&&masterBreaks){
              const number=bellDays[column].filter(item=>item.type==='break').indexOf(block)+1;
              const duty=schedule.catalog?.breakDuties?.find(item=>item.day===day.weekday&&item.number===number);
              const locations=new Map((duty?.locations||[]).filter(item=>item.teacher).map(item=>[item.teacher,item.name]));
              for(const id of duty?.assigned||[]){
                cell.append(element('div',[dutyNames.get(id)||id,locations.get(id)].filter(Boolean).join(' · '),'break-duty-card'));
              }
            }
            return;
          }
          const entries=visible.filter(item=>{
            if(item.day!==day.weekday)return false;
            const start=periods.findIndex(period=>period.id===item.start);
            return periodIndex>=start && periodIndex<start+item.length;
          });
          const slots=element('div',undefined,'period-slots');
          if(!masterView)slots.style.setProperty('--parallel',String(Math.min(Math.max(entries.length,1),3)));
          const slotLabel=scheduleDays[day.weekday]+' '+block.label;
          slots.setAttribute('aria-label',slotLabel+' · '+entries.length+' scheduled blocks');
          for(const item of entries){
            const label=item.title+(item.locked?' · Locked':'');
            const clashes=gridIssues.conflicts.get(item.id);
            const button=pill(label,false,()=>clashes?.length?openScheduleGridClash(item,clashes):openScheduleEntry(item));
            button.classList.add('schedule-entry');
            if(clashes?.length||scheduleClashes.has(item.id))button.classList.add('schedule-clash');
            if(item.issue)button.classList.add('schedule-provisional');
            if(item.locked)button.classList.add('schedule-locked');
            const room=schedule.catalog?.rooms.find(space=>space.id===item.roomId)?.name;
            const groups=item.groups.map(group=>currentMathsGroupLabel(item.title,group,selectedScheduleYear()));
            button.title=[...item.teachers,...groups,room,item.issue].filter(Boolean).join(' · ');
            const detail=masterView?[...item.teachers,...groups].join(' · '):
              [button.title,!room&&item.type==='class'?'Room unconfirmed':''].filter(Boolean).join(' · ');
            if(detail)button.append(element('span',detail,'schedule-detail'));
            slots.append(button);
          }
          const openSlots=showEmptySlots?Math.max(1,15-entries.length):0;
          for(let position=0;position<openSlots;position++){
            const add=pill('+',false,()=>openScheduleEntry({day:day.weekday,start:block.id}));
            add.classList.add('empty-slot');
            add.setAttribute('aria-label','Add block on '+scheduleDays[day.weekday]+' during '+block.label+
              (position?' · slot '+(entries.length+position+1):''));
            slots.append(add);
          }
          cell.append(slots);
        });
      }
      byId('scheduler-grid').replaceChildren(table);
      const queue=visible.filter(item=>item.day===null);
      byId('schedule-open-title').textContent='Lessons and meetings without a time ('+queue.length+')';
      byId('schedule-open').hidden=!queue.length;
      byId('schedule-queue').replaceChildren(...queue.map(item=>{
        const button=pill([item.title,...item.groups,item.length+'p',
          item.issue].filter(Boolean).join(' · '),false,()=>showGridIssue(item.title+' · '+item.groups.join(', '),
            item.issue||'This block has no day or period. It does not count toward placed timetable periods.',
            [['Place this block',()=>openScheduleEntry(item)]]));
        if(item.issue)button.classList.add('danger');
        return button;
      }));
    }
    function openScheduleEntry(item={}) {
      if(scheduleBusy || !schedule)return;
      entryEdit=item;
      const form=byId('schedule-entry-form'), fields=form.elements;
      fields.type.value=item.type||'class';
      const range = n => Array.from({length:n},(_,i)=>[i+1,i+1]);
      scheduleOptions(fields.duration,range(10),item.length||1);
      scheduleOptions(fields.copies,range(40),1);
      fields.preference.value=item.preference||'any';
      fields.locked.checked=item.locked||false;
      scheduleOptions(fields.day,[['','Unscheduled'],...scheduleOrder(schedule.setup)
        .map(day=>[day.weekday,scheduleDays[day.weekday]])],item.day ?? '');
      refreshScheduleEntryPeriods(item.start);
      const savedGrade=item.groups?.[0]?.match(/^Grade (\d+)\b/i)?.[1];
      const grades=(schedule.structure?.grades||[]).filter(row=>!row.archived).map(row=>[row.id,row.name]);
      if(!grades.length)for(const id of new Set((schedule.catalog?.subjects||[])
        .flatMap(course=>course.groups.map(group=>group.grade))))grades.push([id,'Grade '+String(id).padStart(2,'0')]);
      scheduleOptions(fields.grade,[['','Choose grade'],...grades],savedGrade?Number(savedGrade):'');
      fillScheduleChoices({subject:item.title,group:item.groups?.join(' / '),
        teachers:item.teachers,room:item.roomId,meeting:item.title});
      byId('schedule-copies-label').hidden=Boolean(item.id);
      byId('schedule-entry-delete').hidden=!item.id;
      byId('schedule-entry-repair').hidden=!schedule.draftId||!item.id||item.locked||item.type!=='class';
      byId('schedule-entry-status').textContent='';
      byId('schedule-entry-status').classList.remove('schedule-clash');
      byId('schedule-entry-dialog').showModal();
    }
    function fillScheduleChoices({subject='',group='',teachers,room,meeting}={}) {
      const form=byId('schedule-entry-form'), fields=form.elements;
      const {subjects,teachers:roster,rooms}=schedule.catalog || {subjects:[],teachers:[],rooms:[]};
      const lesson=fields.type.value==='class';
      for(const node of form.querySelectorAll('[data-lesson-field]'))node.hidden=!lesson;
      for(const node of form.querySelectorAll('[data-meeting-field]'))node.hidden=lesson;
      const allowed=subjects.filter(item=>item.groups.some(g=>String(g.grade)===fields.grade.value));
      const course=allowed.find(item=>item.id===subject||item.label===subject);
      const legacy=lesson&&entryEdit.id&&subject===entryEdit.title&&!course;
      scheduleOptions(fields.subject,[['','Choose subject'],...allowed.map(item=>[item.id,item.label]),
        ...(legacy?[[subject,subject+' (saved)']]:[])],course?.id||(legacy?subject:''));
      fields.subject.disabled=!fields.grade.value&&!legacy;
      const groups=course?.groups.filter(g=>String(g.grade)===fields.grade.value)||[];
      const picked=groups.find(g=>g.label===group);
      const planned=picked?.periods;
      const placed=planned===undefined?0:schedule.entries.filter(entry=>entry.day!==null&&
        entry.title===course.label&&entry.groups.includes(picked.label)).reduce((sum,entry)=>sum+entry.length,0);
      byId('schedule-weekly-allocation').textContent=lesson&&planned!==undefined?
        placed+' of '+planned+' weekly periods placed for this group. Extra blocks are added without a time.':'';
      const savedGroup=Boolean(lesson&&!picked&&entryEdit.id&&group&&group===entryEdit.groups?.join(' / '));
      const groupLabel=value=>currentMathsGroupLabel(subject,value,selectedScheduleYear());
      scheduleOptions(fields.group,[['','Choose class or group'],...groups.map(g=>[g.label,groupLabel(g.label)]),
        ...(savedGroup?[[group,groupLabel(group)+' (saved)']]:[])],picked?.label||(savedGroup?group:''));
      fields.group.disabled=!fields.subject.value;
      const meetingLabel=fields.type.value==='planning'?'Team planning':'Department meeting';
      const commitments=new Set([meetingLabel,
        ...(fields.type.value==='meeting'?(schedule.setup.additionalResponsibilities||[]):[]),
        ...(meeting?[meeting]:[])]);
      scheduleOptions(fields.meeting,[...commitments].map(title=>[title,title]),meeting||meetingLabel);
      const people=roster.filter(person=>picked?.assigned.includes(person.id) ||
        (!person.deleted && (!course || course.teachers.includes(person.id))));
      const preferred = new Set(picked?.assigned || []);
      const matchesPreference=person=>{
        const preference=person.preference;
        if(!course||!preference)return false;
        const grades=preference.grades||[], subjects=preference.subjects||[], level=preference.level;
        const courseLevel=course.id.match(/\b(Essential|Enriched)$/i)?.[1];
        return Boolean(grades.length||subjects.length||courseLevel&&level)&&
          (!grades.length||grades.includes(Number(fields.grade.value)))&&
          (!subjects.length||subjects.includes(course.id)||subjects.includes(course.label)||
            courseLevel&&subjects.includes('Maths'))&&
          (!courseLevel||!level||level==='Either'||courseLevel.toLowerCase()===level.toLowerCase());
      };
      people.sort((a,b)=>Number(preferred.has(b.id))-Number(preferred.has(a.id))||
        Number(matchesPreference(b))-Number(matchesPreference(a))||a.name.localeCompare(b.name));
      const comparable = name => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
      const matching = name => people.find(person=>[person.name,
        person.name.split(',').reverse().join(' ')].some(value=>comparable(value)===comparable(name)));
      const names = teachers || people.filter(person=>preferred.has(person.id)).map(person=>person.name);
      const savedNames=names.map(name=>matching(name)?.name||name);
      fields.teacher.multiple=!lesson||savedNames.length>1;
      scheduleOptions(fields.teacher,[...(fields.teacher.multiple?[]:[['','Choose teacher']]),
        ...people.map(person=>[person.name,person.name+(preferred.has(person.id)?' · Assigned':matchesPreference(person)?' · Preference match':'')]),
        ...savedNames.filter(name=>!people.some(person=>person.name===name)).map(name=>[name,name+' (saved)'])],savedNames[0]||'');
      if(fields.teacher.multiple)for(const option of fields.teacher.options)option.selected=savedNames.includes(option.value);
      const tooSmall=space=>picked?.seats!=null&&space.capacity!=null&&space.capacity<picked.seats;
      const roomChoices=rooms.filter(space=>space.id===room||(!['gym-published','admin141'].includes(space.id)&&(!lesson||space.teaching!==false))).sort((a,b)=>
        Number(tooSmall(a))-Number(tooSmall(b))||Number(b.id===picked?.room)-Number(a.id===picked?.room)||
        a.name.localeCompare(b.name,undefined,{numeric:true}));
      scheduleOptions(fields.room,[['','Room unconfirmed'],...roomChoices.map(space=>[space.id,space.name+
        (lesson&&tooSmall(space)?' · Too small':'')]),
        ...(room&&!roomChoices.some(space=>space.id===room)?[[room,'Saved room ('+room+')']]:[])],room??picked?.room??'');
    }
    function refreshScheduleEntryPeriods(value) {
      const fields=byId('schedule-entry-form').elements;
      const day=schedule.setup.days.find(day=>String(day.weekday)===fields.day.value);
      const periods=day?scheduleBlocks(schedule.setup,day).filter(block=>block.type==='period'):[];
      scheduleOptions(fields.start,[['','Choose a period'],...periods.map(block=>[block.id,block.label])],value || '');
      fields.start.disabled=!day;
      fields.locked.disabled=!day;
      if(!day)fields.locked.checked=false;
    }
    const scheduleFields = byId('schedule-entry-form').elements;
    scheduleFields.day.onchange=()=>refreshScheduleEntryPeriods();
    scheduleFields.type.onchange=()=>fillScheduleChoices();
    scheduleFields.grade.onchange=()=>fillScheduleChoices();
    scheduleFields.subject.onchange=()=>fillScheduleChoices({subject:scheduleFields.subject.value});
    scheduleFields.group.onchange=()=>fillScheduleChoices({subject:scheduleFields.subject.value,group:scheduleFields.group.value});
    function scheduleEntryConflicts(item,context) {
      if(item.day===null)return [];
      const day=schedule.setup.days.find(day=>day.weekday===item.day);
      if(!day)return [];
      const periods=context?.periods||scheduleBlocks(schedule.setup,day).filter(block=>block.type==='period');
      const start=periods.findIndex(block=>block.id===item.start);
      if(start<0)return [];
      const teacherKey=name=>name.split(',').reverse().join(' ').trim().toLowerCase().replace(/\s+/g,' ');
      const groupKeys=entry=>(entry.linkId&&entry.cohortGroups?.length?entry.cohortGroups:entry.groups).flatMap(name=>{
        const label=name.trim().toLowerCase().replace(/\s+/g,' ');
        if(entry.linkId){
          const members=label.match(/^(grade \d+) (\d+[ab]?(?:\s*\+\s*\d+[ab]?)*)$/);
          if(members)return members[2].split(/\s*\+\s*/).flatMap(section=>
            /[ab]$/.test(section)?[members[1]+' '+section]:[members[1]+' '+section+'a',members[1]+' '+section+'b']);
        }
        if(entry.title.toLowerCase()==='maths enriched')return ['enriched:'+label.replace(/a$/,'')];
        return /^grade \d+ \d+$/.test(label)?[label+'a',label+'b']:[label];
      });
      const teachers=new Set(item.teachers.map(teacherKey)),groups=new Set(groupKeys(item));
      const splitPE=entry=>entry.title.toLowerCase()==='pe'&&entry.groups.length===1?
        entry.groups[0].match(/^(Grade [678] \d+)[AB]$/i)?.[1].toLowerCase():null;
      const roomName=schedule.catalog?.rooms.find(room=>room.id===item.roomId)?.name||'the selected room';
      return (context?.entries||schedule.entries).flatMap(other=>{
        if(other.id===item.id||other.day!==item.day)return [];
        const at=periods.findIndex(block=>block.id===other.start);
        if(at<0||at>=start+item.length||start>=at+other.length)return [];
        const repeatedTeacher=other.teachers.find(name=>teachers.has(teacherKey(name)));
        const repeatedGroup=groupKeys(other).find(name=>groups.has(name));
        const strictSplit=item.linkId&&item.linkId===other.linkId&&(item.splitRoomRequired||other.splitRoomRequired);
        const sameRoom=item.roomId&&item.roomId===other.roomId&&(strictSplit||
          item.roomId!=='gym-published'&&!(splitPE(item)&&splitPE(item)===splitPE(other)));
        const reasons=[repeatedTeacher,repeatedGroup&&other.groups.join(', '),sameRoom&&roomName].filter(Boolean);
        return reasons.length?[{id:other.id,text:reasons.join(' · ')+' already booked for '+other.title+
          ' on '+scheduleDays[item.day]+' during '+periods[Math.max(start,at)].label+'.'}]:[];
      });
    }
    byId('schedule-entry-cancel').onclick=()=>byId('schedule-entry-dialog').close();
    byId('schedule-entry-delete').onclick=()=>{
      const entry=schedule.entries.find(item=>item.id===entryEdit.id);
      if(entry?.linkId&&!window.confirm('Remove all blocks in this linked group from the draft?'))return;
      persistSchedule({...schedule,entries:schedule.entries.filter(item=>item.id!==entryEdit.id&&(!entry?.linkId||item.linkId!==entry.linkId))},
        {dialog:'schedule-entry-dialog',errorId:'schedule-entry-status'});
    };
    byId('schedule-entry-repair').onclick=()=>{
      if(scheduleBusy)return;
      const source=schedule, selected=entryEdit, fields=byId('schedule-entry-form').elements;
      const status=byId('schedule-entry-status');
      if(fields.day.value===''||!fields.start.value){status.textContent='Choose a day and period to preview.';return;}
      const selectedDay=Number(fields.day.value), selectedSlot=fields.start.value;
      status.textContent='Checking the move and its conflicts…';
      setScheduleBusy(true);
      google.script.run.withSuccessHandler(result=>{
        setScheduleBusy(false);
        if(schedule!==source||entryEdit!==selected||!byId('schedule-entry-dialog').open)return;
        const display=([day,slot])=>day==null?'Unplaced':scheduleDays[day]+' '+slot.toUpperCase();
        const save=pill('Save Preview As New Draft',false,()=>{
          byId('schedule-entry-dialog').close();
          openTimetableDraftDialog(result);
        });
        status.replaceChildren(...(result.problems||[]).slice(0,10).map(issue=>element('p',issue,'issue')),
          ...(result.changes?.length?[workforceTable('Proposed Lesson Moves',['Lesson','Class / Group','Before','After'],
            result.changes.map(row=>[row.title,row.groups.join(', '),display(row.before),display(row.after)]))]:[]),
          ...(!result.blocked&&result.changes?.length?[save]:[]),
          ...(!result.blocked&&!result.changes?.length?[element('p','No lessons would move.')]:[]));
      }).withFailureHandler(error=>{setScheduleBusy(false);status.textContent=error.message;})
        .previewTimetableMove(selectedScheduleYear(),byId('schedule-term').value,source.draftId,source.revision,
          selected.id,selectedDay,selectedSlot);
    };
    byId('schedule-entry-form').onsubmit=event=>{
      event.preventDefault();
      const form=event.target.elements, day=form.day.value===''?null:Number(form.day.value);
      const lesson=form.type.value==='class';
      const title=lesson?(schedule.catalog?.subjects.find(course=>course.id===form.subject.value)?.label||
        form.subject.value):form.meeting.value;
      const teachers=[...form.teacher.selectedOptions].map(option=>option.value).filter(Boolean);
      const groups=lesson?(form.group.value===entryEdit.groups?.join(' / ')?entryEdit.groups:
        [form.group.value].filter(Boolean)):[];
      if(!title||(lesson&&!groups.length)||(!teachers.length&&(!lesson||day!==null))){
        byId('schedule-entry-status').textContent=lesson?'Choose the subject, class or group, and teacher.':'Choose at least one teacher.';
        return;
      }
      const item={id:entryEdit.id||scheduleId(),title,type:form.type.value,
        teachers,groups,roomId:form.room.value,length:Number(form.duration.value),
        preference:form.preference.value,day,start:day===null?null:form.start.value,locked:form.locked.checked};
      const source=schedule.entries.find(entry=>entry.id===item.id);
      if(source?.linkId){
        if(item.type!==source.type||item.title!==source.title||item.groups.join('|')!==source.groups.join('|')){
          byId('schedule-entry-status').textContent='Change the membership in Classes, then prepare this linked group again.';
          return;
        }
        item.linkId=source.linkId;
        if(source.cohortGroups)item.cohortGroups=source.cohortGroups;
        if(source.splitRoomRequired)item.splitRoomRequired=true;
      }
      if (entryEdit.planningSource && item.type === entryEdit.type && item.title === entryEdit.title &&
          [...item.teachers].sort().join('|') === [...entryEdit.teachers].sort().join('|')) {
        item.planningSource = entryEdit.planningSource;
      }
      const companions=item.linkId?schedule.entries.filter(entry=>entry.linkId===item.linkId&&entry.id!==item.id)
        .map(entry=>({...entry,day:item.day,start:item.start,length:item.length,locked:item.locked})):[];
      const entriesToCheck=[...schedule.entries.filter(entry=>!item.linkId||entry.linkId!==item.linkId),item,...companions];
      const conflicts=[item,...companions].flatMap(entry=>scheduleEntryConflicts(entry,{entries:entriesToCheck}));
      if(conflicts.length){
        scheduleClashes.clear();
        conflicts.forEach(conflict=>scheduleClashes.add(conflict.id));
        const status=byId('schedule-entry-status');
        status.replaceChildren(document.createTextNode(conflicts.map(conflict=>conflict.text).join(' ')),
          gridIssueButton('See clash','See clash and open the conflicting block',()=>showGridIssue(item.title+' · proposed block',conflicts.map(conflict=>conflict.text),
            conflicts.flatMap(conflict=>{
              const other=schedule.entries.find(entry=>entry.id===conflict.id);
              return other?[['Discard this edit and open '+other.title,()=>{byId('schedule-entry-dialog').close();openScheduleEntry(other);}]]:[];
            }))));
        status.classList.add('schedule-clash');
        renderSchedule();
        return;
      }
      const linkedUpdates=new Map(companions.map(entry=>[entry.id,entry]));
      const entries=entryEdit.id?schedule.entries.map(entry=>entry.id===item.id?item:linkedUpdates.get(entry.id)||entry):
        [...schedule.entries,item,...Array.from({length:Number(form.copies.value)-1},()=>({...item,id:scheduleId(),day:null,start:null,locked:false}))];
      persistSchedule({...schedule,entries},{dialog:'schedule-entry-dialog',errorId:'schedule-entry-status'});
    };
    let guidedTimetableBuild=false, setupFixedCommitments=new Set(), setupReplayReference=null;
    let setupReuseLessonQueue=false, setupPreferSavedSlots=false;
    function openBellSetup(page='Start',guided=false) {
      if(scheduleBusy||!schedule)return;
      guidedTimetableBuild=guided;
      setupFixedCommitments=new Set();
      setupReplayReference=null;
      setupReuseLessonQueue=false;
      setupPreferSavedSlots=false;
      byId('schedule-setup-title').textContent=guided?'Build New Timetable':'Timetable Setup';
      byId('schedule-setup-save').hidden=guided;
      bellEdit=JSON.parse(JSON.stringify(schedule.setup));
      bellEdit.reviewTradeoffs=true;
      scheduleOptions(byId('schedule-week-start'),scheduleDays.map((day,index)=>[index,day]),bellEdit.weekStart);
      const choices=scheduleDays.map((name,index)=>{
        const label=element('label'),input=element('input');
        input.type='checkbox';
        input.checked=bellEdit.days.some(day=>day.weekday===index);
        input.onchange=()=>{
          if(input.checked)bellEdit.days.push({weekday:index,mode:'regular'});
          else bellEdit.days=bellEdit.days.filter(day=>day.weekday!==index);
          renderBellSetup();
        };
        label.append(input,document.createTextNode(name));
        return label;
      });
      byId('schedule-day-checks').replaceChildren(...choices);
      byId('schedule-template').value='';
      byId('schedule-setup-status').textContent='';
      renderBellSetup();
      const leads=new Set(schedule.catalog?.leaders||[]);
      bellEdit.contactLeaders=(schedule.catalog?.teachers||[]).filter(teacher=>leads.has(teacher.id))
        .map(teacher=>teacher.name.split(',').reverse().join(' ').trim().toLowerCase().replace(/\s+/g,' '));
      renderTimetableSetup(typeof page==='string'?page:'Start');
      byId('schedule-setup-dialog').showModal();
    }
    const timetableSetupKinds={
      'Lesson Timing':{'slot':'Start At A Set Time','avoid-slot':'Avoid A Time','before-break':'Teach Before A Break',
        'through-after-break':'Teach No Later Than First Period After A Break','after-break':'Teach After A Break',
        'early-day':'Use The Beginning Of The Day','midday':'Use The Middle Of The Day','late-day':'Use The End Of The Day',
        'avoid-final':'Avoid The Final Period','straddle-break':'Put A Double Across A Break',
        'daily-subject':'Maximum Subject Periods Per Class Per Day','spread':'Spread Lessons Across The Week',
        'late-balance':'Balance Late Lessons Across Classes','weekly-final-core':'Weekly Limit On Core Lessons In The Final Period',
        'pattern':'Weekly Singles And Doubles'},
      'Staff And Rooms':{'daily-teaching':'Maximum Daily Taught Lessons','daily-contact':'Maximum Daily Contact Periods','consecutive-contact':'Maximum Consecutive Contact Periods',
        'weekly-contact':'Maximum Weekly Contact Periods','daily-work':'Maximum Daily Work Periods',
        'weekly-work':'Maximum Weekly Work Periods','avoid-slot':'Block Staff Availability','room':'Use A Specific Room'}
    };
    const timetableStageKinds=[['locked','Locked Placements'],['doubles','Double Lessons'],['linked','Linked Groups'],
      ['commitments','Planning And Meetings'],['singles','Single Lessons'],['all','Any Remaining Blocks']];
    let timetableSetupPreviewVersion=0;
    function clearTimetableSetupPreview(){
      timetableSetupPreviewVersion++;
      byId('schedule-setup-status').replaceChildren();
    }
    function timetableStages(){
      return bellEdit.buildStages??=timetableStageKinds.slice(0,-1).map(([kind,name])=>({id:kind,kind,name,subject:'',grade:''}));
    }
    function renderBuildStages(container){
      const stages=timetableStages(), subjects=schedule.catalog?.subjects||[];
      const grades=[...new Set(subjects.flatMap(item=>item.groups.map(group=>group.grade)))].sort((a,b)=>a-b);
      const refresh=()=>renderTimetableSetup('Build Stages');
      const rows=stages.map((step,index)=>{
        const row=element('div',null,'form-row'), title=element('input');title.value=step.name;title.maxLength=70;
        title.setAttribute('aria-label','Stage '+String(index+1).padStart(2,'0')+' name');
        title.oninput=()=>{step.name=title.value;};
        const field=(label,choices,key)=>{
          const wrap=element('label',label+' '), control=element('select');
          scheduleOptions(control,choices,step[key]||'');
          control.onchange=()=>{step[key]=control.value;};wrap.append(control);return wrap;
        };
        const shift=(delta,label)=>{
          const button=pill(label,false,()=>{
            [stages[index],stages[index+delta]]=[stages[index+delta],stages[index]];
            refresh();
          });
          button.disabled=index+delta<0||index+delta>=stages.length;
          button.setAttribute('aria-label',label+' '+step.name);return button;
        };
        const remove=pill('Remove',false,()=>{stages.splice(index,1);refresh();});
        row.append(element('strong',String(index+1).padStart(2,'0')),title,field('Blocks',timetableStageKinds,'kind'),
          field('Subject',[['','Any Subject'],...subjects.map(item=>[item.label,item.label])],'subject'),
          field('Grade',[['','Any Grade'],...grades.map(grade=>[grade,String(grade).padStart(2,'0')])],'grade'),
          shift(-1,'Move Up'),shift(1,'Move Down'),remove);
        return row;
      });
      container.replaceChildren(element('h3','What Order Should The Builder Use?'),
        element('p','Add, remove or reorder stages. With no stages, the builder runs in one pass. Linked blocks travel together.'),
        ...rows,pill('Add Stage',false,()=>{
          stages.push({id:scheduleId(),name:'New Stage',kind:'all',subject:'',grade:''});refresh();
        }));
    }
    function renderCombinationReview(container){
      const {subjects,teachers,rooms}=schedule.catalog;
      const course=element('select'), first=element('select'), second=element('select'), teacher=element('select'), room=element('select');
      const feedback=element('div'), form=element('div',null,'form-row');
      const names=new Map(teachers.filter(item=>!item.deleted).map(item=>[item.id,item.name]));
      const choices=subjects.filter(item=>item.groups.some((group,index)=>!group.combined&&
        item.groups.some((other,i)=>i!==index&&!other.combined&&other.grade===group.grade&&other.periods===group.periods)));
      scheduleOptions(course,[['','Choose A Subject'],...choices.map(item=>[item.id,item.label])],'');
      scheduleOptions(room,[['','Room To Be Confirmed'],...rooms.filter(item=>item.teaching!==false).map(item=>[item.id,item.name])],'');
      const groups=()=>choices.find(item=>item.id===course.value)?.groups.filter(item=>!item.combined)||[];
      const updateTeachers=()=>{
        const selected=choices.find(item=>item.id===course.value);
        const assigned=groups().filter(item=>[first.value,second.value].includes(item.label)).flatMap(item=>item.assigned);
        const eligible=[...new Set([...(selected?.teachers||[]),...assigned])].filter(id=>names.has(id));
        const retained=eligible.includes(teacher.value)?teacher.value:'';
        scheduleOptions(teacher,[['','Teacher To Be Decided'],...eligible.map(id=>[id,names.get(id)])],retained);
        feedback.replaceChildren();
      };
      first.onchange=()=>{
        const original=groups().find(item=>item.label===first.value);
        scheduleOptions(second,[['','Choose Second Group'],...groups().filter(item=>item!==original&&
          item.grade===original?.grade&&item.periods===original.periods).map(item=>[item.label,item.label])],'');
        updateTeachers();
      };
      course.onchange=()=>{
        scheduleOptions(first,[['','Choose First Group'],...groups().map(item=>[item.label,item.label])],'');
        first.onchange();
      };
      second.onchange=updateTeachers;
      teacher.onchange=room.onchange=()=>feedback.replaceChildren();
      course.onchange();
      for(const [label,input] of [['Subject',course],['First Group',first],['Second Group',second],['Teacher',teacher],['Room',room]]){
        const field=element('label',label+' ');field.append(input);form.append(field);
      }
      const trial=pill('Check This Combination',false,()=>{
        if(!course.value||!first.value||!second.value){feedback.textContent='Choose a subject and two groups.';return;}
        trial.disabled=true;feedback.textContent='Checking the saved draft…';
        const request={subject:course.value,first:first.value,second:second.value,teacher:teacher.value,room:room.value};
        const year=selectedScheduleYear(),term=byId('schedule-term').value;
        google.script.run.withSuccessHandler(result=>{
          trial.disabled=false;
          if(!feedback.isConnected||Object.entries(request).some(([key,value])=>
            ({subject:course,first,second,teacher,room})[key].value!==value))return;
          const rows=element('ul');
          const unknown=value=>value??'Unconfirmed';
          for(const message of [...result.blocks,...result.notes])rows.append(element('li',message));
          for(const group of result.linked||[])rows.append(element('li','Moves with this group · '+group));
          const description=result.placed===null?'A placement trial is waiting for a decision.':
            result.placed+' of '+result.periods+' weekly periods found.';
          feedback.replaceChildren(element('p',description+' Combined headcount '+unknown(result.seats)+
            ' · room capacity '+unknown(result.capacity)+' · '+result.affected+' existing periods affected.'),rows,
          ...(result.slots.length?[workforceTable('Possible Times',['Day','Start','Periods'],
            result.slots.map(slot=>[slot.day,slot.start.toUpperCase(),slot.length]))]:[]),
          pill('Review In Classes',false,()=>{
            byId('schedule-setup-dialog').close();
            openScenarioSource('Classes',{year,term,subject:request.subject});
          }));
        }).withFailureHandler(error=>{trial.disabled=false;feedback.textContent=error.message;})
          .previewTimetableGroupCombination(year,term,schedule.draftId||'',request);
      });
      container.replaceChildren(element('h3','What If These Groups Taught Together?'),
        element('p','Try a teacher and room, check capacity and see what fits. Any change to groups or assignments is made in Classes.'),
        form,trial,feedback);
    }
    function renderTimetableSetup(section){
      clearTimetableSetupPreview();
      const container=byId('schedule-setup-rules');
      const sections=['Start','School Day','Resources','Core Subjects',...Object.keys(timetableSetupKinds),'Contact And Work',
        'Planning And Linked Groups','Keep Existing Commitments','Group Combination Review','Build Stages','Review And Build'];
      const heading=byId('schedule-setup-sections'), navigation=byId('schedule-setup-navigation');
      heading.className=guidedTimetableBuild?'':'category-tiles';
      if(guidedTimetableBuild){
        const step=sections.indexOf(section);
        const navigate=label=>{
          if(scheduleBusy)return;
          renderTimetableSetup(label);
          byId('schedule-setup-dialog').scrollTop=0;
          heading.focus();
        };
        heading.replaceChildren(element('h3','Step '+(step+1)+' Of '+sections.length+' · '+section));
        navigation.replaceChildren(
          ...(step>0?[pill('Back',false,()=>navigate(sections[step-1]))]:[]),
          ...(step>0&&step<sections.length-1?[pill('Next',false,()=>{
            if(section==='School Day'&&!bellEdit.days.length){
              byId('schedule-setup-status').textContent='Select at least one school day to continue.';
              byId('schedule-week-start').focus();
              return;
            }
            navigate(sections[step+1]);
          })]:[]));
        const keys={
          'School Day':['weekStart','days','blocks','start','end'],
          'Core Subjects':['coreSubjects'],
          'Contact And Work':['subjectLeaderContact','contactResponsibilities','additionalResponsibilities','excludedResponsibilities'],
          'Planning And Linked Groups':['linkFamilies','mathsLinks','subjectLinks'],
          'Build Stages':['buildStages']
        }[section];
        const ruleKinds=timetableSetupKinds[section];
        const sourceYear=selectedScheduleYear()-1;
        const sourceLabel=timetableYears.find(([year])=>Number(year)===sourceYear)?.[1];
        if(sourceLabel&&(keys||ruleKinds)){
          const reuse=element('input'), label=element('label'), message=element('span');
          reuse.type='checkbox';
          label.append(reuse,document.createTextNode(' Copy '+sourceLabel+' Settings For This Step'));
          message.setAttribute('role','status');
          const apply=pill('Copy Settings',false,()=>{
            if(!reuse.checked||scheduleBusy)return;
            setScheduleBusy(true);
            message.textContent='Loading saved settings…';
            google.script.run.withSuccessHandler(source=>{
              setScheduleBusy(false);
              if(!message.isConnected||!byId('schedule-setup-dialog').open)return;
              if(!source.revision){message.textContent='This semester has no saved main timetable.';return;}
              const previous=source.setup;
              for(const key of keys||[]){
                if(Object.hasOwn(previous,key))bellEdit[key]=previous[key];
                else if(key==='coreSubjects')bellEdit.coreSubjects=source.catalog.subjects.map(course=>course.label).filter(title=>analysisCore(title));
                else delete bellEdit[key];
              }
              if(ruleKinds){
                const belongs=rule=>rule.kind==='avoid-slot'?Boolean(rule.teacher)===(section==='Staff And Rooms'):
                  Object.hasOwn(ruleKinds,rule.kind);
                bellEdit.rules=[...(bellEdit.rules||[]).filter(rule=>!belongs(rule)),...(previous.rules||[]).filter(belongs)];
              }
              if(section==='School Day')syncTimetableBellEditor();
              navigate(section);
              byId('schedule-setup-status').textContent='Settings copied. You can edit them before building.';
            }).withFailureHandler(error=>{setScheduleBusy(false);message.textContent=error.message;})
              .getScheduleDraft(sourceYear,byId('schedule-term').value);
          });
          apply.disabled=true;
          reuse.onchange=()=>{apply.disabled=!reuse.checked;};
          navigation.append(label,apply,message);
        }
      }else{
        heading.replaceChildren(...sections.map(label=>pill(label,section===label,()=>renderTimetableSetup(label))));
        navigation.replaceChildren();
      }
      navigation.hidden=!navigation.childNodes.length;
      byId('schedule-setup-bells').hidden=section!=='School Day';
      container.hidden=section==='School Day';
      if(container.hidden)return;
      const rules=bellEdit.rules??=[];
      if(section==='Build Stages'){renderBuildStages(container);return;}
      if(section==='Group Combination Review'){renderCombinationReview(container);return;}
      if(section==='Start'){
        if(guidedTimetableBuild){
          const year=selectedScheduleYear(), term=byId('schedule-term').value;
          const previousYear=year-1;
          const previousLabel=timetableYears.find(([value])=>Number(value)===previousYear)?.[1];
          const reuse=element('input'), reuseLabel=element('label'), message=element('p');
          reuse.type='checkbox';
          reuseLabel.append(reuse,document.createTextNode(' Reuse '+previousLabel+' Bell Schedule'));
          message.setAttribute('role','status');
          const startWithBells=(bells={weekStart:0,days:[],blocks:[],start:'',end:''})=>{
            const {weekStart,days,blocks,start,end}=bells;
            bellEdit={weekStart,days,blocks,start,end,buildStages:[],coreSubjects:[],subjectLinks:[],
              reviewTradeoffs:true,contactLeaders:bellEdit.contactLeaders};
            syncTimetableBellEditor();
            renderTimetableSetup('School Day');
          };
          container.replaceChildren(element('p','Choose how to start '+byId('schedule-year').selectedOptions[0].text+
            ' · '+byId('schedule-term').selectedOptions[0].text+'.'),
            ...(previousLabel?[reuseLabel]:[]),
            pill('Continue With Blank Rules',false,()=>{
              if(!reuse.checked){startWithBells();return;}
              if(scheduleBusy)return;
              setScheduleBusy(true);
              message.textContent='Loading previous year’s bells…';
              google.script.run.withSuccessHandler(previous=>{
                setScheduleBusy(false);
                if(!message.isConnected||!byId('schedule-setup-dialog').open)return;
                if(!previous.revision){message.textContent='That semester has no saved main timetable. Untick the box to set your own bells.';return;}
                startWithBells(previous.setup);
              }).withFailureHandler(error=>{
                setScheduleBusy(false);message.textContent=error.message;
              }).getScheduleDraft(previousYear,term);
            }),
            pill('Use Selected Timetable Settings',false,()=>{
              bellEdit={...JSON.parse(JSON.stringify(schedule.setup)),reviewTradeoffs:true,contactLeaders:bellEdit.contactLeaders};
              syncTimetableBellEditor();
              renderTimetableSetup('School Day');
            }),message);
          return;
        }
        container.replaceChildren(element('h3','How Do You Want To Start?'),
          element('p','Start with blank rules, edit the selected timetable’s setup, or copy another year or semester into a new draft.'),
          pill('Edit This Setup',false,()=>renderTimetableSetup('School Day')),
          pill('Start With Blank Rules',false,()=>{
            if(rules.length&&!window.confirm('Clear the rules in this setup? Existing lessons will keep their placements.'))return;
            bellEdit.rules=[];bellEdit.linkFamilies=[];bellEdit.contactResponsibilities=[];bellEdit.excludedResponsibilities=[];
            renderTimetableSetup('School Day');
          }),
          pill('Copy This Timetable To A New Draft',false,()=>{
            byId('schedule-setup-dialog').close();
            openTimetableDraftDialog();
          }),
          ...(schedule.sectionSetup?[pill('Load Shared Section Setup',false,()=>{
            if(!window.confirm('Load shared settings into this editor? The changes are saved only when you save this setup.'))return;
            bellEdit=JSON.parse(JSON.stringify(schedule.sectionSetup.setup));
            byId('schedule-week-start').value=String(bellEdit.weekStart);
            [...byId('schedule-day-checks').querySelectorAll('input')].forEach((input,weekday)=>{
              input.checked=bellEdit.days.some(day=>day.weekday===weekday);
            });
            renderBellSetup();renderTimetableSetup('School Day');
          })]:[]));
        return;
      }
      if(section==='Resources'){
        const catalog=schedule.catalog||{};
        const open=destination=>{
          byId('schedule-setup-dialog').close();
          if(destination==='Classes'||destination==='Rooms')
            openScenarioSource(destination,{year:selectedScheduleYear(),term:byId('schedule-term').value});
          else siteGo(destination==='People'?'resources':'students');
        };
        container.replaceChildren(element('h3','What Can This Timetable Use?'),
          element('p','Classes supplies the teacher assignments. Missing room or enrolment information can be reviewed separately.'),
          ...[['Classes',(catalog.subjects||[]).length+' subjects'],['People',(catalog.teachers||[]).filter(person=>!person.deleted).length+' active staff'],
            ['Rooms',(catalog.rooms||[]).length+' rooms'],['Students','Review headcounts']].map(([label,detail])=>
            pill(label+' · '+detail,false,()=>open(label))));
        return;
      }
      if(section==='Core Subjects'){
        const subjects=[...new Set([...(schedule.catalog.subjects||[]).map(course=>course.label),...(bellEdit.coreSubjects||[])])];
        const selected=new Set(bellEdit.coreSubjects??subjects.filter(subject=>analysisCore(subject)));
        const list=element('div',null,'form-row');
        for(const subject of subjects){
          const label=element('label',subject), choice=element('input');
          choice.type='checkbox';choice.checked=selected.has(subject);
          choice.onchange=()=>{
            if(choice.checked)selected.add(subject);else selected.delete(subject);
            bellEdit.coreSubjects=[...selected];
          };
          label.prepend(choice);list.append(label);
        }
        container.replaceChildren(element('h3','Which Subjects Count As Core?'),
          element('p',subjects.length?'Tick the subjects to use in core timing rules and the evaluator.':'Add subject allocations in Classes to populate this list.'),list);
        return;
      }
      if(section==='Contact And Work'){
        const selected=new Map((bellEdit.contactResponsibilities||[]).map(title=>[timetableResponsibilityKey(title),title]));
        const excluded=new Map((bellEdit.excludedResponsibilities||[]).map(title=>[timetableResponsibilityKey(title),title]));
        const manual=new Map((bellEdit.additionalResponsibilities||[]).map(title=>[timetableResponsibilityKey(title),title]));
        const titles=new Map([...selected.values(),...excluded.values(),...manual.values(),...(schedule.catalog?.responsibilities||[]),
          ...schedule.entries.filter(entry=>entry.type==='meeting'||entry.type==='planning').map(entry=>entry.title)]
          .filter(title=>!timetableSubjectLeader(title)).map(title=>[timetableResponsibilityKey(title),title]));
        const table=element('div',null,'form-row');
        const leadLabel=element('label','Subject Leader'), leadInput=element('input');
        leadInput.type='checkbox';
        leadInput.checked=bellEdit.subjectLeaderContact!==false;
        leadInput.setAttribute('aria-label','Subject Leader counts towards contact limits');
        leadInput.onchange=()=>{bellEdit.subjectLeaderContact=leadInput.checked;};
        leadLabel.prepend(leadInput);table.append(leadLabel);
        for(const [key,title] of [...titles].sort(([,a],[,b])=>a.localeCompare(b))){
          const row=element('div',null,'choice');
          const field=element('label',title), input=element('select');
          input.setAttribute('aria-label',title+' workload classification');
          const choices=[['work','Work Only'],['excluded','Do Not Count']];
          if(timetableContactEligible(title))choices.unshift(['contact','Contact And Work']);
          for(const [value,label] of choices){
            const option=element('option',label);
            option.value=value;input.append(option);
          }
          input.value=excluded.has(key)?'excluded':timetableContactEligible(title)&&selected.has(key)?'contact':'work';
          input.onchange=()=>{
            selected.delete(key);excluded.delete(key);
            if(input.value==='contact')selected.set(key,title);
            if(input.value==='excluded')excluded.set(key,title);
            bellEdit.contactResponsibilities=[...selected.values()];
            bellEdit.excludedResponsibilities=[...excluded.values()];
          };
          field.append(input);row.append(field);
          if(manual.has(key))row.append(pill('Remove '+title,false,()=>{
            manual.delete(key);selected.delete(key);excluded.delete(key);
            bellEdit.excludedResponsibilities=[...excluded.values()];
            bellEdit.additionalResponsibilities=[...manual.values()];
            bellEdit.contactResponsibilities=[...selected.values()];
            renderTimetableSetup(section);
          }));
          table.append(row);
        }
        const name=element('input'), label=element('label','Responsibility Name'), message=element('p');
        name.maxLength=100;name.placeholder='e.g. Arabic Reading Challenge';
        label.append(name);message.setAttribute('role','status');
        const add=pill('Add Responsibility',false,()=>{
          const title=name.value.trim().replace(/\s+/g,' '), key=timetableResponsibilityKey(title);
          if(!title||titles.has(key)||timetableSubjectLeader(title)){
            message.textContent=title?'That responsibility is already listed.':'Enter a responsibility name.';
            name.focus();return;
          }
          manual.set(key,title);
          bellEdit.additionalResponsibilities=[...manual.values()];
          renderTimetableSetup(section);
        });
        name.addEventListener('keydown',event=>{
          if(event.key==='Enter'){event.preventDefault();add.click();}
        });
        container.replaceChildren(element('h3','Which Responsibilities Count Towards Contact Limits?'),
          element('p','Choose how each responsibility counts towards workload. Use the same name when you schedule it. Add or remove scheduled responsibilities in Classes → Planning Settings.'),
          label,add,message,table);
        return;
      }
      if(section==='Planning And Linked Groups'){
        const families=bellEdit.linkFamilies??=[];
        const choices=Object.entries(timetableLinkFamilies).map(([key,name])=>{
          const label=element('label',name), input=element('input');
          input.type='checkbox';input.checked=families.includes(key);
          input.onchange=()=>{
            if(input.checked)families.push(key);
            else families.splice(families.indexOf(key),1);
          };
          label.prepend(input);return label;
        });
        const options=element('div',null,'form-row');options.append(...choices);
        const catalog=schedule.catalog;
        const mathsGroups=title=>catalog.subjects.find(course=>course.id===title)?.groups.filter(group=>group.grade===8&&group.periods)||[];
        const enriched=mathsGroups('Maths Enriched'), essential=mathsGroups('Maths Essential');
        const suggestions=timetableMathsSuggestions(catalog);
        const editor=element('div');
        if(enriched.length&&essential.length){
          editor.append(element('h4','Grade 08 Maths Group Links'),
            element('p','Choose the Essential groups that meet at the same time as each Enriched group. Each Essential group can be linked once.'));
          const mapping=bellEdit.mathsLinks??mathsLinksFromClasses_(catalog);
          for(const group of enriched){
            const row=element('fieldset'), evidence=suggestions[group.label];
            row.append(element('legend',group.label+' · '+group.periods+' periods'),
              element('p',evidence?'Master timetable matches all weekly slots with '+evidence.join(', '):'No complete match in the master timetable.'));
            for(const partner of essential){
              const label=element('label',partner.label), input=element('input');
              input.type='checkbox';input.checked=Boolean(mapping[group.label]?.includes(partner.label));
              input.onchange=()=>{
                bellEdit.mathsLinks??=structuredClone(mapping);
                const choices=new Set(bellEdit.mathsLinks[group.label]||[]);
                if(input.checked)choices.add(partner.label);else choices.delete(partner.label);
                bellEdit.mathsLinks[group.label]=[...choices].sort();
              };
              label.prepend(input);row.append(label);
            }
            editor.append(row);
          }
          if(Object.keys(suggestions).length)editor.append(pill('Use Verified Master Links',false,()=>{
            bellEdit.mathsLinks=suggestions;
            if(!families.includes('maths'))families.push('maths');
            renderTimetableSetup(section);
          }));
        }
        const custom=element('div'), links=bellEdit.subjectLinks??=[];
        const redraw=()=>renderTimetableSetup(section);
        const freshMember=()=>({subject:'',group:''});
        custom.append(element('h4','Custom Subject Links'),
          element('p','Link groups that must run at the same time. Each group keeps its own teacher, room and membership. The weekly singles and doubles must match.'));
        for(const [index,link] of links.entries()){
          const card=element('fieldset'), title=element('input');
          title.value=link.title;title.maxLength=100;title.setAttribute('aria-label','Subject link name');
          title.oninput=()=>{link.title=title.value;};
          card.append(element('legend','Subject Link '+(index+1)),title,
            pill('Remove Link',false,()=>{links.splice(index,1);redraw();}));
          const split=element('select'), splitLabel=element('label','Split One Home Class ');
          const homeClasses=[...new Set(catalog.subjects.flatMap(course=>course.groups.flatMap(group=>{
            const match=group.label.match(/^(Grade \d+ \d+)[AB]?$/i);
            return match?[match[1]]:[];
          })))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
          scheduleOptions(split,[['','No · Link Separate Groups'],...homeClasses.map(label=>[label,label])],link.splitClass||'');
          split.onchange=()=>{link.splitClass=split.value;};
          splitLabel.append(split);card.append(splitLabel);
          for(const [position,member] of link.members.entries()){
            const subject=element('select'), group=element('select'), row=element('div',null,'form-row');
            subject.setAttribute('aria-label','Linked subject '+(position+1));
            group.setAttribute('aria-label','Linked group '+(position+1));
            scheduleOptions(subject,[['','Choose Subject'],...catalog.subjects.map(course=>[course.label,course.label])],member.subject);
            const groups=catalog.subjects.find(course=>course.label===member.subject)?.groups||[];
            scheduleOptions(group,[['','Choose Group'],...groups.map(item=>[item.label,item.label])],member.group);
            subject.onchange=()=>{member.subject=subject.value;member.group='';redraw();};
            group.onchange=()=>{member.group=group.value;};
            row.append(subject,group,pill('Remove Group',false,()=>{link.members.splice(position,1);redraw();}));
            card.append(row);
          }
          card.append(pill('Add Group',false,()=>{link.members.push(freshMember());redraw();}));
          custom.append(card);
        }
        custom.append(pill('Add Subject Link',false,()=>{
          links.push({title:'New Subject Link',members:[freshMember(),freshMember()]});redraw();
        }));
        container.replaceChildren(element('h3','Planning And Linked Groups'),
          element('p','Set shared meetings and individual planning in Classes. A shared meeting needs all assigned staff free together. Set splits, paired groups and semester allocations there as well.'),
          custom,element('h4','Bayan Link Presets'),options,editor,
          pill('Open Classes',false,()=>{
            byId('schedule-setup-dialog').close();
            openScenarioSource('Classes',{year:selectedScheduleYear(),term:byId('schedule-term').value});
          }));
        return;
      }
      if(section==='Keep Existing Commitments'){
        const list=element('div');
        const available=schedule.entries.filter(entry=>entry.type!=='class'&&entry.day!=null);
        const controls=available.map(entry=>{
          const label=element('label'), input=element('input');
          input.type='checkbox';
          input.checked=setupFixedCommitments.has(entry.id);
          input.onchange=()=>{
            if(input.checked)setupFixedCommitments.add(entry.id);
            else setupFixedCommitments.delete(entry.id);
          };
          label.append(input,document.createTextNode(' '+entry.title+' · '+scheduleDays[entry.day]+' '+
            String(entry.start).toUpperCase()+' · '+entry.teachers.join(', ')));
          return label;
        });
        list.className='form-row';
        list.replaceChildren(...controls);
        container.replaceChildren(element('p','Choose which scheduled commitments from the selected timetable to keep at their existing times in an empty build. Their times and rooms will be locked in the preview.'),
          ...(available.length?[pill('Select All Commitments',false,()=>{
            setupFixedCommitments=new Set(available.map(entry=>entry.id));
            renderTimetableSetup(section);
          }),pill('Clear Selection',false,()=>{
            setupFixedCommitments.clear();
            renderTimetableSetup(section);
          }),list]:[element('p','The selected timetable has no scheduled commitments.')]));
        return;
      }
      if(section==='Review And Build'){
        const reuse=element('input'), reuseLabel=element('label');
        reuse.type='checkbox';
        reuse.checked=setupReuseLessonQueue;
        reuse.onchange=()=>{setupReuseLessonQueue=reuse.checked;prefer.disabled=!reuse.checked;setupReplayReference=null;};
        reuseLabel.append(reuse,document.createTextNode(' Reuse lesson groups, teachers, rooms and lengths from the selected timetable. Only locked lessons keep their times.'));
        reuseLabel.hidden=!schedule.entries.some(entry=>entry.type==='class');
        const prefer=element('input'), preferLabel=element('label');
        prefer.type='checkbox';
        prefer.checked=setupPreferSavedSlots;
        prefer.disabled=!setupReuseLessonQueue;
        prefer.onchange=()=>{setupPreferSavedSlots=prefer.checked;setupReplayReference=null;};
        preferLabel.append(prefer,document.createTextNode(' Prefer the selected timetable’s slots when rebuilding. Check every placement against the current rules.'));
        preferLabel.hidden=reuseLabel.hidden;
        const extend=element('input'), extendLabel=element('label');
        extend.type='checkbox';
        extend.checked=bellEdit.searchDepth==='extended';
        extend.onchange=()=>{bellEdit.searchDepth=extend.checked?'extended':'';setupReplayReference=null;};
        extendLabel.append(extend,document.createTextNode(' Try more placement orders while keeping the selected stages and locked times.'));
        if(guidedTimetableBuild){
          container.replaceChildren(element('p','Build a preview from your Classes allocations and the rules you just set. Review the result, then save it as a named draft.'),
            reuseLabel,preferLabel,extendLabel,pill('Build Timetable Preview',true,()=>previewTimetableSetup(false,'',false,true,true)));
          return;
        }
        const stage=element('select'), stageLabel=element('label','Build Stage ');
        const stages=timetableStages();
        scheduleOptions(stage,[...stages.map(item=>[item.id,item.name]),['','Build All']],stages[0]?.id||'');
        stageLabel.append(stage);
        const work=element('div');
        renderTimetableWorkSummary(work,schedule.entries);
        container.replaceChildren(element('h3','Review And Build'),
          element('p','Prepare lessons from Classes first. Choose a stage to fill while keeping earlier placements, or preview all queued lessons.'),
          stageLabel,reuseLabel,preferLabel,extendLabel,
          pill('Save Blank Build Draft',false,()=>{
            const setup={...bellEdit,rules:(bellEdit.rules||[]).filter(rule=>rule.kind)};
            const entries=schedule.entries.filter(entry=>setupFixedCommitments.has(entry.id))
              .map(entry=>({...entry,locked:true}));
            const draft={...schedule,setup,entries};
            if(setupReuseLessonQueue){
              entries.push(...schedule.entries.filter(entry=>entry.type==='class')
                .map(entry=>entry.locked?{...entry}:{...entry,day:null,start:null}));
            }else{
              const preparation=timetablePreparedLessons_(draft,scheduleId);
              if(preparation.skipped.size){
                byId('schedule-setup-status').textContent='Some lessons could not be queued. Run Preview From Empty Timetable to see the missing inputs.';
                return;
              }
              entries.push(...preparation.pending);
            }
            byId('schedule-setup-dialog').close();
            openTimetableDraftDialog(draft);
          }),
          ...(schedule.draftId?[pill('Build From This Draft’s Queue',false,()=>previewTimetableSetup(false,'',false,false,false,false,true))]:[]),
          ...(schedule.draftId&&schedule.hardBuildRules&&schedule.entries.some(entry=>entry.type==='class')?
            [pill('Preview Timing Improvements',false,()=>previewTimetableSetup(false,'',false,false,false,false,false,true))]:[]),
          ...(schedule.hardBuildRules?[pill('Preview Straight Semester Swap',false,showTimetableRotationPreview)]:[]),
          pill('Preview Selected Stage',false,()=>previewTimetableSetup(false,stage.value)),
          pill('Prepare And Preview Full Build',false,()=>previewTimetableSetup(false,'',false,true)),
          pill('Preview From Empty Timetable',false,()=>previewTimetableSetup(false,'',false,true,true)),
          pill('Preview Whole Timetable Reflow',false,()=>previewTimetableSetup(true)),
          pill('Preview Room Changes Only',false,previewTimetableRoomsOnly),
          pill('Save As Shared Section Setup',false,()=>{
            if(scheduleBusy||!window.confirm('Use these settings as the starting setup for the section? Existing timetables keep their saved settings.'))return;
            setScheduleBusy(true);
            const status=byId('schedule-setup-status');
            google.script.run.withSuccessHandler(result=>{
              schedule.sectionSetup=result;setScheduleBusy(false);status.textContent='Shared section setup saved.';
            }).withFailureHandler(error=>{setScheduleBusy(false);status.textContent=error.message;})
              .saveTimetableSectionSetup({...bellEdit,rules:(bellEdit.rules||[]).filter(rule=>rule.kind)},
                schedule.sectionSetup?.revision||'');
          }),
          pill('Show Contact And Work Totals',false,()=>{work.hidden=!work.hidden;}),work);
        work.hidden=true;
        return;
      }
      const kinds=timetableSetupKinds[section];
      const courses=schedule.catalog?.subjects||[], teachers=schedule.catalog?.teachers||[], rooms=schedule.catalog?.rooms||[];
      const field=(label,input)=>{const wrap=element('label',label);wrap.append(input);return wrap;};
      const select=(label,options,value,update)=>{
        const input=element('select');scheduleOptions(input,options,value);
        input.onchange=()=>update(input.value);return field(label,input);
      };
      const num=(label,value,min,max,update)=>{
        const input=element('input');input.type='number';input.min=min;input.max=max;input.value=value;
        input.oninput=()=>update(Number(input.value));return field(label,input);
      };
      const sectionRule=rule=>rule.kind==='avoid-slot'?Boolean(rule.teacher)===(section==='Staff And Rooms'):rule.kind in kinds;
      const limit=schedule.hardBuildRules;
      const isMathsCutoff=rule=>limit?.mathsSubjects?.includes(rule.subject)&&limit.afterMathsSlots.includes(rule.slot)&&
        rule.kind==='avoid-slot'&&rule.mode==='required'&&String(rule.grade)==='8'&&rule.day==null&&!rule.teacher&&!rule.group;
      const add=()=>{
        rules.push({kind:'',mode:'flexible',amount:1,weight:1,setupSection:section});
        renderTimetableSetup(section);
      };
      const cards=rules.filter(rule=>!isMathsCutoff(rule)&&(rule.setupSection===section||sectionRule(rule))).map(rule=>{
        const card=element('div',null,'issue-panel'), row=element('div',null,'form-row');
        const change=(key,value,render=false)=>{rule[key]=value;if(render)renderTimetableSetup(section);};
        row.append(select('Rule',[['','Choose What To Set'],...Object.entries(kinds)],rule.kind,value=>{
          rule.kind=value;
          renderTimetableSetup(section);
        }),select('Strength',[['locked','Locked'],['required','Required'],['preferred','Preferred'],['flexible','Flexible']],
          rule.mode,value=>change('mode',value,true)),
          pill('Remove Rule',false,()=>{rules.splice(rules.indexOf(rule),1);renderTimetableSetup(section);}));
        const scope=element('div',null,'form-row');
        const days=scheduleOrder(bellEdit);
        const dayOptions=days.map(day=>[day.weekday,scheduleDays[day.weekday]]);
        const groups=[...new Set(courses.filter(course=>!rule.subject||course.label===rule.subject)
          .flatMap(course=>course.groups.filter(group=>!rule.grade||String(group.grade)===rule.grade).map(group=>group.label)))];
        scope.append(select('Subject',[['','All Subjects'],...courses.map(course=>[course.label,course.label])],rule.subject||'',
          value=>{rule.group='';change('subject',value,true);}),
          select('Grade',[['','All Grades'],...[...new Set(courses.flatMap(course=>course.groups.map(group=>group.grade)))].sort()
            .map(grade=>[grade,String(grade).padStart(2,'0')])],rule.grade||'',value=>{rule.group='';change('grade',value,true);}),
          select('Class / Group',[['','Any Group'],...groups.map(group=>[group,group])],rule.group||'',value=>change('group',value)),
          select('Staff',[['','All Staff'],...teachers.filter(person=>!person.deleted).map(person=>[person.name,person.name])],
            rule.teacher||'',value=>change('teacher',value,rule.kind==='avoid-slot')));
        if(['slot','avoid-slot','daily-teaching','daily-contact','consecutive-contact','daily-subject','daily-work'].includes(rule.kind)){
          scope.append(select('Day',[['',rule.kind==='slot'&&rule.mode==='locked'?'Choose A Day':'Any Day'],...dayOptions],rule.day??'',
            value=>{rule.slot='';change('day',value===''?null:Number(value),true);}));
        }
        if(['slot','avoid-slot'].includes(rule.kind)){
          const slots=new Map(days.filter(day=>rule.day==null||day.weekday===rule.day).flatMap(day=>
            scheduleBlocks(bellEdit,day).filter(block=>block.type==='period').map(block=>[block.id,block.label])));
          scope.append(select('Period',[['','Choose A Period'],...slots],rule.slot||'',value=>change('slot',value)));
        }
        if(rule.kind==='room')scope.append(select('Room',[['','Choose A Room'],...rooms.filter(room=>room.teaching!==false)
          .map(room=>[room.id,room.name])],rule.room||'',value=>change('room',value)));
        if(rule.kind==='pattern'){
          const across=element('input');across.type='checkbox';across.checked=rule.across===true;
          across.onchange=()=>change('across',across.checked);
          scope.append(num('Singles',rule.singles||0,0,38,value=>change('singles',value)),
            num('Doubles',rule.doubles||0,0,19,value=>change('doubles',value)),field('Allow A Double Across A Break',across));
        }
        if(rule.kind==='straddle-break')scope.append(select('Break',
          [['0','Any Break'],...Array.from({length:10},(_,i)=>[String(i+1),'Break '+String(i+1).padStart(2,'0')])],
          String(rule.amount??1),value=>change('amount',Number(value))));
        if(['before-break','through-after-break','after-break','late-balance'].includes(rule.kind))
          scope.append(num('Break Number',rule.amount||1,1,10,value=>change('amount',value)));
        if(['daily-teaching','daily-contact','weekly-contact','consecutive-contact','daily-work','weekly-work'].includes(rule.kind))
          scope.append(select('Staff Group',[['','All Staff'],['teacher','Teachers'],['leader','Subject Leaders']],
            rule.role||'',value=>change('role',value)));
        if(['daily-teaching','daily-contact','weekly-contact','consecutive-contact','daily-subject','weekly-final-core','daily-work','weekly-work'].includes(rule.kind))
          scope.append(num('Limit In Periods',rule.amount||1,1,60,value=>change('amount',value)));
        if(rule.kind==='weekly-final-core'){
          const regular=element('input');regular.type='checkbox';regular.checked=rule.regularOnly===true;
          regular.onchange=()=>change('regularOnly',regular.checked);
          scope.append(field('Exclude Short School Days',regular));
        }
        if(rule.mode==='preferred')scope.append(num('Priority Points',rule.weight||1,1,100,value=>change('weight',value)));
        card.append(row,scope);
        return card;
      });
      container.replaceChildren(element('h3',section),
        element('p','Locked rules must be met. Preferred rules have priority points you choose. Flexible leaves the choice open.'),
        element('div',null,'form-row'),...cards);
      container.children[2].append(pill('Add Rule',false,add));
      if(section==='Lesson Timing'&&limit?.mathsSubjects?.length){
        container.children[2].append(pill('Prioritise Early Core And Avoid Period 08',false,()=>{
          const core=new Set(limit.coreSubjects), subjects=courses.filter(course=>core.has(course.label.toLowerCase()));
          bellEdit.rules=rules.filter(rule=>!(rule.mode==='preferred'&&core.has(rule.subject?.toLowerCase())&&
            !rule.grade&&!rule.group&&!rule.teacher&&rule.day==null&&
            (['before-break','early-day'].includes(rule.kind)||rule.kind==='avoid-slot'&&rule.slot==='p8')));
          for(const {label:subject} of subjects)bellEdit.rules.push(
            {subject,kind:'before-break',mode:'preferred',amount:2,weight:8},
            {subject,kind:'early-day',mode:'preferred',weight:1},
            {subject,kind:'avoid-slot',mode:'preferred',slot:'p8',weight:25});
          renderTimetableSetup('Lesson Timing');
        }));
      }
      if(schedule.hardBuildRules)container.children[2].append(pill('Add Core Timing Preferences',false,()=>{
        const core=new Set(schedule.hardBuildRules.coreSubjects);
        const rules=bellEdit.rules||(bellEdit.rules=[]);
        for(const {label:subject} of schedule.catalog.subjects.filter(course=>core.has(course.label.toLowerCase()))){
          for(const [kind,amount,weight] of [['before-break',2,5],['straddle-break',1,2],['straddle-break',2,1]]){
            if(!rules.some(rule=>rule.subject===subject&&rule.kind===kind&&Number(rule.amount)===amount))
              rules.push({kind,subject,mode:'preferred',amount,weight});
          }
        }
        renderTimetableSetup('Lesson Timing');
      }));
    }
    const timetableSubjectLeader=title=>/^subject leader(?:\s*·|$)/i.test(title);
    const timetableResponsibilityKey=title=>title.trim().replace(/\s+/g,' ').toLowerCase();
    const timetableContactEligible=title=>!/^(?:break (?:monitor )?dut|end of day|pick.?up|common planning(?: time)?$|department meeting$)/i.test(title);
    function renderTimetableWorkSummary(container,entries){
      const work=new Map(), contact=new Set((bellEdit.contactResponsibilities||[]).map(timetableResponsibilityKey));
      const excluded=new Set((bellEdit.excludedResponsibilities||[]).map(timetableResponsibilityKey));
      const teachers=schedule.catalog?.teachers||[];
      const tally=name=>{if(!work.has(name))work.set(name,[0,0]);return work.get(name);};
      for(const entry of entries.filter(item=>item.day!==null))for(const name of entry.teachers){
        const total=tally(name);
        if(entry.type!=='class'&&excluded.has(timetableResponsibilityKey(entry.title)))continue;
        const isContact=entry.type==='class'||(timetableSubjectLeader(entry.title)?bellEdit.subjectLeaderContact!==false:
          timetableContactEligible(entry.title)&&[entry.title,entry.title.split(' · ')[0]].some(title=>contact.has(timetableResponsibilityKey(title))));
        if(isContact)total[0]+=entry.length;
        total[1]+=entry.length;
      }
      const names=new Map(teachers.map(person=>[person.id,person.name]));
      for(const duty of schedule.catalog?.breakDuties||[])for(const id of new Set(duty.assigned)){
        if(names.has(id))tally(names.get(id))[1]+=0.5;
      }
      container.replaceChildren(workforceTable('Weekly Contact And Work',
        ['Staff Member','Contact Periods','Total Work Periods'],
        [...work].sort(([a],[b])=>a.localeCompare(b)).map(([name,totals])=>[name,...totals])));
    }
    function timetablePlacementSignature(entries){
      return JSON.stringify(entries.map(entry=>JSON.stringify([
        entry.title,entry.type,[...entry.teachers].sort(),[...entry.groups].sort(),entry.length,
        entry.day,entry.start,entry.roomId||''
      ])).sort());
    }
    function timetablePullHandle(action){
      const button=element('button',null,'timetable-pull');
      button.type='button';
      button.setAttribute('aria-label','Pull Handle To Start From Zero');
      const reels=element('span',null,'timetable-pull-reels');
      const symbols=['7','◆','●','♣','★'];
      for(let index=0;index<3;index++){
        const reel=element('span',null,'timetable-pull-reel');
        const strip=element('span',null,'timetable-pull-strip');
        for(let frame=0;frame<12;frame++)strip.append(element('span',symbols[(frame+index)%symbols.length]));
        strip.append(element('span','★','timetable-pull-star'));
        reel.append(strip);reels.append(reel);
      }
      const lever=element('span',null,'timetable-pull-lever');
      const machine=element('span',null,'timetable-pull-machine');
      machine.setAttribute('aria-hidden','true');
      machine.append(element('span','Jackpot','timetable-pull-marquee'),reels,lever);
      button.append(machine,element('span','Pull To Rebuild','timetable-pull-caption'));
      let attempts=0, start=null, suppressClick=false;
      const spin=()=>{
        if(button.disabled)return;
        button.classList.remove('pulled');
        void button.offsetWidth;
        button.classList.add('pulled');
        action(++attempts);
      };
      lever.onpointerdown=event=>{
        if(button.disabled||event.button!==0)return;
        start=event.clientY;
        lever.setPointerCapture(event.pointerId);
      };
      lever.onpointermove=event=>{
        if(start!==null)lever.style.transform='rotate('+Math.max(17,Math.min(119,17+(event.clientY-start)*3))+'deg)';
      };
      lever.onpointercancel=()=>{start=null;lever.style.transform='';};
      lever.onpointerup=event=>{
        const pulled=start!==null&&event.clientY-start>=18;
        start=null;lever.style.transform='';
        if(pulled){suppressClick=true;spin();setTimeout(()=>{suppressClick=false;},0);}
      };
      button.onclick=()=>{if(!suppressClick)spin();};
      return button;
    }
    function renderTimetableStressAudit(audit){
      const report=element('section',null,'portal-display timetable-audit-results');
      const warnings=new Set(['staff','membership','room-data','room-fit-unconfirmed','inventory-unverified']);
      const rows=audit.results.map(result=>[result.term,
        result.issues.filter(item=>!warnings.has(item.code)).length,
        result.issues.filter(item=>warnings.has(item.code)).length,
        audit.probes.filter(probe=>probe.term===result.term&&probe.detected).length+' / '+
          audit.probes.filter(probe=>probe.term===result.term).length]);
      report.append(workforceTable('Independent Timetable Audit',['Semester','Failed Checks','Needs Confirmation','Injected Faults Detected'],rows));
      if(audit.findings.length)report.append(workforceTable('Independent Findings',['Semester','Check','Block Or Resource','Time','Finding'],
        audit.findings.map(x=>[x.term,x.code.replaceAll('-',' '),x.label,
          [x.day==null?'':scheduleDays[x.day],x.period?.toUpperCase()].filter(Boolean).join(' '),x.detail])));
      if(audit.probes.length)report.append(workforceTable('Fault Injection Tests',['Semester','Fault','Result'],
        audit.probes.map(x=>[x.term,x.test,x.detected?'Caught':'Missed'])));
      return report;
    }
    function addAnalysisStressAudit(plans){
      const panel=element('section',null,'portal-display');
      panel.append(element('h3','Independent Audit'));
      const field=element('select'), results=element('div'), status=element('p');
      field.setAttribute('aria-label','Timetable To Audit');status.setAttribute('role','status');
      scheduleOptions(field,plans.map((plan,i)=>[i,plan.label]),'0');
      const run=pill('Run Independent Audit',false,()=>{
        const plan=plans[Number(field.value)];
        if(!plan)return;
        results.replaceChildren();status.textContent='Checking timetable and testing faults on copies…';
        const term=byId('analysis-term').value;
        const next=analysisData.availableTerms?.find(item=>item.id!==term);
        const finish=second=>{
          const pair=second?[{...plan,term},{...second,term:next.id}]:[{...plan,term}];
          const rotate=second&&plan.setup.straightSwapMode==='locked'?
            ['Social Studies English','Design/Digital Technology']:[];
          const caps=plan.auditCaps||{};
          const report=stressAuditTimetable(pair,{rooms:analysisData.rooms,rotation:rotate,caps});
          status.textContent=second?'Both semesters checked.':'Selected semester checked. No matching second-semester draft was loaded.';
          results.replaceChildren(renderTimetableStressAudit(report));
        };
        if(!plan.draftId||!next){finish(null);return;}
        google.script.run.withSuccessHandler(drafts=>{
          const other=drafts.find(draft=>plan.label.endsWith(' · '+draft.name));
          if(!other){finish(null);return;}
          google.script.run.withSuccessHandler(finish).withFailureHandler(()=>finish(null))
            .getScheduleDraft(plan.year,next.id,other.id);
        }).withFailureHandler(()=>finish(null)).listTimetableReviewDrafts(plan.year,next.id);
      });
      panel.append(field,run,status,results);
      return panel;
    }
    function showTimetableRotationPreview(){
      const year=selectedScheduleYear(), firstTerm=byId('schedule-term').value, firstId=schedule.draftId;
      const form=element('div',null,'form-row'), result=element('div');
      const term=element('select'), draft=element('select'), first=element('select'), second=element('select'), strength=element('select');
      const fromEmpty=element('input');fromEmpty.type='checkbox';fromEmpty.checked=true;
      const commonTiming=element('input');commonTiming.type='checkbox';
      const moveOpening=element('input');moveOpening.type='checkbox';
      const railOnce=element('input');railOnce.type='checkbox';
      const field=(label,input)=>{const wrap=element('label',label);wrap.append(input);return wrap;};
      const otherTerms=[...byId('schedule-term').options].filter(option=>option.value&&option.value!==firstTerm);
      const subjects=schedule.catalog.subjects.map(course=>course.label);
      scheduleOptions(strength,[['locked','Locked'],['preferred','Preferred'],['open','Open']],bellEdit.straightSwapMode||'locked');
      strength.onchange=()=>{bellEdit.straightSwapMode=strength.value;};
      scheduleOptions(term,[['','Choose A Term'],...otherTerms.map(option=>[option.value,option.textContent])],'');
      for(const select of [first,second])scheduleOptions(select,[['','Choose A Subject'],...subjects.map(title=>[title,title])],'');
      const run=(checkOnly,rotationOnly=false,earlyCore=false,searchSeed=0)=>{
        if(earlyCore){fromEmpty.checked=false;commonTiming.checked=true;}
        if(scheduleBusy||!term.value||(!fromEmpty.checked&&(!firstId||!draft.value))||!first.value||!second.value||first.value===second.value){
          result.textContent='Choose a second term and two different subjects. To keep existing placements, select a draft for each term.';return;
        }
        review.disabled=check.disabled=compare.disabled=earlier.disabled=handle.disabled=true;
        result.textContent=checkOnly?'Checking constraints…':fromEmpty.checked?'Building both terms from zero…':'Checking both terms together…';
        bellEdit.straightSwapMode=strength.value;
        const previewTerms=[firstTerm,term.value], previewSubjects=[first.value,second.value];
        google.script.run.withSuccessHandler(preview=>{
          review.disabled=check.disabled=compare.disabled=earlier.disabled=handle.disabled=false;
          if(preview.status==='checked'){
            result.replaceChildren(element('p',preview.preflight.blocks+' blocks checked. No bottleneck was proved by these checks.'),
              workforceTable('Tightest Blocks',['Lesson','Class / Group','Legal Start Times'],
                preview.preflight.tightBlocks.map(item=>[item.lesson,item.group,item.choices])));
            return;
          }
          if(preview.independent){
            result.replaceChildren(element('p',preview.mode==='open'?'Independent preview. Straight swaps are open for this comparison.':
              'A complete straight swap was not found. Preferred allows independent term timetables.'),
              ...(preview.gaps?[workforceTable('Independent Build',['Term','Unplaced Periods','Rule Conflicts'],
                preview.gaps.map((gap,index)=>[index===0?'First Term':'Second Term',
                  gap==null?'Setup blocked':String(gap).padStart(2,'0'),String(preview.issues[index].length).padStart(2,'0')]))]:[]),
              ...(preview.issues||[]).flat().slice(0,12).map(message=>element('p',message,'issue')),
              ...(preview.problems||[]).map(message=>element('p',message,'issue')));
            return;
          }
          if(preview.complete){
            const time=position=>position?scheduleDays[position[0]]+' '+position[1].toUpperCase():'—';
            const moves=preview.lessonMoves||[];
            const movePeriods=moves.reduce((sum,row)=>sum+row.periods,0);
            const name=element('input');
            name.placeholder='Draft Name';
            name.maxLength=70;
            name.setAttribute('aria-label','Draft Name');
            const lockChoices=preview.diagnostic?[...new Set(preview.plans.flatMap(plan=>plan.entries
              .filter(row=>row.type==='class').map(row=>row.title)))].sort().map(title=>{
                const field=element('label'),input=element('input');input.type='checkbox';
                input.checked=previewSubjects.includes(title);input.disabled=input.checked;
                field.append(input,document.createTextNode(' '+title));return {title,input,field};
              }):[];
            const save=pill(preview.diagnostic?'Save Both And Lock Selected Subjects':'Save Both As Drafts',false,()=>{
              const label=name.value.trim();
              if(!label){name.focus();return;}
              save.disabled=true;
              google.script.run.withSuccessHandler(drafts=>{
                saveRow.replaceChildren(element('p',drafts.length+' named drafts saved.'),
                  ...drafts.map((item,index)=>pill('Open '+(index===0?'First Term':'Second Term')+' Draft',false,()=>{
                    byId('schedule-setup-dialog').close();
                    byId('schedule-term').value=item.term;
                    loadSchedule(null,item.id);
                  })));
              }).withFailureHandler(error=>{save.disabled=false;saveStatus.textContent=error.message;})
                .saveTimetableRotationDrafts(year,previewTerms,label,previewSubjects,preview.plans,
                  lockChoices.filter(choice=>choice.input.checked).map(choice=>choice.title));
            });
            const audit=stressAuditTimetable(preview.plans,{rooms:schedule.catalog.rooms,rotation:previewSubjects,samePlacements:!preview.diagnostic});
            const blockers=new Set(['teacher-clash','class-clash','room-clash','bell','gap','id','link','split-room','rotation']);
            save.disabled=audit.findings.some(issue=>blockers.has(issue.code))||audit.probes.some(probe=>!probe.detected);
            const saveStatus=element('p'),saveRow=element('div',null,'form-row');
            if(save.disabled)saveStatus.textContent='Independent audit blocked saving. Review the findings below.';
            saveRow.append(name,save,saveStatus);
            const metrics=preview.metrics||[];
            const periods=[...new Set(metrics.flatMap(rows=>rows.map(row=>row.period)))].sort((a,b)=>a-b);
            const coreFigure=(rows,period)=>{
              const row=rows?.find(item=>item.period===period);
              return row?.total?Math.round(100*row.core/row.total)+'%':'—';
            };
            result.replaceChildren(element('p',preview.pairedSlots+' shared rotation slots · 00 gaps in the builder. No drafts were saved.'),
              ...(preview.diagnostic?[element('p','Choose any additional subjects to lock in these slots when saving.'),
                ...lockChoices.map(choice=>choice.field)]:[]),saveRow,renderTimetableStressAudit(audit),
              ...(preview.fingerprints?.length?[element('p','Placement checks · First term '+preview.fingerprints[0]+' · Second term '+preview.fingerprints[1])]:[]),
              ...(Object.keys(preview.earlyCoreBlockers||{}).length?[workforceTable('Why Core Lessons Are Still Late',
                ['Reason','Teaching Blocks Counted As Periods'],Object.entries(preview.earlyCoreBlockers)),
                workforceTable('Earlier Slots Checked',['Lesson','Earlier Slot','Current Conflicts'],(preview.earlyCoreExamples||[])
                  .map(row=>[row.lesson,time(row.start?[row.day,row.start]:null),row.conflicts.join('; ')||row.reason]))]:[]),
              ...(preview.plans.some(plan=>plan.entries.some(row=>row.movableCommitment))?[workforceTable('Rescheduled Meetings',
                ['Term','Meeting','New Time'],preview.plans.flatMap((plan,index)=>plan.entries.filter(row=>row.movableCommitment)
                  .map(row=>[index?'Second Term':'First Term',row.title,time([row.day,row.start])])))]:[]),
              ...(preview.diagnostic?[element('p',moves.length+' lesson blocks differ between terms, covering '+movePeriods+' periods.'),
                ...(preview.alignment?[element('p','Timing differences reduced from '+preview.alignment.before+' to '+preview.alignment.after+' teaching periods in this pass.')]:[]),
                ...(moves.length?[workforceTable('Lessons That Change Time',['Class / Group','Subject','Periods','First Term','Second Term'],
                  moves.map(row=>[row.groups.join(', '),row.subject,row.periods,time(row.first),time(row.second)]))]:[])]:[]),
              ...(periods.length?[workforceTable('Core Lessons By Period',['Period','First Term','Second Term'],
                periods.map(period=>[String(period).padStart(2,'0'),coreFigure(metrics[0],period),coreFigure(metrics[1],period)])),
                ...(metrics.some(rows=>rows.some(row=>row.subjects))?[workforceTable('Core Class Periods By Subject',
                  ['Period','English','Maths','Science','Arabic'],periods.map(period=>[String(period).padStart(2,'0'),
                    ...['English','Maths','Science','Arabic'].map(subject=>metrics.map(rows=>
                      String(rows.find(row=>row.period===period)?.subjects?.[subject]??0).padStart(2,'0')).join(' / '))]),
                  'First term / second term. Essential and Enriched Maths count towards Maths.')]:[])]:[]),
              workforceTable('Straight Semester Swaps',['Day And Period','Class / Group','First Term','Second Term'],
                preview.rotationPairs.map(row=>[scheduleDays[row.day]+' '+row.start.toUpperCase(),row.groups.join(' / '),row.first.join(' / '),row.second.join(' / ')])),
              ...(preview.roomChanges?.length?[workforceTable('Approved Room Changes',['Term','Subject','Class / Group','Usual Room','Proposed Room'],
                preview.roomChanges.map(row=>[row.term==='first'?'First Term':'Second Term',row.subject,row.groups.join(', '),row.from,row.to]))]:[]));
            return;
          }
          const failures=[...(preview.problems||[]),...(preview.issues||[]).flat(),...(preview.unmatchedSlots||[])];
          const unresolved=preview.unresolved||[];
          const count=term=>unresolved.filter(row=>row.term===term).reduce((sum,row)=>sum+row.periods,0);
          const displayCount=value=>String(value).padStart(2,'0');
          result.replaceChildren(element('p',preview.status==='infeasible'?'These rules cannot all be met.':
            preview.problems?.length?'Build paused. Review the setup messages below.':
            'No complete shared timetable was found. '+displayCount(count('first'))+' periods remain in the first term and '+
            displayCount(count('second'))+' in the second. '+displayCount((preview.unmatchedSlots||[]).length)+' lesson blocks are unplaced or lack a shared slot.'),
            ...(preview.diagnostics?.length?[workforceTable('Why Periods Are Still Unplaced',['Lesson','Viable Slots Before Other Lessons','Closest Slot And Conflicts'],
              preview.diagnostics.map(item=>[item.lesson,item.legalSlots,item.choices.map(choice=>
                scheduleDays[choice.day]+' '+choice.start.toUpperCase()+': '+choice.blockers.map(block=>
                  [...new Set(block.lessons)].join(' / ')+' ('+block.resources.join(', ')+')').join('; ')).join(' · ')]))]:[]),
            ...failures.slice(0,20).map(message=>element('p',message,'issue')),
            ...(preview.bottleneck?.coverage?[pill('Review Fixed Commitments',false,()=>renderTimetableSetup('Keep Existing Commitments'))]:[]),
            ...(preview.unresolved||[]).slice(0,18).map(row=>element('p',row.term+' · '+row.subject+' · '+row.group+' · '+row.periods+' unplaced')));
        }).withFailureHandler(error=>{review.disabled=check.disabled=compare.disabled=earlier.disabled=handle.disabled=false;result.textContent=error.message;})
          .previewTimetableRotationSwap(year,firstTerm,term.value,firstId,draft.value,[first.value,second.value],strength.value,fromEmpty.checked,
            {checkOnly,rotationOnly,earlyCore,searchSeed,moveSundayOpeningMeetings:moveOpening.checked,railOnce:railOnce.checked,...(commonTiming.checked?
              {preferences:(bellEdit.rules||[]).filter(rule=>rule.mode==='preferred')}:{})});
      };
      const shortlist=element('section',null,'portal-display');
      const retained=[],seen=new Set();
      let pullCount=0, settingsKey='', data=[], benchmark=null, building=false;
      const rpc=(name,...args)=>new Promise((resolve,reject)=>
        google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)[name](...args));
      const rank=plans=>{
        const scores=plans.map((plan,index)=>scoreTimetablePlan({...plan,draftId:plan.draftId||'preview'},data[index]));
        return {points:scores.reduce((n,score)=>n+score.points,0),weights:scores.reduce((n,score)=>n+score.weights,0),
          failed:scores.reduce((n,score)=>n+score.required.failed,0)};
      };
      const percent=option=>option.weights?100*option.points/option.weights:0;
      const status=element('p');status.setAttribute('role','status');
      const table=element('div'),details=element('div'),benchmarkScore=element('p'),gaps=element('div'),openingsView=element('div');
      const reset=pill('Start A New Search',false,()=>{
        settingsKey='';pullCount=0;retained.length=0;seen.clear();data=[];benchmark=null;
        status.textContent='Ready for a new search with the saved setup.';
        details.replaceChildren();gaps.replaceChildren();openingsView.replaceChildren();renderShortlist();
      });
      reset.hidden=true;
      const count=value=>String(value).padStart(2,'0');
      const renderShortlist=()=>{
        retained.sort((a,b)=>percent(b)-percent(a)||a.seed-b.seed);
        const rows=retained.map((option,index)=>{
          const remove=pill('Remove',false,()=>{
            retained.splice(retained.indexOf(option),1);details.replaceChildren();renderShortlist();
          });
          const view=pill('Show Moves',false,()=>{
            const moves=option.plans.flatMap((plan,i)=>timetableBenchmarkMoves(benchmark.plans[i],plan)
              .map(move=>[plan.term,...move]));
            details.replaceChildren(moves.length?
              workforceTable('Changes From P08 Caps Review',['Semester','Subject','Class / Group','From','To'],
                moves.map(([semester,title,groups,before,after])=>[semester,title,groups,
                  before? scheduleDays[before.day]+' '+before.start.toUpperCase()+' · '+(before.roomId||'No Room'):'—',
                  after? scheduleDays[after.day]+' '+after.start.toUpperCase()+' · '+(after.roomId||'No Room'):'—'])):
              element('p','Same Placements As P08 Caps Review'));
          });
          return [count(index+1),'Option '+count(option.seed),analysisPercent(option.points,option.weights),
            (percent(option)-percent(benchmark)).toFixed(1)+' pp',view,remove];
        });
        const ranked=workforceTable('Ranked Shortlist · '+count(retained.length)+' / 10',
          ['Rank','Build','Analyser Score','Vs P08 Caps Review','Compare','Remove'],rows.map(row=>row.slice(0,4)));
        [...ranked.querySelectorAll('tbody tr')].forEach((row,index)=>{
          row.insertCell().append(rows[index][4]);row.insertCell().append(rows[index][5]);
        });
        table.replaceChildren(ranked);
        benchmarkScore.textContent=benchmark?'P08 Caps Review · '+analysisPercent(benchmark.points,benchmark.weights):'';
        handle.disabled=building||pullCount>=10;
        reset.hidden=pullCount===0;reset.disabled=building;
        handle.querySelector('.timetable-pull-caption').textContent=pullCount>=10?'Search Complete':
          pullCount===9?'Pull Bonus Round':pullCount===0?'Pull For Ten Openings':'Pull For Three Builds';
      };
      const handle=timetablePullHandle(async()=>{
        if(building||pullCount>=10)return;
        if(!term.value||!first.value||!second.value||first.value===second.value||strength.value!=='locked'){
          status.textContent='Choose both rotation subjects and select Locked.';return;
        }
        const terms=[firstTerm,term.value],rotation=[first.value,second.value];
        const options={flexibleMeetings:moveOpening.checked,railOnce:railOnce.checked,workCommitments:true,
          ...(commonTiming.checked?{preferences:(bellEdit.rules||[]).filter(rule=>rule.mode==='preferred')}:{})};
        const key=JSON.stringify([terms,rotation,options]);
        if(settingsKey&&key!==settingsKey){
          pullCount=0;retained.length=0;seen.clear();data=[];benchmark=null;details.replaceChildren();
        }
        settingsKey=key;building=true;renderShortlist();
        try{
          if(!benchmark){
            status.textContent='Loading P08 Caps Review…';
            data=await Promise.all(terms.map(id=>rpc('getScheduleAnalysis',id).then(JSON.parse)));
            const plans=data.map(report=>report.drafts.find(plan=>plan.year===Number(year)&&
              plan.label.endsWith(' · P08 Caps Review')));
            if(plans.some(plan=>!plan))throw Error('P08 Caps Review must exist in both semesters.');
            benchmark={plans,...rank(plans)};
          }
          const pull=++pullCount;
          const firstPull=pull===1;
          let openings=Array.from({length:3},(_,index)=>({seed:11+(pull-2)*3+index}));
          if(firstPull){
            status.textContent='Pull 01 · Checking Ten Distinct Layer 01 Openings…';
            openings=[];
            const unique=new Set();
            for(let start=1;start<=24&&openings.length<10;start+=3){
              const candidates=await Promise.all(Array.from({length:3},(_,index)=>
                rpc('previewTimetableHandleOption',year,terms,rotation,start+index,{...options,openingOnly:true})
                  .catch(error=>({status:'error',problems:[error.message]}))));
              for(const candidate of candidates){
                if(!candidate.opening?.length)continue;
                const signature=JSON.stringify(candidate.opening);
                if(unique.has(signature))continue;
                unique.add(signature);openings.push(candidate);
                if(openings.length===10)break;
              }
            }
            const slots=opening=>opening.opening.map(row=>[scheduleDays[row.day]+' '+row.start.toUpperCase(),row.groups.join(' / ')]);
            const openingRows=openings.map(({seed,opening})=>['Option '+count(seed),count(opening.length)]);
            const openingTable=workforceTable('Distinct Layer 01 Openings',['Opening','Reserved Swaps','View Slots'],openingRows);
            [...openingTable.querySelectorAll('tbody tr')].forEach((row,index)=>row.insertCell().append(pill('View Slots',false,()=>{
              details.replaceChildren(workforceTable('Option '+count(openings[index].seed)+' · Layer 01',
                ['Time','Classes'],slots(openings[index])));
            })));
            openingsView.replaceChildren(openingTable);
          }
          status.textContent=(pull===10?'Bonus Pull':'Pull '+count(pull)+' Of 09')+' · Searching '+count(openings.length)+' independent timetable pairs…';
          const buildOpening=async({seed})=>{
            let firstBuild;
            try{
              firstBuild=await rpc('previewTimetableHandleOption',year,terms,rotation,seed,{...options,exhaustOpening:firstPull});
              if(firstBuild.plans||!firstBuild.regressionOpening?.length)return firstBuild;
              const retry=await rpc('previewTimetableHandleOption',year,terms,rotation,seed,
                {...options,exhaustOpening:firstPull,regressFrom:firstBuild.regressionOpening});
              const better=retry.plans||retry.status==='search-limit'&&
                (retry.gaps<firstBuild.gaps||retry.gaps===firstBuild.gaps&&retry.unmatched<firstBuild.unmatched);
              return {...(better?retry:firstBuild),regression:retry,openingSearch:
                firstBuild.openingSearch==='exhausted'&&retry.openingSearch==='exhausted'?'exhausted':'incomplete'};
            }catch(error){return firstBuild?{...firstBuild,regression:{status:'error',problems:[error.message]}}:
              {seed,status:'error',problems:[error.message]};}
          };
          const builds=[];
          for(let i=0;i<openings.length;i+=3){
            builds.push(...await Promise.all(openings.slice(i,i+3).map(buildOpening)));
            if(i+3<openings.length)status.textContent='Pull 01 · '+count(builds.length)+' Of '+count(openings.length)+' Openings Checked';
          }
          const messages=[];
          for(const build of builds){
            const title='Option '+count(build.seed);
            if(!build.plans){
              messages.push(title+' · '+(build.problems?.join(' · ')||
                (build.gaps||0)+' unplaced periods, '+(build.unmatched||0)+' unmatched blocks. Search did not finish with a valid build.')+
                (build.reservedSwaps==null?'':' · '+count(build.reservedSwaps)+' swaps reserved in Layer 01')+
                (build.regression?.changedOpenings?' · Rebuilt with '+count(build.regression.changedOpenings)+
                  ' previous swap times excluded. Alternate build had '+count(build.regression.gaps)+' unplaced periods.':'')+
                (build.unplaced?.length?' · '+build.unplaced.map(row=>
                  (row.term==='first'?'Semester 01':'Semester 02')+' '+row.subject+' '+row.group+' ('+count(row.periods)+')').join(' · '):''));
              continue;
            }
            const audit=stressAuditTimetable(build.plans,{rooms:data[0].rooms,rotation,caps:build.caps,runProbes:false});
            const warnings=new Set(['staff','membership','room-data','room-fit-unconfirmed','inventory-unverified']);
            const problems=audit.findings.filter(item=>!warnings.has(item.code));
            const score=rank(build.plans);
            if(problems.length||score.failed){
              build.outcome='Audit Failed';
              messages.push(title+' · Audit blocked ranking. '+(problems[0]?.detail||score.failed+' required analyser checks failed.'));
              continue;
            }
            if(seen.has(build.signature)){build.outcome='Duplicate';messages.push(title+' · Duplicate build.');continue;}
            build.outcome='Passed';
            seen.add(build.signature);retained.push({...build,...score});
          }
          gaps.replaceChildren(workforceTable('Latest Pull · Gaps Against P08 Caps Review',
            ['Build','First Semester','Second Semester','Outcome'],[
              ['P08 Caps Review',...benchmark.plans.map(plan=>count(plan.entries.filter(row=>row.day==null||!row.start)
                .reduce((total,row)=>total+row.length,0))),'Benchmark'],
              ...builds.map(build=>['Option '+count(build.seed),...['first','second'].map(term=>
                ['setup','error','infeasible'].includes(build.status)?'Blocked':count((build.unplaced||[])
                  .filter(row=>row.term===term).reduce((total,row)=>total+row.periods,0))),
                build.outcome||(build.openingSearch==='exhausted'?'Opening Exhausted':'Search Incomplete')])
            ]));
          retained.sort((a,b)=>percent(b)-percent(a)||a.seed-b.seed);
          for(const dropped of retained.splice(10))messages.push('Option '+count(dropped.seed)+' · Outside the top 10.');
          status.textContent=[(pull===10?'Bonus Pull':'Pull '+count(pull)+' Of 09')+' Complete.',
            ...messages,...(pull===10?['Review the shortlist or change the setup and start a new search.']:[])].join(' ');
        }catch(error){status.textContent=error.message;}
        finally{building=false;renderShortlist();}
      });
      shortlist.append(status,benchmarkScore,openingsView,gaps,table,details,reset);
      handle.querySelector('.timetable-pull-caption').textContent='Pull For Ten Openings';
      const check=pill('Check Constraints',false,()=>run(true));
      const engine=element('select');
      engine.setAttribute('aria-label','Solver Engine');
      engine.append(new Option('MiniSAT','minisat-wasm'),new Option('CP-SAT','cp-sat'));
      const groupedBuild=pill('Build Both Semesters From Blank',false,async()=>{
        if(!term.value||!first.value||!second.value||first.value===second.value){
          result.textContent='Choose the second semester and both rotation subjects.';return;
        }
        const terms=[firstTerm,term.value],rotation=[first.value,second.value];
        groupedBuild.disabled=true;
        result.textContent='Building both semesters from blank. This preview does not save a timetable.';
        try{
          const options={groupedBuild:true,flexibleMeetings:true,workCommitments:true,traceEnglish:true,solverEngine:engine.value};
          const preview=options=>rpc('previewTimetableHandleOption',year,terms,rotation,3,options);
          let response=await preview(options);
          if(!response.plans?.length||response.gaps||response.unmatched)
            throw Error(response.problems?.join(' · ')||'The search did not return a complete pair.');
          const requiredMeetings=response.plans[0].entries.filter(row=>row.type!=='class'&&row.teachers.length>1).map(row=>row.title);
          if(requiredMeetings.length!==9||response.traceLessons?.some(row=>row.meetings!==9))
            throw Error('Each semester must contain all nine meetings.');
          const audit=stressAuditTimetable(response.plans,{rotation,caps:response.caps,requiredMeetings});
          const issues=audit.findings.filter(issue=>issue.code!=='staff'||!issue.label.startsWith('Life Skills ·'));
          if(issues.length||audit.probes.some(probe=>!probe.detected))
            throw Error(issues.map(issue=>issue.label+' · '+issue.detail).join(' · ')||'An audit test failed.');
          result.replaceChildren(element('p','Verified both semesters · 00 gaps · 00 clashes · Both swaps matched'),
            workforceTable('Blank Build',['Semester','Meetings','Life Skills','Audit Tests Passed'],
              response.plans.map(plan=>[plan.term,count(requiredMeetings.length),
                count(plan.entries.filter(row=>row.title==='Life Skills'&&row.day===0&&row.start==='p2').length),
                count(audit.probes.filter(probe=>probe.term===plan.term&&probe.detected).length)])));
        }catch(error){result.textContent=error.message;}
        finally{groupedBuild.disabled=false;}
      });
      const diagnose=pill('Check P08 Rules And Trace English',false,async()=>{
        if(!term.value||!first.value||!second.value||first.value===second.value){
          status.textContent='Choose a second semester and both rotation subjects.';return;
        }
        const terms=[firstTerm,term.value],rotation=[first.value,second.value];
        diagnose.disabled=true;
        result.replaceChildren(element('p','Checking P08 Caps Review against the actual solver rules…'));
        try{
          const baseline=await rpc('previewTimetableHandleOption',year,terms,rotation,3,{witnessOnly:true});
          const findings=baseline.witness?.unmatched||[];
          const summary=element('p',baseline.witness?.passed?
            'P08 Caps Review passed all '+baseline.witness.blocks+' solver blocks.':
            (baseline.witness?.reason||baseline.problems?.join(' · ')||'P08 Caps Review failed the solver model.'));
          result.replaceChildren(summary);
          if(findings.length)result.append(workforceTable('Placements Rejected By The Solver',['Subject','Group','Saved Times And Rooms'],
            findings.flat().map(row=>[row.subject,row.groups.join(', '),row.saved.map(([day,slot,room])=>
              scheduleDays[day]+' '+slot.toUpperCase()+' · '+room).join(' / ')])));
          const waiting=element('p','Tracing Grade 08/06 English in a blank build…');result.append(waiting);
          const trace=await rpc('previewTimetableHandleOption',year,terms,rotation,3,{traceEnglish:true,
            flexibleMeetings:moveOpening.checked,workCommitments:true});
          waiting.textContent=['setup','infeasible','error'].includes(trace.status)?'Blank build paused before placement.':
            'Blank build · '+count(trace.gaps||0)+' unplaced periods across both semesters.';
          if(trace.traceLessons?.length)result.append(workforceTable('Grade 08/06 English',['Semester','Placement','Periods'],
            trace.traceLessons.flatMap(semester=>semester.lessons.map(row=>[semester.term,
              row.day==null?'Unplaced':scheduleDays[row.day]+' '+row.start.toUpperCase(),count(row.length)]))));
          if(trace.layerTrace?.length)result.append(workforceTable('Placements That Removed The Last Available Slot',
            ['Layer','Lesson','Class / Group','Time'],trace.layerTrace.map(row=>[count(row.layer),row.lesson,row.groups.join(', '),
              scheduleDays[row.day]+' '+row.start.toUpperCase()])));
          if(trace.unplaced?.length)result.append(workforceTable('Unplaced Periods',
            ['Semester','Subject','Class / Group','Periods'],trace.unplaced.map(row=>
              [row.term==='first'?terms[0]:terms[1],row.subject,row.group,count(row.periods)])));
          if(trace.backtracks?.length)result.append(workforceTable('Backtracking Attempts',
            ['Layers Reopened','Blocks Reopened','Gaps Before','Gaps After'],trace.backtracks.map(row=>
              [row.layers.map(count).join(', '),count(row.blocks),count(row.before),count(row.after)])));
          if(trace.diagnostics?.length)result.append(workforceTable('Closest Slots For Remaining Gaps',
            ['Lesson','Time','Current Blockers'],trace.diagnostics.flatMap(row=>row.choices.map(choice=>
              [row.lesson,scheduleDays[choice.day]+' '+choice.start.toUpperCase(),
                choice.blockers.map(block=>block.lessons.join(' / ')+' ('+(block.fixed?'locked':'layer '+count(block.layer))+')')
                  .join(' · ')||'Check the paired semester']))));
          for(const problem of trace.problems||[])result.append(element('p',problem,'issue'));
        }catch(error){result.append(element('p',error.message,'issue'));}
        finally{diagnose.disabled=false;}
      });
      const review=pill('Build Shared Rotation Preview',false,()=>run(false));
      const compare=pill('Minimise Changes Between Terms',false,()=>run(false,true));
      const earlier=pill('Preview Earlier Core In Both Terms',false,()=>run(false,true,true));
      term.onchange=()=>{
        const selected=term.value;
        scheduleOptions(draft,[['','Use Main Timetable Setup']],'');
        if(!selected)return;
        google.script.run.withSuccessHandler(value=>{
          if(term.value===selected)scheduleOptions(draft,[['','Use Main Timetable Setup'],...value.drafts.map(item=>[item.id,item.name])],'');
        }).withFailureHandler(error=>{result.textContent=error.message;}).getScheduleDraft(year,selected);
      };
      form.append(field('Straight Semester Swap',strength),field('Second Term',term),field('Second Term Draft',draft),
        field('Rotation Subject 01',first),field('Rotation Subject 02',second),field('Start From Zero',fromEmpty),
        field('Use Current Timing Preferences For Both Terms',commonTiming),
        field('Fit Meetings And Planning Around Lessons',moveOpening),
        field('Use One RAIL OG Meeting',railOnce),
        handle,check,diagnose,engine,groupedBuild,review,compare,earlier);

      byId('schedule-setup-status').replaceChildren();
      byId('schedule-setup-rules').replaceChildren(element('h3','Straight Semester Swap'),form,shortlist,result);
    }
    function previewTimetableRoomsOnly(){
      if(scheduleBusy)return;
      const status=byId('schedule-setup-status'), source=schedule;
      status.textContent='Checking approved rooms…';
      setScheduleBusy(true);
      google.script.run.withSuccessHandler(result=>{
        setScheduleBusy(false);
        if(schedule!==source||!byId('schedule-setup-dialog').open)return;
        const roomName=id=>source.catalog.rooms.find(room=>room.id===id)?.name||'Unassigned';
        const save=pill('Save Preview As New Draft',false,()=>{
          byId('schedule-setup-dialog').close();
          openTimetableDraftDialog(result);
        });
        save.disabled=!result.moved.length||Boolean(result.roomIssues.length);
        status.replaceChildren(element('p',result.moved.length+' room changes · lesson times and teachers stay in place.'),
          ...(result.moved.length?[workforceTable('Room Changes',['Lesson','Class / Group','Time','Before','After'],
            result.moved.map(row=>[row.title,row.groups.join(', '),scheduleDays[row.day]+' '+row.start.toUpperCase(),
              roomName(row.previous),roomName(row.next)]))]:[]),
          ...result.roomIssues.slice(0,12).map(issue=>element('p',issue,'issue')),save);
      }).withFailureHandler(error=>{
        setScheduleBusy(false);
        status.textContent=error.message;
      }).previewTimetableRoomsOnly(selectedScheduleYear(),byId('schedule-term').value,source.draftId||'');
    }
    function previewTimetableSetup(rearrange,stage='',allowPartial=false,prepare=false,empty=false,replay=false,queued=false,refineTiming=false){
      if(scheduleBusy)return;
      const status=byId('schedule-setup-status');
      const previewVersion=++timetableSetupPreviewVersion;
      const reuseQueue=empty&&setupReuseLessonQueue;
      const entries=queued?schedule.entries.map(entry=>entry.locked?{...entry}:{...entry,day:null,start:null}):
        empty?schedule.entries.filter(entry=>setupFixedCommitments.has(entry.id)||
        reuseQueue&&entry.type==='class').map(entry=>{
        if(entry.type!=='class')return {...entry,locked:true};
        return entry.locked?{...entry}:{...entry,day:null,start:null};
      }):schedule.entries;
      const rules=timetableClassRules_((bellEdit.rules||[]).filter(rule=>rule.kind),
        prepare?schedule.hardBuildRules:null,schedule.catalog.subjects);
      const draft={...schedule,entries,refineTiming,preferSavedSlots:reuseQueue&&setupPreferSavedSlots,
        setup:{...bellEdit,...(prepare&&schedule.hardBuildRules?schedule.hardBuildRules.bells:{}),rules}};
      const preparation=prepare&&!reuseQueue?timetablePreparedLessons_(draft,scheduleId):null;
      if(preparation)draft.entries=[...draft.entries,...preparation.pending];
      if(prepare&&empty&&!schedule.catalog?.subjects.some(course=>course.groups.length)){
        status.replaceChildren(element('p','There are no class allocations for this year and semester. Open Classes to set up the plan, then return to build the timetable.','issue'),
          pill('Open Classes',false,()=>{
            byId('schedule-setup-dialog').close();
            openScenarioSource('Classes',{year:selectedScheduleYear(),term:byId('schedule-term').value});
          }));
        return;
      }
      setScheduleBusy(true);
      status.textContent='Building a preview…';
      google.script.run.withSuccessHandler(result=>{
        setScheduleBusy(false);
        if(previewVersion!==timetableSetupPreviewVersion||!byId('schedule-setup-dialog').open)return;
        if(result.blocked){
          if(result.straightSwapRequired){
            status.replaceChildren(element('p','Build paused. A Locked straight swap must be checked in both terms.'),
              pill('Open Straight Semester Swap',false,showTimetableRotationPreview));
            return;
          }
          const issues=element('ul');
          for(const issue of result.setupIssues)issues.append(element('li',issue));
          status.replaceChildren(element('p','Some locked times conflict. Review the rules or choose a partial preview.'),
            issues,pill('Review Timing Rules',false,()=>{status.replaceChildren();renderTimetableSetup('Lesson Timing');}),
            ...(schedule.hardBuildRules?[]:[pill('Preview What Can Fit',false,()=>previewTimetableSetup(rearrange,stage,true,prepare,empty))]));
          return;
        }
        result.entries=result.entries.map(entry=>({...entry,day:entry.day??null,start:entry.start??null}));
        const before=new Map(schedule.entries.map(item=>[item.id,item]));
        const moved=result.entries.filter(item=>before.get(item.id)?.day!=null&&
          ['day','start','roomId'].some(key=>before.get(item.id)[key]!==item[key]));
        const remaining=result.entries.filter(item=>item.day===null);
        const report=element('ul');
        for(const [reason,count] of preparation?.skipped||[])report.append(element('li',count+' periods were not queued · '+reason));
        if(preparation?.roomsToCheck)report.append(element('li',preparation.roomsToCheck+' queued periods have unconfirmed room or headcount information.'));
        const byGroup=new Map();
        for(const entry of preparation?.blocked||[]){
          const label=entry.title+' · '+entry.groups.join(', ');
          byGroup.set(label,(byGroup.get(label)||0)+entry.length);
        }
        if(byGroup.size)report.append(element('li','Review the group links and match the singles and doubles on both sides.',
          'issue'),pill('Review Linked Groups',false,()=>renderTimetableSetup('Planning And Linked Groups')));
        for(const [label,count] of byGroup)report.append(element('li',label+' · '+count+' periods missing a compatible link.'));
        for(const item of remaining){
          const row=element('li',[item.title,item.groups.join(', ')||item.teachers.join(', '),
            item.issue||'No placement found'].join(' · '));
          const course=schedule.catalog.subjects.find(course=>course.label===item.title);
          if(course)row.append(' ',pill('Open Class Allocation',false,()=>{
            byId('schedule-setup-dialog').close();
            openScenarioSource('Classes',{year:selectedScheduleYear(),subject:course.id,term:byId('schedule-term').value});
          }));
          report.append(row);
        }
        for(const item of (result.ruleIssues||[]).slice(0,15))report.append(element('li',item));
        const placedPeriods=result.entries.filter(item=>item.day!==null).reduce((sum,item)=>sum+item.length,0);
        const loads=new Map(), lateSlots=new Set(), finalSlots=new Set(), periodsByDay=new Map();
        for(const day of result.setup.days){
          const blocks=scheduleBlocks(result.setup,day), periods=blocks.filter(block=>block.type==='period');
          let breaks=0;
          for(const block of blocks){
            if(block.type==='break')breaks++;
            if(block.type==='period'&&breaks>=2)lateSlots.add(day.weekday+'|'+block.id);
          }
          if(periods.length)finalSlots.add(day.weekday+'|'+periods.at(-1).id);
          periodsByDay.set(day.weekday,periods);
        }
        let lateCore=0, finalCore=0;
        for(const entry of result.entries.filter(item=>item.type==='class'&&item.day!==null)){
          const day=periodsByDay.get(entry.day)||[], at=day.findIndex(block=>block.id===entry.start);
          if(at<0)continue;
          for(const teacher of entry.teachers){
            const key=teacher.toLowerCase()+'|'+entry.day;
            loads.set(key,(loads.get(key)||0)+entry.length);
          }
          if(!/^(English|Arabic|Science|Maths(?: Essential| Enriched)?)$/i.test(entry.title))continue;
          for(const block of day.slice(at,at+entry.length)){
            const key=entry.day+'|'+block.id;
            if(lateSlots.has(key))lateCore++;
            if(finalSlots.has(key))finalCore++;
          }
        }
        const quality=element('p','Highest daily taught load: '+Math.max(0,...loads.values())+
          ' · Core after Break 02: '+lateCore+' · Core in the final period: '+finalCore);
        const remainingPeriods=remaining.reduce((sum,item)=>sum+item.length,0);
        const skippedPeriods=[...(preparation?.skipped.values()||[])].reduce((sum,count)=>sum+count,0);
        const signature=empty||queued?timetablePlacementSignature(result.entries):null;
        const replayMatched=signature===setupReplayReference?.signature&&skippedPeriods===setupReplayReference?.skippedPeriods;
        const buildComplete=!remainingPeriods&&!skippedPeriods&&!result.ruleIssues?.length;
        const replayResult=replay?
          (replayMatched?(buildComplete?'Replay matched the first build, including every teacher, class, time and room.':
            'Replay matched an incomplete build. Resolve the gaps and rule conflicts before saving.'):
            'Replay differed from the first build. Review the results before saving.'):'';
        if((empty||queued)&&!replay)setupReplayReference={signature,skippedPeriods};
        const referenceResult=empty&&schedule.entries.some(entry=>entry.day!==null)?
          (signature===timetablePlacementSignature(schedule.entries)?
            'Placements match the selected timetable.':'Placements differ from the selected timetable.'):'';
        const radios=element('div',null,'category-tiles'), detail=element('div');
        const phase=()=>workforceTable('Periods Placed By Stage',['Stage','Periods Placed'],
          (result.stageSummary||[]).map(item=>[item.name,item.periods]));
        const coreTiming=()=>workforceTable('Core Lessons By Period',['Period','Core Class Periods','All Class Periods','Core Share'],
          result.coreByPeriod.map(({period,core,total})=>[String(period).padStart(2,'0'),core,total,
            total?(100*core/total).toFixed(1)+'%':'—']));
        const roomNames=new Map((schedule.catalog?.rooms||[]).map(room=>[room.id,room.name]));
        const slot=item=>item.day===null?'Unplaced':scheduleDays[item.day]+' '+String(item.start).toUpperCase();
        const changes=()=>workforceTable('Changes To Existing Placements',['Lesson Or Commitment','Current Time','Proposed Time','Room'],
          moved.map(item=>[item.title+' · '+(item.groups.join(', ')||item.teachers.join(', ')),
            slot(before.get(item.id)),slot(item),
            (roomNames.get(before.get(item.id).roomId)||'Unconfirmed')+' → '+(roomNames.get(item.roomId)||'Unconfirmed')]));
        const decisions=element('div');
        if(empty&&remaining.length){
          const comparison=remaining.flatMap(item=>{
            const saved=before.get(item.id);
            if(!saved||saved.day===null)return [];
            const conflicts=scheduleEntryConflicts(saved,{entries:result.entries});
            return [[item.title,item.groups.join(', '),item.teachers.join(', '),slot(saved),
              roomNames.get(saved.roomId)||'Unconfirmed',
              conflicts.map(conflict=>conflict.text).join(' ')||item.issue||'No direct booking conflict found']];
          });
          if(comparison.length)radios.append(pill('Compare Gaps With Saved Timetable',false,()=>detail.replaceChildren(
            workforceTable('Saved Slots For Unplaced Blocks',['Subject','Class / Group','Teacher','Saved Slot','Saved Room','What Blocks The Saved Slot'],comparison))));
        }
        radios.append(pill('Gaps And Decisions',false,()=>detail.replaceChildren(decisions)),
          ...(result.coreByPeriod?.length?[pill('Core By Period',false,()=>detail.replaceChildren(coreTiming()))]:[]),
          pill('Existing Placements',false,()=>detail.replaceChildren(moved.length?changes():element('p','No existing placements would change.'))),
          ...((result.stageSummary||[]).length?[pill('Stage Results',false,()=>detail.replaceChildren(phase()))]:[]),
          pill('Contact And Work',false,()=>renderTimetableWorkSummary(detail,result.entries)));
        const repair=element('div',null,'form-row');
        if(remaining.length)repair.append(
          pill('Review Teaching Limits',false,()=>renderTimetableSetup('Lesson Timing')),
          pill('Review Staff And Rooms',false,()=>renderTimetableSetup('Staff And Rooms')),
          pill('Review Build Order',false,()=>renderTimetableSetup('Build Stages')));
        decisions.append(repair,report);
        detail.append(decisions);
        const save=pill('Save Preview As New Draft',false,()=>{
          byId('schedule-setup-dialog').close();
          openTimetableDraftDialog(result);
        });
        save.disabled=Boolean(result.ruleIssues?.length||remainingPeriods||skippedPeriods);
        const apply=pill(schedule.draftId?'Apply To This Draft':'Apply Without Moving Existing Blocks',false,()=>persistSchedule(result,
          {dialog:'schedule-setup-dialog',errorId:'schedule-setup-status'}));
        apply.disabled=save.disabled||empty||queued;
        status.replaceChildren(element('p',placedPeriods+' periods placed · '+(remainingPeriods+skippedPeriods)+
          ' periods still to place'+(skippedPeriods?' ('+skippedPeriods+' not queued)':'')+
          ' · '+moved.length+' existing blocks would change · '+(result.ruleIssues||[]).length+' locked rule conflicts.'),quality,radios,detail,
          ...(referenceResult?[element('p',referenceResult)]:[]),
          ...(replayResult?[element('p',replayResult)]:[]),
          ...((empty||queued)?[pill('Replay From Empty Timetable',false,()=>previewTimetableSetup(rearrange,stage,allowPartial,prepare,empty,true,queued))]:[]),
          ...(!empty&&!queued&&(schedule.draftId||!moved.length)?[apply]:[]),save);
      }).withFailureHandler(error=>{
        setScheduleBusy(false);
        if(previewVersion===timetableSetupPreviewVersion&&byId('schedule-setup-dialog').open)status.textContent=error.message;
      }).previewTimetableRules(selectedScheduleYear(),byId('schedule-term').value,draft,rearrange,stage,allowPartial);
    }
    const bellDay = () => bellEdit.days.find(day=>String(day.weekday)===byId('schedule-template').value);
    function syncTimetableBellEditor(){
      byId('schedule-week-start').value=String(bellEdit.weekStart);
      [...byId('schedule-day-checks').querySelectorAll('input')].forEach((input,weekday)=>{
        input.checked=bellEdit.days.some(day=>day.weekday===weekday);
      });
      byId('schedule-template').value='';
      renderBellSetup();
    }
    const bellOwner = () => bellDay()?.mode==='custom'?bellDay():bellEdit;
    function renderBellTimes() {
      const day=bellDay()||{mode:'regular'};
      const computed=scheduleBlocks(bellEdit,day).at(-1)?.end;
      const expected=(day.mode==='regular'?bellEdit:day).end;
      const finish=Number.isFinite(computed)?scheduleClock(computed):'—';
      byId('schedule-clock-result').textContent='Calculated finish '+finish+(finish!==expected?' · Check finish time':'');
      byId('schedule-clock-result').className=finish!==expected?'issue':'good';
    }
    function renderBellSetup() {
      const selector=byId('schedule-template'),selected=selector.value;
      const dayList=scheduleOrder(bellEdit);
      scheduleOptions(selector,[['','Regular day'],...dayList.map(day=>[day.weekday,scheduleDays[day.weekday]])],
        dayList.some(day=>String(day.weekday)===selected)?selected:'');
      const day=bellDay(), owner=bellOwner(), editable=!day||day.mode==='custom';
      byId('schedule-mode-label').hidden=!day;
      byId('schedule-cutoff-label').hidden=day?.mode!=='short';
      if(day)byId('schedule-mode').value=day.mode;
      if(day?.mode==='short')scheduleOptions(byId('schedule-cutoff'),
        bellEdit.blocks.filter(block=>block.type==='period').map(block=>[block.id,block.label]),day.cutoff);
      byId('schedule-clock-start').value=owner.start;
      byId('schedule-clock-start').disabled=!editable;
      const endOwner=day?.mode==='short'?day:owner;
      byId('schedule-clock-end').value=endOwner.end||'';
      byId('schedule-clock-end').disabled=Boolean(day&&day.mode==='regular');
      byId('schedule-add-blocks').hidden=!editable;
      const body=element('table').createTBody();
      const visible=scheduleBlocks(bellEdit,day||{mode:'regular'});
      for(const [index,block] of visible.entries()){
        const row=body.insertRow();
        row.append(element('td',block.type),element('td',scheduleClock(block.start)+'–'+scheduleClock(block.end)));
        if(!editable){row.append(element('td',block.label));continue;}
        const source=owner.blocks[index],name=element('input'),minutes=element('input');
        name.type='text'; name.value=source.label; name.required=true;
        name.setAttribute('aria-label','Name of block '+(index+1));
        minutes.type='number'; minutes.min=1; minutes.max=180; minutes.required=true; minutes.value=source.minutes;
        minutes.setAttribute('aria-label','Minutes for block '+(index+1));
        name.oninput=()=>{source.label=name.value;};
        minutes.onchange=()=>{source.minutes=Number(minutes.value);renderBellSetup();};
        row.insertCell().append(name);
        row.insertCell().append(minutes);
        const controls=row.insertCell();
        for(const [delta,label] of [[-1,'Up'],[1,'Down']]){
          const move=pill(label,false,()=>{
            const target=index+delta;
            [owner.blocks[index],owner.blocks[target]]=[owner.blocks[target],owner.blocks[index]];
            renderBellSetup();
          });
          move.disabled=index+delta<0||index+delta>=owner.blocks.length;
          controls.append(move);
        }
        controls.append(pill('Remove',false,()=>{owner.blocks.splice(index,1);renderBellSetup();}));
      }
      byId('schedule-blocks').replaceChildren(body.parentElement);
      renderBellTimes();
    }
    byId('schedule-week-start').onchange=event=>{bellEdit.weekStart=Number(event.target.value);renderBellSetup();};
    byId('schedule-blank-bells').onclick=()=>{
      if(!window.confirm('Clear the school days and bells in this setup? Save only after you have entered a new template.'))return;
      bellEdit.days=[];bellEdit.blocks=[];bellEdit.start='';bellEdit.end='';
      byId('schedule-day-checks').querySelectorAll('input').forEach(input=>{input.checked=false;});
      byId('schedule-template').value='';
      renderBellSetup();
    };
    byId('schedule-template').onchange=renderBellSetup;
    byId('schedule-mode').onchange=event=>{
      const day=bellDay(); day.mode=event.target.value;
      if(day.mode==='short'&&!day.cutoff){
        day.cutoff=bellEdit.blocks.filter(block=>block.type==='period').at(-1)?.id||'';
        day.end=bellEdit.end;
      }
      if(day.mode==='custom'&&!day.blocks){
        day.start=bellEdit.start;day.end=bellEdit.end;
        day.blocks=bellEdit.blocks.map(block=>({...block}));
      }
      renderBellSetup();
    };
    byId('schedule-cutoff').onchange=event=>{bellDay().cutoff=event.target.value;renderBellSetup();};
    byId('schedule-clock-start').onchange=event=>{bellOwner().start=event.target.value;renderBellSetup();};
    byId('schedule-clock-end').onchange=event=>{
      const day=bellDay(); (day?.mode==='short'?day:bellOwner()).end=event.target.value;renderBellTimes();
    };
    for(const button of byId('schedule-add-blocks').querySelectorAll('button')){
      button.onclick=()=>{
        const type=button.dataset.bellType,blocks=bellOwner().blocks;
        const number=blocks.filter(block=>block.type===type).length+1;
        const label=type==='transition'?'Transition':(type==='period'?'Period ':'Break ')+number;
        blocks.push({id:scheduleId(),type,label,minutes:{period:43,break:20,transition:5}[type]});
        renderBellSetup();
      };
    }
    byId('schedule-setup-cancel').onclick=()=>byId('schedule-setup-dialog').close();
    byId('schedule-setup-form').addEventListener('input',clearTimetableSetupPreview);
    byId('schedule-setup-form').onsubmit=event=>{
      event.preventDefault();
      if(guidedTimetableBuild)return;
      persistSchedule({...schedule,setup:{...bellEdit,rules:(bellEdit.rules||[]).filter(rule=>rule.kind)}},
        {dialog:'schedule-setup-dialog',errorId:'schedule-setup-status'});
    };
    byId('schedule-year').onchange=byId('schedule-term').onchange=loadSchedule;
    byId('schedule-draft').onchange=event=>loadSchedule(null,event.target.value);
    function openTimetableDraftDialog(preview=null){
      if(!schedule||scheduleBusy)return;
      timetableDraftPreview=preview;
      const form=byId('schedule-draft-form');
      form.reset();
      scheduleOptions(form.elements.year,timetableYears,selectedScheduleYear());
      const termOptions=schedule.structure?.terms.filter(term=>!term.archived).map(term=>[term.id,term.name])||
        [...byId('schedule-term').options].map(option=>[option.value,option.textContent]);
      scheduleOptions(form.elements.term,termOptions,byId('schedule-term').value);
      form.elements.year.disabled=form.elements.term.disabled=Boolean(preview);
      form.elements.blank.closest('label').hidden=Boolean(preview);
      byId('schedule-draft-status').textContent='';
      byId('schedule-draft-dialog').showModal();
    }
    byId('schedule-new-draft').onclick=()=>openTimetableDraftDialog();
    byId('schedule-draft-cancel').onclick=()=>byId('schedule-draft-dialog').close();
    byId('schedule-draft-form').onsubmit=event=>{
      event.preventDefault();
      if(!schedule||scheduleBusy)return;
      const status=byId('schedule-draft-status');
      const {label,blank,year,term}=event.target.elements;
      status.textContent='Creating draft…';
      setScheduleBusy(true);
      google.script.run.withSuccessHandler(draft=>{
        setScheduleBusy(false);
        byId('schedule-draft-dialog').close();
        byId('schedule-year').value=String(draft.year);
        byId('schedule-term').value=draft.term;
        loadSchedule(()=>scheduleStatus('Draft saved. Changes here stay with this draft.'),draft.id);
      }).withFailureHandler(error=>{setScheduleBusy(false);status.textContent=error.message;})
        .createTimetableDraft(selectedScheduleYear(),byId('schedule-term').value,label.value,
          schedule.draftId||'',schedule.revision,blank.checked,timetableDraftPreview,{year:Number(year.value),term:term.value});
    };
    byId('schedule-delete-draft').onclick=()=>{
      if(!schedule?.revision||scheduleBusy)return;
      const year=byId('schedule-year'), term=byId('schedule-term');
      const name=schedule.draftId?'draft “'+schedule.draftName+'”':'the Main Timetable';
      if(!window.confirm('Permanently delete '+name+' for '+year.selectedOptions[0].text+' '+term.selectedOptions[0].text+'?'))return;
      setScheduleBusy(true);
      google.script.run.withSuccessHandler(()=>{
        setScheduleBusy(false);
        loadSchedule(()=>scheduleStatus('Timetable deleted.'));
      }).withFailureHandler(error=>{setScheduleBusy(false);scheduleStatus(error.message);})
        .deleteTimetableDraft(selectedScheduleYear(),term.value,schedule.draftId||'',schedule.revision);
    };
    byId('schedule-view-mode').onchange=byId('schedule-view-filter').onchange=
      byId('schedule-commitment').onchange=
      byId('schedule-show-classes').onchange=byId('schedule-show-breaks').onchange=
      byId('schedule-show-other').onchange=()=>{if(schedule)renderSchedule();};
    byId('schedule-publish-cover').onclick=()=>{
      byId('schedule-publish-status').textContent='';
      byId('schedule-publish-dialog').showModal();
    };
    byId('schedule-publish-cancel').onclick=()=>byId('schedule-publish-dialog').close();
    byId('schedule-publish-form').onsubmit=event=>{
      event.preventDefault();
      const form=event.target,button=form.querySelector('[type=submit]');
      button.disabled=true;
      const {from,to}=Object.fromEntries(new FormData(form));
      google.script.run.withSuccessHandler(result=>{
        button.disabled=false;byId('schedule-publish-dialog').close();
        scheduleStatus('Cover will use this timetable from '+result.start+' to '+result.end+'.');
      }).withFailureHandler(error=>{button.disabled=false;byId('schedule-publish-status').textContent=error.message;})
        .publishTimetableForCover(selectedScheduleYear(),byId('schedule-term').value,from,to);
    };
    byId('schedule-setup').onclick=openBellSetup;
    byId('schedule-build-new').onclick=()=>openBellSetup('Start',true);
    byId('schedule-year-limits').onclick=()=>{
      if(!schedule||scheduleBusy)return;
      const year=selectedScheduleYear(), saved=schedule.yearLimits||{}, dialog=element('dialog',null,'schedule-dialog');
      const daily=element('input'), grade=element('select'), split=element('select'), status=element('p'), choices=element('div',null,'form-row');
      daily.type='number';daily.min=1;daily.max=30;daily.value=saved.daily||'';status.setAttribute('role','status');
      const courses=schedule.catalog.subjects||[];
      const grades=[...new Set(courses.flatMap(course=>course.groups.map(group=>group.grade)))].sort((a,b)=>a-b);
      scheduleOptions(grade,[['','Choose grade'],...grades.map(value=>[value,'Grade '+value])],saved.grade||'');
      const breakCount=Math.max(0,...schedule.setup.days.map(day=>scheduleBlocks(schedule.setup,day).filter(block=>block.type==='break').length));
      scheduleOptions(split,[['','Choose break'],...Array.from({length:breakCount},(_,index)=>[index+1,'Break '+(index+1)])],saved.breakNumber||'');
      const selected=new Set(saved.subjects||[]);
      const redraw=()=>{
        const gradeId=Number(grade.value);
        choices.replaceChildren(...courses.filter(course=>course.groups.some(group=>group.grade===gradeId)).map(course=>{
          const input=element('input'), label=element('label');
          input.type='checkbox';input.checked=selected.has(course.label);
          input.onchange=()=>{if(input.checked)selected.add(course.label);else selected.delete(course.label);};
          label.append(input,document.createTextNode(' '+course.label));
          return label;
        }));
      };
      grade.onchange=()=>{selected.clear();redraw();};
      redraw();
      const field=(title,control)=>{const label=element('label',title+' ');label.append(control);return label;};
      const save=pill('Save Year Build Limits',false,()=>{
        save.disabled=true;status.textContent='Saving limits…';
        google.script.run.withSuccessHandler(result=>{
          schedule.yearLimits=result;dialog.close();scheduleStatus('Year build limits saved. Main Timetables were not changed.');
        }).withFailureHandler(error=>{save.disabled=false;status.textContent=error.message;})
          .saveSchoolYearBuildLimits(year,{daily:daily.value,grade:grade.value,breakNumber:split.value,subjects:[...selected]},saved.revision||'');
      });
      dialog.append(element('h2','Year Build Limits · '+year),element('p','These rules apply to both semesters when building. The saved Main Timetables keep their existing placements.'),
        field('Maximum taught periods per teacher per day',daily),element('h3','Latest Time For Selected Subjects'),
        element('p','Selected subjects can finish no later than the first period after this break.'),
        field('Grade',grade),field('Break',split),choices,status,save,pill('Cancel',false,()=>dialog.close()));
      dialog.addEventListener('close',()=>dialog.remove());
      document.body.append(dialog);
      dialog.showModal();
    };
    byId('schedule-plan-transfer').onclick=()=>{
      const year=selectedScheduleYear();
      const dialog=element('dialog',null,'schedule-dialog');
      const file=element('input'), status=element('p'), summary=element('div');
      file.type='file';file.accept='.json,application/json';
      status.setAttribute('role','status');
      let raw='',version=0;
      const preview=pill('Preview Import',false,async()=>{
        if(!file.files.length)return;
        const request=++version;
        status.textContent='Checking this plan…';
        summary.replaceChildren();
        raw=await file.files[0].text();
        if(request!==version)return;
        google.script.run.withSuccessHandler(result=>{
          if(request!==version||!dialog.open)return;
          status.textContent='Preview only. No saved records have changed.';
          const commit=pill('Replace This Year’s Plan',false,()=>{
            if(!confirm('Replace the selected year’s Classes, rooms and Main Timetables?'))return;
            commit.disabled=true;file.disabled=true;preview.disabled=true;
            status.textContent='Importing the plan…';
            google.script.run.withSuccessHandler(done=>{
              status.textContent='Imported. Reopen Timetable to verify both semesters.';
              const backup=element('a','Open previous plan backup');backup.href=done.backup;
              backup.target='_blank';backup.rel='noopener';summary.append(backup);
              loadSchedule();
            }).withFailureHandler(error=>{
              status.textContent=error.message;commit.disabled=false;file.disabled=false;preview.disabled=false;
            }).importSchoolYearPlan(year,raw,result.token);
          });
          summary.replaceChildren(element('p',result.staff+' staff · '+result.roomGroups+' room defaults · '+
            result.existingRecords+' existing records in scope · '+result.incomingRecords+' incoming setup records.'),
            workforceTable('Main Timetables',['Semester','Current Blocks','Teaching Periods','Total Periods','Shared Meetings'],
              result.semesters.map(row=>[row.term,row.previous,row.teaching,row.total,row.meetings])),commit);
        }).withFailureHandler(error=>{if(request===version)status.textContent=error.message;})
          .previewSchoolYearPlanImport(year,raw);
      });
      file.onchange=()=>{version++;summary.replaceChildren();status.textContent='';};
      const download=pill('Export Plan',false,()=>{
        status.textContent='Preparing the plan file…';
        google.script.run.withSuccessHandler(json=>{
          const url=URL.createObjectURL(new Blob([json],{type:'application/json'}));
          const link=element('a');link.download='periodic-table-'+year+'-plan.json';link.href=url;link.click();
          setTimeout(()=>URL.revokeObjectURL(url),1000);
          status.textContent='Plan exported.';
        }).withFailureHandler(error=>{status.textContent=error.message;}).exportSchoolYearPlan(year);
      });
      const importSetup=pill('Import Build Setup Only',false,async()=>{
        if(!file.files.length||importSetup.disabled)return;
        if(!confirm('Import validated build rules and room defaults for this year? Existing allocations, Main Timetables and Cover approval will stay as they are.'))return;
        importSetup.disabled=true;file.disabled=true;preview.disabled=true;
        status.textContent='Checking and importing build setup…';
        try{
          const contents=await file.files[0].text();
          await new Promise((resolve,reject)=>google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)
            .importTimetableBuildSetup(year,contents));
          status.textContent='Build setup imported. Reopen Timetable Setup to run Straight Semester Swap.';
          loadSchedule();
        }catch(error){status.textContent=error.message;}
        finally{importSetup.disabled=false;file.disabled=false;preview.disabled=false;}
      });
      const importDrafts=pill('Import As New Drafts',false,async()=>{
        if(!file.files.length)return;
        const name=window.prompt('Name both review drafts','P08 Caps Review');
        if(!name?.trim())return;
        importDrafts.disabled=true;
        status.textContent='Checking the draft pair…';
        try{
          const raw=await file.files[0].text();
          const pair=await new Promise((resolve,reject)=>google.script.run.withSuccessHandler(resolve)
            .withFailureHandler(reject).importTimetableReviewDrafts(year,raw,name));
          status.textContent='Imported both review drafts.';
          const selected=pair.find(row=>row.term===byId('schedule-term').value)||pair[0];
          byId('schedule-term').value=selected.term;
          loadSchedule(null,selected.id);
        }catch(error){status.textContent=error.message;}
        finally{importDrafts.disabled=false;}
      });
      const label=element('label','Import Plan File ');label.append(file);
      dialog.append(element('h2','Export / Import Plan · '+year),download,label,preview,importSetup,importDrafts,status,summary,
        pill('Close',false,()=>dialog.close()));
      dialog.addEventListener('close',()=>{version++;dialog.remove();});
      document.body.append(dialog);dialog.showModal();
    };
    byId('schedule-add').onclick=()=>openScheduleEntry();
    byId('schedule-fill').onclick=byId('schedule-reflow').onclick=()=>openBellSetup('Review And Build');
    const analysisRules=[
      {id:'coverage',category:'Feasibility',label:'All required lessons have a time',required:true},
      {id:'minutes',category:'Feasibility',label:'All required teaching minutes have a time',required:true},
      {id:'extra',category:'Feasibility',label:'No extra or unmatched lessons'},
      {id:'bell',category:'Feasibility',label:'Lessons fit within the school day',required:true},
      {id:'teacher',category:'Feasibility',label:'Teachers are free for their lessons',required:true},
      {id:'cohort',category:'Feasibility',label:'Students have no lesson clashes',required:true},
      {id:'linked',category:'Feasibility',label:'Paired halves of a class have matching times',required:true},
      {id:'spread',category:'Learning rhythm',label:'Days each group has a core subject',target:3,min:1,max:7},
      {id:'fairness',category:'Fairness',label:'Largest gap in late core lessons between sections',target:1,min:0,max:20},
      {id:'staff',category:'Staff and collaboration',label:'Most periods taught in a row',target:4,min:1,max:20},
      {id:'planning',category:'Staff and collaboration',label:'Team planning and department meetings have a time'},
      {id:'room',category:'Rooms and movement',label:'Groups fit in their rooms'},
      {id:'booking',category:'Rooms and movement',label:'Rooms have no double bookings'},
      {id:'availability',category:'Rooms and movement',label:'Shared rooms are free when needed'},
      {id:'travel',category:'Rooms and movement',label:'Students have enough time to change rooms'},
      {id:'repair',category:'Resilience',label:'Minimum number of other times a lesson could move to',target:2,min:0,max:60},
      {id:'moves',category:'Resilience',label:'Published lessons that stay at the same time'}
    ];
    const analysisSources={
      hstt:['High School Timetabling Project · constraint definitions','https://www.utwente.nl/en/eemcs/dmmp/hstt/documentation/Constraints.html'],
      spacing:['Cepeda et al. (2006) · distributed practice review','https://doi.org/10.1037/0033-2909.132.3.354'],
      timing:['Pope (2016) · time of day and school schedules','https://www.econweb.umd.edu/~pope/morning_afternoon.pdf'],
      teams:['Ronfeldt et al. (2015) · teacher collaboration','https://doi.org/10.3102/0002831215585562'],
      changes:['Veenstra and Vis (2016) · school timetable changes','https://doi.org/10.1016/j.cie.2016.02.011']
    };
    // Published sources support the principle. Local records and settings determine each test.
    const analysisMethods={
      coverage:['hstt','Assign a time to the required teaching periods.','The expected weekly periods come from the selected timetable’s class plan or published baseline.'],
      minutes:['hstt','Count the time assigned to each teaching requirement.','The target is required periods × 43 minutes. The 43-minute reference is Bayan’s.'],
      extra:['hstt','Compare scheduled lessons with the teaching plan.','Flag unmatched subject–group combinations and periods above the saved requirement.'],
      bell:['hstt','Constrain lessons to allowed periods.','Use the selected bell schedule, including shorter days.'],
      teacher:['hstt','A teacher cannot be assigned to two commitments at once.','Use saved teaching and meeting assignments. Missing teachers are flagged as unconfirmed.'],
      cohort:['hstt','A clash means the same students are due at two lessons at once.','Every Grade 8 student takes Maths. Essential and Enriched are opposite halves of the same section. Opposite halves running together are expected. For different kinds of splits, the portal may need more information about who is in each group.'],
      linked:['hstt','Linked lessons are the two halves of a class that should run at the same time.','Bayan pairs PE boys and girls, Music and Drama, Social Studies English and Tech, Grade 8 Essential and Enriched Maths, and split Visual Arts. Matching halves are expected. This check looks for a missing or mistimed partner.'],
      spread:['spacing','Spaced practice supports longer-term recall. This check counts teaching days as a proxy for spacing.','Applies to core groups with at least four weekly periods. Minimum teaching days'],
      fairness:['timing','Time of day can matter for attainment. This check measures how evenly sections share late slots.','Late means the last two teaching periods of the day. Applies to core groups with at least four weekly periods. Maximum difference in late lessons between sections'],
      staff:['hstt','Timetabling models can limit runs of busy periods.','Count consecutive teaching periods for each teacher each day. A break resets the count. Maximum consecutive periods'],
      planning:['teams','The study found an association between stronger teacher collaboration and achievement.','The 2026–27 timetable did not include planning or department meetings. Future timetables are checked for whether entered meetings have a time.'],
      room:[null,'Room fit asks whether the room is big enough for the group.','Bayan confirms the current groups fit their rooms. An automatic check still needs a confirmed headcount and recorded room limit. It uses the comfortable limit, or the maximum if no comfortable limit is recorded.'],
      booking:['hstt','A room is a shared resource and cannot be booked twice for separate activities.','Use Bayan’s room and partition records. Paired PE groups in the same partition count as one booking.'],
      availability:['hstt','Room availability asks whether the space is available at the required time.','Use the selected scenario and semester. A shared space without an availability record, or a gym booking with no named half, needs confirmation.'],
      travel:[null,'Compare the time students have to reach their next lesson with the walking time between the rooms.','Teachers stay in their rooms. Missing room assignments, walking times or split membership are reported as missing information.'],
      repair:['changes','Research on disruptions motivates checking how much room a timetable has for changes.','Count alternative starts that fit the teacher, student group and bell schedule. Room fit is checked separately. Minimum alternative starts'],
      moves:['changes','Timetable repair research measures disruption against a reference schedule.','Compare a named draft with the main timetable for the same year and semester.']
    };
    const analysisCategories=[...new Set(analysisRules.map(rule=>rule.category))];
    const analysisCategoryLabels={Feasibility:'Does it fit?', 'Learning rhythm':'Lesson timing', Fairness:'Fairness',
      'Staff and collaboration':'Teachers and meetings', 'Rooms and movement':'Rooms and walking time', Resilience:'Room to make changes'};
    const analysisDescriptions={
      Feasibility:'Are all required lessons in the timetable? Check for clashes and make sure groups that need to run together have the same time.',
      'Learning rhythm':'How are core lessons spread across the week?',
      Fairness:'Do classes in the same grade get a similar number of late lessons in each core subject? Late means one of the last two periods of the day.',
      'Staff and collaboration':'How many periods do teachers teach in a row? Is there time for team planning and department meetings?',
      'Rooms and movement':'Do groups fit in their rooms? Are shared rooms free, and is there enough time to walk between rooms?',
      Resilience:'Can lessons move to other times without causing clashes? How many lessons keep their main timetable time in a named draft?'
    };
    const analysisConfigKey='bayan.schedule.analysis.rules.v1';
    let analysisConfig={rules:{},categories:{}}, analysisData, analysisResults=[], analysisRequest=0;
    try { analysisConfig=JSON.parse(localStorage.getItem(analysisConfigKey))||analysisConfig; } catch {}
    const analysisRuleConfig=rule=>({enabled:true,target:rule.target,weight:1,...analysisConfig.rules[rule.id],required:!!rule.required});
    function saveAnalysisConfig() {
      try { localStorage.setItem(analysisConfigKey,JSON.stringify(analysisConfig)); } catch {}
      renderScheduleAnalysis();
    }
    const analysisKey=(subject,group)=>JSON.stringify([subject.trim().toLowerCase(),group.trim().toLowerCase()]);
    const analysisCore=(subject,subjects)=>Array.isArray(subjects)?
      subjects.some(title=>title.toLowerCase()===subject.toLowerCase()):
      /^(arabic|english|maths(?: essential| enriched)?|science)$/i.test(subject);
    const analysisSlot=(day,id)=>day+'|'+id;
    function analysisBaselineCohort(row) {
      const half=row.title==='PE'||(row.title==='Visual Art'&&row.grade>6);
      const display=half?row.group.slice(0,-1)+(row.group.endsWith('1')?'A':'B'):
        row.lane==='Music/Drama'?row.group.slice(1):row.group;
      return 'Grade '+row.grade+' '+display;
    }
    function analysisDayPeriods(setup) {
      return new Map(setup.days.map(day=>{
        let run=0;
        return [day.weekday,scheduleBlocks(setup,day).flatMap(block=>{
          if(block.type==='break')run++;
          return block.type==='period'?[{...block,run}]:[];
        })];
      }));
    }
    function analysisStudentParts(subject,groups,year){
      const course=subject.toLowerCase();
      const pairs={
        'maths essential':['Maths','Essential'],'maths enriched':['Maths','Enriched'],
        music:['Music/Drama','Music'],drama:['Music/Drama','Drama'],
        'social studies english':['Social Studies/Tech','Social Studies'],
        'design/digital technology':['Social Studies/Tech','Tech']
      };
      return groups.flatMap(group=>{
        const match=group.match(/^Grade (\d+) (\d+[AB]?(?:\s*\+\s*\d+[AB]?)*)$/i);
        if(!match)return [];
        const [,grade,sections]=match;
        return (currentMathsSections(subject,group,year)?.map(String)||sections.split(/\s*\+\s*/)).map(section=>{
          const [,number,half]=section.match(/^(\d+)([AB])?$/i);
          const pair=course.startsWith('maths ')&&grade!=='8'||pairs[course]?.[0]==='Social Studies/Tech'&&!half?null:pairs[course];
          const split=pair||((course==='pe'||(course==='visual art'||course==='visual arts')&&grade!=='6')
            ?[course==='pe'?'PE':'Visual Arts',half?.toUpperCase()||'']:null);
          return {section:'Grade '+grade+' '+number,family:split?.[0]||'',half:split?.[1]||''};
        });
      });
    }
    function analysisStudentOverlap(a,b){
      if(!a.family||!b.family)return true;
      if(a.family!==b.family||!a.half||!b.half)return null;
      return a.half===b.half;
    }
    function analysisEvents(plan,isBaseline) {
      const year=isBaseline||plan.scenario==='current'?2026:null;
      const entries=isBaseline?analysisData.baseline.flatMap(row=>row.slots.map(slot=>({
        title:row.title,groups:[analysisBaselineCohort(row)],cohorts:row.cohort?[row.cohort]:[],
        teachers:[row.teacher],day:Math.floor(slot/8),start:'p'+(slot%8+1),length:1,
        lane:row.lane,room:row.roomId,capacity:row.capacity,seats:row.seatEstimate,estimated:row.estimated,type:'class',
        display:row.title+' · '+analysisBaselineCohort(row)
      }))):plan.entries.map(item=>({...item,
        display:item.title+
        (item.groups.length?' · '+item.groups.join(', '):'')}));
      return entries.map(event=>{
        const mapped=event.linkId&&event.cohortGroups?.length?event.cohortGroups:null;
        const parts=event.type!=='class'?[]:mapped?mapped.map(label=>({
          section:label.slice(0,-1),
          family:event.splitRoomRequired?event.linkId:'Maths',
          half:event.splitRoomRequired?label.at(-1):label.endsWith('A')?'Enriched':'Essential'
        })):analysisStudentParts(event.title,event.groups,year);
        const display=[event.title,...event.groups.map(group=>currentMathsGroupLabel(event.title,group,year))].join(' · ');
        return {...event,parts,cohorts:[...new Set(parts.map(part=>part.section))],
          lane:parts.find(part=>part.family)?.family||'',display};
      });
    }
    function analysisCorePeriodMix(events,dayPeriods,setup) {
      const mix={
        weekly:{core:0,other:0},
        regularDays:{core:0,other:0},
        finalPeriods:{core:0,other:0},
        byDay:new Map([...dayPeriods].map(([day,periods])=>{
          const boundary=periods.findIndex(period=>period.run>=2);
          return [day,{boundary,before:{core:0,other:0},after:{core:0,other:0},final:{core:0,other:0}}];
        }))
      };
      for(const event of events){
        if(event.type!=='class'||event.day===null)continue;
        const periods=dayPeriods.get(event.day)||[];
        const start=periods.findIndex(period=>period.id===event.start);
        if(start<0||start+event.length>periods.length)continue;
        const key=analysisCore(event.title,setup.coreSubjects)?'core':'other';
        mix.weekly[key]+=event.length;
        const end=start+event.length;
        const finalIndex=periods.length-1;
        const final=end===periods.length;
        const {boundary,before,after,final:finalPeriod}=mix.byDay.get(event.day);
        if(final)finalPeriod[key]++;
        if(boundary>=0){
          before[key]+=Math.max(0,Math.min(end,boundary,finalIndex)-start);
          after[key]+=Math.max(0,Math.min(end,finalIndex)-Math.max(start,boundary));
        }
        if(setup.days.find(day=>day.weekday===event.day)?.mode==='short')continue;
        mix.regularDays[key]+=event.length;
        if(final)mix.finalPeriods[key]++;
      }
      return mix;
    }
    function analysisSubjectPeriodMix(events,dayPeriods,coreSubjects) {
      const subjects=new Map(), totals=new Map(), core=new Map();
      for(const event of events){
        if(event.type!=='class'||event.day===null)continue;
        const slots=dayPeriods.get(event.day)||[];
        const start=slots.findIndex(slot=>slot.id===event.start);
        if(start<0||start+event.length>slots.length)continue;
        const title=event.title.replace(/^visual arts?$/i,'Visual Arts').replace(/^Maths (Essential|Enriched)$/i,'Maths');
        const split=event.cohortGroups?.length||/^(Music|Drama|PE|Maths Essential|Maths Enriched)$/i.test(event.title)||
          event.groups.some(group=>/[AB]$/i.test(group));
        const weight=(event.cohorts?.length||event.groups.length||1)*(split?0.5:1);
        if(!subjects.has(title))subjects.set(title,new Map());
        const counts=subjects.get(title);
        for(let index=start;index<start+event.length;index++){
          counts.set(index,(counts.get(index)||0)+weight);
          totals.set(index,(totals.get(index)||0)+weight);
          if(analysisCore(event.title,coreSubjects))core.set(index,(core.get(index)||0)+weight);
        }
      }
      return {subjects,totals,core,columns:Math.max(0,...[...dayPeriods.values()].map(slots=>slots.length))};
    }
    let analysisSubjectPlan='', analysisSubjectDenominator='counts';
    function renderAnalysisSubjectPeriods(plans,percentage) {
      const panel=element('section',null,'portal-display'), controls=element('div',null,'form-row');
      const content=element('div'), timetable=element('select'), basis=element('select');
      const options=plans.map((plan,index)=>[index,plan.label]);
      const preferred=plans.findIndex(plan=>plan.year===2027&&!plan.draftId);
      const selected=plans.findIndex(plan=>plan.label===analysisSubjectPlan);
      scheduleOptions(timetable,options,selected>=0?selected:Math.max(0,preferred));
      scheduleOptions(basis,[['counts','Class-Period Counts'],['subject','Share Of Each Subject’s Week'],['period','Share Of Each Period’s Lessons']],analysisSubjectDenominator);
      for(const [label,input] of [['Timetable',timetable],['Percentage Basis',basis]]){
        const field=element('label',label+' ');field.append(input);controls.append(field);
      }
      const show=()=>{
        const index=Number(timetable.value), plan=plans[index];
        analysisSubjectPlan=plan.label;
        analysisSubjectDenominator=basis.value;
        const {subjects,totals,core,columns}=analysisSubjectPeriodMix(analysisResults[index].events,analysisDayPeriods(plan.setup),plan.setup.coreSubjects);
        const periods=Array.from({length:columns},(_,i)=>i);
        const sum=counts=>[...counts.values()].reduce((total,count)=>total+count,0);
        const rows=[...subjects].sort(([a],[b])=>a.localeCompare(b)).map(([title,counts])=>[
          title,sum(counts),...periods.map(period=>basis.value==='counts'?counts.get(period)||0:
            percentage(counts.get(period)||0,basis.value==='period'?(totals.get(period)||0):sum(counts)))
        ]);
        if(rows.length)rows.push(
          ['Core',sum(core),...periods.map(period=>percentage(core.get(period)||0,totals.get(period)||0))],
          ['Non-Core',sum(totals)-sum(core),...periods.map(period=>percentage((totals.get(period)||0)-(core.get(period)||0),totals.get(period)||0))],
          ['All Subjects',sum(totals),...periods.map(period=>totals.get(period)||0)]);
        content.replaceChildren(rows.length?workforceTable('Scheduled Teaching Periods By Subject',
          ['Subject','Weekly Total',...periods.map(period=>'P'+String(period+1).padStart(2,'0'))],rows):
          element('p','This timetable has no scheduled teaching periods.','muted'));
      };
      timetable.onchange=basis.onchange=show;
      panel.append(element('h3','Subject By Period'),controls,
        element('p','Each split half counts as half a class. Doubles count in each period they occupy. Maths includes Essential and Enriched.','muted'),content);
      show();
      return panel;
    }
    const windowAnalysisData=()=>analysisData;
    function analysePlan(plan,isBaseline=false,analysisData=windowAnalysisData()) {
      const year=isBaseline||plan.scenario==='current'?2026:null;
      const {setup}=plan, dayPeriods=analysisDayPeriods(setup), events=analysisEvents(plan,isBaseline);
      const checks=Object.fromEntries(analysisRules.map(rule=>[rule.id,[]]));
      const add=(rule,pass,label,detail='')=>checks[rule].push({pass,label,detail});
      const target=id=>analysisRuleConfig(analysisRules.find(rule=>rule.id===id)).target;
      const placed=events.filter(event=>event.day!==null);
      const byTeacher=new Map(), byCohort=new Map(), byCourse=new Map();
      const main=plan.draftId&&analysisData.drafts.find(candidate=>candidate.year===plan.year&&!candidate.draftId);
      const mainSlots=new Map();
      if(main){
        const mainPeriods=analysisDayPeriods(main.setup);
        for(const entry of main.entries.filter(item=>item.type==='class'&&item.day!==null)){
          const periods=mainPeriods.get(entry.day)||[];
          const start=periods.findIndex(period=>period.id===entry.start);
          if(start<0)continue;
          for(const group of entry.groups){
            const key=scheduleGroupKey_(entry.title,group);
            if(!mainSlots.has(key))mainSlots.set(key,new Set());
            for(const period of periods.slice(start,start+entry.length))mainSlots.get(key).add(analysisSlot(entry.day,period.id));
          }
        }
      }
      const slotName=(day,id)=>scheduleDays[day]+' · '+id.replace(/^p(\d+)$/,'P$1');
      const spans=new Map();
      const append=(index,key,event)=>{
        if(!index.has(key)) index.set(key,[]);
        index.get(key).push(event);
      };
      for(const event of placed){
        const periods=dayPeriods.get(event.day)||[];
        const start=periods.findIndex(block=>block.id===event.start);
        const span=start<0?[]:periods.slice(start,start+event.length);
        const valid=span.length===event.length;
        add('bell',valid,event.display,slotName(event.day,event.start));
        spans.set(event,span);
        const slotIds=valid?span.map(block=>block.id):[event.start];
        for(const id of slotIds){
          const slot=analysisSlot(event.day,id);
          for (const teacher of event.teachers) append(byTeacher,JSON.stringify([teacher.toLowerCase(),slot]),event);
          for (const cohort of event.cohorts) append(byCohort,JSON.stringify([cohort.toLowerCase(),slot]),event);
        }
        if(!event.teachers.length)add('teacher',null,event.display,'Teacher missing');
        if(event.type==='class'&&!event.cohorts.length)add('cohort',null,event.display,'Student membership is unknown');
        if(event.type!=='class')continue;
        for(const group of event.groups){
          const mappedGroup=['Music/Drama','Social Studies/Tech','Maths'].includes(event.lane)?
            group.replace(/^(Grade [678] \d+)[AB]$/i,'$1'):group;
          const key=analysisKey(event.title,mappedGroup);
          if(!byCourse.has(key))byCourse.set(key,{subject:event.title,group,slots:[],periods:0,minutes:0});
          const course=byCourse.get(key);
          course.periods+=valid?event.length:0;
          course.minutes+=valid?span.reduce((sum,block)=>sum+block.minutes,0):0;
          for(const id of slotIds) {
            const index=periods.findIndex(block=>block.id===id);
            course.slots.push({day:event.day,id,late:index>=0&&index>=periods.length-2});
            const mainTimes=mainSlots.get(scheduleGroupKey_(event.title,group));
            if(mainTimes)add('moves',mainTimes.has(analysisSlot(event.day,id)),event.display,slotName(event.day,id));
          }
        }
      }
      for (const [rule,index] of [['teacher',byTeacher],['cohort',byCohort]]) {
        for(const [key,items] of index){
          const [resource,slot]=JSON.parse(key),[day,period]=slot.split('|');
          const label=resource+' · '+slotName(Number(day),period);
          const description=items.map(item=>item.display).join(' / ');
          if(rule==='teacher'){add(rule,items.length===1,label,description);continue;}
          const parts=items.map(item=>item.parts.filter(part=>part.section.toLowerCase()===resource));
          const overlaps=parts.flatMap((left,i)=>parts.slice(i+1).flatMap(right=>
            left.flatMap(a=>right.map(b=>analysisStudentOverlap(a,b)))));
          const families=new Map();
          for(const {family,half} of parts.flat())if(family&&half){
            if(!families.has(family))families.set(family,new Set());
            families.get(family).add(half);
          }
          const coversWholeClass=families.size>1&&[...families.values()].some(halves=>halves.size>1);
          const pass=overlaps.includes(true)||coversWholeClass?false:overlaps.includes(null)?null:true;
          add(rule,pass,label,description+(pass===null?' · Student overlap between different splits is unconfirmed':''));
        }
      }
      const targets=isBaseline ? analysisData.baseline.map(row=>({subject:row.title,grade:row.grade,
        group:analysisBaselineCohort(row),periods:row.periods,requiresDouble:row.requiresDouble&&['Drama','Music'].includes(row.title)})) :
        plan.targets.map(row=>({subject:row.subject,grade:row.grade,group:'Grade '+row.grade+' '+row.name,periods:row.periods,
          requiresDouble:row.grade>6&&['Drama','Music'].includes(row.subject)}));
      const fairness=new Map();
      const linkedRequirements=new Map();
      const expected=new Map(targets.map(target=>[analysisKey(target.subject,target.group),target.periods]));
      const explicitLinks=[...(plan.setup.subjectLinks||[]),...Object.entries(plan.setup.mathsLinks||{})
        .map(([enriched,essential])=>({title:'Maths Enriched · '+enriched,members:[
          {subject:'Maths Enriched',group:enriched},...essential.map(group=>({subject:'Maths Essential',group}))]}))];
      const linkedKeys=new Set();
      for(const link of explicitLinks){
        const keys=link.members.map(member=>analysisKey(member.subject,member.group));
        keys.forEach(key=>linkedKeys.add(key));
        const sign=keys.map(key=>(byCourse.get(key)?.slots||[]).map(slot=>analysisSlot(slot.day,slot.id)).sort().join(','));
        const complete=keys.every(key=>expected.get(key)>0&&byCourse.get(key)?.periods===expected.get(key));
        add('linked',complete?sign.every(value=>value===sign[0]):null,link.title,
          complete?'Compared weekly times for all linked groups.':'One or more linked groups are missing or still unplaced.');
      }
      for(const [key,course] of byCourse){
        const limit=expected.get(key);
        add('extra',limit!==undefined&&course.periods<=limit,course.subject+' · '+course.group,
          limit===undefined?'No matching class in the plan':course.periods+' scheduled / '+limit+' expected periods');
      }
      for(const required of targets){
        const course=byCourse.get(analysisKey(required.subject,required.group));
        const label=required.subject+' · '+currentMathsGroupLabel(required.subject,required.group,year);
        const amount=Math.min(required.periods,course?.periods||0);
        const minutes=Math.min(required.periods*43,course?.minutes||0);
        for(let i=0;i<required.periods;i++)add('coverage',i<amount,label,amount+' of '+required.periods+' periods inside bell schedule');
        checks.minutes.push({pass:minutes===required.periods*43,label,detail:minutes+' of '+required.periods*43+' minutes placed',
          numerator:minutes,denominator:required.periods*43});
        const complete=amount===required.periods;
        for(const part of linkedKeys.has(analysisKey(required.subject,required.group))?[]:
          analysisStudentParts(required.subject,[required.group],year)){
          if(!part.family)continue;
          append(linkedRequirements,JSON.stringify([part.family,part.section]),{label,half:part.half,complete,slots:course?.slots||[]});
        }
        if(analysisCore(required.subject,plan.setup.coreSubjects)&&required.periods>=4) {
          const days=new Set(course?.slots.map(slot=>slot.day)||[]).size;
          add('spread',complete?days>=target('spread'):null,label,days+' teaching days');
          const group=required.subject+' · Grade '+required.grade;
          if(!fairness.has(group))fairness.set(group,[]);
          fairness.get(group).push({label,complete,late:course?.slots.filter(slot=>slot.late).length||0});
        }
      }
      for(const rotation of plan.wholeClassRotation||[])
        add('linked',rotation.pass,'Tech / English Social Studies · '+rotation.group,rotation.detail);
      for(const [key,groups] of linkedRequirements){
        const [kind,group]=JSON.parse(key);
        const signatures=groups.map(item=>item.slots.map(slot=>analysisSlot(slot.day,slot.id)).sort().join(','));
        const paired=groups.length===2&&groups.every(item=>item.half)&&groups[0].half!==groups[1].half;
        const complete=paired&&groups.every(item=>item.complete);
        const detail=groups.map(item=>item.label+' '+(item.slots.map(slot=>slotName(slot.day,slot.id)).join(', ')||'unplaced')).join(' / ');
        add('linked',complete?signatures[0]===signatures[1]:null,
          kind+' · '+group,detail+(!paired?' · Both halves are not identified in the plan.':
            !complete?' · Both halves need a complete timetable.':''));
      }
      for(const [label,groups] of fairness){
        const sorted=groups.slice().sort((a,b)=>b.late-a.late);
        const range=sorted[0].late-sorted.at(-1).late;
        add('fairness',groups.every(group=>group.complete)?range<=target('fairness'):null,label,
          sorted.map(group=>group.label+': '+group.late).join(' / '));
      }
      const teacherDays=new Map();
      for(const [key,items] of byTeacher){
        if(!items.some(item=>item.type==='class'))continue;
        const [name,slot]=JSON.parse(key),[day,id]=slot.split('|');
        append(teacherDays,JSON.stringify([name,Number(day)]),id);
      }
      for(const [key,ids] of teacherDays) {
        const [teacher,day]=JSON.parse(key);
        let longest=0,count=0,lastRun=-1;
        for(const block of dayPeriods.get(day)||[]){
          count=ids.includes(block.id)?(block.run===lastRun?count+1:1):0;
          lastRun=block.run;
          longest=Math.max(count,longest);
        }
        add('staff',longest<=target('staff'),teacher+' · '+scheduleDays[day],longest+' consecutive teaching periods');
      }
      const meetings=events.filter(event=>event.type!=='class');
      const planningApplies=!isBaseline&&plan.scenario!=='current';
      if(planningApplies&&!meetings.length)add('planning',null,'Planning and meetings','No meetings have been entered for this timetable.');
      if(planningApplies)for(const event of meetings)add('planning',event.day!==null,event.display,event.teachers.join(', '));
      const roomResources=new Map(analysisData.rooms.map(room=>[room.id,room]));
      const timedRooms=isBaseline?placed.map((event,index)=>{
        const span=spans.get(event)||[];
        return {...event,id:'published:'+index,label:event.display,
          slots:span.map(block=>event.day+':'+block.id),start:span[0]?.start,end:span.at(-1)?.end};
      }):plan.roomEvents;
      const roomBookings=new Map(),roomTravel=new Map();
      const draftParts=new Map(events.map(event=>[event.id,event.parts]));
      for(const event of timedRooms){
        const room=roomResources.get(event.room),capacity=room?.practical??room?.capacity;
        const fit=event.seats==null||capacity==null||event.estimated?null:event.seats<=capacity;
        add('room',fit,event.label,(room?.name||'Room match missing')+' · '+
          (event.seats==null?'group size unknown':event.seats+(event.estimated?' estimated students':' students'))+
          ' / '+(capacity??'unknown')+' capacity');
        const scenario=isBaseline?'current':plan.scenario;
        const blocked=analysisData.inputs['blocked|'+scenario+'|'+analysisData.term+'|'+event.room];
        if(!room||room.shared||blocked) add('availability',!room||!blocked?null:
          !event.slots.some(slot=>blocked.includes(slot)),event.label,room?.name||'Room match missing');
        if(!room||event.room==='gym-published')add('booking',null,event.label,room?.name||'Room match missing');
        else for(const slot of event.slots)append(roomBookings,event.room+'|'+slot,event);
        const parts=event.parts||draftParts.get(event.id)||[];
        for(const section of new Set(parts.map(part=>part.section))){
          append(roomTravel,JSON.stringify([section,event.day]),{...event,parts:parts.filter(part=>part.section===section)});
        }
      }
      for(const [key,bookings] of roomBookings){
        const [room,slot]=key.split('|');
        add('booking',new Set(bookings.map(event=>roomBookingKey(event,room))).size===1,
          roomResources.get(room).name+' · '+slot,bookings.map(event=>event.label).join(' / '));
      }
      for(const [key,lessons] of roomTravel){
        const section=JSON.parse(key)[0];
        for(const before of lessons){
          if(before.end==null)continue;
          const candidates=lessons.filter(after=>after!==before&&after.start!=null&&after.start>=before.end)
            .map(after=>({after,overlap:before.parts.flatMap(a=>after.parts.map(b=>analysisStudentOverlap(a,b)))}))
            .filter(({overlap})=>overlap.includes(true)||overlap.includes(null));
          const first=Math.min(...candidates.map(({after})=>after.start));
          for(const {after,overlap} of candidates.filter(record=>record.after.start===first)){
            if(before.room&&before.room===after.room)continue;
            const shared=overlap.includes(true), roomsKnown=before.room&&after.room&&
              before.room!=='gym-published'&&after.room!=='gym-published';
            const required=roomsKnown?analysisData.inputs['travel|'+[before.room,after.room].sort().join('|')]:null;
            const available=after.start-before.end;
            add('travel',shared&&required!=null?available>=required:null,section+' · '+before.label+' → '+after.label,
              available+' minutes between lessons · '+(!shared?'Student overlap is unconfirmed':!roomsKnown?'Room is unconfirmed':
                required==null?'Walking time has not been recorded':required+' minutes to walk'));
          }
        }
      }
      for(const event of placed){
        if(event.lane){
          if(!checks.repair.some(row=>row.label===event.display))add('repair',null,event.display,'Both halves need to move together. This check only tests individual lessons.');
          continue;
        }
        if(!event.teachers.length||(event.type==='class'&&!event.cohorts.length)){
          add('repair',null,event.display,'Teacher or student group missing');
          continue;
        }
        let count=0;
        for(const [day,periods] of dayPeriods){
          periods.forEach((period,i)=>{
            if(event.day===day&&event.start===period.id)return;
            const span=periods.slice(i,i+event.length);
            if(span.length!==event.length||span.some(item=>item.run!==period.run))return;
            if(span.every(item=>{
              const slot=analysisSlot(day,item.id);
              const free=(source,resources)=>resources.every(resource=>
                (source.get(JSON.stringify([resource.toLowerCase(),slot]))||[]).every(existing=>existing===event));
              return free(byTeacher,event.teachers)&&free(byCohort,event.cohorts);
            }))count++;
          });
        }
        add('repair',count>=target('repair'),event.display,count+' other teacher/group-compatible starts. Room feasibility is separate.');
      }
      if(!checks.moves.length)add('moves',null,'Published slot comparison','No matched draft placements to compare');
    return {label:plan.label,isBaseline,scenario:plan.scenario||'current',year:plan.year||2026,draftId:plan.draftId||'',
      placed:placed.length,checks,events,planningApplies};
    }
    function analysisTotals(rows) {
      return rows.reduce((total,row)=>{
        if(row.pass===null){total.unknown++;return total;}
        total.checked+=row.denominator??1;
        total.passed+=row.numerator??Number(row.pass);
        if(!row.pass)total.failed++;
        return total;
      },{passed:0,checked:0,unknown:0,failed:0});
    }
    const analysisPercent=(passed,checked)=>checked?Math.round(100*passed/checked)+'%':'—';
    function analysisMethodDetails(rule){
      const [source,principle,local]=analysisMethods[rule.id];
      const setting=analysisRuleConfig(rule);
      const target=rule.target===undefined?local:local+' — current '+setting.target+' (default '+rule.target+').';
      const evidence=element('span',principle+' ');
      if(source){
        const [name,url]=analysisSources[source], link=element('a',name);
        link.href=url;link.target='_blank';link.rel='noopener noreferrer';evidence.append(link);
      }
      return {evidence,target};
    }
    function renderAnalysisMethodology(){
      const table=workforceTable('', ['Check','Published basis or operational rule','Bayan’s rule or current target'],
        analysisRules.map(rule=>[rule.label,'','']));
      [...table.querySelectorAll('tbody tr')].forEach((row,index)=>{
        const {evidence,target}=analysisMethodDetails(analysisRules[index]);
        row.cells[1].append(evidence);row.cells[2].textContent=target;
      });
      table.classList.add('analysis-method-table');
      byId('analysis-methodology-content').replaceChildren(
        element('p','Research and scheduling models explain why a check is useful. Bayan sets the limits, required checks and scoring weights. Checks based on school records use the data saved in the portal.'),
        element('p','Scores use the weighted share of verified tests that pass. Results we could not verify are shown separately. A timetable enters the ranking only after its enabled required checks pass.'),
        table);
    }
    function renderAnalysisRules() {
      const fields=analysisCategories.map(category=>{
        const field=element('fieldset'),legend=element('legend',analysisCategoryLabels[category]);
        legend.title=analysisDescriptions[category];
        field.append(legend);
        const toggle=element('label');const include=element('input');
        include.type='checkbox';include.checked=analysisConfig.categories[category]!==false;
        include.onchange=()=>{analysisConfig.categories[category]=include.checked;saveAnalysisConfig();};
        toggle.append(include,document.createTextNode(' Include in overall ranking'));
        field.append(toggle);
        for(const rule of analysisRules.filter(rule=>rule.category===category)){
          const row=element('div',undefined,'analysis-rule'),label=element('label'),box=element('input');
          const config=analysisRuleConfig(rule);
          const update=changes=>{analysisConfig.rules[rule.id]={...analysisRuleConfig(rule),...changes};saveAnalysisConfig();};
          box.type='checkbox';box.checked=config.enabled;
          box.onchange=()=>update({enabled:box.checked});
          label.append(box,document.createTextNode(rule.label));
          const required=element('select');
          required.setAttribute('aria-label','Priority for '+rule.label);
          scheduleOptions(required,[['required','Required'],['preference','Preference']],config.required?'required':'preference');
          required.onchange=()=>update({required:required.value==='required'});
          const weight=element('input'),weightLabel=element('label','Importance');
          weight.type='number';weight.min=1;weight.max=10;weight.value=config.weight;
          weight.setAttribute('aria-label','Importance for '+rule.label);
          weight.onchange=()=>update({weight:Math.max(1,Math.min(10,Math.round(Number(weight.value)||1)))});
          weightLabel.append(weight);
          row.append(label,required,weightLabel);
          if(rule.target!==undefined){
            const threshold=element('input'),thresholdLabel=element('label','Target');
            threshold.type='number';threshold.min=rule.min;threshold.max=rule.max;threshold.value=config.target;
            threshold.setAttribute('aria-label','Target for '+rule.label);
            threshold.onchange=()=>update({target:Math.max(rule.min,Math.min(rule.max,
              Number.isFinite(threshold.valueAsNumber)?Math.round(threshold.valueAsNumber):rule.target))});
            thresholdLabel.append(threshold);row.append(thresholdLabel);
          }
          field.append(row);
        }
        return field;
      });
      byId('analysis-rules').replaceChildren(...fields);
    }
    function scoreTimetablePlan(plan,data){
      const enabled=analysisRules.filter(rule=>analysisRuleConfig(rule).enabled);
      const result=analysePlan(plan,false,data);
        const required={failed:0,unknown:0},categories={};
        let points=0,weights=0;
        for(const category of analysisCategories){
          const score={points:0,weights:0,unknown:0,checked:0};
          for(const rule of enabled.filter(rule=>rule.category===category)){
            if(rule.id==='planning'&&!result.planningApplies)continue;
            const config=analysisRuleConfig(rule),totals=analysisTotals(result.checks[rule.id]);
            const unknown=totals.unknown+Number(!totals.checked&&!totals.unknown);
            score.unknown+=unknown;
            score.checked+=totals.checked;
            if(config.required){required.failed+=totals.failed;required.unknown+=unknown;}
            if(!totals.checked)continue;
            score.points+=config.weight*totals.passed/totals.checked;
            score.weights+=config.weight;
          }
          categories[category]=score;
          if(analysisConfig.categories[category]!==false){points+=score.points;weights+=score.weights;}
        }
        return {required,categories,points,weights};
    }
    function renderScheduleAnalysis() {
      renderAnalysisMethodology();
      if(!analysisData)return;
      const plans=analysisData.drafts;
      analysisResults=plans.map(plan=>analysePlan(plan));
      const mixes=plans.map((plan,index)=>analysisCorePeriodMix(
        analysisResults[index].events,analysisDayPeriods(plan.setup),plan.setup));
      const percentage=(count,total)=>total?count+'/'+total+' ('+(100*count/total).toFixed(1)+'%)':'—';
      const share=mix=>mix&&mix.core+mix.other?
        percentage(mix.core,mix.core+mix.other)+' core · '+percentage(mix.other,mix.core+mix.other)+' non-core':'—';
      const schoolDays=[...new Set(mixes.flatMap(mix=>[...mix.byDay.keys()]))].sort((a,b)=>a-b);
      const mixTable=workforceTable('Core and non-core scheduled teaching periods',
        ['Measure',...analysisResults.map(result=>result.label)],[
          ['Whole week',...mixes.map(mix=>share(mix.weekly))],
          ...schoolDays.flatMap(day=>[
            ['before','before Break 02'],['after','after Break 02'],['final','final period']
          ].map(([segment,label])=>[scheduleDays[day]+' '+label,...mixes.map(mix=>share(mix.byDay.get(day)?.[segment]))])),
          ['Final period, excluding short days',...mixes.map(mix=>share(mix.finalPeriods))],
          ['Share of core periods in the final period, excluding short days',
            ...mixes.map(({regularDays,finalPeriods})=>percentage(finalPeriods.core,regularDays.core))]
        ]);
      const mixNotes=element('p','Core includes English, Arabic, Maths and Science. Counts use teacher-periods, including each separately taught half, and exclude meetings and duties. The final period is counted separately. Days without a second break show a dash for both break comparisons.','muted');
      const scores=plans.map(plan=>scoreTimetablePlan(plan,analysisData));
      const rows=[
        ['Required checks',...scores.map((score,i)=>!analysisResults[i].placed?'Draft has no lessons scheduled':
          score.required.failed?score.required.failed+' failed · '+score.required.unknown+' unverified':
          score.required.unknown?score.required.unknown+' unverified':'All verified requirements pass')],
        ...analysisCategories.map(category=>[category,...scores.map(score=>{
          const value=score.categories[category];
          return analysisPercent(value.points,value.weights)+' · '+value.checked+'/'+(value.checked+value.unknown)+' verified';
        })]),
        ['Overall selected score',...scores.map((score,i)=>analysisResults[i].placed?
          analysisPercent(score.points,score.weights):'—')]
      ];
      const wrap=workforceTable('Main timetables and named drafts',
        ['Category',...analysisResults.map(result=>result.label)],rows);
      for(const label of wrap.querySelectorAll('tbody tr > :first-child')){
        const category=label.textContent;
        if(analysisDescriptions[category]){label.title=analysisDescriptions[category];label.textContent=analysisCategoryLabels[category];}
      }
      const rankable=scores.map((score,i)=>({score,i})).filter(({score,i})=>
        analysisResults[i].placed&&!score.required.failed&&!score.required.unknown&&score.weights);
      rankable.sort((a,b)=>b.score.points/b.score.weights-a.score.points/a.score.weights);
      const rank=rankable.length?'Ranking · '+rankable.map(({i},j)=>(j+1)+'. '+analysisResults[i].label).join('  ·  '):
        'Timetables are ranked once they pass all required checks.';
      const notes=element('p','Bayan’s timetable checks use saved lessons, class groups, staff, rooms and school day times. Each check reports what passed and what could not be verified. The overall percentage is a weighted average of the selected checks. Required checks must pass before a timetable is ranked. Teaching minutes use Bayan’s 43-minute period, and late lessons are in the last two teaching periods.','muted');
      const palette=['#146557','#3b72ab','#bd792f','#7960a8'];
      const comparison=workforceChart('Timetable scores by category',analysisResults.map((result,index)=>[result.label,palette[index]]),
        analysisCategories.map(category=>[analysisCategoryLabels[category],scores.map(score=>{
          const value=score.categories[category];
          return value.weights?Math.round(100*value.points/value.weights):null;
        })]),100);
      byId('analysis-comparison').replaceChildren(mixTable,mixNotes,renderAnalysisSubjectPeriods(plans,percentage),
        wrap,element('p',rank),comparison,addAnalysisStressAudit(plans),planningDetails('How these checks work',notes));
      const planSelect=byId('analysis-plan'),ruleSelect=byId('analysis-rule');
      scheduleOptions(planSelect,analysisResults.map((result,i)=>[i,result.label]),planSelect.value||'0');
      scheduleOptions(ruleSelect,enabled.map(rule=>[rule.id,rule.label]),
        enabled.some(rule=>rule.id===ruleSelect.value)?ruleSelect.value:enabled[0]?.id);
      [...wrap.querySelectorAll('tbody tr')].forEach((row,index)=>{
        const category=rows[index][0];
        [...row.cells].slice(1).forEach((cell,planIndex)=>{
          const rules=enabled.filter(rule=>!analysisCategories.includes(category)||rule.category===category);
          const result=analysisResults[planIndex];
          linkReportFigure(cell,result.label+' · '+(analysisCategoryLabels[category]||category),()=>showGridIssue(result.label+' · '+(analysisCategoryLabels[category]||category),
            rules.filter(rule=>rule.id!=='planning'||result.planningApplies).map(rule=>{
              const total=analysisTotals(result.checks[rule.id]);
              return rule.label+' · '+total.passed+' of '+total.checked+' verified checks passed · '+total.unknown+' unverified.';
            }),rules.map(rule=>['See '+rule.label,()=>{
              planSelect.value=String(planIndex);ruleSelect.value=rule.id;
              renderAnalysisEvidence();
              analysisSectionTiles.select('checks');
      byId('analysis-evidence').scrollIntoView({block:'start'});
            }])));
        });
      });
      renderAnalysisEvidence();
    }
    function renderAnalysisEvidence() {
      const result=analysisResults[Number(byId('analysis-plan').value)], id=byId('analysis-rule').value;
      const method=byId('analysis-check-method');method.replaceChildren();
      if(!result||!id){byId('analysis-evidence').replaceChildren();return;}
      const rule=analysisRules.find(rule=>rule.id===id), rows=result.checks[id], totals=analysisTotals(rows);
      const {evidence,target}=analysisMethodDetails(rule);
      const basis=element('p',undefined,'muted');basis.append(evidence);
      method.append(basis,element('p',target,'muted'));
      if(id==='planning'&&!result.planningApplies){
        byId('analysis-evidence').replaceChildren(element('p','Not applicable. Planning and department meetings were outside the 2026–27 timetable checks.'));
        return;
      }
      const unique=[...new Map(rows.map(row=>[JSON.stringify(row),row])).values()];
      const filter=byId('analysis-result-filter').value;
      const sorted=unique.filter(row=>filter==='all'||(filter==='pass'&&row.pass===true)||
        (filter==='fail'&&row.pass===false)||(filter==='unknown'&&row.pass===null))
        .sort((a,b)=>Number(b.pass===false)-Number(a.pass===false)||Number(b.pass===null)-Number(a.pass===null));
      const failLabel=['teacher','cohort','booking'].includes(id)?'Clash':
        rule.target!==undefined?'Misses Bayan target':id==='moves'?'Moved':'Needs review';
      const table=workforceTable(rule.label,['Result','Lesson, group or staff member','What we found'],
        sorted.map(row=>[row.pass===null?'Missing information':row.pass?'Pass':failLabel,row.label,row.detail]));
      [...table.querySelectorAll('tbody tr')].forEach((tr,index)=>{
        const row=sorted[index];
        if(row.pass===true)return;
        linkReportFigure(tr.cells[0],row.label+' · '+tr.cells[0].textContent,()=>{
          const {scenario,year,draftId}=result, term=byId('analysis-term').value;
          const candidates=result.events.filter(event=>event.display===row.label);
          const matched=candidates.find(event=>row.detail.includes(scheduleDays[event.day]+' · '+String(event.start).replace(/^p(\d+)$/,'P$1')))||
            (candidates.length===1?candidates[0]:null);
          const actions=[];
          if(!result.isBaseline)actions.push([matched?.id?'Open timetable block':'Open saved timetable',
            ()=>openScenarioSource('Timetable',{year,term,entryId:matched?.id,draftId})]);
          if(['room','capacity','availability','travel'].includes(id)){
            const roomId=matched?.room;
            actions.push(['Open affected room records',()=>openScenarioSource(id==='availability'?'Availability':'Rooms',
              {year,scenario,term,subject:matched?.title,roomId:id==='capacity'?roomId:undefined})]);
          }
          const [subject,group]=row.label.split(' · ');
          const homeroom=group?.match(/^Grade ([678]) (.+)$/);
          if(homeroom)actions.push(['Open class allocation',()=>openScenarioSource('Classes',{year,term,subject,
            groupGrade:Number(homeroom[1]),groupName:homeroom[2]})]);
          if(!actions.length)actions.push(['Open timetable',()=>openScenarioSource('Timetable',{year,term})]);
          showGridIssue(row.label,[rule.label,row.detail],actions);
        });
      });
      byId('analysis-evidence').replaceChildren(
        element('p',analysisPercent(totals.passed,totals.checked)+' · '+totals.passed+' of '+totals.checked+
          ' verified '+(id==='minutes'?'minutes':'checks')+' passed · '+totals.unknown+' unverified'),
        sorted.length?table:element('p','No results in this view.','muted'));
    }
    function loadScheduleAnalysis() {
      const request=++analysisRequest;
      const status=byId('analysis-status');
      status.textContent='Loading published timetable and saved drafts…';
      google.script.run.withSuccessHandler(result=>{
        if(request!==analysisRequest)return;
        try{
          analysisData=typeof result==='string'?JSON.parse(result):result;
          const field=byId('analysis-term'), selected=field.value;
          if(analysisData.availableTerms?.length)scheduleOptions(field,analysisData.availableTerms.map(term=>[term.id,term.name]),
            analysisData.availableTerms.some(term=>term.id===selected)?selected:analysisData.availableTerms[0].id);
          renderScheduleAnalysis();
          status.textContent='Comparing '+byId('analysis-term').selectedOptions[0].textContent+'.';
        }catch(error){
          console.error('Timetable checks:',error);
          status.textContent='Could not display timetable checks. '+error.message;
        }
      }).withFailureHandler(error=>{
        if(request===analysisRequest)status.textContent=error.message;
      }).getScheduleAnalysis(byId('analysis-term').value);
    }
    byId('analysis-plan').onchange=byId('analysis-rule').onchange=renderAnalysisEvidence;
    byId('analysis-result-filter').onchange=renderAnalysisEvidence;
    byId('analysis-term').onchange=loadScheduleAnalysis;
    let enrolmentReportRequest=0;
    function renderEnrolmentReport(){
      const select=byId('report-enrolment-year'), output=byId('report-enrolment-data'), year=Number(select.value);
      const request=++enrolmentReportRequest;
      output.replaceChildren(element('p','Loading enrolment records…','muted'));
      google.script.run.withSuccessHandler(result=>{
        if(request!==enrolmentReportRequest)return;
        const record=result.record||{};
        const rows=result.grades.map(g=>{
          const received=g.sections.filter(([,n])=>n!=null);
          const total=record.grades?.[g.grade]??(received.length===g.sections.length?sumValues(received.map(([,n])=>n)):null);
          return {grade:g.grade,total,sections:g.sections,received:received.length,projected:record.classes?.[g.grade]??null};
        });
        const open=(grade,classes=false)=>{
          showPage('students');openStudents();byId('students-year').value=String(year);
          loadStudents((form,openEditor)=>{
            const label='Grade '+grade+(classes?' projected classes':year>2026?' projected total':' total');
            const field=grade?[...form.querySelectorAll('input')].find(node=>node.getAttribute('aria-label')===label):form.querySelector('input');
            if(field)openEditor(field);
          });
        };
        const school=planningCards([['School total',record.total??(rows.every(g=>g.total!=null)?sumValues(rows.map(g=>g.total)):'—')]]);
        const number=school.querySelector('strong');
        linkReportFigure(number,'School total source',()=>showGridIssue('School enrolment',
          record.total==null?'No school total is saved. A complete set of grade counts can supply the total.':'Saved school total: '+record.total+'.',
          [['Open school total field',()=>open()]]));
        const table=workforceTable('Enrolment by grade',['Grade','Students','Sections with counts','Projected classes'],
          rows.map(g=>['Grade '+g.grade,g.total??'Unknown',g.received+' / '+g.sections.length,g.projected??'—']));
        [...table.querySelectorAll('tbody tr')].forEach((tr,index)=>{
          const g=rows[index];
          for(const [column,cell] of [...tr.cells].slice(1).entries())linkReportFigure(cell,'Grade '+g.grade+' · '+['student total','section counts','projected classes'][column],()=>{
            showGridIssue('Grade '+g.grade+' enrolment',[
              'Grade total: '+(g.total??'unknown')+'.',
              'Section counts: '+g.sections.map(([n,count])=>n+' '+(count??'unknown')).join(', ')+'.',
              ...(year>2026?['Projected classes: '+(g.projected??'unknown')+'.']:[])
            ],[[column===2&&year>2026?'Open projected classes':'Open grade enrolment',()=>open(g.grade,column===2&&year>2026)]]);
          });
        });
        output.replaceChildren(school,table);
      }).withFailureHandler(error=>{if(request===enrolmentReportRequest)output.textContent=error.message;}).getStudentPlanning(year);
    }
    const reportLabels={timetable:'Timetable checks',cover:'Cover',staffing:'Staffing',teachers:'Teacher workload',
      rooms:'Room use',enrolment:'Enrolment',balances:'Deficit and surplus'};
    function showReport(){
      const type=byId('report-type').value;
      byId('reports-title').textContent=reportLabels[type]||'Reports';
      for(const pane of byId('reports-view').querySelectorAll('.report-pane'))pane.hidden=pane.id!=='report-'+type;
      if(type==='timetable'){renderAnalysisRules();loadScheduleAnalysis();}
      if(type==='cover')window.openPlannerCover();
      if(type==='balances')loadCoverBalanceReport();
      if(type==='staffing'){
        refreshWorkforce();
      }
      if(type==='teachers'){
        renderTeacherWorkloadSummary();
        byId('teacher-stats').hidden=!data?.semesters||byId('report-workload-view').value==='week';
        if(!byId('teacher-stats').hidden)renderOverview('teacher-stats-grid');
        loadReportTeacherSchedule();
      }
      if(type==='rooms')refreshRoomReport();
      if(type==='enrolment')renderEnrolmentReport();
      if(sitePage==='reports')updateSiteNavigation();
    }
    function refreshRoomReport(){
      if(!byId('room-demand').closest('.portal-display').hidden||!byId('room-arts-check').closest('.portal-display').hidden)loadRoomUseSummary();
      if(!byId('room-heatmap').closest('.portal-display').hidden)loadRooms();
    }
    byId('report-type').onchange=showReport;
    byId('report-teacher-department').onchange=()=>{
      byId('report-department-teacher').value='';
      showReport();
    };
    byId('report-department-teacher').onchange=byId('report-teacher-term').onchange=loadReportTeacherSchedule;
    function loadCoverBalanceReport() {
      const pane=byId('report-balances');
      pane.replaceChildren(element('p','Loading reviewed balances…','muted'));
      google.script.run.withFailureHandler(error=>pane.replaceChildren(element('p',error.message,'issue')))
        .withSuccessHandler(rows=>{
          const totals=rows.reduce((sum,row)=>[sum[0]+row.deficit,sum[1]+row.surplus],[0,0]);
          pane.replaceChildren(planningCards([['Deficit',totals[0],'Contact periods'],['Surplus',totals[1],'Contact periods']]),
            ...(rows.length?[workforceChart('Deficit and surplus by staff member',[['Deficit','#a95e49'],['Surplus','#357248']],
              rows.map(row=>[row.name,[row.deficit,row.surplus]])),workforceTable('Reviewed activity',
              ['Staff member','Leave covered','Cover completed','Extra duty credit','Deficit','Surplus'],
              rows.map(row=>[row.name,row.leave,row.cover,row.duty,row.deficit,row.surplus]))]:
              [element('p','No reviewed balance entries yet.','muted')]));
        }).getCoverBalanceAnalytics();
    }
    function arrangeReportPages(){
      byId('report-type').closest('label').hidden=true;
      byId('report-type').add(new Option(reportLabels.enrolment,'enrolment'));
      byId('report-type').add(new Option('Deficit and surplus','balances'));
      const balancePane=element('div',undefined,'report-pane');
      balancePane.id='report-balances';balancePane.hidden=true;
      byId('reports-view').append(balancePane);
      const enrolment=element('div',undefined,'report-pane');enrolment.id='report-enrolment';enrolment.hidden=true;
      const yearPicker=element('select'), yearLabel=element('label','School year '), output=element('div');
      yearPicker.id='report-enrolment-year';output.id='report-enrolment-data';
      scheduleOptions(yearPicker,[2026,2027,2028,2029,2030,2031].map(year=>[year,workforceYearLabel(year)]),'2026');
      yearPicker.onchange=renderEnrolmentReport;yearLabel.append(yearPicker);
      enrolment.append(yearLabel,output);byId('reports-view').append(enrolment);
      byId('report-timetable').append(byId('schedule-analysis'));
      byId('schedule-analysis').hidden=false;
      byId('report-cover').append(byId('cover-analytics'));
      byId('report-teachers').append(byId('teacher-stats'));
      const year=element('select');
      year.id='report-staffing-year';year.setAttribute('aria-label','School year');
      year.onchange=()=>{workforceYear=Number(year.value);renderWorkforce();};
      const projection=element('div');projection.id='report-staffing-projection';
      byId('report-staffing').append(year,projection,...['workforce-brief','workforce-summary','workforce-details','workforce-audit'].map(byId));
      year.after(pill('Compare 6/5/5 and 6/6/6',false,()=>{
        workforceYear=2026;staffingPlanningTerm='year';staffingYearPage='Compare scenarios';
        showPage('workforce');staffingCategories.select('planning');workforceYear=2026;if(workforceYears.length)renderWorkforce();
      }));
      const roomReportPanes=['room-demand','room-heatmap','room-arts-check'].map(id=>byId(id).closest('.portal-display'));
      byId('report-rooms').append(...roomReportPanes);
      categoryTiles(byId('room-report-filters'),roomReportPanes.map((pane,i)=>[
        String(i),['Room use by subject','Bookings by day','Art, Music and Drama'][i],pane
      ]),'Room reports',refreshRoomReport);
      for(const [id,text] of [['room-scenario','School Year'],['room-term','Semester'],['room-timing','Timetable']]){
        const original=byId(id),copy=original.cloneNode(true),label=element('label',text+' ');
        copy.id='report-'+id;
        copy.onchange=()=>{original.value=copy.value;loadRooms();};
        label.append(copy);byId('room-report-filters').append(label);
      }
    }
    (()=>{
  const byId = id => document.getElementById('cover-' + id);
  const form = byId('form'), review = byId('review');
  let teachers = [], proposal, generation = 0, historyRequest = 0;
  let workspace,workspaceRequest=0;
  let selectedDate='';
  const dayAbsences=new Map(),dayExclusions=new Map(),departmentRules=new Map(),dayNominations=new Map(),dayHelpers=new Map();
  const dateOffset = (date, days) => {
    const target = new Date(date + 'T00:00:00Z');
    target.setUTCDate(target.getUTCDate() + days);
    return target.toISOString().slice(0, 10);
  };
  function rpc(method, ...args) {
    return new Promise((resolve, reject) => google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)[method](...args));
  }
  function status(message, error = false) {
    byId('status').textContent = message;
    byId('status').classList.toggle('error', error);
  }
  function invalidate() {
    generation++;
    proposal = undefined;
    byId('confirm').disabled = true;
    byId('proposal').hidden = byId('loads').hidden = true;
  }
  function exclusionsForDate(){
    if(!dayExclusions.has(selectedDate))dayExclusions.set(selectedDate,new Set());
    return dayExclusions.get(selectedDate);
  }
  function renderExclusions(){
    const excluded=exclusionsForDate(), select=byId('exclude-teacher');
    select.replaceChildren(new Option('Choose teacher',''),
      ...teachers.filter(([id])=>!excluded.has(id)).map(([id,name])=>new Option(name,id)));
    byId('exclusions').replaceChildren(...teachers.filter(([id])=>excluded.has(id)).map(([id,name])=>{
      const button=pill(name+' ×',false,()=>{
        excluded.delete(id);
        renderExclusions();
        invalidate();
      });
      button.setAttribute('aria-label','Remove '+name+' from Cover exclusions');
      button.title='Allow '+name+' to take cover again';
      button.type='button';
      return button;
    }));
  }
