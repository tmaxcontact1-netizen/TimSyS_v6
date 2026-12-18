  function selectCoverDate(date){
    const day=new Date(date+'T00:00:00Z').getUTCDay();
    if(!Number.isInteger(day)||day>4){
      byId('date').value=selectedDate;
      status('Choose a school day from Sunday to Thursday.',true);
      return false;
    }
    if(selectedDate!==date){
      if(selectedDate)dayAbsences.set(selectedDate,[...byId('absences').children]);
      selectedDate=date;
      byId('absences').replaceChildren(...(dayAbsences.get(date)||[]));
    }
    byId('date').value=date;
    byId('week').value=dateOffset(date,-day);
    byId('week-label').textContent='Week beginning '+byId('week').value;
    renderExclusions();
    byId('helper-name').value='';
    renderCoverHelpers();
    invalidate();
    return true;
  }
  function label(text, el) {
    const wrapper = document.createElement('label');
    wrapper.append(text, el);
    return wrapper;
  }
  function addAbsence() {
    const item = document.createElement('div');
    item.className = 'row line';
    const date = document.createElement('input');
    date.type = 'date'; date.readOnly = true; date.value = selectedDate;
    const teacher = document.createElement('select');
    teacher.required = true;
    teacher.onchange=invalidate;
    teacher.add(new Option('Choose teacher', ''));
    for (const [id,name,department] of teachers) teacher.add(new Option(department ? name + ' · ' + department : name, id));
    const periods=element('fieldset'), all=element('input');
    periods.append(element('legend','Periods missed'));
    all.type='checkbox';all.checked=true;all.dataset.coverAll='true';
    const choices=element('div');
    choices.style.cssText='display:flex;flex-wrap:wrap;gap:4px 12px';
    periods.append(choices);
    const addPeriodChoice=(text,box)=>{
      const choice=label(text,box);
      choice.style.cssText='display:inline-flex;align-items:center;gap:4px;margin:0';
      choices.append(choice);
    };
    addPeriodChoice('All day ',all);
    const boxes=Array.from({length:8},(_,i)=>{
      const box=element('input');box.type='checkbox';box.checked=true;box.dataset.coverPeriod=i+1;
      addPeriodChoice('P'+(i+1),box);
      return box;
    });
    all.onchange=()=>{for(const box of boxes)box.checked=all.checked;invalidate();};
    for(const box of boxes)box.onchange=()=>{all.checked=boxes.every(b=>b.checked);invalidate();};
    const remove = document.createElement('button');
    remove.type = 'button'; remove.textContent = 'Remove';
    remove.onclick = () => { item.remove(); invalidate(); };
    item.append(label('Date', date), label('Absent teacher', teacher), periods, remove);
    byId('absences').append(item);
    invalidate();
  }
  function coverAbsenceRows(row){
    const date=row.querySelector('input[type=date]').value, teacher=row.querySelector('select').value;
    return (row.querySelector('[data-cover-all]').checked?['']:
      [...row.querySelectorAll('[data-cover-period]:checked')].map(box=>Number(box.dataset.coverPeriod)))
      .map(period=>[date,teacher,period]);
  }
  function table(target, columns, rows, flagColumn = -1) {
    const container = byId(target); container.replaceChildren();
    if (!rows.length) {
      const empty = document.createElement('p'); empty.className = 'quiet';
      empty.textContent = 'No entries to show.'; container.append(empty); return;
    }
    const element = document.createElement('table');
    const heading = element.createTHead().insertRow();
    for (const column of columns) {
      const th = document.createElement('th'); th.scope = 'col'; th.textContent = column; heading.append(th);
    }
    const body = element.createTBody();
    for (const row of rows) {
      const tr = body.insertRow();
      if (row[flagColumn]) tr.className = 'flag';
      for (const value of row){
        const cell=tr.insertCell();
        if(value instanceof Node)cell.append(value);
        else cell.textContent=value;
      }
    }
    container.append(element);
  }
  async function loadWorkspace(){
    const request=++workspaceRequest;
    try{
      const result=await rpc('coverPlannerWorkspace',byId('week').value,Number(byId('semester').value));
      if(request!==workspaceRequest)return;
      workspace=result;
      const selector=byId('record-teacher'),old=selector.value;
      selector.replaceChildren(new Option('All teachers',''),...result.roster.map(row=>new Option(row[1],String(row[0]))));
      selector.value=old;
      byId('source-note').textContent=result.approved?'Approved timetable for '+result.approved.start+' to '+result.approved.end+'.':
        result.added+' lesson slots filled from the published timetable. '+result.outside+
          ' entries fall outside the school day and need checking before they can affect cover.';
      renderWorkspace();
      return result;
    }catch(error){if(request===workspaceRequest)status(error.message,true);}
  }
  function renderWorkspace(focusKey){
    if(!workspace)return;
    const kind=byId('record-type').value,teacher=byId('record-teacher').value;
    const info={
      Absences:[workspace.absence,['Date','Teacher','Period']],
      Availability:[workspace.availability,['Date','Teacher','Period','Availability']],
      Teachers:[workspace.roster,['ID','Name','Department','Role','Semester 1 load','Semester 2 load']],
      Timetable:[workspace.timetable,['Teacher','Semester','Day','Period','Type','Class or duty','Section','Room']],
      'Cover log':[workspace.history.map(entry=>entry.row).filter(row=>row[14]!=='Replaced'),['Date','Period','Absent teacher','Class','Cover teacher','Status']]
    };
    const [items,columns]=info[kind];
    byId('record-add').hidden=kind==='Cover log';
    const name=id=>workspace.roster.find(row=>String(row[0])===String(id))?.[1]||id;
    const teacherId=row=>row[kind==='Absences'||kind==='Availability'?1:kind==='Cover log'?4:0];
    const shown=items.filter(row=>!teacher||String(teacherId(row))===teacher);
    const format=row=>{
      if(kind==='Cover log')return [row[0],row[3],row[5],row[6],row[10],row[14]];
      if(kind==='Teachers')return row.map((value,index)=>index===3&&value==='Excluded'?'Do not assign cover':value);
      if(kind==='Timetable')return [name(row[0]),...row.slice(1)];
      return [row[0],name(row[1]),row[2]||'All day',...row.slice(3)];
    };
    const grid=workforceTable(kind,[...columns,''],shown.map(row=>[...format(row),'']));
    let selectedRow;
    [...grid.querySelectorAll('tbody tr')].forEach((tr,index)=>{
      const row=shown[index],actions=tr.lastElementChild;
      if(kind==='Cover log'){
        if(focusKey&&workspace.history.some(entry=>entry.key===focusKey&&entry.row===row))selectedRow=tr;
        if(row[14]==='Confirmed')actions.append(pill('Void',false,()=>removeRecord(kind,row,'Void this cover assignment?')));
      }else{
        actions.append(pill('Edit',false,()=>editRecord(kind,row)));
        if(kind!=='Teachers')actions.append(pill('Remove',false,()=>removeRecord(kind,row,'Remove this cover record?')));
      }
    });
    byId('records').replaceChildren(grid);
    if(!shown.length)byId('records').append(element('p','No saved records in this view.','muted'));
    if(selectedRow){
      selectedRow.classList.add('flag');
      selectedRow.tabIndex=-1;
      selectedRow.setAttribute('aria-label','Selected cover record');
      selectedRow.focus({preventScroll:true});
      selectedRow.scrollIntoView({block:'center'});
    }
    return Boolean(selectedRow);
  }
  async function removeRecord(kind,row,question){
    if(!window.confirm(question))return;
    try{await rpc('savePlannerCoverRecord',kind,row,null);invalidate();loadHistory();}
    catch(error){status(error.message,true);}
  }
  function editRecord(kind,row=null,initial){
    const term=Number(byId('semester').value),selected=byId('record-teacher').value;
    const people=workspace.roster.map(record=>[String(record[0]),record[1]]);
    const selectPerson=['Teacher',people],period=['Period','number'];
    const definitions={
      Absences:[['Date','date'],selectPerson,['Period (blank for all day)','number']],
      Availability:[['Date','date'],selectPerson,['Period (blank for all day)','number'],
        ['Availability',[['Unavailable','Unavailable'],['Available','Available']]]],
      Teachers:[['Teacher ID','text'],['Name','text'],['Department','text'],
        ['Role',['Regular','Cover','Leader','Principal','Excluded','Inactive'].map(value=>[value,value==='Excluded'?'Do not assign cover':value])],
        ['Semester 1 periods','number'],['Semester 2 periods','number']],
      Timetable:[selectPerson,['Semester',[['1','Semester 1'],['2','Semester 2']]],
        ['Day',['Sun','Mon','Tue','Wed','Thu'].map(value=>[value,value])],period,
        ['Type',[['Class','Lesson'],['Blocked','Protected duty'],['SL duty','Subject leader duty']]],
        ['Class or duty','text'],['Section','text'],['Room','text']]
    };
    const defaults={Absences:[selectedDate,selected,''],Availability:[selectedDate,selected,'','Unavailable'],
      Teachers:['','','','Regular',0,0],Timetable:[selected,term,'Sun',1,'Class','','','']};
    const fields=definitions[kind].map(([title,type],index)=>{
      const input=element(Array.isArray(type)?'select':'input');
      if(Array.isArray(type))for(const [value,name] of type)input.add(new Option(name,value));
      else input.type=type;
      input.value=(row||initial||defaults[kind])[index]??'';
      if(type==='number'){input.min=title.startsWith('Period')?'1':'0';input.max=title.startsWith('Period')?'8':'60';}
      if(kind==='Teachers'&&row&&index===0)input.readOnly=true;
      return label(title,input);
    });
    const dialog=byId('record-dialog'),form=byId('record-form'),result=byId('record-status');
    byId('record-title').textContent=(row?'Edit ':'Add ')+kind.toLowerCase();
    byId('record-fields').replaceChildren(...fields);result.textContent='';
    const save=form.querySelector('[type=submit]');save.disabled=false;
    byId('record-cancel').onclick=()=>dialog.close();
    form.onsubmit=async event=>{
      event.preventDefault();save.disabled=true;
      const values=fields.map(field=>field.lastElementChild.value);
      for(const index of kind==='Teachers'?[4,5]:kind==='Timetable'?[1,3]:[2]){
        if(values[index]!=='')values[index]=Number(values[index]);
      }
      try{await rpc('savePlannerCoverRecord',kind,row,values);dialog.close();invalidate();await loadHistory();}
      catch(error){result.textContent=error.message;}
      finally{save.disabled=false;}
    };
    dialog.showModal();
  }
  function coverRecordMatches(row,lesson,id){
    return row[0]===lesson.date&&String(row[1])===id&&(row[2]===''||Number(row[2])===lesson.period);
  }
  async function openCoverReportRecord(decision,term){
    showPage('cover');
    selectCoverDate(decision.date);byId('semester').value=String(term);
    invalidate();
    const week=byId('week').value;
    const source=await loadHistory();
    if(!source||byId('week').value!==week||Number(byId('semester').value)!==term)return;
    byId('operations').hidden=false;
    selectCoverCategory(decision.recordKey?'history':'daily');
    if(decision.recordKey){
      byId('record-type').value='Cover log';byId('record-teacher').value='';
      if(!renderWorkspace(decision.recordKey))status('This Cover record is no longer in the weekly log. Run the report again.',true);
      return;
    }
    const records=workspace.absence.filter(row=>coverRecordMatches(row,decision,String(decision.absentId)));
    byId('record-type').value='Absences';byId('record-teacher').value=String(decision.absentId);renderWorkspace();
    if(records.length===1)editRecord('Absences',records[0]);
    else if(records.length>1)showGridIssue('Recorded absences',decision.absent+' · '+decision.date+' P'+decision.period,
      records.map(row=>[row[2]===''?'Edit whole-day absence':'Edit period '+row[2]+' absence',()=>editRecord('Absences',row)]));
    else byId('absences').scrollIntoView({block:'start'});
  }
  function explainCoverTeacher(lesson,teacher,back){
    const actions=[['Back to lesson',back]];
    let note='';
    if(teacher.kind==='Absences'){
      const draft=[...byId('absences').children].find(row=>coverAbsenceRows(row).some(record=>coverRecordMatches(record,lesson,teacher.id)));
      const records=(workspace?.absence||[]).filter(row=>coverRecordMatches(row,lesson,teacher.id));
      if(draft)actions.unshift(['Edit absence on this form',()=>draft.querySelector('input').focus()]);
      for(const row of records)actions.unshift([row[2]===''?'Edit saved whole-day absence':'Edit saved period absence',()=>editRecord('Absences',row)]);
    }else if(teacher.kind==='Availability'){
      const records=(workspace?.availability||[]).filter(row=>coverRecordMatches(row,lesson,teacher.id));
      if(workspace){
        for(const row of records)actions.unshift([row[2]===''?'Edit whole-day availability':'Edit period availability',()=>editRecord('Availability',row)]);
        if(!records.length)actions.unshift(['Set availability for this period',()=>editRecord('Availability',null,[lesson.date,teacher.id,lesson.period,'Available'])]);
      }
    }else if(teacher.kind==='Timetable'){
      const record=workspace?.timetable.find(row=>String(row[0])===teacher.id&&row[2]===lesson.day&&Number(row[3])===lesson.period);
      if(workspace?.approved){
        const {year}=workspace.approved, term='S'+byId('semester').value;
        note='Cover reads the approved timetable. Approve a corrected timetable for these dates after editing.';
        actions.unshift(['Open source timetable block',()=>openCoverSourceBlock(year,term,lesson,teacher)]);
      }else if(record)actions.unshift(['Edit cover timetable entry',()=>editRecord('Timetable',record)]);
    }else if(teacher.kind==='Cover log'){
      const record=workspace?.history.find(({row})=>row[0]===lesson.date&&Number(row[3])===lesson.period&&
        String(row[9])===teacher.id&&row[14]==='Confirmed');
      if(record)actions.unshift(['View confirmed cover record',()=>showGridIssue('Confirmed cover',[
        record.row[0]+' · Period '+record.row[3]+' · '+record.row[6],
        teacher.name+' is confirmed on this lesson.'
      ],[['Void confirmed cover',()=>removeRecord('Cover log',record.row,'Void this cover assignment?')],...actions])]);
    }else if(teacher.kind==='Teachers'){
      const record=workspace?.roster.find(row=>String(row[0])===teacher.id);
      if(record)actions.unshift(['Edit cover roster entry',()=>editRecord('Teachers',record)]);
    }
    showGridIssue(teacher.name+' · '+lesson.date+' P'+lesson.period,note?[teacher.reason,note]:teacher.reason,actions);
  }
  let coverIssueRequest=0;
  async function inspectCoverLesson(index){
    if(!proposal)return;
    const current=proposal, request=++coverIssueRequest;
    const row=current.rows[index], heading=row[3]+' · '+row[0]+' P'+row[1];
    showGridIssue(heading,'Checking availability for this lesson…');
    const stillOpen=()=>request===coverIssueRequest&&current===proposal&&document.getElementById('grid-issue-dialog')?.open;
    try{
      const lesson=await rpc('inspectPlannerCover',current.input,current.token,index);
      if(!stillOpen())return;
      const draw=()=>{
        const available=lesson.teachers.filter(t=>t.kind==='Eligible');
        const competing=lesson.teachers.filter(t=>t.kind==='Proposal');
        const unavailable=lesson.teachers.filter(t=>t.kind!=='Eligible'&&t.kind!=='Proposal');
        const actions=[
          ...competing.map(teacher=>['Assign '+teacher.name+' here · '+teacher.reason,()=>nominateCover(current,index,teacher.id)]),
          ...unavailable.map(teacher=>[teacher.name+' · '+teacher.reason,()=>explainCoverTeacher(lesson,teacher,draw)])
        ];
        const absenceDraft=[...byId('absences').children].find(node=>coverAbsenceRows(node).some(record=>coverRecordMatches(record,lesson,lesson.absent.id)));
        const absence=workspace?.absence.find(record=>coverRecordMatches(record,lesson,lesson.absent.id));
        if(absenceDraft)actions.unshift(['Review absence entered on this form',()=>absenceDraft.querySelector('input').focus()]);
        if(absence)actions.unshift(['Edit saved absence',()=>editRecord('Absences',absence)]);
        showGridIssue(heading,[
          'Absent: '+lesson.absent.name+(lesson.section?' · '+lesson.section:'')+'.',
          lesson.chosen?'Suggested cover: '+lesson.chosen+' · '+lesson.reason+'.':
            'Uncovered · '+(competing.length?'Other eligible staff are proposed for simultaneous lessons.':'No eligible teacher is free for this period.'),
          available.length?'Eligible: '+available.map(t=>t.name).join(', ')+'.':'No other teacher is eligible and free in this proposal.'
        ],actions);
      };
      draw();
    }catch(error){if(stillOpen())showGridIssue(heading,error.message||String(error));}
  }
  byId('record-type').onchange=byId('record-teacher').onchange=renderWorkspace;
  byId('record-add').onclick=()=>{if(workspace)editRecord(byId('record-type').value);};
  byId('analytics-form').onsubmit=async event=>{
    event.preventDefault();
    const output=byId('analytics-results');
    output.replaceChildren(element('p','Loading the cover report…','muted'));
    try{
      const reportTerm=Number(byId('report-term').value);
      const result=await rpc('getCoverAnalytics',byId('analytics-from').value,byId('analytics-to').value,reportTerm);
      const rate=result.required?Math.round(result.filled*100/result.required)+'%':'—';
      const totals=workforceTable('Cover at a glance',['Measure','Periods'],[
        ['Needed',result.required],['Covered',result.filled],['Still open',result.open],['Filled',rate],
        ['Voided assignments',result.voided],['Covered by a different department',result.cross],
        ['Flagged over 27',result.above],['Covered by Principal',result.principal]
      ]);
      const series=[['Covered','#146557'],['Still open','#bd792f']];
      const chart=(name,rows)=>workforceChart(name,series,rows.map(([label,required,covered])=>[label,[covered,required-covered]]));
      const list=(title,rows)=>{
        const detail=element('section',undefined,'portal-display');detail.append(element('h3',title),workforceTable(title,
          ['Group','Needed','Covered','Still open'],rows.map(([label,required,covered])=>[label,required,covered,required-covered])));
        return detail;
      };
      const labels={teachers:'Cover needed by teacher',coverTeachers:'Cover taken by teacher',departments:'Cover needed by department',
        providerDepartments:'Cover taken by department',grades:'By grade',school:'By school',weeks:'By week',
        causes:'Whole-day and part-day absence',periods:'By teaching period',subjects:'By subject'};
      const details=element('section'),selection=element('div'),filter=element('select');
      filter.setAttribute('aria-label','Filter cover assignments');
      for(const [id,name] of [['open','Still open'],['covered','Covered'],['cross','Help from another department'],['all','All periods']])
        filter.add(new Option(name,id));
      function showDecisions(mode,teacher='',predicate=()=>true){
        const rows=result.decisions.filter(row=>(!teacher||row.teacher===teacher)&&
          predicate(row)&&(mode==='all'||mode==='open'&&!row.covered||mode==='covered'&&row.covered||mode==='cross'&&row.crossDepartment));
        const title=teacher?'Cover taken by '+teacher:filter.selectedOptions[0].textContent;
        const records=workforceTable(title,
          ['Date','Period','Lesson','Grade','Teacher absent','Department','Cover teacher','Cover department','Absence','Flag'],
          rows.map(row=>[row.date,row.period,row.lesson,row.grade,row.absent,row.department,row.teacher||'Open',
            row.teacher?row.providerDepartment:'—',row.cause,row.flags||'Open record']));
        [...records.querySelectorAll('tbody tr')].forEach((tr,index)=>{
          const decision=rows[index];
          linkReportFigure(tr.lastElementChild,decision.lesson+' · '+decision.date+' P'+decision.period+' source',()=>showGridIssue(
            decision.lesson+' · '+decision.date+' P'+decision.period,
            ['Absent: '+decision.absent,decision.covered?'Covered by '+decision.teacher:'Still open',decision.cause,decision.flags].filter(Boolean),
            [[decision.covered?'Open cover log record':'Open absence record',()=>openCoverReportRecord(decision,reportTerm)]]));
        });
        selection.replaceChildren(records);
        if(!rows.length)selection.append(element('p','No periods match this view.','muted'));
      }
      details.append(element('h3','Which periods need attention?'),label('Show ',filter),selection);
      if(result.decisionTotal>result.decisions.length)details.append(element('p','Details show the latest 2,000 periods. Narrow the date range to see an earlier period.','muted'));
      showDecisions('open');
      const showVoided=()=>{
        const rows=result.voidedRecords||[];
        const table=workforceTable('Voided assignments',['Date','Period','Absent teacher','Lesson','Cover teacher','Status'],
          rows.map(row=>[row.date,row.period,row.absent,row.lesson,row.teacher,'Voided']));
        [...table.querySelectorAll('tbody tr')].forEach((tr,index)=>{
          const record=rows[index];
          linkReportFigure(tr.lastElementChild,record.lesson+' · '+record.date+' P'+record.period+' voided record',
            ()=>openCoverReportRecord(record,reportTerm));
        });
        selection.replaceChildren(table);
        if(!rows.length)selection.append(element('p','No voided assignments in this date range.','muted'));
        else if(result.voided>rows.length)selection.append(element('p','Showing the latest 2,000 records. Narrow the date range to see earlier assignments.','muted'));
      };
      filter.add(new Option('Voided assignments','voided'));
      filter.onchange=()=>filter.value==='voided'?showVoided():showDecisions(filter.value);
      const modes=[['all'],['covered'],['open'],['all'],['voided'],['cross'],['covered',/OVER 27/],['covered',/PRINCIPAL/]];
      [...totals.querySelectorAll('tbody tr')].forEach((tr,index)=>{
        const mode=modes[index];if(!mode)return;
        linkReportFigure(tr.lastElementChild,tr.cells[0].textContent+' · see periods',()=>{
          filter.value=mode[0];
          if(mode[0]==='voided')showVoided();
          else showDecisions(mode[0],'',row=>!mode[1]||mode[1].test(row.flags));
          selection.scrollIntoView({block:'start'});
        });
      });
      const most=workforceTable('Teachers taking the most cover',['Teacher','Periods taken',''],
        result.groups.coverTeachers.slice(0,10).map(([name,periods])=>[name,periods,'']));
      [...most.querySelectorAll('tbody tr')].forEach((row,index)=>{
        const [teacher]=result.groups.coverTeachers[index];
        row.lastElementChild.append(pill('See periods',false,()=>{filter.value='covered';showDecisions('covered',teacher);}));
      });
      output.replaceChildren(totals,details,most,chart('Cover by week',result.groups.weeks),chart('Cover by grade',result.groups.grades),
        chart('Cover by department',result.groups.departments),
        element('p','Needed combines recorded absences with the selected semester timetable. Confirmed cover keeps its original demand record. '+
          (result.weeksWithoutSource?result.weeksWithoutSource+' weeks with absences have no approved timetable. ':'')+
          'Medical or personal reasons are not collected.','muted'),
        ...Object.entries(labels).map(([key,title])=>list(title,result.groups[key])));
    }catch(error){output.replaceChildren(element('p',error.message,'issue'));}
  };
  function editConfirmedCover(record){
    const [date,period,absent,lesson,teacher]=record.cells;
    const dialog=byId('replace-dialog'), form=byId('replace-form');
    const select=byId('replace-teacher'), same=byId('replace-department'), note=byId('replace-note');
    const save=byId('replace-save'), cancel=byId('replace-cancel'), message=byId('replace-status');
    let other=byId('replace-other');
    if(!other){other=coverOtherName();other.id='cover-replace-other';select.parentElement.after(other);}
    other.hidden=true;other.value='';
    const exclusions=[...(dayExclusions.get(date)||[])];
    let request=0, saving=false;
    byId('replace-lesson').textContent=[date,'Period '+period,lesson,absent+' absent','Current cover '+teacher].join(' · ');
    byId('replace-changes').replaceChildren();
    byId('replace-rules').textContent='';
    note.value='';same.checked=false;byId('replace-over27').checked=false;
    cancel.disabled=false;
    cancel.onclick=()=>dialog.close();
    dialog.showModal();
    const rules=()=>({departmentOnly:same.checked,exclude:exclusions,over27Consent:byId('replace-over27').checked,
      periodBlocks:date===selectedDate?coverSetupForDate().periodBlocks:[]});
    async function loadOptions(){
      const current=++request;
      select.disabled=same.disabled=save.disabled=true;
      select.replaceChildren(new Option('Finding available teachers…',''));
      message.textContent='';
      try{
        const result=await rpc('getConfirmedCoverOptions',record.key,record.revision,rules());
        if(current!==request||!dialog.open)return;
        select.replaceChildren(new Option('Choose a replacement',''),
          ...result.candidates.map(person=>new Option(person.name,person.id)));
        appendManualCoverOptions(select,result.manualSelf,!result.departmentOnly);
        if(!result.departmentOnly)for(const selection of availableHelperSelections(date,Number(period))){
          if(!rules().periodBlocks.some(([id,blocked])=>id===selection&&blocked.includes(Number(period)))&&
            ![...select.options].some(option=>option.value===selection))
            select.add(new Option(helperName(selection),selection));
        }
        appendCombinedCoverOptions(select,result.combinedCandidates);
        same.checked=result.departmentOnly;
        same.disabled=result.departmentLocked;
        select.disabled=select.options.length===1;
        other.hidden=true;other.required=false;
        byId('replace-rules').textContent=result.departmentLocked?'The original assignment requires same-department cover.':
          result.originalRulesKnown?'Saved exclusions still apply.':'Original rules were not saved for this assignment. You can require same-department cover here.';
        const changes=byId('replace-changes');
        changes.replaceChildren();
        if(result.changes.length){
          const list=element('ul');
          for(const change of result.changes){
            const time=new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Bahrain'}).format(new Date(change.at));
            list.append(element('li',time+' · '+change.from+' → '+change.to+
              (change.changedBy?' · '+change.changedBy:'')+(change.note?' · '+change.note:'')));
          }
          changes.append(element('h3','Change history'),list);
        }
        message.textContent=select.disabled?'No eligible replacement is available for this period.':
          result.combinedCandidates?.length?'Before combining, check that the receiving room fits both groups.':'';
      }catch(error){if(current===request&&dialog.open)message.textContent=error.message;}
    }
    same.onchange=loadOptions;
    select.onchange=()=>{other.hidden=select.value!=='manual:other';other.required=!other.hidden;save.disabled=!select.value;if(!other.hidden)other.focus();};
    form.onsubmit=async event=>{
      event.preventDefault();
      if(saving||!select.value)return;
      saving=true;
      save.disabled=cancel.disabled=select.disabled=same.disabled=true;
      message.textContent='Saving change…';
      try{
        const id=select.value==='manual:other'?otherCoverSelection(other):select.value;
        const result=await rpc('replaceConfirmedCover',record.key,record.revision,id,rules(),note.value);
        dialog.close();
        invalidate();
        status('Confirmed cover changed to '+result.teacher+'.');
        await loadHistory();
      }catch(error){
        await loadOptions();
        message.textContent=error.message;
      }finally{saving=false;cancel.disabled=false;}
    };
    loadOptions();
  }
  async function editConfirmedDuty(record) {
    const dialog=element('dialog',undefined,'portal-dialog');
    const heading=element('h3','Change confirmed duty cover');
    const current=element('p',[record.cells[0],record.cells[1],record.cells[3],record.cells[4]].join(' · '));
    const select=element('select');select.disabled=true;
    const field=label('Replacement staff member ',select);
    const feedback=element('p','Checking eligible staff…');feedback.setAttribute('role','status');
    const cancel=element('button','Cancel','pill'),save=element('button','Save change','pill');
    save.disabled=true;
    cancel.onclick=()=>dialog.close();
    dialog.append(heading,current,field,feedback,cancel,save);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    document.body.append(dialog);dialog.showModal();
    select.onchange=()=>{save.disabled=!select.value;};
    save.onclick=async()=>{
      if(!select.value)return;
      save.disabled=select.disabled=cancel.disabled=true;
      try{
        const result=await rpc('replaceConfirmedDutyCover',record.key,record.revision,select.value);
        dialog.close();invalidate();status('Confirmed duty cover changed to '+result.teacher+'.');
        await loadHistory();
      }catch(error){feedback.textContent=error.message;cancel.disabled=false;}
    };
    try{
      const result=await rpc('getConfirmedDutyCoverOptions',record.key,record.revision);
      if(!dialog.open)return;
      select.replaceChildren(new Option('Choose a replacement',''),...result.candidates.map(person=>new Option(person.name,person.id)));
      select.disabled=!result.candidates.length;
      feedback.textContent=select.disabled?'No eligible replacement is available for this duty.':'';
    }catch(error){feedback.textContent=error.message;}
  }
  async function loadHistory() {
    const request = ++historyRequest;
    try {
      const rows = await rpc('readPlannerCoverHistory', byId('week').value,true);
      if (request !== historyRequest) return;
      table('history', ['Date','Period or duty','Absent staff','Class or location','Cover staff','Load after','Status','Edit'],rows.filter(record=>record.cells[6]!=='Replaced').map(record=>[
        ...record.cells,record.cells[6]==='Confirmed'?
          pill(record.changes?'Edit · '+record.changes+' change'+(record.changes===1?'':'s'):'Edit',false,
            ()=>record.kind==='duty'?editConfirmedDuty(record):editConfirmedCover(record)):''
      ]));
      return await loadWorkspace();
    } catch (error) { if (request === historyRequest) status(error.message, true); }
  }
  byId('open-compensation').onclick=async()=>{
    const dialog=byId('compensation'),output=byId('compensation-results');
    const week=byId('week').value,semester=Number(byId('semester').value);
    const show=result=>{
      if(result.restricted||!result.timetableAvailable||!result.rows.length){
        output.textContent=result.restricted?'Administrator access is required.':
          !result.timetableAvailable?'No timetable is available for this week.':'No teachers are at or above 27 teaching periods.';
        return;
      }
      const rows=result.rows.map(row=>{
        const actual=element('input'), paid=element('input');
        for(const input of [actual,paid]){input.type='number';input.min='0';input.step='1';input.style.width='6ch';}
        actual.value=row.verified??'';paid.value=row.settled;
        actual.setAttribute('aria-label','Verified regular teaching periods for '+row.name);
        paid.setAttribute('aria-label','Compensated teaching periods for '+row.name);
        const save=element('button','Save','pill');save.type='button';
        const message=element('span');message.setAttribute('role','status');
        save.onclick=async()=>{
          if(actual.value===''||paid.value===''||!actual.reportValidity()||!paid.reportValidity())return;
          save.disabled=true;
          try{show(await rpc('saveWeeklyTeachingCompensation',{week,semester,staff:row.staff,revision:row.revision,
            verified:Number(actual.value),settled:Number(paid.value)}));}
          catch(error){message.textContent=error.message;save.disabled=false;}
        };
        const action=element('div');action.append(save,message);
        return [row.name,row.scheduled,row.confirmed,row.scheduled+row.confirmed,row.completed,actual,
          row.payable??'Verify',paid,row.outstanding??'Verify',action];
      });
      table('compensation-results',['Teacher','Scheduled teaching','Confirmed lesson cover','Planned total','Completed lesson cover',
        'Verified regular teaching','Periods owed','Periods compensated','Periods remaining','Save'],rows);
    };
    output.textContent='Loading the weekly record…';dialog.showModal();
    try{show(await rpc('getWeeklyTeachingCompensation',week,semester));}catch(error){output.textContent=error.message;}
  };
  form.oninput = invalidate;
  byId('date').onchange = () => {
    if(selectCoverDate(byId('date').value)){
      status('Add absences or find cover for absences already saved for this date.');
      loadHistory();
    }
  };
  byId('exclude-add').onclick=()=>{
    const id=byId('exclude-teacher').value;
    if(!id)return;
    exclusionsForDate().add(id);
    renderExclusions();
    invalidate();
  };
  byId('semester').onchange = ()=>{renderCoverSetup();invalidate();loadHistory();};
  byId('combine-pe').onchange = invalidate;
  byId('profile').onchange = invalidate;
  byId('auto-helpers').onchange = invalidate;
  byId('add').onclick = addAbsence;
  byId('refresh').onclick = loadHistory;
  form.onsubmit = async event => {
    event.preventDefault();
    invalidate();
    const request = generation;
    const dateTerm=selectedDate+'|'+byId('semester').value;
    const departmentOnly=departmentRules.get(dateTerm)||new Set();
    const absences=[...byId('absences').children].map(coverAbsenceRows);
    if(absences.some(rows=>!rows.length)){status('Choose All day or at least one missed period for each absence.',true);return;}
    const input = {date:selectedDate,week:byId('week').value,mode:byId('profile').value,exclude:[...exclusionsForDate()],departmentOnly:[...departmentOnly],combinePE:byId('combine-pe').checked,
      ...coverSetupForDate(),
      outsideHelpers:byId('auto-helpers').checked?availableHelperSelections(selectedDate):[],
      nominations:[...(dayNominations.get(dateTerm)||[])],
      semester:Number(byId('semester').value),absences:absences.flat()};
    if (dateOffset(input.week, -new Date(input.week + 'T00:00:00Z').getUTCDay()) !== input.week) {
      status('Choose a Sunday as the start of the week.', true); return;
    }
    byId('build').disabled = true; status('Building proposal…');
    try {
      const result = await rpc('previewPlannerCover', input);
      if (generation !== request) { status('Inputs changed. Build a new proposal.'); return; }
      dayNominations.set(dateTerm,new Map(result.nominations));
      proposal = {input,dateTerm,...result};
      const current=proposal;
      const filled = result.rows.filter(row => row[6]).length;
      const dutyRows=result.duties||[], dutyFilled=dutyRows.filter(row=>row.teacher).length;
      table('assignments', ['Date','Period','Absent teacher','Class / section','Room','Cover teacher','Keep in department','Review'],
        result.rows.map((row,index)=>[
          row[0],row[1],row[2],[row[3],row[4]].filter(Boolean).join(' · '),row[5],coverTeacherSelect(current,index),
          departmentCheckbox(result.departmentKeys[index],row,departmentOnly,dateTerm),
          gridIssueButton(row[10]==='UNFILLED'?(departmentOnly.has(result.departmentKeys[index])?'No department cover':'Uncovered'):row[10]||'Why?',row[3]+' · '+row[0]+' period '+row[1]+' cover details',
            ()=>inspectCoverLesson(index))
        ]),-1);
      byId('duty-assignments').hidden=!dutyRows.length;
      if(dutyRows.length)table('duty-assignments',['Date','Duty','Location','Absent staff member','Cover staff member'],
        dutyRows.map(row=>[row.date,row.slot,row.location,row.absent,row.teacher||'Unfilled']));
      table('load-table', ['Teacher','Scheduled teaching','Confirmed lesson cover','Proposed lesson cover','Projected teaching load','Limit'], result.loads);
      byId('load-table').append(workforceChart('Weekly contact and cover',
        [['Scheduled','#146557'],['Confirmed cover','#3b72ab'],['Proposed cover','#bd792f']],
        result.loads.map(([name,scheduled,confirmed,proposed])=>[name,[scheduled,confirmed,proposed]])));
      byId('proposal').hidden = byId('loads').hidden = false;
      byId('confirm').disabled = !filled&&!dutyFilled;
      const handoverSummary=(result.handoverResults||[]).filter(r=>r.lessons).map(r=>
        r.provider+' takes '+r.assigned+' of '+r.absent+'’s '+r.lessons+' open lessons (limit '+r.limit+').');
      const dutySummary=dutyRows.length?[dutyFilled+' duty covers proposed · '+(dutyRows.length-dutyFilled)+' unfilled']:[];
      const helperSummary=(result.outsideNeed||[]).map(day=>day.minimum+' fully available outside helpers needed for '+day.jobs+' open assignments after internal cover.');
      if(result.outsideRestricted)helperSummary.push(result.outsideRestricted+' open assignments require department cover.');
      status([filled + ' lessons proposed · ' + (result.rows.length - filled) + ' unfilled',...dutySummary,...helperSummary,...handoverSummary,...result.rejected].join(' '),
        result.rejected.length>0);
    } catch (error) { status(error.message, true); }
    finally { byId('build').disabled = false; }
  };
  function coverOtherName(){
    const input=element('input');input.maxLength=80;input.placeholder='Enter full name';
    input.setAttribute('aria-label','Other cover provider name');return input;
  }
  function otherCoverSelection(input){
    const name=input.value.normalize('NFKC').trim().replace(/ +/g,' ');
    if(!/^[\p{L}][\p{L}\p{M} .’'\-]{0,79}$/u.test(name))throw new Error('Enter a valid cover provider name of up to 80 characters.');
    return 'manual:other:'+name;
  }
  const helpersForDate=()=>{
    if(!dayHelpers.has(selectedDate))dayHelpers.set(selectedDate,new Map());
    return dayHelpers.get(selectedDate);
  };
  let hrProfiles=[];
  function availableHelperSelections(date,period){
    const weekday=new Date(date+'T00:00:00Z').getUTCDay();
    return [...(dayHelpers.get(date)?.values()||[]),...hrProfiles.filter(person=>{
      const available=person.availability[weekday]||[];
      return period?available.includes(period):available.length>0;
    }).map(person=>person.id)];
  }
  function helperName(id){
    return hrProfiles.find(person=>person.id===id)?.name||id.replace(/^manual:other:/,'');
  }
  function renderCoverHelpers(){
    byId('auto-helpers').disabled=!availableHelperSelections(selectedDate).length;
    byId('helpers').replaceChildren(...[...helpersForDate()].map(([key,selection])=>{
      const name=selection.slice('manual:other:'.length);
      const remove=element('button',name+' ×');remove.type='button';remove.className='pill';
      remove.setAttribute('aria-label','Remove '+name+' from available helpers');
      remove.onclick=()=>{
        helpersForDate().delete(key);
        for(const term of ['1','2']){
          const picks=dayNominations.get(selectedDate+'|'+term);
          if(picks)for(const [lesson,id] of picks)if(id.toLowerCase()===key)picks.delete(lesson);
        }
        const setup=coverSetupForDate();
        setup.handovers=setup.handovers.filter(row=>row[1].toLowerCase()!==key);
        setup.periodBlocks=setup.periodBlocks.filter(row=>row[0].toLowerCase()!==key);
        try{localStorage.setItem(coverSetupKey(),JSON.stringify(setup));}catch(error){}
        renderCoverHelpers();invalidate();
      };
      return remove;
    }));
    const registered=availableHelperSelections(selectedDate).filter(id=>id.startsWith('manual:hr:'));
    if(registered.length)byId('helpers').append(element('span','HR Emergency Cover · '+registered.map(helperName).join(', '),'muted'));
    renderCoverSetup();
  }
  const coverSetupDrafts=new Map();
  function coverSetupKey(){return 'periodic-cover-setup:'+selectedDate+'|'+byId('semester').value;}
  function coverSetupForDate(){
    const key=coverSetupKey();
    if(!coverSetupDrafts.has(key)){
      let draft;
      try{draft=JSON.parse(localStorage.getItem(key));}catch(error){}
      coverSetupDrafts.set(key,draft||{handovers:[],periodBlocks:[]});
    }
    return coverSetupDrafts.get(key);
  }
  byId('open-review').onclick = openCoverReview;
  byId('open-balances').onclick = () => siteGo('reports','balances');
  byId('open-leave').onclick = async () => {
    try {
      const links=await rpc('getLeaveIntakeLinks');
      const dialog=element('dialog'), section=element('div');
      const show=items=>{
        section.replaceChildren();
        for(const [text,url] of [['Open staff leave form',items.respondUrl],['Edit Google Form',items.editUrl]]) {
          if(!url)continue;
          const link=element('a',text,'pill');
          link.href=url;link.target='_blank';link.rel='noopener';
          section.append(link);
        }
        if(!items.respondUrl) {
          section.append(element('p','The staff leave form has not been connected yet.','muted'));
          if(items.principal) {
            const create=element('button','Create draft Google Form','pill');
            create.type='button';
            create.onclick=async()=>{
              create.disabled=true;
              try {show(await rpc('createLeaveIntakeForm'));}
              catch(error){section.append(element('p',error.message,'error'));create.disabled=false;}
            };
            section.append(create);
          }
        } else if(items.principal) {
          const update=element('button','Update Leave Reasons','pill');
          update.type='button';
          update.onclick=async()=>{
            update.disabled=true;
            try {
              show(await rpc('createLeaveIntakeForm'));
              section.append(element('p','Leave reasons updated on the connected form.','muted'));
            } catch(error) {
              section.append(element('p',error.message,'error'));
              update.disabled=false;
            }
          };
          section.append(update);
        }
      };
      const close=element('button','Close','pill');close.type='button';close.onclick=()=>dialog.close();
      dialog.append(element('h2','Staff leave form'),section,close);
      show(links);document.body.append(dialog);
      dialog.addEventListener('close',()=>dialog.remove());
      dialog.showModal();
    } catch(error){status(error.message,true);}
  };
  async function openCoverReview() {
    const dialog = element('dialog');
    dialog.style.width = 'min(900px,95vw)';
    const statusBox = element('p','Loading reviews…','muted');
    statusBox.setAttribute('role','status');
    const content = element('div');
    const button = (text, action) => {
      const control=element('button',text,'pill');
      control.type='button';
      control.onclick=async () => {
        control.disabled=true;
        statusBox.textContent='';
        try {await action();} catch(error){statusBox.textContent=error.message;}
        finally {control.disabled=false;}
      };
      return control;
    };
    const field = (text, type='text') => {
      const input=element('input');
      input.type=type;
      return [label(text,input),input];
    };
    dialog.append(element('h2','Leave and weekly reviews'),statusBox,content,button('Close',()=>dialog.close()));
    dialog.addEventListener('close',()=>dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    const refresh = async () => {
      const state=await rpc('getReviewWorkflow');
      content.replaceChildren();
      statusBox.textContent='';
      content.append(element('h3',state.admin?'Leave requests':'My leave requests'));
      if (!state.requests.length) content.append(element('p','No requests yet.','muted'));
      for (const item of state.requests) {
        const row=element('article',undefined,'cover-tile');
        row.append(element('strong',item.date+' · '+item.status),
          element('p',(state.admin?item.email+' · ':'')+(state.types.find(([id])=>id===item.type)?.[1]||item.type)
            +' · '+(item.periods.includes('')?'All day':item.periods.map(period=>'P'+period).join(', '))));
        if (item.cover?.issue) row.append(element('p',item.cover.issue,'error'));
        if (item.cover?.input) row.append(element('p',item.cover.rows+' cover lessons · '+item.cover.open+' open'+
          (item.cover.duties?' · '+item.cover.duties+' duty covers · '+item.cover.openDuties+' open':'')));
        const actions=element('div',undefined,'form-row');
        const decision=(action,text=action)=>button(text,async()=>{await rpc('reviewLeaveDecision',item.id,item.revision,action);await refresh();});
        if (state.principal&&item.status==='Pending') actions.append(decision('Approve','Record approval'),decision('Reject','Record rejection'));
        if (state.admin&&['Pending','Rejected'].includes(item.status)) actions.append(decision('HR approve'));
        if (state.admin&&item.cover?.issue) actions.append(decision('Retry draft'));
        if (state.admin&&item.cover?.input) actions.append(button('Review cover',async()=>{
          const input=await rpc('getReviewLeaveCover',item.id);
          byId('semester').value=String(input.semester);
          if(!selectCoverDate(input.date))return;
          // Populate only this request and keep any other draft absences for the date.
          if (![...byId('absences').children].some(row=>row.dataset.leaveRequest===item.id)) {
            addAbsence();
            const row=byId('absences').lastElementChild;
            row.dataset.leaveRequest=item.id;
            const person=row.querySelector('select');
            if (![...person.options].some(option=>option.value===item.staff))
              person.add(new Option(item.email,item.staff));
            person.value=item.staff;
            row.querySelector('[data-cover-all]').checked=item.periods.includes('');
            for (const box of row.querySelectorAll('[data-cover-period]'))
              box.checked=item.periods.includes('')||item.periods.includes(Number(box.dataset.coverPeriod));
          }
          dialog.close(); selectCoverCategory('daily'); renderCoverSetup(); form.requestSubmit();
        }));
        row.append(actions);
        content.append(row);
      }
      if (state.admin) {
        const roster=element('div'), [weekLabel,week]=field('Week beginning','date');
        const [yearLabel,year]=field('School year','number'); year.value='2026';
        const term=element('select');
        term.append(new Option('Semester 1','S1'),new Option('Semester 2','S2'));
        const showWeek = result => {
          roster.replaceChildren(workforceTable('Draft for '+result.week,['Duty','Location','Staff member',''],
            result.rows.map((row,index)=>{
              const select=element('select');
              setOptions(select,data.teachers,row.teacher,'Unassigned');
              select.setAttribute('aria-label',row.slot+' '+row.location);
              return [row.slot,row.location,select,button('Save',async()=>{
                const saved=await rpc('saveWeeklyDutyReview',result.year,result.term,result.week,result.revision,index,select.value);
                showWeek(saved);
              })];
            })));
          roster.append(button('Mark ready to post',async()=>{
            showWeek(await rpc('approveWeeklyDutyReview',result.year,result.term,result.week,result.revision));
          }));
          statusBox.textContent=result.status+' · '+result.open+' open locations. '+(result.warnings||[]).join(' ');
        };
        content.append(element('h3','Weekly duty drafts'),weekLabel,yearLabel,label('Semester',term),
          button('Open saved draft',async()=>showWeek(await rpc('getWeeklyDutyReview',Number(year.value),term.value,week.value))),
          button('Prepare for review',async()=>showWeek(await rpc('previewWeeklyDutyReview',Number(year.value),term.value,week.value))),roster);
        if (state.principal) content.append(
          button('Enable Thursday preparation',async()=>{
            await rpc('configureWeeklyDutyReview',Number(year.value),term.value,true);
            statusBox.textContent='Thursday draft preparation enabled.';
          }),button('Pause Thursday preparation',async()=>{
            await rpc('configureWeeklyDutyReview',Number(year.value),term.value,false);
            statusBox.textContent='Thursday draft preparation paused.';
          }));
        const entry=element('section',undefined,'portal-display');
        entry.append(element('h3','Record a reviewed deficit entry'));
        const kind=element('select');
        kind.append(new Option('Leave covered','leave'),new Option('Cover completed','cover'),new Option('Extra duty completed','duty'));
        const [staffLabel,staff]=field('Cover roster ID');
        const [entryDateLabel,entryDate]=field('Date','date');
        const [referenceLabel,reference]=field('Request or completed assignment reference');
        const [periodLabel,period]=field('Leave period','number');
        const [completedLabel,completed]=field('Duties completed this week including this one','number');
        function updateEntry() {
          periodLabel.hidden=kind.value!=='leave';
          completedLabel.hidden=kind.value!=='duty';
        }
        kind.onchange=updateEntry;
        updateEntry();
        entry.append(label('Entry type',kind),staffLabel,entryDateLabel,referenceLabel,periodLabel,completedLabel,
          button('Record reviewed entry',async()=>{
            await rpc('recordReviewedDeficitEntry',{kind:kind.value,staff:staff.value,date:entryDate.value,
              reference:reference.value,period:period.value,completedThisWeek:completed.value});
            statusBox.textContent='Reviewed entry saved.';
          }));
        content.append(entry);
        if (state.principal) {
          const [emailLabel,email]=field('School email','email');
          const [idLabel,id]=field('Cover roster ID');
          const [adminLabel,admin]=field('Administrator for HR overrides','checkbox');
          content.append(element('h3','Link staff profiles'),emailLabel,idLabel,adminLabel,button('Save profile access',async()=>{
            await rpc('configureReviewStaff',email.value,id.value,admin.checked);
            statusBox.textContent='Profile access saved.';
          }));
        }
      }
    };
    try {await refresh();} catch(error){statusBox.textContent=error.message;}
  }
  function renderCoverDeficitPolicy(policy) {
    const pane = byId('deficit-policy');
    const details = element('section',undefined,'portal-display planning-section');
    details.append(element('h3','Deficit policy setup'),
      element('p','Select which leave types can create a deficit.', 'muted'),
      element('p','Credits when enabled: 1 completed cover period = ' + policy.coverCredit +
        ' period. Each break or after-school duty beyond the weekly baseline = ' + policy.dutyCredit + ' periods.', 'muted'));
    const baseline = element('fieldset');
    baseline.append(element('legend','Weekly duty baseline'));
    const fields = new Map([['teacher','Teachers'],['leader','Subject leaders']].map(([id, name]) => {
      const input = element('input');
      input.type = 'number';
      input.min = '0';
      input.step = '1';
      input.style.width = '8ch';
      input.value = policy.baseline?.[id] ?? '';
      const label = element('label',name);
      label.append(input);
      baseline.append(label);
      return [id,input];
    }));
    baseline.append(element('p','Count break and after-school duties together. Leave a field blank until the baseline is agreed.', 'muted'));
    const selected = new Set(policy.included);
    const exempt = new Set(policy.exempt || []);
    const selectedList = element('div',undefined,'cover-leave-options');
    const excludedList = element('div',undefined,'cover-leave-options');
    const excludedHeading = element('h4','Does Not Count Toward Deficit');
    function arrangeOptions() {
      for (const [,check,label] of controls) (check.checked ? selectedList : excludedList).append(label);
    }
    const controls = policy.types.map(([id,name]) => {
      const check = element('input');
      check.type = 'checkbox';
      check.checked = selected.has(id);
      check.disabled = exempt.has(id);
      check.onchange = arrangeOptions;
      const label = element('label');
      label.append(check,element('span',name+(exempt.has(id)?' · school-sanctioned':'')));
      return [id,check,label];
    });
    arrangeOptions();
    const feedback = element('p',undefined,'muted');
    feedback.setAttribute('role','status');
    const save = element('button','Save deficit policy','pill');
    save.type = 'button';
    save.onclick = async () => {
      for (const input of fields.values()) if (!input.reportValidity()) return;
      save.disabled = true;
      try {
        await rpc('saveCoverDeficitLeaveTypes',controls.filter(([,check])=>check.checked).map(([id])=>id),
          Object.fromEntries([...fields].map(([id,input])=>[id,input.value])));
        feedback.textContent = 'Deficit policy saved.';
      } catch (error) {
        feedback.textContent = error.message;
      } finally { save.disabled = false; }
    };
    details.append(baseline,element('h4','Can Count Toward Deficit'),selectedList,excludedHeading,excludedList,save,feedback);
    pane.replaceChildren(details);
  }
  function renderCoverSetup(){
    const pane=byId('setup-fields');
    if(!selectedDate){pane.replaceChildren(element('p','Choose a cover date to set its rules.','muted'));return;}
    const draft=coverSetupForDate();
    const lastPeriod=new Date(selectedDate+'T00:00:00Z').getUTCDay()===4?6:8;
    const providerNames=new Map([...teachers.map(([id,name])=>[String(id),name]),['manual:self','Myself']]);
    for(const selection of availableHelperSelections(selectedDate))providerNames.set(selection,helperName(selection));
    const display=id=>providerNames.get(id)||helperName(id);
    function personSelect(options,placeholder){
      const select=element('select');select.add(new Option(placeholder,''));
      for(const [id,name] of options)select.add(new Option(name,id));
      return select;
    }
    function action(text,handler){const b=element('button',text);b.type='button';b.className='pill';b.onclick=handler;return b;}
    function setRules(rebuild=true){
      try{localStorage.setItem(coverSetupKey(),JSON.stringify(draft));}catch(error){}
      invalidate();
      if(rebuild)renderCoverSetup();
    }
    const handoverForm=element('div',undefined,'row'), handoverList=element('ul');
    const absent=personSelect(teachers.map(([id,name])=>[String(id),name]),'Choose absent teacher');
    const recipient=personSelect(providerNames,'Choose cover provider');
    const limit=element('input');limit.type='number';limit.min='1';limit.max=lastPeriod;limit.value=lastPeriod;
    for(const [from,to,n] of draft.handovers){
      const line=element('li',display(from)+' → '+display(to)+' · up to '+n+' periods ');
      line.append(action('Remove',()=>{draft.handovers=draft.handovers.filter(row=>row[0]!==from);setRules();}));
      handoverList.append(line);
    }
    handoverForm.append(label('Absent teacher ',absent),label('Hand over to ',recipient),label('Maximum periods ',limit),action('Set handover',()=>{
      if(!absent.value||!recipient.value||absent.value===recipient.value||!limit.value||!limit.reportValidity()){
        status('Choose a different cover provider and enter a maximum number of periods.',true);return;
      }
      draft.handovers=draft.handovers.filter(row=>row[0]!==absent.value);
      draft.handovers.push([absent.value,recipient.value,Number(limit.value)]);setRules();
    }));
    const availabilityForm=element('div',undefined,'row'), availabilityList=element('div');
    const provider=personSelect(providerNames,'Choose cover provider');
    for(const [id,blocked] of draft.periodBlocks){
      const line=element('div',undefined,'row');line.append(element('strong',display(id)));
      for(let p=1;p<=lastPeriod;p++){
        const box=element('input');box.type='checkbox';box.checked=!blocked.includes(p);
        const wrapped=label('P'+p+' ',box);wrapped.style.cssText='display:inline-flex;align-items:center;gap:3px;margin:0';
        box.onchange=()=>{
          const index=blocked.indexOf(p);
          if(box.checked&&index>=0)blocked.splice(index,1);
          else if(!box.checked&&index<0)blocked.push(p);
          setRules(false);
        };
        line.append(wrapped);
      }
      line.append(action('Remove limit',()=>{draft.periodBlocks=draft.periodBlocks.filter(row=>row[0]!==id);setRules();}));
      availabilityList.append(line);
    }
    availabilityForm.append(label('Cover provider ',provider),action('Set available periods',()=>{
      if(!provider.value){status('Choose a cover provider.',true);return;}
      if(!draft.periodBlocks.some(row=>row[0]===provider.value))draft.periodBlocks.push([provider.value,[]]);
      setRules();
    }));
    pane.replaceChildren(element('h3','Hand over a schedule'),element('p','A handover gets first choice of eligible lessons up to its limit. The generator looks for other cover for the rest.','muted'),
      handoverList,handoverForm,element('h3','Available periods'),element('p','Tick the periods this person can cover. Unticked periods are blocked for this date, including manual selections.','muted'),
      availabilityList,availabilityForm);
  }
  function addCoverHelper(input){
    const selection=otherCoverSelection(input), key=selection.toLowerCase();
    if(!helpersForDate().has(key))helpersForDate().set(key,selection);
    renderCoverHelpers();
    return helpersForDate().get(key);
  }
  const helperInput=byId('helper-name');
  byId('helper-add').onclick=()=>{
    if(!selectedDate)return;
    try{addCoverHelper(helperInput);helperInput.value='';helperInput.focus();invalidate();status('Cover provider added. Choose Find cover to assign them to a lesson.');}
    catch(error){status(error.message,true);helperInput.focus();}
  };
  helperInput.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();byId('helper-add').click();}};
  function appendManualCoverOptions(select,allowSelf,allowOther){
    if(allowSelf)select.add(new Option('Myself','manual:self'));
    if(allowOther)select.add(new Option('Other (enter a name)','manual:other'));
  }
  function appendCombinedCoverOptions(select,companions=[]){
    for(const person of companions)select.add(new Option('Combine with '+person.lesson+' · '+person.name+
      (person.room?' · '+person.room:''),person.id));
  }
  function coverTeacherSelect(current,index){
    const row=current.rows[index],key=current.departmentKeys[index];
    if(current.pairLeaders?.[index]&&current.pairLeaders[index]!==key)return document.createTextNode((row[6]||'Unfilled')+' · paired PE');
    const select=document.createElement('select');
    select.setAttribute('aria-label','Cover teacher for '+row[2]+' period '+row[1]);
    const assigned=current.teacherIds[index];
    const pinned=dayNominations.get(current.dateTerm).has(key);
    select.add(new Option(assigned?'Choose automatically':'Unfilled · choose teacher',''));
    for(const person of current.candidates[index]){
      const note=person.id===assigned?(pinned?' · Selected':' · Suggested'):person.competing?' · Proposed elsewhere':'';
      select.add(new Option(person.name+note,person.id));
    }
    appendManualCoverOptions(select,current.manualSelf?.[index],!current.input.departmentOnly.includes(key));
    const previous=dayNominations.get(current.dateTerm).get(key);
    if(!current.input.departmentOnly.includes(key))for(const selection of availableHelperSelections(selectedDate,Number(row[1]))){
      if(!current.input.periodBlocks?.some(([id,blocked])=>id===selection&&blocked.includes(Number(row[1])))&&
        ![...select.options].some(option=>option.value===selection))
        select.add(new Option(helperName(selection)+(selection===previous?' · Selected':''),selection));
    }
    appendCombinedCoverOptions(select,current.combinedCandidates?.[index]);
    select.value=previous&&[...select.options].some(option=>option.value===previous)?previous:assigned;
    select.disabled=select.options.length===1;
    const wrap=element('div'), name=coverOtherName(), add=element('button','Use this name'), fields=element('div');
    add.type='button';fields.hidden=true;
    fields.append(name,add);wrap.append(select,fields);
    add.onclick=()=>{try{nominateCover(current,index,addCoverHelper(name));}catch(error){status(error.message,true);name.focus();}};
    name.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();add.click();}};
    select.onchange=()=>{
      fields.hidden=select.value!=='manual:other';
      if(fields.hidden)nominateCover(current,index,select.value);
      else name.focus();
    };
    return wrap;
  }
  function nominateCover(current,index,id){
    if(current!==proposal)return;
    const key=current.departmentKeys[index],row=current.rows[index];
    const nominations=dayNominations.get(current.dateTerm);
    nominations.delete(key);
    if(id){
      current.departmentKeys.forEach((other,otherIndex)=>{
        if(current.rows[otherIndex][0]===row[0]&&current.rows[otherIndex][1]===row[1]&&nominations.get(other)===id)
          nominations.delete(other);
      });
      nominations.set(key,id);
    }
    const dialog=document.getElementById('grid-issue-dialog');
    if(dialog?.open)dialog.close();
    form.requestSubmit();
  }
  function departmentCheckbox(key,row,rules,dateTerm){
    const checkbox=document.createElement('input');
    checkbox.type='checkbox';
    checkbox.checked=rules.has(key);
    checkbox.setAttribute('aria-label','Keep '+row[2]+' period '+row[1]+' in department');
    checkbox.onchange=()=>{
      if(checkbox.checked)rules.add(key);
      else rules.delete(key);
      departmentRules.set(dateTerm,rules);
      form.requestSubmit();
    };
    return checkbox;
  }
  byId('confirm').onclick = () => {
    if (!proposal) return;
    const flagged = proposal.rows.filter(row => row[10]);
    const overLimit=flagged.some(row=>row[10].includes('OVER 27'));
    const consent=byId('over27-consent');consent.checked=false;consent.required=overLimit;
    byId('over27-field').hidden=!overLimit;
    byId('review-text').textContent = 'Record ' + proposal.rows.filter(row => row[6]).length + ' lesson assignments and '+
      (proposal.duties||[]).filter(row=>row.teacher).length+' duty assignments?';
    const warnings = byId('warnings'); warnings.replaceChildren(); warnings.hidden = !flagged.length;
    for (const [date,period,absent,,,,cover,,load,,flag] of flagged) {
      const item = document.createElement('li');
      item.textContent = [date, 'P' + period, flag, cover ? cover + ' (' + load + ' periods)' : absent].join(' · ');
      warnings.append(item);
    }
    if(flagged.some(row=>row[10].includes('COMBINED'))){
      warnings.append(element('li','Check that the receiving room can fit both groups before confirming combined cover.'));
    }
    review.showModal();
  };
  review.onclose = async () => {
    if (review.returnValue !== 'confirm' || !proposal) return;
    const current = proposal;
    byId('confirm').disabled = byId('build').disabled = true;
    status('Confirming cover…');
    try {
      const result = await rpc('confirmPlannerCover',{...current.input,over27Consent:byId('over27-consent').checked},current.token);
      invalidate();
      status(result.count + ' confirmed · ' + result.open + ' unfilled');
      await loadHistory();
    } catch (error) { invalidate(); status(error.message, true); }
    finally { byId('build').disabled = false; }
  };
  let coverLoaded=false, coverLoading=false;
  window.addEventListener('hr-cover-profiles-changed',()=>{coverLoaded=false;});
  window.openPlannerCover = () => {
    if (coverLoaded) { loadHistory(); return; }
    if (coverLoading) return;
    coverLoading=true;
    status('Loading Cover…');
    rpc('loadPlannerCover').then(data => {
    coverLoaded=true;
    teachers = data.teachers;
    hrProfiles=data.hrHelpers||[];
    renderCoverDeficitPolicy(data.deficitPolicy);
    if(!selectedDate){
      const weekday=new Date(data.today+'T00:00:00Z').getUTCDay();
      selectCoverDate(dateOffset(data.today,weekday>4?7-weekday:0));
    }
    byId('semester').value = data.semester;
      renderCoverHelpers();
    byId('add').disabled = byId('build').disabled = byId('refresh').disabled = false;
    byId('exclude-teacher').disabled=byId('exclude-add').disabled=false;
    byId('operations').hidden=byId('analytics').hidden=false;
    byId('analytics-from').value=data.week;byId('analytics-to').value=dateOffset(data.week,4);
    status('Add absences or build from the absences already saved.');
    loadHistory();
    }).catch(error => status(error.message, true)).finally(()=>{coverLoading=false;});
  };

    })();
    function categoryTiles(anchor, categories, label, onSelect){
      const nav=element('nav',undefined,'category-tiles');
      nav.setAttribute('aria-label',label);
      const buttons=new Map(categories.map(([id,title])=>[id,pill(title,false,()=>select(id,true))]));
      let selected;
      function select(id,activate=false){
        const button=buttons.get(id);
        if(!button)return;
        if(selected!==id){
          selected=id;
          for(const [key,,pane] of categories){
            if(pane)pane.hidden=key!==id;
            buttons.get(key).setAttribute('aria-pressed',String(key===id));
          }
        }
        if(activate){onSelect?.(id);button.focus({preventScroll:true});}
      }
      nav.append(...buttons.values());
      anchor.after(nav);
      select(categories[0][0]);
      return {select,get selected(){return selected;}};
    }
    const roomCategories=categoryTiles(byId('room-add').closest('.toolbar'),[
      ['manifest','Room manifest',byId('room-manifest-pane')],
      ['week','Room timetable',byId('room-week-pane')],
      ['assignments','Assign rooms',byId('room-assignment-pane')],
      ['availability','Availability and walking times',byId('room-settings').closest('section')]
    ],'Room categories',renderRoomAssignments);
    const roomBuildingFilter=byId('room-building-filter');
    categoryTiles(roomBuildingFilter,[...roomBuildingFilter.options].map(option=>[option.value,option.textContent]),
      'Room locations',location=>{roomBuildingFilter.value=location;if(roomPlan)renderRoomAssignments();});
    const scheduleView=byId('schedule-view-mode');
    scheduleView.closest('label').hidden=true;
    const timetableCategories=categoryTiles(byId('scheduler-title'),
      Array.from(scheduleView.options,option=>[option.value,option.textContent]),'Timetable views',
      mode=>{scheduleView.value=mode;renderSchedule();});
    const coverView=byId('cover-view');
    const coverForm=byId('cover-form');
    const coverHistory=byId('cover-history-title').closest('section');
    const coverGroups={
      daily:[coverForm.querySelector('.cover-absence-tile'),coverForm.querySelector('.cover-submit'),byId('cover-proposal'),byId('cover-loads')],
      setup:[byId('cover-setup')],
      history:[coverHistory,byId('cover-operations')]
    };
    const coverCategories=categoryTiles(coverView.querySelector('.head'),[
      ['daily','Daily cover'],['setup','Cover setup'],['history','Cover history']
    ],'Cover categories',applyCoverCategory);
    function selectCoverCategory(category){
      coverCategories.select(category);
      applyCoverCategory(category);
    }
    function applyCoverCategory(category){
      for(const [name,panes] of Object.entries(coverGroups))
        for(const pane of panes)pane.toggleAttribute('data-category-inactive',name!==category);
    }
    selectCoverCategory('daily');
    const staffingCategories=categoryTiles(byId('workforce-status'),[
      ['planning','Staff planning',byId('staffing-planning')],
      ['needs','Staffing needs',byId('staffing-needs-title').closest('section')],
      ['assumptions','Planning assumptions',byId('workforce-inputs').closest('section')]
    ],'Staffing categories');
    const analysisSectionTiles=categoryTiles(byId('analysis-status'),[
      ['scores','Scores',byId('analysis-comparison')],
      ['checks','Check results',byId('analysis-evidence').closest('section')],
      ['method','Methodology',byId('analysis-methodology')],
      ['settings','Checks and scoring settings',byId('analysis-rules').closest('section')]
    ],'Timetable report sections');
    arrangeReportPages();
    initializeSiteShell();
    if(google.script.url){
      google.script.url.getLocation(({parameter})=>{
        measureProfileObservation=parameter.profileTiming==='1';
        const id=parameter.person;
        const year=Number(parameter.year);
        const selectedYear=id&&availableYears.some(item=>Number(item.id)===year)?year:allocationYear;
        refresh(selectedYear,()=>{
          if(parameter.observations==='1'||(parameter.visit&&/^[a-f0-9-]{36}$/i.test(parameter.visit))){
            if(parameter.visit&&/^[a-f0-9-]{36}$/i.test(parameter.visit))workspaceInitialVisit=parameter.visit;
            if(parameter.observations==='1'&&id&&data?.teachers.some(person=>person.id===id)){
              const teacher=data.teachers.find(person=>person.id===id);
              workspaceStartupParameters={person:id,name:teacher.name,year:selectedYear};
            }
            siteGo('observations');return;
          }
          if(id&&data?.teachers.some(person=>person.id===id)){
            showPage('teachers');chooseSiteTeacher(id);
          }
        });
      });
    }else refresh();
  
