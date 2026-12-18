
    const byId = id => document.getElementById(id);
    const defaultSemesterView = 'both';
    let data, semester = defaultSemesterView, selected = '', grade = 0, busy = false;
    let directoryTeacher = '', directorySubject = '';
    let allocationYear = 2026;
    let showAllSubjects = true, classesLanding=true;
    let allTeacher = '';
    let groupEdit;
    let subjectGroupPlan, subjectGroupRequest = 0;
    let workforceYears = [], workforceYear = 2027, workforceLoading = false;
    const additionalResponsibilities = new Set([
      'Arabic Reading Challenge', 'Common Planning Time', 'Data Analysis - Admin',
      'Life Skills', 'Math Coordinator', 'RAIL', 'Student Activity/Program Coordinator', 'Subject Leader'
    ]);
    const availableYears = Array.from({length: 6}, (_, index) => {
      const year = 2026 + index;
      return {id: String(year), name: year + '–' + String(year + 1).slice(-2)};
    });
    
    let pendingEdits = [], savingEdits = false, saveTimer, saveError = '', mustRefresh = false;
    const editsOutstanding = () => savingEdits || pendingEdits.length > 0;
    const teacherKey = id => Object.prototype.hasOwnProperty.call(data.aliases, id) ? data.aliases[id] : id;
    const isDeleted = id => data.deletedTeachers.some(t => t.id === teacherKey(id));
    const displayTeacher = id => {
      const key = teacherKey(id);
      const archived = data.deletedTeachers.find(t => t.id === key);
      return data.teachers.find(t => t.id === key)?.name ||
        (archived ? archived.name + ' (deleted)' : id);
    };

    function setOptions(node, entries, value, placeholder) {
      const options = [{id:'',name:placeholder},...entries].map(item => {
        const option = element('option', item.name); option.value = item.id; return option;
      });
      node.replaceChildren(...options); node.value = value; node.disabled = busy;
    }
    function renderDirectory(sections) {
      setOptions(byId('teacher-list'),data.teachers,directoryTeacher,'Choose teacher');
      setOptions(byId('teacher-subject'),sections.map(s=>({id:s.id,name:s.label})),
        directorySubject || selected,'Choose subject');
      for (const id of ['save-name','new-teacher','add-subject','remove-subject','teacher-name']) byId(id).disabled = busy;
      byId('delete-teacher').disabled = busy || !directoryTeacher;
      byId('restore-row').hidden = data.deletedTeachers.length === 0;
      const deleted = byId('deleted-teachers');
      setOptions(deleted,data.deletedTeachers,deleted.value,'Choose deleted teacher');
      byId('restore-teacher').disabled = busy;
      const from = byId('transfer-from'), to = byId('transfer-to');
      setOptions(from,[...data.teachers,...data.deletedTeachers.map(t=>({...t,name:t.name+' (deleted)'}))],
        from.value || directoryTeacher,'Choose source');
      setOptions(to,data.teachers,to.value,'Choose recipient');
      byId('transfer-teacher').disabled = busy;
      byId('swap-teachers').disabled = busy;
      if(!byId('teacher-view').hidden){
        if(directoryTeacher&&!data.teachers.some(teacher=>teacher.id===directoryTeacher))directoryTeacher='';
        renderTeacherRecordFlags();
        renderSiteTeacher();
      }
    }
    function renderTeacherRecordFlags(){
      let area=byId('teacher-record-flags');
      if(!area){area=element('div',undefined,'planning-controls');area.id='teacher-record-flags';byId('directory').prepend(area);}
      area.replaceChildren();
      const active=new Map(data.teachers.map(teacher=>[teacher.id,teacher]));
      const archived=new Map(data.deletedTeachers.map(teacher=>[teacher.id,teacher]));
      const links=new Set(), references=new Map(), issues=new Map();
      const add=(type,title,why,actions)=>{
        if(!issues.has(type))issues.set(type,[]);
        issues.get(type).push({title,why,actions});
      };
      const focus=(id,input)=>{
        const select=byId('teacher-list');
        select.value=id;select.dispatchEvent(new Event('change'));byId(input).focus();
      };
      for(const [term,sections] of Object.entries(data.semesters))for(const section of sections){
        if(isWorkforceTeaching(section.id))for(const id of section.teachers)links.add(id);
        for(const group of overviewGroups(section,term))for(const id of new Set(group.assigned)){
          if(!references.has(id))references.set(id,[]);
          references.get(id).push({section,group,term});
        }
      }
      const names=new Map();
      for(const teacher of active.values()){
        const name=String(teacher.name||'').trim();
        const key=name.split(',').reverse().join(' ').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
        if(key){if(!names.has(key))names.set(key,[]);names.get(key).push(teacher);}
        if(!name)add('Missing name',teacher.id,'This active teacher record has no display name.',[['Edit name',()=>focus(teacher.id,'teacher-name')]]);
        if(/^New \d+(?:\s*[-–—].*)?$/i.test(name))add('Placeholder',name,
          'This is a staffing placeholder. Keep it while recruiting, or enter the confirmed name when known.',
          [['Edit name',()=>focus(teacher.id,'teacher-name')]]);
        else if(!links.has(teacher.id))add('No teaching subject',name,
          'This active record has no teaching subject in either semester. This may be correct for non-teaching or cover-only staff.',
          [['Choose subject',()=>focus(teacher.id,'teacher-subject')]]);
      }
      for(const people of names.values())if(people.length>1)add('Duplicate name',people[0].name,
        'These active records have the same name. Check the records before transferring any assignments.',
        people.map(person=>['Check '+person.name+' · '+person.id,()=>focus(person.id,'teacher-name')]));
      for(const [id,groups] of references){
        if(active.has(id))continue;
        const person=archived.get(id), name=person?.name||id;
        const affected=[...new Set(groups.map(({term,section})=>'Sem '+term.slice(1)+' '+section.label))];
        const first=groups[0];
        const actions=[['Review affected '+first.section.label+' allocations',
          ()=>openScenarioSource('Classes',{year:allocationYear,subject:first.section.id,term:first.term})]];
        if(person)actions.push(['Select archived teacher',()=>{byId('deleted-teachers').value=id;byId('restore-teacher').focus();}],
          ['Choose transfer recipient',()=>{byId('transfer-from').value=id;byId('transfer-to').focus();}]);
        add(person?'Archived with assignments':'Assignment missing a roster record',name,
          (person?'This archived teacher still has ':'There is no roster entry for this teacher ID, which appears on ')+
          groups.length+' assignments. Affected: '+affected.join(', ')+'.',actions);
      }
      for(const [type,records] of issues)area.append(gridIssueButton(type+' ('+records.length+')','Review '+type.toLowerCase(),()=>{
        if(records.length===1){const record=records[0];showGridIssue(record.title,record.why,record.actions);return;}
        showGridIssue(type,'Choose a teacher record to see what needs checking.',
          records.map(record=>[record.title,()=>showGridIssue(record.title,record.why,record.actions)]));
      }));
    }
    function updateDirectory(action) {
      if (editsOutstanding() || mustRefresh) return;
      const name = byId('teacher-name').value.trim();
      const exchange = action === 'transfer' || action === 'swap';
      const id = exchange ? byId('transfer-from').value :
        action === 'restore' ? byId('deleted-teachers').value : byId('teacher-list').value;
      const section = byId('teacher-subject').value;
      const target = byId('transfer-to').value;
      if ((action !== 'create' && !id) || (['create','rename'].includes(action) && !name) ||
          (['addToSubject','removeFromSubject'].includes(action) && !section) || (exchange && (!target || target === id))) {
        message('Choose a teacher or enter a name. For a subject change, choose the subject too.',true);
        return;
      }
      if (action === 'transfer' && !window.confirm('Transfer all allocations from ' +
          displayTeacher(id) + ' to ' + displayTeacher(target) + ' in both semesters?')) return;
      busy = true; render(); message('Saving teacher list…');
      google.script.run.withSuccessHandler(result => {
        data = result;
        if (action === 'create') directoryTeacher = data.teachers.find(t=>t.name===name)?.id || '';
        if (action === 'delete') { directoryTeacher = ''; byId('teacher-name').value = ''; }
        if (action === 'restore') { directoryTeacher = id; byId('teacher-name').value = displayTeacher(id); }
        busy = false; render();
        message(action === 'swap' ? 'Workloads swapped in both semesters.' :
          action === 'delete' ? 'Teacher removed from the active list. Existing allocations kept.' : 'Teacher list saved.');
      }).withFailureHandler(error => {
        busy = false; render(); message(error.message,true);
      }).updateAllocationYearDirectory(allocationYear,{action,id,name,section,target});
    }

    function element(tag, text, className) {
      const item = document.createElement(tag);
      if (text !== undefined) item.textContent = typeof text === 'string' ? text.replace(/\bVisual Art\b/g,'Visual Arts') : text;
      if (className) item.className = className;
      return item;
    }
    function pill(text, active, action) {
      const button = element('button', text, 'pill');
      button.type = 'button';
      button.setAttribute('aria-pressed', String(active));
      button.disabled = busy;
      button.onclick = action;
      return button;
    }
    function gridIssueButton(label, description, action){
      const button=pill(label,false,action);
      button.setAttribute('aria-label',description);button.title=description;
      button.style.cssText='padding:1px 6px;margin:2px;font-size:11px;line-height:1.35;background:#fff1d9;color:#713d13;border:1px solid #d8a265;border-radius:5px';
      return button;
    }
    function showGridIssue(title,why,actions=[]){
      let dialog=byId('grid-issue-dialog');
      if(!dialog){
        dialog=element('dialog',undefined,'schedule-dialog');dialog.id='grid-issue-dialog';
        dialog.setAttribute('aria-labelledby','grid-issue-title');document.body.append(dialog);
      }
      const heading=element('h2',title);heading.id='grid-issue-title';
      delete dialog.dataset.teacherTrial;
      const content=element('div');
      for(const line of Array.isArray(why)?why:[why])content.append(element('p',line));
      const buttons=element('div',undefined,'form-row');
      const choices=actions.map(([label,action])=>pill(label,false,()=>{dialog.close();action();}));
      buttons.append(...choices);
      if(choices.length>12){
        const search=element('input');search.type='search';search.placeholder='Find a subject, grade or group';
        const label=element('label','Filter records ');label.append(search);content.append(label);
        buttons.style.cssText='max-height:45vh;overflow:auto;align-items:flex-start';
        search.oninput=()=>{const query=search.value.toLowerCase();for(const choice of choices)choice.style.display=choice.textContent.toLowerCase().includes(query)?'':'none';};
      }
      dialog.replaceChildren(heading,content,buttons,pill('Close',false,()=>dialog.close()));
      if(!dialog.open)dialog.showModal();
    }
    function focusGridControl(root){
      const control=root.querySelector('select:not(:disabled), input:not(:disabled), button:not(:disabled)');
      control?.focus();
    }
    function linkReportFigure(cell,label,action){
      const button=element('button',cell.textContent,'pill');
      button.type='button';button.setAttribute('aria-label',label);
      button.style.cssText='padding:2px 5px;text-align:left;text-decoration:underline;text-underline-offset:3px;background:transparent;color:#146557;border:0;white-space:normal';
      button.onclick=action;cell.replaceChildren(button);
    }
    function message(text, error) {
      const node = byId('message');
      node.textContent = text;
      node.className = error ? 'issue' : 'muted';
      const teacherStatus = byId('teacher-status');
      teacherStatus.textContent = text;
      teacherStatus.className = node.className;
    }
    function renderOverview(target) {
      const labels = {
        'Social Studies English':'SS English', 'Design/Digital Technology':'Tech',
        'Islamic Studies':'Islamic', 'Arabic Social Studies':'Arabic SS',
        'Visual Art':'Art', 'Life Skills':'Life Skills', 'Break Monitor Duty':'Break Duty'
      };
      const terms=activeAllocationTerms();
      const columns = new Map();
      const rows = new Map(data.teachers.map(({id}) => [id, new Map()]));
      for (const [term, sections] of Object.entries(data.semesters)) {
        for (const section of sections) columns.set(section.id, section.label);
        for (const [id, load] of workloadLedger(term)) {
          if (!rows.has(id)) rows.set(id, new Map());
          for (const [subject, periods] of load.bySubject) rows.get(id).set(term + '|' + subject, periods);
        }
      }
      if(target==='teacher-stats-grid'&&!byId('report-teachers').hidden){
        const department=byId('report-teacher-department').value;
        if(department)for(const [id,load] of rows){
          if(!data.teachers.some(person=>person.id===id)||![...load].some(([key,periods])=>
            periods>0&&workloadDepartment(key.slice(key.indexOf('|')+1))===department))rows.delete(id);
        }
      }
      const dutyColumns = [...columns].filter(([id]) => isAdditionalResponsibility({id}));
      const volumes = new Map(dutyColumns.map(([id]) => [id, [...rows.values()].reduce((sum, load) =>
        sum + sumValues(terms.map(term=>load.get(term+'|'+id)||0)), 0)]));
      for (const [id] of dutyColumns) columns.delete(id);
      for (const [id, label] of dutyColumns.sort(([a], [b]) =>
        compareDuties(a, volumes.get(a), b, volumes.get(b)))) columns.set(id, label);
      const table = element('table');
      const header = element('thead'), headings = element('tr');
      function addHeading(label, fullLabel) {
        const heading = element('th', label); heading.scope = 'col'; heading.title = fullLabel;
        headings.append(heading);
      }
      addHeading('Teacher', 'Teacher');
      for (const label of columns.values()) addHeading(labels[label] || label, label);
      addHeading('Total', 'Total weekly periods');
      header.append(headings); table.append(header);
      const body = element('tbody');
      for (const [id, load] of [...rows].sort(([a],[b]) => displayTeacher(a).localeCompare(displayTeacher(b)))) {
        const row = element('tr');
        const teacher = element('th', displayTeacher(id)); teacher.scope = 'row'; row.append(teacher);
        const totals=terms.map(()=>0);
        for(const key of columns.keys()){
          const values=terms.map(term=>load.get(term+'|'+key)||0);
          if(!['Break Monitor Duty','End of Day Duty'].includes(key))
            values.forEach((value,index)=>totals[index]+=value);
          row.append(element('td',values.join(' / '),values.some(Boolean)?'':'zero-load'));
        }
        row.append(element('td',totals.map((total,index)=>workloadWithDuty(total,
          load.get(terms[index]+'|Break Monitor Duty'))).join(' / '),'overview-total'));
        body.append(row);
      }
      table.append(body);
      byId(target).replaceChildren(table);
      if (target === 'teacher-stats-grid') {
        table.createCaption().textContent='Weekly periods by teacher and subject · '+semesterOrder(terms,data.structure);
        const active=new Set(data.teachers.filter(teacher=>rows.has(teacher.id)).map(teacher=>teacher.id));
        const staffed=terms.map(term=>[...rows].filter(([id,load])=>active.has(id)&&
          [...load.keys()].some(key=>key.startsWith(term+'|'))).length);
        byId('teacher-stats-summary').replaceChildren(workforceTable('Roster and assignments',
          ['Measure',...terms.map(term=>semesterName(term,data.structure))],[
            ['Active teachers',...terms.map(()=>active.size)],
            ['Active teachers with allocations',...staffed],
            ['Active teachers without allocations',...staffed.map(count=>active.size-count)]
          ]));
        const contact=element('section',undefined,'portal-display');
        contact.append(element('h3','Teaching + Other Contact by teacher'),workforceChart(
          'Weekly contact periods',semesterSeries(terms,data.structure),[...rows].map(([id,load])=>[displayTeacher(id),
            terms.map(term=>sumValues([...columns.keys()].filter(key=>isWorkforceTeaching(key)||isWorkloadOtherContact(key))
              .map(key=>load.get(term+'|'+key)||0)))]).sort((a,b)=>Math.max(...b[1])-Math.max(...a[1]))));
        byId('teacher-stats-summary').append(contact);
      }
    }
    function teachingGroupKey(section,group) {
      const subject=section.id;
      if(group.subjectGroup)return JSON.stringify([group.grade,subject,group.name.trim().toLowerCase()]);
      const separate=/^(PE|Drama|Music|Maths Enriched|Maths Essential)$/.test(subject)||
        (subject==='Visual Art'&&group.grade>6);
      const members=(group.members||[group.name]).map(name=>
        groupDisplayName(subject,{grade:group.grade,name}).trim().toLowerCase()).sort();
      return JSON.stringify([group.grade,separate?subject:'',members]);
    }
    function renderTeacherWorkloadSummary() {
      const summary=byId('teacher-workload-summary');
      const weekly=byId('report-workload-view').value==='week';
      summary.hidden=weekly;
      const weeklyPanel=byId('teacher-weekly-workload');
      if(weeklyPanel)weeklyPanel.hidden=!weekly;
      const filters=byId('report-teacher-filters');
      if(filters)filters.hidden=weekly;
      if(weekly) {
        byId('report-teacher-schedule').hidden=true;
        loadWeeklyStaffWorkload();
        return;
      }
      const filter=byId('report-teacher-department'), selectedDepartment=filter.value;
      const teacherFilter=byId('report-department-teacher'), selectedTeacher=teacherFilter.value;
      byId('report-teacher-choice').hidden=true;
      if(!data?.semesters){
        filter.replaceChildren();
        filter.disabled=true;
        summary.replaceChildren(element('p','This school year has no allocation plan yet.'));
        return;
      }
      const departments=[...new Map(Object.values(data.semesters).flat().filter(section=>
        isWorkforceTeaching(section.id)||isWorkloadOtherContact(section.id)||section.id==='Break Monitor Duty')
        .map(section=>[workloadDepartment(section.id),section.breakDuty?'Break Duty':
          section.id.startsWith('Maths ')?'Maths':section.label])).entries()]
        .sort(([,a],[,b])=>a.localeCompare(b));
      setOptions(filter,departments.map(([id,name])=>({id,name})),
        departments.some(([id])=>id===selectedDepartment)?selectedDepartment:'','All departments');
      const department=filter.value;
      const metrics = {teaching:0, life:0, breaks:0, pickup:0, other:0,
        bySubject:new Map(), subjects:new Set(), groups:new Set(), grades:new Set()};
      const termIds=activeAllocationTerms();
      const termLoads = termIds.map(term => workloadLedger(term));
      const departmentLoad = load => [...(load?.bySubject || [])].reduce((sum,[id,periods]) =>
        sum + (workloadDepartment(id) === department ? periods : 0), 0);
      const rows = new Map(data.teachers.map(({id}) => [id, Object.fromEntries(termIds.map((term,index) => {
        const load = termLoads[index].get(teacherKey(id));
        return [term, {...(load || metrics), departmentPeriods:departmentLoad(load)}];
      }))]));
      const departmentRows=[...rows].filter(([,row])=>!department||termIds.some(term=>row[term].departmentPeriods))
        .sort(([a],[b])=>displayTeacher(a).localeCompare(displayTeacher(b)));
      const teacherOptions=department?departmentRows.map(([id])=>({id,name:displayTeacher(id)})):[];
      setOptions(teacherFilter,teacherOptions,
        teacherOptions.some(({id})=>id===selectedTeacher)?selectedTeacher:'','All teachers');
      teacherFilter.disabled=busy||!teacherOptions.length;
      byId('report-teacher-choice').hidden=!department;
      const responsibilities=new Map(Object.values(data.semesters).flat()
        .filter(section=>workloadKind(section)==='other')
        .map(section=>[section.id, section.label]));
      const isContact=section=>['teaching','life'].includes(workloadKind(section));
      const isDuty=section=>['breaks','pickup'].includes(workloadKind(section));
      const columns=[
        ...(department?[{label:departments.find(([id])=>id===department)[1]+' Periods',
          value:load=>load.departmentPeriods, matches:section=>workloadDepartment(section.id)===department}]:[]),
        {label:'Weekly Teaching',value:load=>load.teaching,matches:section=>isWorkforceTeaching(section.id)},
        {label:'Life Skills',value:load=>load.life,matches:section=>workloadKind(section)==='life'},
        {label:'Duties',value:load=>load.breaks*2+load.pickup,matches:isDuty},
        {label:'Total Scheduled Contact',value:allocationContactPeriods,matches:isContact},
        {label:'Total Scheduled',value:allocationScheduledPeriods},
        ...[...responsibilities].sort(([,a],[,b])=>a.localeCompare(b)).map(([id,label])=>({
          label,value:load=>load.bySubject.get(id)||0,matches:section=>section.id===id
        })),
        {label:'Subjects Taught',value:load=>load.subjects.size,matches:section=>isWorkforceTeaching(section.id)},
        {label:'Classes Or Groups Taught',value:load=>load.groups.size,matches:section=>isWorkforceTeaching(section.id)},
        {label:'Grade Levels Taught',value:load=>load.grades.size,matches:section=>isWorkforceTeaching(section.id)}
      ];
      const table=workforceTable('Weekly Staff Workload · '+termIds.map(allocationTermLabel).join(' / '),
        ['Teacher',...columns.map(({label})=>label)],
        departmentRows.map(([id,loads])=>[displayTeacher(id),
          ...columns.map(({value})=>termIds.map(term=>value(loads[term])).join(' / '))]));
      [...table.querySelectorAll('tbody tr')].forEach((row,index)=>{
        const [id]=departmentRows[index], name=displayTeacher(id);
        for(const [column,cell] of [...row.cells].entries()){
          const metric=columns[column-1], measure=metric?.label||'Teacher', value=cell.textContent;
          linkReportFigure(cell,name+' · '+measure,()=>{
            const sources=termIds.flatMap(term=>data.semesters[term].flatMap(section=>{
              if(metric?.matches&&!metric.matches(section))return [];
              const groups=overviewGroups(section,term).filter(group=>
                (isDuty(section)||group.periods>0)&&group.assigned.some(person=>teacherKey(person)===teacherKey(id)));
              return groups.length?[{section,term,groups}]:[];
            }));
            const details=[...sources.map(({section,term,groups})=>'Sem '+term.slice(1)+' · '+section.label+' · '+
              (isDuty(section)?groups.length+' duties':sumValues(groups.map(group=>group.periods))+' periods')+' · '+groups.map(group=>
                (group.grade?'G'+group.grade+' ':'')+groupDisplayName(section.id,group)).join(', '))];
            showGridIssue(name+' · '+measure,[column?value+' ('+termIds.map(allocationTermLabel).join(' / ')+').' :'Saved teacher record.',...details],[
              ['Open teacher record',()=>{showPage('teachers');renderTeacherRecordFlags();const field=byId('teacher-list');
                field.value=id;field.dispatchEvent(new Event('change'));byId('teacher-name').focus();}],
              ...sources.map(({section,term})=>['Open '+section.label+' · Sem '+term.slice(1),
                ()=>openScenarioSource('Classes',{year:allocationYear,subject:section.id,term})])
            ]);
          });
        }
      });
      summary.replaceChildren(element('p','Figures use the saved weekly allocations. Duties shows the number of breaks and pickups. Each counts as half a period in Total Scheduled. Total Scheduled Contact is Teaching plus Life Skills.'),table);
    }
    let weeklyStaffRequest=0;
    const weekDate=byId('weekly-workload-date');
    weekDate.value=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Riyadh'}).format(new Date());
    byId('report-workload-view').onchange=()=>{
      byId('teacher-stats').hidden=byId('report-workload-view').value==='week'||!data?.semesters;
      renderTeacherWorkloadSummary();
    };
    byId('weekly-workload-term').onchange=weekDate.onchange=loadWeeklyStaffWorkload;
    for(const [id,offset] of [['weekly-workload-prev',-7],['weekly-workload-next',7]]) {
      byId(id).onclick=()=>{
        if(!weekDate.value)return;
        const day=new Date(weekDate.value+'T00:00:00Z');
        day.setUTCDate(day.getUTCDate()+offset);
        weekDate.value=day.toISOString().slice(0,10);
        loadWeeklyStaffWorkload();
      };
    }
    async function loadWeeklyStaffWorkload() {
      const request=++weeklyStaffRequest, year=allocationYear;
      const term=byId('weekly-workload-term').value;
      const grid=byId('weekly-workload-grid'), status=byId('weekly-workload-status');
      grid.replaceChildren();
      if(!data?.semesters||!weekDate.value) {
        status.textContent=data?.semesters?'Choose a date in the week.':'This school year has no allocation plan yet.';
        return;
      }
      status.textContent='Loading weekly workload…';
      try {
        const result=await new Promise((resolve,reject)=>google.script.run
          .withSuccessHandler(resolve).withFailureHandler(reject).getWeeklyStaffWorkload(year,term,weekDate.value));
        if(request!==weeklyStaffRequest||year!==allocationYear)return;
        const base=workloadLedger(term), sections=data.semesters[term];
        const other=sections.filter(section=>workloadKind(section)==='other');
        const labels=new Map(other.flatMap(section=>[section.id,section.label,...section.groups.map(group=>group.name)]
          .filter(name=>name&&name!=='—').map(name=>[name.trim().toLowerCase(),section.id])));
        const dated=new Map(result.rows.map(row=>[row.id,row]));
        const staff=new Map(data.teachers.map(person=>[person.id,person.name]));
        for(const row of result.rows)if(!staff.has(row.id))staff.set(row.id,row.name);
        const people=[...staff].sort(([,a],[,b])=>a.localeCompare(b));
        const showCover=value=>result.coverAvailable?value:'—';
        const table=workforceTable('Sunday '+result.week+' To Thursday '+result.end,
          ['Staff','Weekly Teaching','Life Skills','Lessons Missed','Lesson Cover Taken','Break Duties',
            'Pickup Duties','Duty Cover Taken','Total Contact For Week','Total Work For Week',
            ...other.map(section=>section.label),'Other Timetabled Work'],people.map(([id,name])=>{
            const plan=base.get(teacherKey(id)), row=dated.get(id);
            const responsibilities=new Map();
            let teaching=0, life=0, unclassified=0;
            if(result.timetable) {
              for(const {title,contact} of row?.byTitle||[]) {
                const key=title.trim().toLowerCase(), responsibility=labels.get(key);
                if(responsibility)responsibilities.set(responsibility,(responsibilities.get(responsibility)||0)+1);
                else if(key==='life skills')life++;
                else if(contact)teaching++;
                else unclassified++;
              }
            } else {
              teaching=plan?.teaching||0;
              life=plan?.life||0;
              for(const {id} of other)responsibilities.set(id,plan?.bySubject.get(id)||0);
            }
            const missed=row?.missed||0, cover=row?.cover||0, breaks=row?.breaks||0, pickup=row?.pickup||0;
            const dutyCover=row?.dutyCover||0;
            const contact=Math.max(0,teaching+life-missed)+cover;
            const total=contact+(breaks+pickup+dutyCover)*.5+sumValues([...responsibilities.values()])+unclassified;
            return [name,teaching,life,showCover(missed),showCover(cover),breaks,pickup,showCover(dutyCover),
              contact,total,...other.map(({id})=>responsibilities.get(id)||0),unclassified];
          }));
        status.textContent=(result.timetable?'Published timetable for this week.':'Showing semester allocations because this week has no published timetable.')+
          ' '+result.dutyStatus+'. '+(result.coverAvailable?'Cover totals use confirmed assignments.':'Cover records are unavailable for this week.');
        [...table.querySelectorAll('tbody tr')].forEach((tr,index)=>{
          const [id,name]=people[index], row=dated.get(id);
          if(row?.records.length)linkReportFigure(tr.cells[0],name+' · Weekly Details',()=>showGridIssue(name+' · Weekly Details',
            row.records.map(({kind,date,period,label})=>[kind,date,period&&'P'+period,label].filter(Boolean).join(' · ')),
            [['Open Cover',()=>siteGo('cover')],...row.records.filter(record=>record.key).map(record=>[
              'Open '+record.date+' · P'+record.period+' Cover',
              ()=>openCoverReportRecord({date:record.date,recordKey:record.key},Number(term.slice(1)))
            ])]));
        });
        grid.replaceChildren(element('p','Missed lessons reduce contact. Confirmed lesson cover adds to contact. Breaks, pickup and duty cover count as half a period in Total Work.','muted'),table);
      } catch(error) {
        if(request===weeklyStaffRequest)status.textContent=error.message;
      }
    }
    let teacherScheduleRequest=0;
    function loadReportTeacherSchedule() {
      const request=++teacherScheduleRequest;
      const section=byId('report-teacher-schedule'), grid=byId('report-teacher-schedule-grid');
      const status=byId('report-teacher-schedule-status');
      const id=byId('report-department-teacher').value;
      section.hidden=!data?.semesters||!id||byId('report-teachers').hidden;
      grid.replaceChildren();
      status.textContent='';
      if(section.hidden)return;
      const name=displayTeacher(id);
      byId('report-teacher-schedule-title').textContent=name+' · Weekly timetable';
      loadTeacherWeek({id,name,term:byId('report-teacher-term').value,grid,status,
        isCurrent:()=>request===teacherScheduleRequest});
    }
    function loadTeacherWeek({id,name,term,grid,status,isCurrent=()=>true}){
      status.textContent='Loading timetable…';
      google.script.run.withSuccessHandler(draft=>{
        if(!grid.isConnected||!isCurrent())return;
        const teacher=draft.catalog.teachers.find(person=>person.id===id);
        const entries=draft.entries.filter(entry=>entry.teachers.includes(teacher?.name||name));
        const days=scheduleOrder(draft.setup);
        const schedules=days.map(day=>scheduleBlocks(draft.setup,day).filter(block=>block.type!=='transition'));
        const bySlot=new Map();
        const slotKey=(day,block)=>day+'|'+block.id;
        const roomNames=new Map(draft.catalog.rooms.map(room=>[room.id,room.name]));
        for(const entry of entries){
          if(entry.day===null)continue;
          const periods=(schedules[days.findIndex(day=>day.weekday===entry.day)]||[])
            .filter(block=>block.type==='period');
          const start=periods.findIndex(block=>block.id===entry.start);
          if(start<0)continue;
          const label=[entry.title,...entry.groups.map(group=>currentMathsGroupLabel(entry.title,group,allocationYear)),
            roomNames.get(entry.roomId)].filter(Boolean).join(' · ');
          for(const block of periods.slice(start,start+entry.length)){
            const key=slotKey(entry.day,block);
            bySlot.set(key,[bySlot.get(key),label].filter(Boolean).join(' / '));
          }
        }
        for(const duty of draft.catalog.breakDuties){
          if(!duty.assigned.includes(id))continue;
          const breaks=schedules[days.findIndex(day=>day.weekday===duty.day)]?.filter(block=>block.type==='break');
          const block=breaks?.[duty.number-1];
          const location=duty.locations?.find(item=>item.teacher===id);
          if(block)bySlot.set(slotKey(duty.day,block),location?'Break duty · '+location.name:'Break duty');
        }
        const shape=[...schedules].sort((a,b)=>b.length-a.length)[0]||[];
        const slots=new Map(shape.map(block=>[block.id,block.label]));
        for(const blocks of schedules)for(const block of blocks)if(!slots.has(block.id))slots.set(block.id,block.label);
        const rows=[...slots].map(([blockId,label])=>[label,...schedules.map((blocks,index)=>{
          const block=blocks.find(item=>item.id===blockId);
          if(!block)return '—';
          return bySlot.get(slotKey(days[index].weekday,block))||'';
        })]);
        grid.replaceChildren(workforceTable('Saved weekly timetable',['Period or break',...days.map(day=>scheduleDays[day.weekday])],rows));
        const unplaced=entries.filter(entry=>entry.day===null).reduce((sum,entry)=>sum+entry.length,0);
        status.textContent=!draft.entries.length?'No lessons have been saved for this year and semester.':
          unplaced?unplaced+' periods still need a time.':bySlot.size?'':'No scheduled lessons or duties for this teacher.';
      }).withFailureHandler(error=>{
        if(grid.isConnected&&isCurrent())status.textContent=error.message;
      }).getScheduleDraft(allocationYear,term);
    }
    function overviewGroups(section,term){
      const plans=new Map([6,7,8].map(grade=>[grade,
        data.subjectGroups?.[subjectGroupsKey(term,section.id,grade)]]).filter(([,plan])=>plan?.active));
      return [...section.groups.filter(group=>!plans.has(group.grade)),
        ...[...plans].flatMap(([grade,plan])=>plan.groups.map(group=>({
          ...group,grade,subjectGroup:true,assigned:group.teacher?[group.teacher]:[]
        })))];
    }
    function workforceTable(title, headers, rows) {
      const wrap = element('div', undefined, 'workforce-table');
      const table = element('table');
      table.createCaption().textContent = title;
      const header = table.createTHead().insertRow();
      for (const label of headers) {
        const th = element('th', label);
        th.scope = 'col';
        header.append(th);
      }
      const body = table.createTBody();
      for (const values of rows) {
        const row = body.insertRow();
        for (const value of values) row.append(element('td', value));
      }
      wrap.append(table);
      return wrap;
    }
    function workforceYearLabel(year) {
      return year + '–' + String(year + 1).slice(-2);
    }
    function workforceTotals(year, term) {
      return year.subjects.reduce((totals, subject) => {
        if (!isAdditionalResponsibility({id: subject.name, breakDuty: subject.name === 'Break Monitor Duty'})) {
          totals.periods += subject[term]?.periods || 0;
          totals.open += subject[term]?.open || 0;
        }
        return totals;
      }, {periods: 0, open: 0});
    }
    function workforceHireType(year,teacher) {
      const post=year.posts.find(post=>post.teacher===teacher.id&&post.status!=='excluded');
      return post?.kind==='replacement'?'Backfill':post?.kind==='expansion'?'Expansion':'Unclassified';
    }
    function workforceStaffing(year, term) {
      const {periods, open} = workforceTotals(year, term);
      const teaching = teacher => Object.entries(teacher[term]||{})
        .filter(([id]) => isWorkforceTeaching(id)).reduce((total, [, value]) => total + value, 0);
      const hasLoad = teacher => Object.values(teacher[term]||{}).some(value => value > 0);
      const hires = year.teachers.filter(teacher => teacher.active&&
        (teacher.newHire||workforceHireType(year,teacher)!=='Unclassified')&&hasLoad(teacher));
      const existing = year.teachers.filter(teacher=>teacher.active&&!teacher.newHire&&
        workforceHireType(year,teacher)==='Unclassified');
      const existingStaffed = existing.filter(hasLoad).length;
      const existingTeaching = existing.reduce((total, teacher) => total + teaching(teacher), 0);
      const replacementTeaching = hires.filter(teacher => workforceHireType(year,teacher) === 'Backfill')
        .reduce((total, teacher) => total + teaching(teacher), 0);
      const expansionTeaching = hires.filter(teacher => workforceHireType(year,teacher) === 'Expansion')
        .reduce((total, teacher) => total + teaching(teacher), 0);
      const unclassifiedTeaching=hires.filter(teacher=>workforceHireType(year,teacher)==='Unclassified')
        .reduce((total,teacher)=>total+teaching(teacher),0);
      return {periods, open, hires, existingStaffed, existingTeaching, replacementTeaching, expansionTeaching,unclassifiedTeaching};
    }
    function workforceChart(title, series, rows, scale) {
      const chart = element('section', undefined, 'workforce-chart');
      chart.append(element('h3', title));
      if (!rows.length) {
        chart.append(element('p', 'No assignments yet.', 'muted'));
        return chart;
      }
      const max = scale || Math.max(1, ...rows.map(([, values]) => Math.max(...values)));
      for (const [label, values] of rows) {
        const row = element('div', undefined, 'workforce-chart-row');
        const bars = element('div', undefined, 'workforce-bar-pair');
        bars.setAttribute('aria-hidden', 'true');
        values.forEach((value, index) => {
          const segment = element('span');
          segment.style.width = (100 * value / max) + '%';
          segment.style.setProperty('--series-color', series[index][1]);
          const track = element('div', undefined, 'workforce-bar');
          track.append(segment);
          bars.append(track);
        });
        row.append(element('span', label), bars, element('strong', values.map(value=>value??'—').join(' / ')));
        chart.append(row);
      }
      const legend = element('div', undefined, 'workforce-legend');
      for (const [label, color] of series) {
        const item = element('span');
        const key = element('span', undefined, 'workforce-key');
        key.style.setProperty('--series-color', color);
        item.append(key, document.createTextNode(label));
        legend.append(item);
      }
      chart.append(legend);
      return chart;
    }
    function openAnalyticsInput(title,key,previous,definitions,read,refresh,defaults={}){
      const dialog=byId('analytics-input-dialog'), form=byId('analytics-input-form');
      const values=previous!==null&&typeof previous==='object'?previous:{value:previous};
      const fields=definitions.map(({name,label,options,...attributes})=>{
        const wrapper=element('label',label+' ');
        const field=element(options?'select':'input');
        field.name=name;
        Object.assign(field,attributes);
        if(options) for(const [value,label] of options) field.add(new Option(label,value));
        field.value=values[name]??defaults[name]??'';
        wrapper.append(field);
        return wrapper;
      });
      byId('analytics-input-title').textContent=title;
      byId('analytics-input-fields').replaceChildren(...fields);
      const status=byId('analytics-input-status'),submit=form.querySelector('[type=submit]');
      status.textContent='';submit.disabled=false;
      byId('analytics-input-cancel').onclick=()=>dialog.close();
      form.onsubmit=event=>{
        event.preventDefault();
        let value;
        try {value=read(Object.fromEntries(new FormData(form)));}
        catch(error){status.textContent=error.message;return;}
        submit.disabled=true;
        google.script.run.withSuccessHandler(()=>{dialog.close();refresh();})
          .withFailureHandler(error=>{submit.disabled=false;status.textContent=error.message;})
          .saveAnalyticsInput(key,value,previous??null);
      };
      dialog.showModal();
    }
    function editNumber(label,key,value,max,refresh,step=1,min=0){
      openAnalyticsInput(label,key,value,[{name:'value',label:'Value',type:'number',min,max,step}],
        fields=>fields.value===''?null:Number(fields.value),refresh);
    }
    function staffingWaterfall(base,departures,replacements,growth){
      const chart=element('section',undefined,'workforce-chart');
      chart.append(element('h3','How the Middle School staff count changes'));
      const final=base-departures+replacements+growth, max=Math.max(1,base,final);
      const rows=[
        ['Current roster',0,base,String(base),'#146557'],
        ['Departures and transfers',base-departures,departures,'−'+departures,'#bd792f'],
        ['Replacements',base-departures,replacements,'+'+replacements,'#3b72ab'],
        ['Expansion posts',base-departures+replacements,growth,'+'+growth,'#7960a8'],
        ['After requested and approved posts',0,final,String(final),'#146557']
      ];
      for(const [label,start,value,number,color] of rows){
        const row=element('div',undefined,'workforce-chart-row');
        const track=element('div',undefined,'workforce-bar'),bar=element('span');
        bar.style.marginLeft=100*start/max+'%';bar.style.width=100*value/max+'%';
        bar.style.setProperty('--series-color',color);
        track.append(bar);row.append(element('span',label),track,element('strong',number));chart.append(row);
      }
      return chart;
    }
    function orderedSemesterIds(structure,records){
      const ids=Object.keys(records||{});
      const configured=(structure?.terms||[]).map(term=>term.id).filter(id=>ids.includes(id));
      return [...configured,...ids.filter(id=>!configured.includes(id)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))];
    }
    const workforceTerms=(...years)=>[...new Set(years.flatMap(year=>year?.termOrder||[]))];
    const semesterName=(term,structure)=>structure?.terms?.find(item=>item.id===term)?.name||
      'Semester '+String(term).replace(/^S/,'').padStart(2,'0');
    const semesterOrder=(terms,structure)=>terms.map(term=>semesterName(term,structure)).join(' / ');
    const semesterSeries=(terms,structure)=>terms.map((term,index)=>[semesterName(term,structure),
      ['#146557','#3b72ab','#7960a8','#bd792f','#777d85'][index%5]]);
    const sumValues=values=>values.reduce((total,value)=>total+value,0);
    const contactPeriods=term=>sumValues(Object.entries(term||{})
      .filter(([id])=>isWorkforceTeaching(id)||id==='Life Skills').map(([,periods])=>periods));
    function renderWorkloadAudit(year,edit=false){
      const terms=workforceTerms(year);
      const wrapper=element('section');
      const cap=year.inputs['cap|'+year.year]??25;
      const capText=element('p','Teaching + Life Skills limit: '+cap+' weekly periods. Individual Middle School allowances override the default.','muted');
      if(edit)capText.append(document.createTextNode(' '),pill('Edit limit',false,()=>editNumber('Default contact limit','cap|'+year.year,
        year.inputs['cap|'+year.year],40,refreshWorkforce,0.5,1)));
      const active=year.teachers.filter(teacher=>teacher.active);
      const allowance=(teacher,term)=>year.inputs['allowance|'+year.year+'|'+term+'|'+teacher.id]??cap;
      const loads=terms.map(term=>active.map(teacher=>contactPeriods(teacher[term])).sort((a,b)=>a-b));
      const median=values=>values.length?(values[Math.floor((values.length-1)/2)]+values[Math.floor(values.length/2)])/2:0;
      const summary=workforceTable('How teaching is spread across the team',['Measure',...terms.map(term=>semesterName(term,year.structure))],[
        ['Median',...loads.map(median)],['Highest',...loads.map(load=>load.at(-1)??0)],
        ['0 periods',...loads.map(load=>load.filter(value=>value===0).length)],
        ...[['Below',value=>value<0],['At',value=>value===0],['Above',value=>value>0]].map(([label,check])=>[
          label+' individual limit (teachers)',...terms.map(term=>active.filter(teacher=>
            contactPeriods(teacher[term])>0&&check(contactPeriods(teacher[term])-allowance(teacher,term))).length)
        ])
      ]);
      const rows=active.map(teacher=>[teacher.name,...terms.flatMap(term=>{
        const contact=contactPeriods(teacher[term]),max=allowance(teacher,term);
        return [contact,max,Math.max(0,contact-max),sumValues(Object.values(teacher[term]||{}))];
      }),year.inputs['fte|'+year.year+'|'+teacher.id]??'—','']);
      const table=workforceTable('Teaching and other duties by teacher',
        ['Teacher',...terms.flatMap(term=>['Contact','Limit','Over','Scheduled total'].map(label=>term+' '+label)),
          'Middle School FTE','Inputs'],rows);
      [...table.querySelectorAll('tbody tr')].forEach((row,index)=>{
        const {id,name}=active[index],fte='fte|'+year.year+'|'+id;
        for(const term of edit?terms:[]){
          const key='allowance|'+year.year+'|'+term+'|'+id;
          row.lastElementChild.append(pill(term+' limit',false,()=>editNumber(name+' · '+term+' contact allowance',key,year.inputs[key],40,refreshWorkforce,0.5)));
        }
        if(edit)row.lastElementChild.append(pill('FTE',false,()=>editNumber(name+' · Middle School FTE',fte,year.inputs[fte],1,refreshWorkforce,0.01)));
        for(const column of terms.map((_,index)=>3+4*index)) if(Number(row.cells[column].textContent)>0) row.cells[column].className='issue';
      });
      const chart=workforceChart('Teaching + Life Skills by teacher',semesterSeries(terms,year.structure),active.map(teacher=>[
        teacher.name,terms.map(term=>contactPeriods(teacher[term]))]).sort((a,b)=>Math.max(...b[1])-Math.max(...a[1])));
      const chartPanel=element('section',undefined,'portal-display');chartPanel.append(element('h3','Teacher workload bars'),chart);
      wrapper.append(capText,...(edit?[]:[summary,chartPanel]),table);
      return wrapper;
    }
    function workforceCoveragePies(projection, proposedLabel, semesters) {
      const chart = element('section', undefined, 'workforce-chart');
      chart.append(element('h3', 'Who covers ' + proposedLabel + ' teaching?'));
      const pies = element('div', undefined, 'workforce-pies');
      const labels = ['Current staff', 'Replacements', 'Expansion hires', 'Unassigned','Hires without a linked post'];
      const colors = ['#146557', '#3b72ab', '#7960a8', '#bd792f','#777d85'];
      projection.forEach(({existingTeaching, replacementTeaching, expansionTeaching, open,unclassifiedTeaching}, index) => {
        const values = [existingTeaching, replacementTeaching, expansionTeaching, open,unclassifiedTeaching];
        const total = values.reduce((sum, value) => sum + value, 0);
        let offset = 0;
        const segments = values.map((value, series) => {
          const start = offset;
          offset += total ? value / total * 100 : 0;
          return colors[series] + ' ' + start + '% ' + offset + '%';
        });
        const figure = element('figure');
        const pie = element('div', undefined, 'workforce-pie');
        pie.setAttribute('aria-hidden', 'true');
        pie.style.background = total ? 'conic-gradient(' + segments.join(',') + ')' : '#ecf3f1';
        const legend = element('ul');
        values.forEach((value, series) => {
          const item = element('li');
          const key = element('span', undefined, 'workforce-key');
          key.style.setProperty('--series-color', colors[series]);
          item.append(key, document.createTextNode(labels[series] + ' ' + value +
            (total ? ' (' + Math.round(value / total * 100) + '%)' : '')));
          legend.append(item);
        });
        figure.append(element('figcaption', semesters[index][0]), pie, legend);
        pies.append(figure);
      });
      chart.append(pies);
      return chart;
    }
    function staffCapacityBySubject(teachers, courses, demand) {
      const source=0, sink=1, teacherStart=2, courseStart=teacherStart+teachers.length;
      const edges=Array.from({length:courseStart+courses.length},()=>[]);
      const connect=(from,to,capacity)=>{
        const forward={to,capacity,reverse:edges[to].length};
        edges[from].push(forward);
        edges[to].push({to:from,capacity:0,reverse:edges[from].length-1});
        return forward;
      };
      teachers.forEach((teacher,index)=>{
        const node=teacherStart+index;
        connect(source,node,teacher.capacity);
        courses.forEach((course,j)=>{
          if(teacher.subjects.has(course))connect(node,courseStart+j,teacher.capacity);
        });
      });
      const fill=()=>{
        while(true){
          const path=new Map([[source,null]]),queue=[source];
          for(let i=0;i<queue.length&&!path.has(sink);i++){
            const from=queue[i];
            for(const edge of edges[from])if(edge.capacity>0&&!path.has(edge.to)){
              path.set(edge.to,{from,edge});
              queue.push(edge.to);
            }
          }
          if(!path.has(sink))return;
          let amount=Infinity;
          for(let node=sink;node!==source;){
            const {from,edge}=path.get(node);amount=Math.min(amount,edge.capacity);node=from;
          }
          for(let node=sink;node!==source;){
            const {from,edge}=path.get(node);
            edge.capacity-=amount;edges[node][edge.reverse].capacity+=amount;node=from;
          }
        }
      };
      const outlets=new Map();
      courses.forEach((course,index)=>{
        outlets.set(course,connect(courseStart+index,sink,demand.get(course)||0));
        if(course==='Life Skills')fill();
      });
      fill();
      return new Map([...outlets].map(([course,edge])=>[course,edge.capacity]));
    }

    function staffingRequirementTerm(current, proposed, term, cap) {
      const contact=group=>group.grade&&(isWorkforceTeaching(group.subject)||group.subject==='Life Skills');
      const baseline=current.gradeCoverage.filter(group=>group.term===term&&contact(group));
      const plan=proposed.gradeCoverage.filter(group=>group.term===term&&contact(group));
      const plannedActive=new Set(proposed.teachers.filter(teacher=>teacher.active).map(teacher=>teacher.id));
      const baselineIds=new Set(current.teachers.filter(teacher=>teacher.active&&!teacher.newHire).map(teacher=>teacher.id));
      const exits=new Set(proposed.posts.map(post=>post.replaces).filter(Boolean));
      const returning=current.teachers.filter(teacher=>baselineIds.has(teacher.id)&&plannedActive.has(teacher.id)&&!exits.has(teacher.id));
      const returningIds=new Set(returning.map(teacher=>teacher.id));
      const baselineActive=new Set(current.teachers.filter(teacher=>teacher.active).map(teacher=>teacher.id));
      const courses=[...new Set([...baseline,...plan].map(group=>group.subject))]
        .sort((a,b)=>Number(b==='Life Skills')-Number(a==='Life Skills')||a.localeCompare(b));
      const teachers=returning.map(teacher=>({
        capacity:proposed.inputs['allowance|'+proposed.year+'|'+term+'|'+teacher.id]??cap,
        subjects:new Set([...Object.keys(teacher[term]||{}),
          ...plan.filter(group=>group.assignedIds.includes(teacher.id)).map(group=>group.subject)])
      }));
      const demand=new Map(courses.map(course=>[course,plan.filter(group=>group.subject===course)
        .reduce((sum,group)=>sum+group.periods,0)]));
      const gaps=staffCapacityBySubject(teachers,courses,demand);
      return new Map(courses.map(course=>{
        const first=baseline.filter(group=>group.subject===course),second=plan.filter(group=>group.subject===course);
        const periods=groups=>groups.reduce((sum,group)=>sum+group.periods,0);
        const toReplace=first.filter(group=>group.assignedIds.some(id=>baselineActive.has(id))&&
          !group.assignedIds.some(id=>returningIds.has(id)));
        const newStaff=second.filter(group=>group.assignedIds.some(id=>plannedActive.has(id))&&
          !group.assignedIds.some(id=>returningIds.has(id)));
        return [course,{baseline:periods(first),baselineOpen:first.reduce((sum,group)=>sum+group.missing,0),
          demand:demand.get(course),replacement:periods(toReplace),gap:gaps.get(course),
          open:second.reduce((sum,group)=>sum+group.missing,0),plannedCover:periods(newStaff)}];
      }));
    }

    function renderWorkforceRequirements() {
      const area=byId('workforce-requirements');
      const proposed=workforceYears.find(item=>item.year===Math.max(2027,workforceYear));
      const current=workforceYears.find(item=>item.year===proposed?.year-1);
      if(!current?.active||!proposed?.active){
        area.replaceChildren(element('p','Set up both school years in Classes to compare staffing demand.','muted'));
        return;
      }
      const cap=proposed.inputs['cap|'+proposed.year]??25;
      const terms=workforceTerms(current,proposed);
      const results=terms.map(term=>staffingRequirementTerm(current,proposed,term,cap));
      const courses=[...new Set(results.flatMap(result=>[...result.keys()]))].sort((a,b)=>
        Number(a==='Life Skills')-Number(b==='Life Skills')||a.localeCompare(b));
      const measures=(course,key)=>results.map(result=>result.get(course)?.[key]||0);
      const pair=values=>values.join(' / ');
      const rows=courses.map(course=>{
        const currentPeriods=measures(course,'baseline'),required=measures(course,'demand'),gap=measures(course,'gap');
        return [course,pair(currentPeriods),pair(measures(course,'baselineOpen')),pair(required),
          pair(required.map((value,i)=>value-currentPeriods[i])),pair(measures(course,'replacement')),
          pair(required.map((value,i)=>value-gap[i])),pair(gap),
          course==='Life Skills'?'Current staff':Math.ceil(Math.max(...gap)/cap),
          pair(measures(course,'plannedCover')),pair(measures(course,'open'))];
      });
      const table=workforceTable('Staffing needs · '+semesterOrder(terms,proposed.structure),
        ['Subject','Baseline periods','Baseline unassigned','Next year needs','Change in demand','Periods to replace',
          'Returning staff can cover','Gap before hires','Estimated posts','Assigned beyond returning staff','Still unassigned'],rows);
      [...table.querySelectorAll('tbody tr')].forEach((row,i)=>{
        if(measures(courses[i],'gap').some(Boolean))row.cells[7].className='issue';
        if(measures(courses[i],'open').some(Boolean))row.cells[10].className='issue';
      });
      const heading=element('h3',workforceYearLabel(current.year)+' → '+workforceYearLabel(proposed.year));
      const nextActive=new Set(proposed.teachers.filter(teacher=>teacher.active).map(teacher=>teacher.id));
      const exits=new Set(proposed.posts.map(post=>post.replaces).filter(Boolean));
      const departures=current.teachers.filter(teacher=>teacher.active&&!teacher.newHire&&
        (exits.has(teacher.id)||!nextActive.has(teacher.id))).map(teacher=>teacher.name);
      const rosterNote=element('p','Sections by grade (6 / 7 / 8): '+current.sections.join(' / ')+' → '+
        proposed.sections.join(' / ')+(departures.length?'. Staff to replace: '+departures.join(' · '):'. No departures recorded.')+
        (departures.length?'.':''),'muted');
      const capacity=element('p','Returning staff can cover up to '+cap+
        ' teaching and Life Skills periods each, subject to individual limits. The estimate uses subjects they already teach or have been assigned in the new plan. It pools periods across grades and accounts for each teacher’s capacity once.','muted');
      capacity.append(document.createTextNode(' '),pill('Change limit',false,()=>editNumber('Default contact limit',
        'cap|'+proposed.year,proposed.inputs['cap|'+proposed.year],40,refreshWorkforce,1)));
      const gradeRow=(year,term,course,grade)=>year.gradeCoverage.filter(group=>group.term===term&&group.subject===course&&group.grade===grade);
      const grades=[...new Set([...current.sectionsByGrade,...proposed.sectionsByGrade].map(row=>row.grade))];
      const gradeRows=courses.flatMap(course=>grades.flatMap(grade=>{
        const count=(year,key)=>terms.map(term=>gradeRow(year,term,course,grade).reduce((sum,group)=>sum+group[key],0));
        const first=count(current,'periods'),second=count(proposed,'periods'),open=count(proposed,'missing');
        return first.some(Boolean)||second.some(Boolean)?[[course,grade,pair(first),pair(second),
          pair(second.map((value,i)=>value-first[i])),pair(open)]]:[];
      }));
      const detail=element('section',undefined,'portal-display');
      detail.append(element('h3','See changes and unassigned periods by grade'),workforceTable('Periods by grade',
        ['Subject','Grade','Baseline','Next year','Change','Still unassigned'],gradeRows));
      area.replaceChildren(heading,rosterNote,capacity,table,detail,element('p',
        'Estimated posts use the larger semester gap for each subject. These are period-based estimates. Class blocks and timetable availability still need checking. Placeholder teachers and requested posts do not create staffing demand.','muted'));
    }

    function renderWorkforceBrief() {
      const area = byId('workforce-brief');
      const proposed=workforceYears.find(year=>year.year===Math.max((workforceYears[0]?.year??2026)+1,workforceYear));
      const current=workforceYears.find(year=>year.year===proposed?.year-1);
      if (!current?.active||!proposed?.active) {
        byId('workforce-requests').replaceChildren(element('p','Set up the school year in Classes before adding staffing posts.','muted'));
        area.replaceChildren(element('p', 'Set up both school years in Classes to see the staffing comparison.', 'muted'));
        return;
      }
      const currentLabel = workforceYearLabel(current.year), proposedLabel = workforceYearLabel(proposed.year);
      const terms=workforceTerms(current,proposed), order=semesterOrder(terms,proposed.structure);
      const baseline = terms.map(term => workforceStaffing(current, term));
      const projection = terms.map(term => workforceStaffing(proposed, term));
      const posts=proposed.posts.filter(post=>post.status!=='excluded');
      const replacements=posts.filter(post=>post.kind==='replacement');
      const growth=posts.filter(post=>post.kind==='expansion');
      const exits=proposed.posts.filter(post=>post.replaces&&current.teachers.some(t=>t.id===post.replaces&&t.active)).length;
      const plannedHeadcount=current.headcount-exits+replacements.length+growth.length;
      const pair = values => values.join(' / ');
      const compare = (label, first, second) => [label, pair(first), pair(second),
        pair(second.map((value, index) => value - first[index]))];
      const perTerm = (label, get) => compare(label, baseline.map(get), projection.map(get));
      const staffing = workforceTable('Current versus proposed staffing',
        ['Measure', currentLabel + ' · '+order, proposedLabel + ' · '+order, 'Change · '+order], [
          ...[...new Set([...current.sectionsByGrade,...proposed.sectionsByGrade].map(row=>row.grade))].map(grade=>{
            const first=current.sectionsByGrade.find(row=>row.grade===grade)?.sections.length||0;
            const second=proposed.sectionsByGrade.find(row=>row.grade===grade)?.sections.length||0;
            return ['Grade '+grade+' sections',first,second,second-first];
          }),
          ['Total sections',sumValues(current.sections),sumValues(proposed.sections),
            sumValues(proposed.sections)-sumValues(current.sections)],
          ['Known departures and transfers','—',exits,-exits],
          ['Requested and approved backfills','—',replacements.length,'+'+replacements.length],
          ['Additional posts for expansion','—',growth.length,'+'+growth.length],
          ['Middle School headcount with requested and approved posts',current.headcount,plannedHeadcount,plannedHeadcount-current.headcount],
          ['Planner new-hire placeholder slots', current.plannedHires, proposed.plannedHires,
            proposed.plannedHires - current.plannedHires],
          ['Live planner roster including placeholders', current.headcount, proposed.headcount,
            proposed.headcount - current.headcount],
          perTerm('New hires with Middle School allocations', term => term.hires.length),
          perTerm('Teachers with Middle School allocations', term => term.existingStaffed + term.hires.length),
          perTerm('Weekly teaching periods', term => term.periods),
          perTerm('Teaching periods without a teacher', term => term.open)
        ]);
      const request = workforceTable('Staffing posts · '+proposedLabel,
        ['Post','Purpose','Courses','Status','Linked teacher',''],proposed.posts.map(post=>[
          post.title,post.kind==='replacement'?'Replacement':'Expansion',post.courses,post.status,
          proposed.teachers.find(teacher=>teacher.id===post.teacher)?.name||'Unlinked',''
        ]));
      [...request.querySelectorAll('tbody tr')].forEach((row,index)=>{
        const post=proposed.posts[index],key='post|'+proposed.year+'|'+post.id;
        row.lastElementChild.append(pill('Edit',false,()=>openAnalyticsInput(post.title,key,proposed.inputs[key],
          [{name:'status',label:'Status',options:[['requested','Requested'],['approved','Approved'],['excluded','Excluded']]},
            ...(post.id==='other'?[{name:'title',label:'Post title',type:'text',maxLength:90},
              {name:'courses',label:'Courses',type:'text',maxLength:130}]:[]),
            {name:'teacher',label:'Teacher',options:[['','Unlinked'],...proposed.teachers.filter(t=>t.active).map(t=>[t.id,t.name])]}],
          fields=>fields,refreshWorkforce,post)));
      });
      request.append(element('p',posts.filter(post=>post.status==='approved').length+' approved · '+
        posts.filter(post=>post.status==='requested').length+' requested. Finance scenarios include approved and requested posts. Each replacement offsets one departure or transfer.','muted'));
      request.append(element('p','With the posts currently listed, the Middle School goes from '+current.headcount+
        ' to '+plannedHeadcount+'. Edit the posts when the hiring plan changes.','muted'));
      const hires = proposed.teachers.filter(teacher => teacher.active&&(teacher.newHire||workforceHireType(proposed,teacher)!=='Unclassified') &&
        terms.some(term => Object.values(teacher[term]||{}).some(value => value > 0)));
      const hireLoads = hires.map(teacher => {
        const ids = new Set(terms.flatMap(term => Object.keys(teacher[term]||{}).filter(isWorkforceTeaching)));
        const type = workforceHireType(proposed,teacher);
        return [teacher.name, type, [...ids].join(', ') || '—', ...terms.map(term =>
          [...ids].reduce((sum, id) => sum + (teacher[term]?.[id] || 0), 0))];
      });
      const roles = workforceTable('Proposed hires and courses · ' + proposedLabel,
        ['Teacher', 'Purpose', 'Allocated courses', ...terms.map(term=>semesterName(term,proposed.structure)+' teaching')], hireLoads.length ? hireLoads :
          [['No new hire allocations saved','—','—',...terms.map(()=> '—')]]);
      const courses = [...new Set([...current.subjects, ...proposed.subjects].map(item => item.name))]
        .filter(isWorkforceTeaching);
      const periodsByCourse = (year, name) => terms.map(term =>
        year.subjects.find(item => item.name === name)?.[term]?.periods || 0);
      const courseTable = workforceTable('Weekly teaching periods by course',
        ['Course', currentLabel + ' · '+order, proposedLabel + ' · '+order, 'Change · '+order],
        courses.map(name => compare(name, periodsByCourse(current, name), periodsByCourse(proposed, name))));
      const departures = ['staff:15', 'staff:27'].map(id => current.teachers.find(teacher => teacher.id === id));
      const coverageRows = courses.map(name => {
        const first = periodsByCourse(current, name), second = periodsByCourse(proposed, name);
        const [karl, cezar] = departures.map(teacher => terms.map(term => teacher?.[term]?.[name] || 0));
        const change = second.map((value, index) => value - first[index]);
        const projectedCourse = proposed.subjects.find(item => item.name === name);
        const open = terms.map(term => projectedCourse?.[term]?.open || 0);
        return {name, first, second, karl, cezar, change, open,
          combined: change.map((value, index) => value + karl[index] + cezar[index])};
      });
      const coverage = workforceTable('Teaching coverage by subject · '+order,
        ['Course', 'Current', 'Projected', 'Replace Karl', 'Replace Cezar', 'Expansion change',
          'Periods to assign', 'Still unassigned'],
        coverageRows.map(row => [row.name, pair(row.first), pair(row.second), pair(row.karl), pair(row.cezar),
          pair(row.change), pair(row.combined), pair(row.open)]));
      coverage.append(element('p', 'The new Middle School PE teacher takes over Cezar’s existing periods when he moves to High School. Still unassigned reflects saved allocations in the projected year.', 'muted'));
      const charts = element('div', undefined, 'workforce-charts');
      const semesters=semesterSeries(terms,proposed.structure);
      const average = (periods, count) => count ? Math.round(periods * 10 / count) / 10 : 0;
      const hireChart = workforceChart('Periods covered by proposed new hire*', semesters,
        hireLoads.map(([name,type,,...loads])=>[name+' · '+type,loads]));
      hireChart.append(element('p', '* These are the periods currently allocated in the plan. A new hire may take over an existing teaching load, such as Karl’s, or cover additional periods the department cannot absorb. Existing and additional periods will be redistributed across the department to best fit timetable and staffing needs.', 'muted'));
      charts.append(
        workforceChart('Teaching periods', semesters,
          [[currentLabel, baseline.map(x => x.periods)], [proposedLabel, projection.map(x => x.periods)]]),
        hireChart,
        workforceCoveragePies(projection, proposedLabel, semesters),
        workforceChart('Average load on existing teachers', semesters, [
          ['Current allocations', baseline.map(x => average(x.existingTeaching, x.existingStaffed))],
          ['Current team only', projection.map((x, index) => average(x.periods, baseline[index].existingStaffed))],
          ['Proposed allocations', projection.map(x => average(x.existingTeaching, x.existingStaffed))]
        ]));
      const posted=element('section',undefined,'portal-display');
      posted.append(element('h3','Requested and approved posts'),request);
      byId('workforce-requests').replaceChildren(posted);
      area.replaceChildren(staffing,staffingWaterfall(current.headcount,exits,replacements.length,growth.length),
        charts, coverage, roles, courseTable);
    }
    let studentRequest=0, studentCategory='school';
    function openStudents(){
      const selector=byId('students-year');
      if(!selector.options.length){
        scheduleOptions(selector,timetableYears,'2026');
        selector.onchange=loadStudents;
      }
      loadStudents();
    }
    function loadStudents(afterLoad){
      const year=Number(byId('students-year').value), request=++studentRequest;
      const status=byId('students-status'),form=byId('students-form');
      const manifest=byId('students-manifest'),dialog=byId('students-edit-dialog'),editStatus=byId('students-edit-status');
      status.textContent='Loading…';form.replaceChildren();manifest.replaceChildren();
      google.script.run.withSuccessHandler(data=>{
        if(request!==studentRequest)return;
        status.textContent='';
        const projected=year>2026, record=data.record||{}, grades={}, classes={}, sections=[], gradeFlags={};
        function field(label,value,max,min=0){
          const wrap=element('label',label+' '), input=element('input');
          input.type='number';input.min=min;input.max=max;input.step=1;input.value=value??'';
          wrap.append(input);return [wrap,input];
        }
        const [totalLabel,total]=field(projected?'Projected student total':'School student total',record.total,4500);
        const totalRow=element('div',undefined,'planning-controls'), schoolFlags=element('div');
        totalRow.append(totalLabel);form.append(totalRow);
        for(const item of data.grades){
          const block=element('fieldset',undefined,'planning-section');
          block.append(element('legend','Grade '+item.grade));
          const controls=element('div',undefined,'planning-controls');
          const [gradeLabel,gradeInput]=field(projected?'Projected grade total':'Grade total',record.grades?.[item.grade],1500);
          gradeInput.setAttribute('aria-label','Grade '+item.grade+' '+(projected?'projected total':'total'));
          grades[item.grade]=gradeInput;controls.append(gradeLabel);
          if(projected){
            const [classLabel,classInput]=field('Projected classes',record.classes?.[item.grade],30,1);
            classInput.setAttribute('aria-label','Grade '+item.grade+' projected classes');
            classes[item.grade]=classInput;controls.append(classLabel);
          }
          const counts=element('div',undefined,'planning-controls');
          for(const [number,count] of item.sections){
            const [label,input]=field('Section '+number,count,500);
            input.setAttribute('aria-label','Grade '+item.grade+' Section '+number+' students');
            counts.append(label);sections.push([item.grade,number,input]);
          }
          gradeFlags[item.grade]=element('div',undefined,'planning-controls');
          block.append(controls,counts);
          form.append(block);
        }
        const actions=element('div',undefined,'choice');
        const cancel=pill('Cancel',false,()=>dialog.close());
        const save=element('button','Save enrolment','pill');save.type='submit';
        actions.append(cancel,save);form.append(actions);
        const count=input=>!input||!input.validity.valid||input.value===''?null:input.valueAsNumber;
        function resetFields(){
          const saved=data.record||{};
          total.value=saved.total??'';
          for(const [grade,input] of Object.entries(grades))input.value=saved.grades?.[grade]??'';
          for(const [grade,input] of Object.entries(classes))input.value=saved.classes?.[grade]??'';
          for(const [grade,number,input] of sections)
            input.value=data.grades.find(item=>item.grade===grade)?.sections.find(([n])=>n===number)?.[1]??'';
        }
        function openEditor(input,allGrade=false){
          const owner=input.closest('fieldset');
          for(const field of form.querySelectorAll('input')){
            field.disabled=field!==input&&!(allGrade&&owner&&owner.contains(field));
            field.closest('label').hidden=field.disabled;
          }
          for(const group of form.querySelectorAll('fieldset'))group.hidden=group!==owner;
          totalRow.hidden=input!==total;
          byId('students-edit-title').textContent=allGrade&&owner?'Edit '+owner.querySelector('legend').textContent:
            'Edit '+(input.getAttribute('aria-label')||input.closest('label').textContent.trim());
          editStatus.textContent='';
          if(!dialog.open)dialog.showModal();
          input.focus();
        }
        function renderManifest(){
          const school=element('div',undefined,'planning-controls');
          school.append(element('strong',(projected?'Projected school total':'School total')+': '+(count(total)??'—')));
          school.append(count(total)===null?
            gridIssueButton('Set school total','Set school total',()=>openEditor(total)):
            pill('Edit',false,()=>openEditor(total)));
          const schoolPane=element('section');
          schoolPane.append(school,schoolFlags);
          const studentMenuAnchor=element('div');
          const categories=[['school','School total',schoolPane]];
          manifest.replaceChildren(studentMenuAnchor,schoolPane);
          for(const {grade} of data.grades){
            const rows=[{label:'Grade '+grade+' total',input:grades[grade],allGrade:true},
              ...(projected?[{label:'Projected classes',input:classes[grade]}]:[]),
              ...sections.filter(([g])=>g===grade).map(([,number,input])=>({label:'Section '+number,input}))];
            const table=workforceTable('Grade '+grade,['Record','Count','Edit'],
              rows.map(({label,input})=>[label,count(input)??'','']));
            [...table.querySelectorAll('tbody tr')].forEach((row,index)=>{
              const {label,input,allGrade}=rows[index];
              const name=label.startsWith('Grade ')?label:'Grade '+grade+' '+label;
              const edit=pill('Edit',false,()=>openEditor(input,allGrade));
              edit.setAttribute('aria-label','Edit '+name);
              row.cells[2].replaceChildren(edit);
              if(count(input)===null){
                const caption=allGrade?'Set grade headcount':label==='Projected classes'?'Set projected classes':'Set class headcount';
                row.cells[1].replaceChildren(gridIssueButton(caption,'Set '+name+' count',()=>openEditor(input)));
              }
            });
            const pane=element('section');
            pane.append(table,gradeFlags[grade]);
            categories.push([String(grade),'Grade '+grade,pane]);
            manifest.append(pane);
          }
          const menu=categoryTiles(studentMenuAnchor,categories,'Student records',id=>{studentCategory=id;});
          menu.select(categories.some(([id])=>id===studentCategory)?studentCategory:'school');
        }
        function focus(input){
          openEditor(input);
        }
        function flag(area,caption,title,why,fields){
          area.append(gridIssueButton(caption,title,()=>showGridIssue(title,why,
            fields.map(([label,input])=>[label,()=>focus(input)]))));
        }
        function check(){
          schoolFlags.replaceChildren();
          Object.values(gradeFlags).forEach(area=>area.replaceChildren());
          const gradeTotals=data.grades.map(({grade})=>{
            const area=gradeFlags[grade], rows=sections.filter(row=>row[0]===grade), values=rows.map(row=>count(row[2]));
            const missing=rows.filter((_,i)=>values[i]===null);
            const actual=sumValues(values.filter(n=>n!==null)), entered=count(grades[grade]);
            if(entered!==null&&(actual>entered||(!missing.length&&actual!==entered)))flag(area,'Totals differ','Grade '+grade+' totals differ',
              'The grade total is '+entered+' and the section counts entered add up to '+actual+(missing.length?' with some sections still blank.':'.'),
              [['Edit grade total',grades[grade]],...rows.map(([,n,input])=>['Edit Section '+n,input])]);
            for(const [index,[,n,input]] of rows.entries())if(values[index]>22)flag(area,'Section '+n+' above 22','Grade '+grade+' Section '+n+' above 22',
              'This section has '+values[index]+' students. The current class-size planning limit is 22.',[['Edit Section '+n,input]]);
            if(projected){
              const planned=count(classes[grade]);
              if(planned!==null&&entered!==null&&entered>planned*22)flag(area,'Projected size above 22','Grade '+grade+' projected size above 22',
                entered+' students across '+planned+' classes exceed the '+planned*22+' places available at 22 per class.',
                [['Edit projected classes',classes[grade]],['Edit projected grade total',grades[grade]]]);
            }
            return entered??(values.every(n=>n!==null)?actual:null);
          });
          const subtotal=sumValues(gradeTotals.filter(n=>n!==null));
          const school=count(total);
          if(school!==null&&(subtotal>school||(gradeTotals.every(n=>n!==null)&&subtotal!==school)))flag(schoolFlags,'Totals differ','School and grade totals differ',
            'The school total is '+school+' and the known grade totals add up to '+subtotal+'.',
            [['Edit school total',total],...data.grades.map(({grade})=>['Edit Grade '+grade+' total',grades[grade]])]);
        }
        form.oninput=check;
        dialog.oncancel=event=>{if(save.disabled)event.preventDefault();};
        dialog.onclose=()=>{resetFields();check();};
        form.onsubmit=event=>{
          event.preventDefault();save.disabled=cancel.disabled=true;editStatus.textContent='Saving…';
          const selected=inputs=>Object.fromEntries([6,7,8].map(grade=>[grade,count(inputs[grade])]));
          google.script.run.withSuccessHandler(updated=>{
            if(request!==studentRequest)return;
            data=updated;save.disabled=cancel.disabled=false;staffingPlanningKey='';
            status.textContent='Saved.';dialog.close();renderManifest();check();
          }).withFailureHandler(error=>{
            if(request!==studentRequest)return;
            save.disabled=cancel.disabled=false;editStatus.textContent=error.message||String(error);
          }).saveStudentPlanning(year,{total:count(total),grades:selected(grades),classes:selected(classes)},
            sections.map(([grade,number,input])=>[grade,number,count(input)]),data);
        };
        renderManifest();check();
        if(typeof afterLoad==='function')afterLoad(form,openEditor);
      }).withFailureHandler(error=>{if(request===studentRequest)status.textContent=error.message||String(error);}).getStudentPlanning(year);
    }
    let staffingPlanning, staffingPlanningKey='', staffingPlanningRequest=0, staffingPlanningTerm='year';
    const staffingScenarios=new Map();
    function loadStaffingPlanning(){
      const year=workforceYear, request=++staffingPlanningRequest, panel=byId('staffing-planning');
      if(staffingPlanning?.year!==year)panel.replaceChildren(element('p','Loading the school-year plan…','muted'));
      google.script.run.withSuccessHandler(raw=>{
        if(request!==staffingPlanningRequest||workforceYear!==year)return;
        try{
          if(raw===staffingPlanningKey)return;
          staffingPlanning=JSON.parse(raw);staffingPlanningKey=raw;
          renderStaffingPlanning();
        }catch(error){panel.replaceChildren(element('p','Could not display the staffing plan. '+error.message,'issue'));}
      }).withFailureHandler(error=>{
        if(request===staffingPlanningRequest)panel.replaceChildren(element('p',error.message,'issue'));
      }).getStaffingPlanningData(year);
    }
    function planningDetails(title,...body){
      const details=element('section',undefined,'portal-display planning-section');
      details.append(element('h3',title),...body);
      return details;
    }
    function staffingValueTable(title,headers,rows){
      return workforceTable(title,headers,rows.map(row=>row.map(displayNumber)));
    }
    function planningCards(cards){
      const wrap=element('div',undefined,'planning-kpis');
      for(const [label,value,note] of cards){
        const card=element('div',undefined,'planning-kpi');
        card.append(element('strong',displayNumber(value)),element('span',label));
        if(note)card.append(element('small',note));
        wrap.append(card);
      }
      return wrap;
    }
    function planningEnrolment(plan){
      return Object.entries(plan.enrolment).map(([grade,sections])=>{
        const known=sections.filter(([,n])=>n!=null);
        const partial=sumValues(known.map(([,n])=>n));
        const total=plan.studentRecord?.grades?.[grade]??(known.length===sections.length?partial:null);
        return {grade:Number(grade),sections:sections.length,known:known.length,total,partial,
          projected:plan.studentRecord?.classes?.[grade]??null};
      });
    }
    function staffingPlanGroups(plan,term,edits){
      const changes=edits.sections||{}, sizes=new Map(), groups=[];
      const target=edits.studentMode==='target'?edits.target:null;
      for(const [grade,sections] of Object.entries(plan.enrolment)){
        const change=changes[grade]||0;
        const kept=sections.slice(0,Math.max(1,sections.length+Math.min(change,0)));
        const complete=sections.every(([,n])=>n!=null);
        const students=target?(target.grades?.[grade]??null):
          plan.studentRecord?.grades?.[grade]??(complete?sumValues(sections.map(([,n])=>n)):null);
        const sectionCount=sections.length+change;
        const average=students===null?null:Math.ceil(students/
          (change>0&&edits.studentMode==='add'?sections.length:sectionCount));
        sizes.set(Number(grade),{kept:new Set(kept.map(([number])=>number)),average,change});
      }
      for(const group of plan.terms[term].groups){
        const grade=sizes.get(group.grade);
        const surviving=grade.change<0?group.members.filter(number=>grade.kept.has(number)):group.members;
        if(grade.change<0&&group.members.length&&!surviving.length)continue;
        const redistributing=Boolean(target)||grade.change<0||(grade.change>0&&edits.studentMode==='same');
        const resized=(redistributing||group.seats==null)&&group.members.length&&!group.stream&&grade.average!=null;
        groups.push({...group,active:true,seats:resized?surviving.length*(group.split?Math.ceil(grade.average/2):grade.average):
          target&&grade.average===null?null:group.seats,
          assigned:group.assigned.filter(id=>id!==edits.removeTeacher)});
      }
      for(const [grade,info] of sizes)for(let index=0;index<info.change;index++){
        for(const group of plan.terms[term].extraProfiles[grade][index%2]){
          const size=edits.studentMode==='add'?edits.students:info.average;
          groups.push({...group,grade,assigned:[],room:'',seats:group.stream||size==null?null:group.smaller?Math.ceil(size/2):size});
        }
      }
      return groups;
    }
    function projectStaffingCapacity(plan,term,groups,edits,uncovered){
      const source=plan.terms[term], staff=plan.teachers.filter(t=>t.id!==edits.removeTeacher);
      const cap=new Map(staff.map(t=>[t.id,source.allowances[t.id]])), load=new Map(), subjectStaff=new Map();
      const include=(subject,id)=>{
        if(!subjectStaff.has(subject))subjectStaff.set(subject,new Set());
        subjectStaff.get(subject).add(id);
      };
      for(const group of source.groups)for(const id of group.assigned)if(cap.has(id))include(group.subject,id);
      for(let i=0;i<(edits.hires||0);i++){
        const id='scenario:'+i;
        cap.set(id,edits.hireCap||27);include(edits.hireSubject,id);
      }
      const waiting=[];
      for(const group of groups){
        const active=group.assigned.filter(id=>cap.has(id));
        if(!active.length){waiting.push(group);continue;}
        if(active.length>1){
          for(const id of new Set(active))load.set(id,(load.get(id)||0)+group.periods);
          continue;
        }
        const id=active[0];
        load.set(id,(load.get(id)||0)+group.periods);
        const label=group.subject;
        if((load.get(id)||0)>cap.get(id)&&active.length===1){
          load.set(id,load.get(id)-group.periods);waiting.push({...group,original:id,subject:label});
        }
      }
      const open={};
      waiting.sort((a,b)=>(subjectStaff.get(a.subject)?.size||0)-(subjectStaff.get(b.subject)?.size||0)||b.periods-a.periods);
      for(const group of waiting){
        const eligible=[...subjectStaff.get(group.subject)||[]].filter(id=>(load.get(id)||0)+group.periods<=cap.get(id));
        eligible.sort((a,b)=>(load.get(a)||0)-(load.get(b)||0)||a.localeCompare(b));
        if(eligible.length){const id=eligible[0];load.set(id,(load.get(id)||0)+group.periods);}
        else{
          open[group.subject]=(open[group.subject]||0)+group.periods;
          uncovered?.push(group);
        }
      }
      return open;
    }
    function staffingRoomPressure(plan,term,groups,edits){
      const source=plan.terms[term], weekly=sumValues(source.daily.map(day=>day.slots));
      const blocked={...source.blocked,...source.scenarioAvailability?.[edits.roomScenario]};
      const rooms=plan.rooms.filter(room=>room.id!==edits.closeRoom);
      if(edits.roomSubject&&edits.roomSeats)rooms.push({
        id:'scenario',name:'Additional teaching room',subjects:[edits.roomSubject],capacity:edits.roomSeats,bases:[],shared:false});
      const subjects=[...new Set(groups.filter(g=>isWorkforceTeaching(g.subject)).map(g=>g.subject))].sort();
      const pressure=subjects.map(subject=>{
        const demand=groups.filter(g=>g.subject===subject);
        const resourceSubject=/^Maths (Enriched|Essential)$/.test(subject)?'Maths':subject;
        const compatible=rooms.filter(room=>room.subjects.includes(resourceSubject)||demand.some(g=>g.room===room.id));
        const known=compatible.filter(room=>!room.shared||Object.hasOwn(blocked,room.id));
        const availability=sumValues(known.map(room=>Math.max(0,weekly-(blocked[room.id]||0))));
        const noFit=sumValues(demand.filter(g=>g.seats!=null&&compatible.length&&compatible.every(r=>r.capacity!=null&&r.capacity<g.seats)).map(g=>g.periods));
        const review=sumValues(demand.filter(g=>g.seats==null||!known.some(r=>r.capacity!=null&&r.capacity>=g.seats)).map(g=>g.periods));
        return {subject,need:sumValues(demand.map(g=>g.periods)),availability,noFit,review,rooms:compatible.length,
          unknownSeats:sumValues(demand.filter(g=>g.seats==null).map(g=>g.periods)),
          noKnownRoom:compatible.length?0:sumValues(demand.map(g=>g.periods)),
          shared:compatible.filter(room=>room.shared).length,
          unconfirmed:compatible.filter(room=>room.shared&&!Object.hasOwn(blocked,room.id)).map(room=>room.name)};
      });
      const original=new Set(plan.rooms.flatMap(room=>room.bases));
      const surviving=new Set(rooms.filter(room=>room.id!==edits.shareRoom).flatMap(room=>room.bases).filter(id=>id!==edits.removeTeacher));
      const lost=plan.teachers.filter(t=>original.has(t.id)&&!surviving.has(t.id)&&t.id!==edits.removeTeacher);
      return {pressure,lost,bases:surviving.size,rooms};
    }
    let staffingYearPage='Staff projections', staffingYearSubject='';
    function staffingTimetableStatus(term){
      const coverage=term.coverage;
      if(!coverage)return 'Coverage unavailable';
      if(!term.placed)return term.timingSource==='No saved timetable'?'No timetable':'Incomplete · no class periods placed';
      return (coverage.complete?'Complete':'Incomplete')+' · '+coverage.matched+' of '+coverage.required+' planned class periods matched';
    }
    function staffingScheduledHours(term,minutes){
      if(!term.placed&&!minutes)return '—';
      return (minutes/60).toFixed(1)+(term.coverage?.complete?'':' · partial');
    }
    function staffingTimetableRows(terms){
      return [
        ['Timetable coverage',...terms.map(staffingTimetableStatus)],
        ['Timetable source',...terms.map(term=>term.timingSource)],
        ['Scheduled teacher hours',...terms.map(term=>staffingScheduledHours(term,sumValues(term.daily.map(d=>d.minutes))))],
        ['Class hours',...terms.map(term=>staffingScheduledHours(term,term.coverage?.classMinutes??0))],
        ['Other scheduled hours',...terms.map(term=>staffingScheduledHours(term,term.coverage?.otherMinutes??0))]
      ];
    }
    function staffingComparison(title,label,rows,termNames=['Sem 1','Sem 2']){
      const wrap=element('div',undefined,'planning-comparison');
      const table=element('table');
      table.style.cssText='width:100%;table-layout:fixed;border-collapse:collapse;text-align:left';
      const caption=table.createCaption();caption.textContent=title;
      caption.style.cssText='text-align:left;font-weight:700;padding:8px 0 5px';
      const header=table.createTHead().insertRow();
      for(const name of [label,...termNames]){
        const th=element('th',name);th.scope='col';
        th.style.cssText='position:sticky;top:0;background:#eaf1e8;padding:6px 8px';
        if(name===label)th.style.width='44%';
        header.append(th);
      }
      const body=table.createTBody();
      for(const [name,...values] of rows){
        const row=body.insertRow(), nameCell=element('th',name);
        nameCell.scope='row';nameCell.style.fontWeight='600';row.append(nameCell);
        if(values.length>1&&values.every(value=>value===values[0])){
          const value=element('td',values[0]??'—');value.colSpan=values.length;row.append(value);
        }else row.append(...values.map(value=>element('td',value??'—')));
        for(const cell of row.cells)cell.style.cssText+=';padding:5px 8px;border-bottom:1px solid #e1e9de;overflow-wrap:anywhere;vertical-align:top';
        for(const cell of [...row.cells].slice(1))if(/^(Incomplete|No timetable)| · partial$/.test(cell.textContent)){
          cell.style.background='#fff2dc';cell.style.color='#704510';
        }
      }
      wrap.append(table);return wrap;
    }
    function staffingPlanningScenario(plan,term,updates,showControls){
      const box=element('section',undefined,'planning-section'), controls=element('div',undefined,'planning-controls'), output=element('div');
      box.append(element('p','Compare changes against this year’s saved plan. Changes here are temporary.','muted'),controls,output);
      const edits=staffingScenarios.get(plan.year)||{sections:{},studentMode:'add',students:22,hireCap:27};
      staffingScenarios.set(plan.year,edits);
      const subjects=[...new Set(Object.values(plan.terms).flatMap(t=>t.groups.map(g=>g.subject)))]
        .filter(isWorkforceTeaching).sort();
      const bind=(label,input,callback)=>{
        const wrap=element('label',label+' ');
        wrap.append(input);controls.append(wrap);
        input.onchange=()=>{callback(input);updates.forEach(refresh=>refresh());};
      };
      const number=(label,value,min,max,callback)=>{
        const input=element('input');input.type='number';input.min=min;input.max=max;input.value=value;
        bind(label,input,item=>{const n=Math.max(min,Math.min(max,Math.round(Number(item.value)||0)));item.value=n;callback(n);});
        return input;
      };
      const select=(label,options,value,callback)=>{
        const input=element('select');scheduleOptions(input,options,value);
        bind(label,input,item=>callback(item.value));return input;
      };
      for(const item of planningEnrolment(plan))number('Grade '+item.grade+' sections ±',edits.sections[item.grade]||0,1-item.sections,30-item.sections,
        n=>edits.sections[item.grade]=n);
      select('Student numbers',[['add','Add students with new sections'],['same','Split the same students'],...(edits.target?[['target','Use target enrolment']]:[])],
        edits.studentMode,n=>edits.studentMode=n);
      const studentInput=number('Students per new section',edits.students,1,60,n=>edits.students=n);
      const subjectOptions=[['','Choose subject'],...subjects.map(s=>[s,s])];
      select('New teacher subject',subjectOptions,edits.hireSubject||'',n=>edits.hireSubject=n);
      const hires=number('Teachers to add',edits.hires||0,0,9,n=>edits.hires=n);
      const allowance=number('Periods per added teacher',edits.hireCap,1,38,n=>edits.hireCap=n);
      select('Teacher to remove',[['','None'],...plan.teachers.map(t=>[t.id,t.name])],edits.removeTeacher||'',n=>edits.removeTeacher=n);
      const roomOptions=[['','None'],...plan.rooms.map(r=>[r.id,r.name])];
      select('Close a room',roomOptions,edits.closeRoom||'',n=>edits.closeRoom=n);
      select('Turn a work base into a shared room',[["",'None'],...plan.rooms.filter(r=>r.holder).map(r=>[r.id,r.name+' · '+r.holder])],edits.shareRoom||'',n=>edits.shareRoom=n);
      select('Additional room subject',subjectOptions,edits.roomSubject||'',n=>edits.roomSubject=n);
      const seats=number('Additional room seats',edits.roomSeats||22,1,100,n=>edits.roomSeats=n);
      if(edits.roomSeats==null)edits.roomSeats=22;
      controls.append(pill('Reset',false,()=>{staffingScenarios.delete(plan.year);renderStaffingPlanning();}));
      if(term==='year'){
        const targets=timetableYears.map(([year])=>year).filter(year=>year!==2026&&year>=plan.year);
        const targetYear=element('select'), targetLabel=element('label','Load a Students projection '), status=element('span',undefined,'muted');
        scheduleOptions(targetYear,[['','Choose year'],...targets.map(year=>[year,workforceYearLabel(year)])],edits.target?.year||'');
        targetLabel.append(targetYear);controls.append(targetLabel,status);
        targetYear.onchange=()=>{
          const year=Number(targetYear.value);
          if(!year){delete edits.target;edits.studentMode='same';renderStaffingPlanning();return;}
          status.textContent='Loading…';
          google.script.run.withSuccessHandler(data=>{
            if(!targetYear.isConnected||Number(targetYear.value)!==year)return;
            const record=data.record;
            if(!record||[record.total,...Object.values(record.grades||{}),...Object.values(record.classes||{})].every(n=>n==null)){
              status.textContent='No projection saved in Students for that year.';return;
            }
            edits.target={...record,year};
            for(const grade of planningEnrolment(plan))edits.sections[grade.grade]=(record.classes?.[grade.grade]??grade.sections)-grade.sections;
            edits.studentMode='target';renderStaffingPlanning();
          }).withFailureHandler(error=>{status.textContent=error.message||String(error);}).getStudentPlanning(year);
        };
      }
      if(planningEnrolment(plan).some(g=>g.projected!==null))controls.append(pill('Use projected class counts',false,()=>{
        for(const g of planningEnrolment(plan))edits.sections[g.grade]=(g.projected??g.sections)-g.sections;
        edits.studentMode='same';renderStaffingPlanning();
      }));
      function update(){
        studentInput.disabled=edits.studentMode!=='add';hires.disabled=allowance.disabled=!edits.hireSubject;
        seats.disabled=!edits.roomSubject;
        const params={...edits,hires:edits.hireSubject?edits.hires||0:0};
        if(term==='year'){renderStaffingYearScenario(output,plan,params);return;}
        const base=plan.terms[term], prior=staffingPlanGroups(plan,term,{}), projected=staffingPlanGroups(plan,term,params);
        const roomBefore=staffingRoomPressure(plan,term,prior,{}), after=staffingRoomPressure(plan,term,projected,params);
        const priorGap=projectStaffingCapacity(plan,term,prior,{}), remaining=projectStaffingCapacity(plan,term,projected,params);
        const active=new Set(plan.teachers.map(t=>t.id));
        const currentOpen=sumValues(prior.filter(g=>!g.assigned.some(id=>active.has(id))).map(g=>g.periods));
        const signed=n=>n>0?'+'+n:String(n);
        const total=(groups)=>sumValues(groups.map(g=>g.periods));
        const education=planningEnrolment(plan);
        const deltaSections=sumValues(Object.values(edits.sections));
        const newPupils=edits.studentMode==='add'?sumValues(Object.values(edits.sections).map(n=>Math.max(0,n)))*edits.students:0;
        const savedTotal=plan.studentRecord?.total??(education.every(g=>g.total!==null)?sumValues(education.map(g=>g.total)):null);
        const target=edits.studentMode==='target'?edits.target:null;
        const scenarioTotal=target?(target.total??(education.every(g=>target.grades?.[g.grade]!=null)?
          sumValues(education.map(g=>target.grades[g.grade])):null)):(savedTotal===null?null:savedTotal+newPupils);
        const people=plan.teachers.length+params.hires-Number(Boolean(edits.removeTeacher));
        const changed=Object.values(edits.sections).some(Boolean)||params.hires||edits.removeTeacher||edits.closeRoom||edits.shareRoom||edits.roomSubject;
        output.replaceChildren(planningCards([
          ['Teachers',people,signed(people-plan.teachers.length)+' vs saved'],
          ['Sections',sumValues(education.map(g=>g.sections))+deltaSections,signed(deltaSections)+' vs saved'],
          ['Students',scenarioTotal??'Not fully recorded',
            target?workforceYearLabel(target.year)+' projection':signed(newPupils)+' students in this scenario'],
          ['Weekly class periods',total(projected),signed(total(projected)-total(prior))+' including Life Skills'],
          ['Periods still to place with staff',sumValues(Object.values(remaining)),currentOpen+' unassigned in the saved plan'],
          ['Teachers losing a work base',after.lost.length,after.lost.map(t=>t.name).join(', ')]
        ]));
        if(Object.values(edits.sections).some(Boolean))output.append(planningDetails('Student numbers by grade',
          staffingValueTable('Scenario enrolment',['Grade','Sections','Students','Average per section'],education.map(g=>{
            const change=edits.sections[g.grade]||0, sections=g.sections+change;
            const students=target?(target.grades?.[g.grade]??null):g.total===null?null:
              g.total+(edits.studentMode==='add'?Math.max(0,change)*edits.students:0);
            return ['Grade '+g.grade,sections,students??'—',students===null?'—':(students/sections).toFixed(1)];
          }))));
        if(params.hires)output.append(element('p',params.hires+' additional '+(params.hires===1?'teacher needs':'teachers need')+' a work-base decision.','muted'));
        if(changed)output.append(element('p','Staffing is an estimate using whole teaching groups and saved subject experience. New groups and shared rooms still need a timetable check. Existing combined groups are retained where students remain.','muted'));
        const changes=after.pressure.map(row=>{
          const old=roomBefore.pressure.find(item=>item.subject===row.subject);
          return [row.subject,priorGap[row.subject]||0,remaining[row.subject]||0,row.need-(old?.need||0),row.rooms,
            row.availability,row.noFit,row.review];
        });
        output.append(planningDetails('What changes by subject',
          staffingValueTable('Staff and rooms after changes',['Subject','Saved capacity gap','Scenario capacity gap','Change in room periods',
            'Compatible rooms','Known room periods','Periods with no room large enough','Periods needing room checks'],changes),
          element('p','Room periods are a weekly capacity check. A room used by more than one subject appears for each relevant subject. Shared rooms count toward known time only when availability is recorded.','muted')));
      }
      if(!showControls)controls.style.display='none';
      updates.push(update);
      update();
      return box;
    }
    function renderStaffingYearScenario(output,plan,edits){
      const grades=planningEnrolment(plan), delta=sumValues(Object.values(edits.sections));
      const added=edits.studentMode==='add'?sumValues(Object.values(edits.sections).map(n=>Math.max(0,n)))*edits.students:0;
      const total=plan.studentRecord?.total??(grades.every(g=>g.total!==null)?sumValues(grades.map(g=>g.total)):null);
      const target=edits.studentMode==='target'?edits.target:null;
      const projectedTotal=target?(target.total??(grades.every(g=>target.grades?.[g.grade]!=null)?
        sumValues(grades.map(g=>target.grades[g.grade])):null)):(total===null?null:total+added);
      const results=projectionTerms(plan).map(term=>{
        const groups=staffingPlanGroups(plan,term,edits), baseline=staffingPlanGroups(plan,term,{});
        return {periods:sumValues(groups.map(g=>g.periods)),added:sumValues(groups.map(g=>g.periods))-sumValues(baseline.map(g=>g.periods)),
          gap:projectStaffingCapacity(plan,term,groups,edits),rooms:staffingRoomPressure(plan,term,groups,edits)};
      });
      const lost=results[0].rooms.lost.map(t=>t.name);
      output.replaceChildren(planningCards([
        ['Scenario students',projectedTotal??'—',target?workforceYearLabel(target.year)+' projection':`+${added} students`],
        ['Scenario staff',plan.teachers.length+edits.hires-Number(Boolean(edits.removeTeacher))],
        ['Scenario classes',sumValues(grades.map(g=>g.sections))+delta],
        ['Work bases lost',lost.length,lost.join(', ')]
      ]),staffingComparison('Weekly impact','Measure',[
        ['Class periods',...results.map(r=>r.periods)],
        ['Change in class periods',...results.map(r=>r.added)],
        ['Periods still to cover',...results.map(r=>sumValues(Object.values(r.gap)))]
      ],projectionTerms(plan).map(term=>staffingTermName(plan,term))));
      const alerts=staffingProjectionAlerts(plan,results,grades.map(g=>({
        ...g,sections:g.sections+(edits.sections[g.grade]||0),total:target?target.grades?.[g.grade]??null:
          g.total===null?null:g.total+(edits.studentMode==='add'?Math.max(0,edits.sections[g.grade]||0)*edits.students:0)
      })));
      output.append(alerts);
      const names=[...new Set(results.flatMap(r=>[...r.rooms.pressure.map(p=>p.subject),...Object.keys(r.gap)]))].sort();
      const selector=element('select'), label=element('label','Subject '), detail=element('div');
      scheduleOptions(selector,[['','Choose a subject'],...names.map(name=>[name,name])],names.includes(staffingYearSubject)?staffingYearSubject:'');
      label.append(selector);output.append(label,detail);
      const draw=()=>{
        const subject=selector.value;
        if(!subject){detail.replaceChildren();return;}
        const rooms=results.map(r=>r.rooms.pressure.find(p=>p.subject===subject));
        detail.replaceChildren(staffingComparison(subject,'Measure',[
          ['Periods still to cover',...results.map(r=>r.gap[subject]||0)],
          ['Periods needing a room',...rooms.map(r=>r?.need??'—')],
          ['Known room availability',...rooms.map(r=>r?.availability??'—')],
          ['Periods with no compatible room recorded',...rooms.map(r=>r?.noKnownRoom??'—')],
          ['Periods with no room large enough',...rooms.map(r=>r?.noFit??'—')],
          ['Periods needing a room check',...rooms.map(r=>r?.review??'—')]
        ]));
      };
      selector.onchange=()=>{staffingYearSubject=selector.value;draw();};draw();
      output.append(element('p','Weekly staffing and room estimates. Confirm new allocations in the timetable.','muted'));
    }
    function staffingProjectionAlerts(plan,results,grades){
      const box=element('section',undefined,'planning-section');
      box.append(element('h3','Issues to resolve'));
      const missing=grades.filter(g=>g.total===null).map(g=>'Grade '+g.grade);
      if(missing.length)box.append(element('p','Student counts needed for '+missing.join(', ')+'. Room fit uses section counts or grade totals where available.','muted'));
      const rows=[];
      const names=[...new Set(results.flatMap(r=>[...Object.keys(r.gap),...r.rooms.pressure.map(row=>row.subject)]))].sort();
      for(const subject of names){
        const text=results.map(result=>{
          const room=result.rooms.pressure.find(r=>r.subject===subject), values=[];
          if(result.gap[subject])values.push(result.gap[subject]+' cover');
          if(room?.noKnownRoom)values.push(room.noKnownRoom+' no room listed');
          else if(room?.availability<room?.need)values.push((room.need-room.availability)+' room periods short on confirmed time');
          if(room?.noFit)values.push(room.noFit+' too large');
          return values.join(' · ')||'—';
        });
        if(text.some(value=>value!=='—'))rows.push([subject,...text]);
      }
      if(rows.length)box.append(staffingComparison('Weekly periods flagged','Subject',rows));
      else box.append(element('p','No staffing or confirmed room-capacity gaps were identified in this estimate.','muted'));
      const shared=results.some(result=>result.rooms.pressure.some(row=>row.shared>0));
      if(shared)box.append(element('p','Shared spaces require confirmed availability. Weekly room capacity can overlap across subjects and does not establish clash-free slots.','muted'));
      return box;
    }
    let staffingCompareSelection='';
    async function openScenarioSource(destination,{year,subject,term,scenario,roomId,groupName,groupGrade,entryId,draftId}={}){
      if(destination==='Students'){
        showPage('students');openStudents();
        if(byId('students-year').value!==String(year)){
          byId('students-year').value=String(year);loadStudents();
        }
        return;
      }
      if(destination==='Classes'){
        showPage('planner');
        const open=()=>{
          classesLanding=false;selected=subject;showAllSubjects=false;grade=groupGrade||0;semester=term||'both';render();
          if(groupName){
            const groupToken=('Grade '+groupGrade+' '+groupName).toLowerCase();
            const field=[...byId('allocation-workspace').querySelectorAll('select[aria-label],input[aria-label]')]
              .find(node=>node.getAttribute('aria-label').toLowerCase().includes(groupToken));
            field?.focus();
          }
        };
        if(allocationYear===year)open();
        else refresh(year,open);
        return;
      }
      if(destination==='Timetable'){
        showPage('scheduler');
        const yearField=byId('schedule-year');
        if(!yearField.options.length)scheduleOptions(yearField,timetableYears,year);
        yearField.value=String(year);
        byId('schedule-term').value=term||'S1';loadSchedule(entryId?()=>{
          const entry=schedule.entries.find(item=>item.id===entryId);
          if(entry)openScheduleEntry(entry);
        }:undefined,draftId);return;
      }
      showPage('rooms');
      byId('room-scenario').value=scenario==='all'?'2027':year===2026?'current':String(year);
      byId('room-term').value=term||'S1';
      loadRooms(()=>{
        if([...byId('room-subject').options].some(option=>option.value===subject))byId('room-subject').value=subject;
        if(destination==='Availability'){
          roomCategories.select('availability');renderRoomAssignments();
          const settings=byId('room-settings');
          settings.scrollIntoView({block:'start'});
        }else if(roomId){
          const room=roomPlan.rooms.find(r=>r.id===roomId);
          if(room)openRoomEditor(room);
        }else{roomCategories.select('assignments');renderRoomAssignments();byId('room-allocations').scrollIntoView({block:'start'});}
      });
    }
    function renderStaffingScenarioComparison(plan){
      const view=element('div'), detail=element('section',undefined,'planning-section');
      if(plan.year!==2026){
        view.append(element('p','These two scenarios use the saved 2026–27 baseline.'),
          pill('Open 2026–27 comparison',false,()=>{workforceYear=2026;renderWorkforce();}));
        return view;
      }
      const terms=['S1','S2'], profiles=[
        {key:'one',label:'6/5/5',sections:{6:1}},
        {key:'all',label:'6/6/6',sections:{6:1,7:1,8:1}}
      ];
      const baseline=terms.map(term=>staffingPlanGroups(plan,term,{}));
      for(const profile of profiles)profile.results=terms.map(term=>{
        const edits={sections:profile.sections,studentMode:'same',roomScenario:profile.key};
        const groups=staffingPlanGroups(plan,term,edits);
        const uncovered=[];
        const gap=projectStaffingCapacity(plan,term,groups,edits,uncovered);
        return {groups,gap,uncovered,
          rooms:staffingRoomPressure(plan,term,groups,edits).pressure};
      });
      const pair=values=>values[0]===values[1]?String(values[0]):values.join(' / ');
      const total=rows=>sumValues(rows.map(g=>g.periods));
      const count=(rows,subject)=>total(rows.filter(g=>g.subject===subject));
      const subjects=[...new Set(baseline.flatMap(groups=>groups.map(g=>g.subject)))].sort();
      const flags=new Map();
      function showFlag(id,focus=true){
        const flag=flags.get(id);
        if(!flag)return;
        staffingCompareSelection=id;
        detail.hidden=false;
        const links=element('div',undefined,'planning-controls');
        for(const [label,destination,options] of flag.links){
          links.append(pill(label,false,()=>openScenarioSource(destination,{year:plan.year,...options})));
        }
        const heading=element('h3',flag.title);heading.tabIndex=-1;
        detail.replaceChildren(heading,element('p',flag.why),links);
        if(focus){heading.focus({preventScroll:true});detail.scrollIntoView({block:'nearest'});}
      }
      function addFlag(wrap,id,badge,title,why,links){
        flags.set(id,{title,why,links});
        const button=pill(badge,false,()=>showFlag(id));
        button.setAttribute('aria-label',title);
        wrap.append(button);
      }
      view.append(element('p',
        '2026–27 baseline · current staff and rooms. Periods are weekly. Semester differences are shown as Sem 1 / Sem 2. Grade 6 room checks use 22 as a planning assumption.','muted'));
      const global=element('div',undefined,'planning-controls');
      const missingGrades=planningEnrolment(plan).filter(g=>g.total===null).map(g=>'Grade '+g.grade);
      if(missingGrades.length)addFlag(global,'enrolment','Unconfirmed · enrolment','Grade and section enrolment',
        'Saved school total: '+(plan.studentRecord?.total??'unknown')+'. Counts missing for '+missingGrades.join(', ')+
        '. Confirm sizes before signing off classroom fit. The Grade 6 Art flag tests a whole class of 22.',
        [['Edit enrolment','Students',{}]]);
      for(const [index,term] of terms.entries()){
        const stats=plan.terms[term];
        if(!stats.coverage?.complete)addFlag(global,'term-'+term,'Incomplete · Sem '+(index+1),'Semester '+(index+1)+' timetable coverage',
          staffingTimetableStatus(stats)+'. Room totals describe weekly demand. Exact shared slots and clashes still need timetable entries.',
          [['Open Semester '+(index+1)+' timetable','Timetable',{term}]]);
      }
      const cards=planningCards(profiles.map(profile=>[profile.label,
        pair(profile.results.map(result=>sumValues(Object.values(result.gap))))+' to cover',
        '+'+pair(profile.results.map((result,i)=>total(result.groups)-total(baseline[i])))+' teaching-group periods']));
      const table=element('table');
      table.style.cssText='width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0;text-align:left';
      const head=table.createTHead().insertRow();
      for(const label of ['Subject',...profiles.map(p=>p.label)]){
        const th=element('th',label);th.scope='col';
        th.style.cssText='position:sticky;top:0;background:#eaf1e8;padding:6px 8px;z-index:1';
        if(label==='Subject')th.style.width='25%';
        head.append(th);
      }
      const tableBody=table.createTBody();
      for(const subject of subjects){
        const row=tableBody.insertRow(), heading=element('th',subject);heading.scope='row';row.append(heading);
        for(const profile of profiles){
          const cell=row.insertCell(), buttons=element('div',undefined,'planning-controls');
          const results=profile.results, gaps=results.map(result=>result.gap[subject]||0);
          const extra=results.map((result,i)=>count(result.groups,subject)-count(baseline[i],subject));
          const rooms=results.map(result=>result.rooms.find(room=>room.subject===subject));
          const testTerm=gaps[1]>gaps[0]?'S2':'S1';
          const options={subject,scenario:profile.key};
          cell.append(element('span',pair(extra)+' extra · '+pair(gaps)+' to cover'+
            (rooms.every(Boolean)?' · '+pair(rooms.map(r=>r.need))+' room demand':'')));
          if(gaps.some(Boolean)){
            const byGrade=[6,7,8].flatMap(grade=>{
              const periods=results.map(result=>total(result.uncovered.filter(g=>g.subject===subject&&g.grade===grade)));
              return periods.some(Boolean)?['Grade '+grade+' '+pair(periods)]:[];
            });
            addFlag(buttons,profile.key+subject+'staff','Staffing gap',profile.label+' · '+subject+' staffing',
              pair(extra)+' extra weekly group periods. '+pair(gaps)+' still need coverage after testing whole groups against current subject experience and saved contact limits. Estimated periods by grade: '+byGrade.join(', ')+'.',
              [['Open current '+subject+' allocations','Classes',{subject,term:testTerm}]]);
          }
          const flagRoom=(key,badge,why,links)=>addFlag(buttons,profile.key+subject+key,badge,profile.label+' · '+subject+' '+badge.toLowerCase(),why,links);
          if(rooms.some(r=>r?.unconfirmed.length))flagRoom('pe','Availability unconfirmed',
            subject+' needs '+pair(rooms.map(r=>r.need))+' weekly group periods. Only '+pair(rooms.map(r=>r.availability))+
            ' room periods are counted from confirmed resources. '+(subject==='PE'?'Both halves need space at the same time. ':'')+'Unconfirmed spaces: '+
            [...new Set(rooms.flatMap(r=>r.unconfirmed))].join(', ')+'.',
            terms.map((term,i)=>['Set Sem '+(i+1)+' room availability','Availability',{...options,term}]));
          if(rooms.some(r=>r&&r.availability<r.need&&!r.unconfirmed.length))flagRoom('short','Room time short',
            'Weekly room demand is '+pair(rooms.map(r=>r.need))+'. Recorded availability is '+pair(rooms.map(r=>r.availability))+
            '. Review the resource calendar or assign compatible rooms.',
            [['Check room assignments','Rooms',options]]);
          if(subject==='Visual Art')flagRoom('art','Grade 6 room constraint',
            'A whole Grade 6 class of 22 is impractical in the Art portacabins. The extra Grade 6 section adds two weekly periods. Grades 7 and 8 need two simultaneous rooms when they split.',
            [['Check Art room assignments','Rooms',options],['Open Art 1 capacity','Rooms',{...options,roomId:'art-k'}],['Check student counts','Students',{}]]);
          if(subject==='Music'||subject==='Drama')flagRoom('rotation','Rotation fit to check',
            pair(rooms.map(r=>r.need))+' weekly periods use the specialist space. The room caps at 12. For an even split, 22 students give 11 per group. Confirm the actual group sizes and simultaneous Music and Drama slots.',
            [['See room assignments','Rooms',options],['Check student counts','Students',{}],['Open timetable','Timetable',{}]]);
          if(subject==='Arabic Social Studies'||subject==='Islamic Studies')flagRoom('shared','Room 21 overlap',
            'Both subjects use Room 21. Their combined weekly demand is '+pair(results.map(r=>count(r.groups,'Arabic Social Studies')+count(r.groups,'Islamic Studies')))+
            ' periods across Rooms 20 and 21. Confirm both bookings and Zahra’s room wherever she overlaps Maryam.',
            [['Check Room 21 assignments','Rooms',options]]);
          if((subject==='STEM'||subject==='Design/Digital Technology')&&plan.rooms.find(room=>room.id==='stem')?.capacity==null)flagRoom('innovation','Innovation capacity unconfirmed',
            'STEM and Tech use Innovation. Confirm its practical capacity and check shared bookings alongside Room 22.',
            [['Edit Innovation room','Rooms',{...options,roomId:'stem'}],['Check room assignments','Rooms',options]]);
          if(rooms.some(r=>r?.unknownSeats)&&!['Visual Art','Music','Drama','STEM','Design/Digital Technology','PE'].includes(subject))
            flagRoom('size','Group sizes unconfirmed',
              pair(rooms.map(r=>r?.unknownSeats||0))+' weekly room periods have no recorded or inferred group size. Check grade and section enrolment'+
              (subject.startsWith('Maths ')?' and confirm the number in each Maths stream.':'.'),
              [['Edit enrolment','Students',{}],['Check room assignments','Rooms',options]]);
          if(buttons.childElementCount)cell.append(buttons);
        }
        for(const cell of row.cells)cell.style.cssText='vertical-align:top;padding:6px 8px;border-bottom:1px solid #e1e9de;overflow-wrap:anywhere';
      }
      detail.hidden=true;view.append(cards,global,detail,table);
      if(staffingCompareSelection)showFlag(staffingCompareSelection,false);
      return view;
    }
    function projectionRpc(method,...args){
      return new Promise((resolve,reject)=>google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)[method](...args));
    }
    const staffingTermName=(plan,id)=>plan.structure?.terms.find(term=>term.id===id)?.name||id;
    const projectionTerms=plan=>orderedSemesterIds(plan.structure,plan.terms);
    const projectionDepartment=subject=>/^Maths (Essential|Enriched)$/.test(subject)?'Maths':subject;

    function initialStaffProjection(plan){
      const teaching=projectionTerms(plan).flatMap(term=>plan.terms[term].groups.filter(g=>isWorkforceTeaching(g.subject)));
      return {
        nextId:1,review:{},roomRules:{},
        grades:Object.entries(plan.enrolment).map(([grade,sections])=>({grade:Number(grade),template:Number(grade),
          sections:sections.length,size:null,students:plan.studentRecord?.grades?.[grade]??
            (sections.length&&sections.every(([,n])=>n!=null)?sumValues(sections.map(([,n])=>n)):null)})),
        staff:plan.teachers.map(t=>{
          const groups=teaching.filter(g=>g.assigned.includes(t.id));
          const periods=subject=>sumValues(groups.filter(g=>projectionDepartment(g.subject)===subject).map(g=>g.periods));
          const subjects=[...new Set(groups.map(g=>projectionDepartment(g.subject)))].sort((a,b)=>periods(b)-periods(a));
          return {id:t.id,name:t.name,status:t.hireKind||/^New\s+\d+\b/i.test(t.name)?'added':subjects.length?'retained':'review',department:subjects[0]||'',subjects,grades:[],preferredSubjects:[],target:null,
            caps:projectionTerms(plan).map(term=>plan.terms[term].allowances[t.id]??null),replacement:''};
        }),rules:[]
      };
    }

    function projectionDemand(plan,draft,term){
      const source=plan.terms[term], result=[];
      for(const grade of draft.grades){
        if(!grade.sections)continue;
        const existing=(plan.enrolment[grade.grade]||[]).map(([n])=>n);
        const kept=new Set(existing.slice(0,grade.sections));
        const rules=draft.rules.filter(r=>r.grade===grade.grade&&r.subject);
        const overrides=new Set(rules.map(r=>r.subject));
        for(const group of source.groups.filter(g=>g.grade===grade.grade&&isWorkforceTeaching(g.subject)&&!overrides.has(g.subject))){
          if(group.members.length&&!group.members.some(n=>kept.has(n)))continue;
          if(group.members.some(n=>!kept.has(n)))result.incomplete=true;
          if(!group.members.length&&grade.sections<existing.length){
            result.incomplete=true;
          }
          result.push({...group,seats:group.seats??(!group.split&&!group.stream?grade.size:null)});
        }
        const profiles=source.extraProfiles[grade.template]||[];
        for(let i=0;i<grade.sections-existing.length;i++){
          for(const group of profiles[i%profiles.length]||[]){
            if(isWorkforceTeaching(group.subject)&&!overrides.has(group.subject))result.push({...group,grade:grade.grade,name:"Added section "+(i+1),members:[Math.max(0,...existing)+i+1],seats:group.smaller?null:grade.size,assigned:[]});
          }
          if(!profiles.length)result.incomplete=true;
        }
        for(const rule of rules){
          if(rule.term!=='both'&&rule.term!==term)continue;
          const periods=rule.singles+2*rule.doubles;
          const groups=rule.totalGroups??grade.sections*rule.groups;
          const sections=Array.from({length:grade.sections},(_,i)=>existing[i]??Math.max(0,...existing)+i-existing.length+1);
          for(let i=0;i<groups&&periods>0;i++){
            const entered=(rule.members||'').split(';')[i]?.trim();
            const members=entered?entered.split('+').map(Number):rule.totalGroups==null?[sections[Math.floor(i/rule.groups)]]:[];
            const valid=members.length&&members.every(n=>sections.includes(n))&&new Set(members).size===members.length;
            if(!valid)result.incomplete=true;
            const savedGroups=source.groups.filter(g=>g.subject===rule.subject&&g.grade===grade.grade&&
              valid&&g.members.length===members.length&&members.every(n=>g.members.includes(n)));
            const base=savedGroups.length===1?savedGroups[0]:null;
            result.push({subject:rule.subject,grade:grade.grade,periods,singles:rule.singles,doubles:rule.doubles,
              room:base?.room,preference:rule.preference||'any',
              name:valid?'Section '+members.join(' + ')+' · Group '+(i+1):'Group '+(i+1),members:valid?members:[],
              seats:rule.seats??base?.seats??(valid&&rule.groups===1&&members.length===1?grade.size:null),split:rule.groups>1||base?.split,assigned:base?.assigned||[]});
          }
        }
      }
      return result;
    }

    function calculateStaffProjection(plan,draft,term,includeProposed=true){
      const termIndex=projectionTerms(plan).indexOf(term), baseline=plan.terms[term].groups.filter(g=>isWorkforceTeaching(g.subject));
      const groups=projectionDemand(plan,draft,term);
      const staff=draft.staff.filter(t=>t.status==='retained'||t.status==='confirmed'||includeProposed&&t.status==='added');
      const active=new Map(staff.map(t=>[t.id,t]));
      const replacement=new Map(draft.staff.filter(t=>t.status==='leaving'&&active.has(t.replacement)).map(t=>[t.id,t.replacement]));
      const caps=new Map(staff.map(t=>[t.id,t.caps[termIndex]??0])), loads=new Map(staff.map(t=>[t.id,0]));
      const totals=new Map(), waiting=[], assignments=[];
      const row=subject=>{
        if(!totals.has(subject))totals.set(subject,{baseline:0,demand:0,replace:0,filled:0,open:0});
        return totals.get(subject);
      };
      const baselineStaff=new Map(draft.staff.filter(t=>t.status!=='added').map(t=>[t.id,t]));
      for(const g of baseline){
        const total=row(g.subject);
        total.baseline+=g.periods;
        if(g.assigned.some(id=>baselineStaff.get(id)?.status==='leaving'))total.replace+=g.periods;
      }
      const eligible=(t,g)=>t.department===projectionDepartment(g.subject)||t.subjects.includes(projectionDepartment(g.subject));
      const fits=(t,g)=>eligible(t,g)&&loads.get(t.id)+g.periods<=caps.get(t.id);
      const assign=(t,g)=>loads.set(t.id,loads.get(t.id)+g.periods);
      for(const g of groups){
        const total=row(g.subject);
        total.demand+=g.periods;
        const former=[...new Set(g.assigned)];
        const ids=former.map(id=>replacement.get(id)||id);
        const unique=[...new Set(ids)];
        if(unique.length===ids.length&&ids.length&&ids.every(id=>active.has(id)&&fits(active.get(id),g))){
          for(const id of ids)assign(active.get(id),g);
          total.filled+=g.periods;assignments.push({group:g,teachers:ids.map(id=>active.get(id))});
        }else waiting.push({g,former,needed:Math.max(1,former.length)});
      }
      const preference=(t,g)=>(t.grades.includes(g.grade)?1:0)+(t.preferredSubjects.includes(projectionDepartment(g.subject))?1:0);
      waiting.sort((a,b)=>staff.filter(t=>eligible(t,a.g)).length-staff.filter(t=>eligible(t,b.g)).length||b.g.periods-a.g.periods);
      for(const {g,needed,former} of waiting){
        const candidates=staff.filter(t=>fits(t,g)).sort((a,b)=>{
          const retained=t=>former.includes(t.id)||former.some(id=>replacement.get(id)===t.id);
          const above=t=>Math.max(0,loads.get(t.id)+g.periods-(t.target??caps.get(t.id)));
          return Number(retained(b))-Number(retained(a))||above(a)-above(b)||preference(b,g)-preference(a,g)||loads.get(a.id)-loads.get(b.id);
        });
        if(candidates.length<needed){row(g.subject).open+=g.periods;assignments.push({group:g,teachers:[]});continue;}
        for(const t of candidates.slice(0,needed))assign(t,g);
        row(g.subject).filled+=g.periods;assignments.push({group:g,teachers:candidates.slice(0,needed)});
      }
      return {totals,loads,assignments,incomplete:groups.incomplete};
    }

    function projectionStaffingNeeds(draft,runs){
      const departments=new Set(runs.flatMap(run=>run.assignments.map(({group})=>projectionDepartment(group.subject))));
      const active=draft.staff.filter(t=>t.status==='retained'||t.status==='confirmed');
      const newLimit=draft.hireCap??27;
      return [...departments].sort().map(department=>{
        const terms=runs.map((run,index)=>{
          const groups=run.assignments.filter(({group})=>projectionDepartment(group.subject)===department);
          const demand=sumValues(groups.map(({group,teachers})=>group.periods*Math.max(1,group.assigned.length,teachers.length)));
          const lengths=[...new Set(groups.map(({group})=>group.periods))];
          const unit=lengths.length===1?lengths[0]:1;
          const capacityFor=cap=>Math.floor(cap/unit)*unit;
          const eligible=active.filter(t=>t.department===department||t.subjects.includes(department));
          const capacity=sumValues(eligible.map(t=>capacityFor(t.caps[index]??0)));
          const unfilled=Math.max(0,demand-capacity);
          const perHire=capacityFor(newLimit);
          return {demand,capacity,unfilled,hires:unfilled&&perHire?Math.ceil(unfilled/perHire):0,blocked:unfilled>0&&!perHire};
        });
        return {department,terms,hires:Math.max(...terms.map(t=>t.hires)),blocked:terms.some(t=>t.blocked)};
      });
    }

    function projectionStaffingTable(draft,confirmed){
      const rows=projectionStaffingNeeds(draft,confirmed).filter(row=>row.hires||row.blocked);
      const pair=(row,key)=>row.terms.map(t=>t[key]).join(' / ');
      if(!rows.length)return element('p','No additional posts are proven by weekly capacity alone. Review the uncovered groups and timetable constraints.');
      return staffingValueTable('Extra teaching posts required with confirmed staff',
        ['Subject','Required periods','Maximum confirmed capacity','Minimum shortfall','Minimum additional posts'],
        rows.map(row=>[row.department,pair(row,'demand'),pair(row,'capacity'),pair(row,'unfilled'),row.blocked?'Check new hire limit':row.hires]));
    }

    function projectionQuestions(plan,draft,run){
      const issues=[];
      if(!draft.review?.baseline)issues.push('Review the starting roster and section counts, including staff with no saved classes.');
      const unresolved=draft.staff.filter(t=>t.status==='review'||t.status==='leaving'&&!t.replacement||
        ['retained','confirmed','added'].includes(t.status)&&t.caps.some(cap=>cap==null));
      if(unresolved.length)issues.push('Decide staff status, replacements or maximum loads for '+unresolved.map(t=>t.name).join(', ')+'.');
      for(const g of draft.grades.filter(g=>g.sections)){
        if(g.students==null||!g.size)issues.push('Grade '+g.grade+' needs a headcount and/or class size limit to check seats.');
        else if(g.students>g.size*g.sections)issues.push('Grade '+g.grade+' has '+(g.students-g.size*g.sections)+' students above planned class capacity.');
      }
      if(run.some(r=>r.incomplete))issues.push('Confirm missing class groups or section memberships in Teaching rules.');
      const courses=[...new Set(run.flatMap(r=>r.assignments.filter(({group:g})=>g.singles==null||g.doubles==null).map(({group:g})=>g.subject)))].sort();
      if(courses.length)issues.push('Confirm singles and doubles before trial placement for '+courses.join(', ')+'.');
      return issues;
    }

    function renderProjectionReadiness(plan,draft,run){
      const panel=element('section',undefined,'planning-section');
      panel.append(element('h3','Ready to build a timetable?'));
      const issues=projectionQuestions(plan,draft,run);
      for(const issue of issues)panel.append(element('p',issue,'issue'));
      const output=element('div'), buttons=element('div',undefined,'planning-controls');
      panel.append(element('p','Trial placement uses the target year’s bell schedule. It checks teacher, section and room clashes for confirmed lesson patterns. Linked groups and rotations need a reviewed setup. Life Skills is outside these teaching-period totals.','muted'),buttons,output);
      for(const [i,term] of projectionTerms(plan).entries()){
        const button=element('button','Trial Semester '+(i+1));
        button.type='button';
        button.onclick=async()=>{
          button.disabled=true;output.replaceChildren(element('p','Checking available slots…'));
          try{
            const target=draft.targetYear??plan.year+1;
            const rows=run[i].assignments.map(({group:g,teachers})=>({
              subject:g.subject,grade:g.grade,name:g.name,members:g.members,seats:g.seats,periods:g.periods,singles:g.singles,doubles:g.doubles,
              room:g.room,preference:g.preference,roomRule:draft.roomRules?.[g.subject],split:!!(g.split||g.smaller||g.stream),teachers:teachers.map(t=>t.name),unavailable:teachers[0]?.unavailable?.[term]||[]
            }));
            const result=await projectionRpc('previewStaffProjection',plan.year,target,term,rows);
            const totals=new Map();
            for(const row of result){
              const key=row.grade+'|'+row.subject;
              if(!totals.has(key))totals.set(key,{grade:row.grade,subject:row.subject,periods:0,placed:0,issues:new Set()});
              const pair=totals.get(key);pair.periods+=row.periods;pair.placed+=row.placed;
              for(const issue of row.issues)pair.issues.add(issue);
            }
            output.replaceChildren(staffingValueTable(workforceYearLabel(target)+' · Semester '+(i+1)+' trial',['Grade','Subject','Required periods','Placed','Still open','Reason'],
              [...totals.values()].map(row=>[row.grade,row.subject,row.periods,row.placed,row.periods-row.placed,[...row.issues].join(' · ')||'—'])));
          }catch(error){output.replaceChildren(element('p',error.message||String(error),'issue'));}
          finally{button.disabled=false;}
        };
        buttons.append(button);
      }
      return panel;
    }

    const staffingDraftStorageKey = year => 'staff-projection-v1-' + year;
    function readStaffingDraft(plan) {
      const saved = localStorage.getItem(staffingDraftStorageKey(plan.year));
      return saved ? {...initialStaffProjection(plan), ...JSON.parse(saved)} : null;
    }
    function renderManualStaffProjection(plan){
      const root=element('section',undefined,'planning-section'), roster=element('div'), grades=element('div'), curriculum=element('div'), results=element('div');
      const toolbar=element('div',undefined,'planning-controls'), status=element('p',undefined,'muted'), summary=element('div');
      status.setAttribute('role','status');
      const storageKey=staffingDraftStorageKey(plan.year);
      let draft=initialStaffProjection(plan);
      try{draft=readStaffingDraft(plan)||draft;}catch(error){status.textContent='Saved projection could not be opened.';}
      const subjectChoices=()=>[...new Set(projectionTerms(plan).flatMap(term=>plan.terms[term].groups.map(g=>g.subject))
        .filter(isWorkforceTeaching).concat(draft.rules.map(r=>r.subject).filter(Boolean)))].sort();
      const departments=()=>[...new Set(subjectChoices().map(projectionDepartment).concat(draft.staff.map(t=>t.department).filter(Boolean)))].sort();
      const button=(text,fn)=>{const b=element('button',text);b.type='button';b.onclick=fn;return b;};
      function set(value,change){change(value);recalculate();}
      function input(label,value,change,{numeric=false,max=999,list}={}){
        const control=element('input');control.setAttribute('aria-label',label);control.value=(numeric?displayNumber(value):value)??'';
        if(numeric){control.type='number';control.min='0';control.max=max;control.step='1';}
        if(list)control.setAttribute('list',list);
        control.onchange=()=>{
          if(!control.reportValidity()){control.value=(numeric?displayNumber(value):value)??'';return;}
          const next=numeric?(control.value===''?null:Number(control.value)):control.value.trim();
          if(numeric)control.value=displayNumber(next)??'';
          set(next,change);
        };
        return control;
      }
      function select(label,choices,value,change){
        const control=element('select');control.setAttribute('aria-label',label);
        scheduleOptions(control,choices,value);control.onchange=()=>set(control.value,change);return control;
      }
      function toggleChoices(label,choices,selected,change){
        const details=element('section',undefined,'portal-display'), summary=element('h3',label+' ('+selected.length+')');details.append(summary);
        for(const choice of choices){
          const wrap=element('label'), box=element('input');box.type='checkbox';box.checked=selected.includes(choice);
          wrap.append(box,document.createTextNode(String(choice)));details.append(wrap,element('br'));
          box.onchange=()=>{change(box.checked?[...selected,choice]:selected.filter(x=>x!==choice));selected=choices.filter((_,i)=>details.querySelectorAll('input')[i].checked);summary.textContent=label+' ('+selected.length+')';recalculate();};
        }
        return details;
      }
      function teacherAvailability(teacher){
        const details=element('section',undefined,'portal-display');
        details.append(element('h3','Unavailable'),element('p','Enter day and period codes, for example 0:p1, 4:p6. Sunday is 0 and Thursday is 4.','muted'));
        for(const term of projectionTerms(plan)){
          const control=input(term+' unavailable for '+teacher.name,(teacher.unavailable?.[term]||[]).join(', '),value=>{
            teacher.unavailable=teacher.unavailable||{};teacher.unavailable[term]=value.split(/[,\s]+/).filter(Boolean);
          });
          control.pattern=String.raw`\s*(?:[0-6]:p[1-9][0-9]*(?:(?:,|\s)+[0-6]:p[1-9][0-9]*)*)?\s*`;
          const label=element('label',term+' ');label.append(control);details.append(label);
        }
        return details;
      }
      function editTable(title,headers,rows){
        const wrap=staffingValueTable(title,headers,rows.map(row=>row.map(value=>typeof value==='object'?'':value)));
        wrap.querySelectorAll('tbody tr').forEach((tr,i)=>[...tr.cells].forEach((cell,j)=>{
          const value=rows[i][j];if(value instanceof Node)cell.append(value);
        }));return wrap;
      }
      function save(){
        try{localStorage.setItem(storageKey,JSON.stringify(draft));status.textContent=draft.review?.baseline?'Starting plan reviewed. Draft saved in this browser.':'Draft saved in this browser.';}
        catch(error){status.textContent='Browser storage is unavailable. This draft will last until you close the page.';}
      }
      function recalculate(){
        save();
        const patternKeys=draft.rules.filter(r=>r.subject).flatMap(r=>(r.term==='both'?projectionTerms(plan):[r.term])
          .map(term=>[r.grade,r.subject.toLowerCase(),term].join('|')));
        if(patternKeys.length!==new Set(patternKeys).size){
          results.replaceChildren(element('p','Two subject patterns apply to the same grade and semester. Keep one pattern per semester before calculating coverage.','issue'));
          return;
        }
        const run=projectionTerms(plan).map(term=>calculateStaffProjection(plan,draft,term));
        const confirmed=projectionTerms(plan).map(term=>calculateStaffProjection(plan,draft,term,false));
        const subjects=[...new Set(run.flatMap(r=>[...r.totals.keys()]))].sort();
        const pair=(subject,key)=>run.map(r=>r.totals.get(subject)?.[key]||0).join(' / ');
        const leaving=draft.staff.filter(t=>t.status==='leaving');
        const added=draft.staff.filter(t=>['added','confirmed'].includes(t.status));
        const replacements=new Set(leaving.map(t=>t.replacement).filter(id=>added.some(t=>t.id===id)));
        const retained=draft.staff.filter(t=>t.status==='retained').length;
        summary.replaceChildren(planningCards([
          ['Current draft staff',retained+leaving.length],['Confirmed staff',retained+added.filter(t=>t.status==='confirmed').length],['With proposed hires',retained+added.length],['Leaving',leaving.length],
          ['New replacements',replacements.size],['Other additions',added.length-replacements.size],['Classes',sumValues(draft.grades.map(g=>g.sections))]
        ]));
        results.replaceChildren(element('h3','Generated figures'),staffingValueTable('Weekly periods by subject',['Subject','Saved demand','Projected demand','Change','Leaving staff’s saved periods','Uncovered with confirmed staff','Uncovered with proposed hires'],
          subjects.map(subject=>[subject,pair(subject,'baseline'),pair(subject,'demand'),
            run.map(r=>{const x=r.totals.get(subject);return x?x.demand-x.baseline:0;}).join(' / '),pair(subject,'replace'),confirmed.map(r=>r.totals.get(subject)?.open||0).join(' / '),pair(subject,'open')])),
          staffingValueTable('Class capacity by grade',['Grade','Sections','Students','Class size limit','Seats','Sections needed'],draft.grades.map(g=>[
            g.grade,g.sections,g.students??'—',g.size??'—',g.size==null?'—':g.sections*g.size,
            g.students==null||!g.size?'—':Math.ceil(g.students/g.size)])),
          ...(draft.rules.some(r=>r.subject)?[staffingValueTable('Edited lesson patterns',['Grade','Subject','Semesters','Weekly lessons per group','Weekly periods per group'],
            draft.rules.filter(r=>r.subject).map(r=>[r.grade,r.subject,r.term==='both'?'1 and 2':r.term,r.singles+r.doubles,r.singles+2*r.doubles]))]:[]),
          staffingValueTable('Projected weekly loads',['Teacher','Department',...projectionTerms(plan).map(term=>staffingTermName(plan,term)+' load')],draft.staff.filter(t=>['retained','added','confirmed'].includes(t.status))
            .map(t=>[t.name,t.department||'—',...run.map(r=>r.loads.get(t.id)||0)])));
        results.prepend(projectionStaffingTable(draft,confirmed),element('p','The minimum uses the larger semester gap and whole groups where each group has the same load. Shared teachers may be needed elsewhere, and timetable clashes can increase the requirement.','muted'),renderProjectionReadiness(plan,draft,run));
        if(run.some(r=>r.incomplete))results.append(element('p','Review demand. A grade has no template, or a saved subject group has no section membership to resize. Set its weekly pattern under Subjects.','issue'));
      }
      function redraw(){
        const departmentList=element('datalist');departmentList.id='projection-departments';
        for(const value of departments()){const option=element('option');option.value=value;departmentList.append(option);}
        const subjectList=element('datalist');subjectList.id='projection-subjects';
        for(const value of subjectChoices()){const option=element('option');option.value=value;subjectList.append(option);}
        const baselineGrades=Object.keys(plan.enrolment).map(Number);
        const addTeacher=(label,staffStatus)=>button(label,()=>{draft.staff.push({id:'draft-'+draft.nextId++,name:'New teacher',status:staffStatus,department:'',subjects:[],grades:[],preferredSubjects:[],target:null,caps:projectionTerms(plan).map(()=>27),replacement:''});redraw();});
        roster.replaceChildren(departmentList,subjectList,element('p','Set Leaving to release a teacher’s load. Choose an active replacement or leave the post open. Use Exclude from scenario for unused roster slots. Set a preferred load and the maximum for each semester.','muted'),addTeacher('Add current teacher','retained'),addTeacher('Add confirmed hire','confirmed'),addTeacher('Add proposed hire','added'),
          editTable('Roster',['Teacher','Status','Replacement','Department','Subject and grade choices','Preferred load',...projectionTerms(plan).map(term=>staffingTermName(plan,term)+' max'),'Unavailable slots'],draft.staff.map(t=>{
            const choices=element('div');choices.append(toggleChoices('Can teach',departments(),t.subjects,v=>t.subjects=v),
              toggleChoices('Preferred subjects',departments(),t.preferredSubjects,v=>t.preferredSubjects=v),
              toggleChoices('Preferred grades',draft.grades.map(g=>g.grade),t.grades,v=>t.grades=v));
            return [input('Teacher name',t.name,v=>{if(v)t.name=v;}),select('Status for '+t.name,[['review','Decide status'],['retained','Retained'],['leaving','Leaving'],['confirmed','Confirmed hire'],['added','Proposed hire'],['excluded','Exclude from scenario']],t.status,v=>{
              t.status=v;t.replacement='';for(const p of draft.staff)if(p.replacement===t.id)p.replacement='';redraw();
            }),t.status==='leaving'?select('Replacement for '+t.name,[['','Decide replacement'],['none','Leave post open'],...draft.staff.filter(p=>(p.status==='retained'||p.status==='added'||p.status==='confirmed')&&!draft.staff.some(q=>q!==t&&q.replacement===p.id)).map(p=>[p.id,p.name])],t.replacement,v=>{t.replacement=v;redraw();}):'—',
              input('Department for '+t.name,t.department,v=>{t.department=v;redraw();},{list:departmentList.id}),choices,
              input('Preferred load for '+t.name,t.target,v=>t.target=v,{numeric:true,max:60}),
              ...t.caps.map((cap,i)=>input('Semester '+(i+1)+' maximum for '+t.name,cap,v=>t.caps[i]=v,{numeric:true,max:60})),
              teacherAvailability(t)];
          })));
        const gradeNumber=input('New grade level',null,()=>{},{numeric:true,max:99});
        grades.replaceChildren(element('p','Enter planned headcounts or leave them blank. Class size changes the number of seats, while sections and subject patterns drive teaching demand.','muted'),
          gradeNumber,button('Add grade level',()=>{const grade=Number(gradeNumber.value);if(!gradeNumber.reportValidity()||!grade||draft.grades.some(g=>g.grade===grade))return;
            draft.grades.push({grade,sections:1,students:null,size:null,template:null});draft.grades.sort((a,b)=>a.grade-b.grade);redraw();}),
          editTable('Grades and classes',['Grade','Sections','Students','Class size','Template for added sections','Remove'],draft.grades.map(g=>[
            g.grade,input('Grade '+g.grade+' sections',g.sections,v=>g.sections=v??0,{numeric:true,max:99}),
            input('Grade '+g.grade+' students',g.students,v=>g.students=v,{numeric:true,max:99999}),
            input('Grade '+g.grade+' class size limit',g.size,v=>g.size=v||null,{numeric:true,max:999}),
            select('Grade '+g.grade+' template',[['','No template'],...baselineGrades.map(v=>[v,'Grade '+v])],g.template??'',v=>g.template=Number(v)||null),
            button('Remove',()=>{draft.grades=draft.grades.filter(x=>x!==g);draft.rules=draft.rules.filter(x=>x.grade!==g.grade);redraw();})])));
        curriculum.replaceChildren(element('p','Add a pattern to replace the saved demand for a subject in a grade. Choose its semester, then enter the number of weekly singles and doubles. One single plus two doubles means three lessons and five periods. Use two rows for different semester patterns. To combine sections, enter the total number of groups and list memberships in order, for example 1+2;3+4;5+6.','muted'),
          button('Add subject pattern',()=>{if(!draft.grades.length)return;draft.rules.push({grade:draft.grades[0].grade,subject:'',term:'both',singles:0,doubles:0,groups:1});redraw();}),
          editTable('Subject patterns',['Grade','Subject','Runs in','Singles / week','Doubles / week','Groups per section','Total groups override','Sections per group','Group size','Preferred time','Remove'],draft.rules.map(r=>[
            select('Grade',draft.grades.map(g=>[g.grade,'Grade '+g.grade]),r.grade,v=>r.grade=Number(v)),
            input('Subject',r.subject,v=>{r.subject=v;redraw();},{list:subjectList.id}),
            select('Semester',[['both','All Semesters'],...projectionTerms(plan).map(term=>[term,staffingTermName(plan,term)])],r.term,v=>r.term=v),
            input('Singles per week',r.singles,v=>r.singles=v??0,{numeric:true,max:40}),
            input('Doubles per week',r.doubles,v=>r.doubles=v??0,{numeric:true,max:20}),
            input('Groups per section',r.groups,v=>r.groups=v??0,{numeric:true,max:10}),
            input('Total groups override',r.totalGroups,v=>r.totalGroups=v,{numeric:true,max:999}),
            input('Sections per group, for example 1+2;3+4;5+6',r.members,v=>r.members=v),
            input('Students per teaching group',r.seats,v=>r.seats=v,{numeric:true,max:999}),
            select('Preferred time of day',[['any','Any time'],['beginning','Beginning'],['middle','Middle'],['end','End']],r.preference||'any',v=>r.preference=v),
            button('Remove pattern',()=>{draft.rules=draft.rules.filter(x=>x!==r);redraw();})])));
        baseline.replaceChildren(element('p','Check the saved roster and section counts before planning changes.'),element('label','Target school year '),select('Target school year',workforceYears.map(({year})=>[year,workforceYearLabel(year)]),draft.targetYear??plan.year+1,v=>draft.targetYear=Number(v)),
          staffingValueTable('Saved plan · '+workforceYearLabel(plan.year),['Grade','Sections','Recorded section counts'],Object.entries(plan.enrolment).map(([g,sections])=>[g,sections.length,sections.filter(([,size])=>size!=null).length])),
          staffingValueTable('Saved roster',['Teacher',...projectionTerms(plan).map(term=>staffingTermName(plan,term)+' maximum')],plan.teachers.map(t=>[t.name,...projectionTerms(plan).map(term=>plan.terms[term].allowances[t.id]??'—')])),
          button('Confirm starting plan reviewed',event=>{
            draft.review={...draft.review,baseline:true};
            const reviewButton=event.currentTarget;
            reviewButton.textContent='Continue to staff changes';
            recalculate();
            showPane('Staff changes').focus();
          }));
        if(draft.review?.baseline)baseline.lastElementChild.textContent='Continue to staff changes';
        resources.replaceChildren(element('label','Maximum weekly teaching periods for a new post '),input('Maximum weekly teaching periods for a new post',draft.hireCap??27,v=>draft.hireCap=v,{numeric:true,max:60}),element('p','Keep a known room fixed or let the trial choose from suitable rooms. Confirm shared-room availability for the projection year.'),editTable('Rooms by subject',['Subject','Room rule'],subjectChoices().map(subject=>[subject,
          select('Room rule for '+subject,[['','Keep saved room when known'],['flexible','Any suitable room'],...plan.rooms.filter(room=>room.subjects.includes(projectionDepartment(subject))||room.subjects.includes(subject)).map(room=>[room.id,room.name])],
            draft.roomRules[subject]||'',v=>draft.roomRules[subject]=v)])));
        recalculate();
      }
      const baseline=element('div'),resources=element('div');
      const panes=new Map([['Starting plan',baseline],['Staff changes',roster],['Classes',grades],['Teaching rules',curriculum],['Rooms',resources],['Results',results]]);
      function showPane(selected){
        toolbar.replaceChildren(...[...panes].map(([label,pane])=>{
          pane.hidden=label!==selected;return pill(label,label===selected,()=>showPane(label));
        }),button('Reset to saved plan',()=>{if(confirm('Discard the staffing draft for '+workforceYearLabel(plan.year)+'?')){draft=initialStaffProjection(plan);redraw();}}));
        return toolbar.querySelector('[aria-pressed=true]');
      }
      root.append(element('p','Start from the selected year’s saved plan and edit a private draft. Coverage estimates keep whole teaching groups and use your eligibility and workload limits.','muted'),summary,toolbar,status,baseline,roster,grades,curriculum,resources,results);
      showPane('Starting plan');
      redraw();return root;
    }

    function renderStaffingYear(plan){
      const view=element('div'), tabs=element('nav',undefined,'category-tiles staffing-view-tiles'), body=element('div');
      const termIds=projectionTerms(plan), terms=termIds.map(term=>plan.terms[term]), grades=planningEnrolment(plan);
      const termNames=termIds.map(id=>plan.structure?.terms.find(item=>item.id===id)?.name||id);
      const total=plan.studentRecord?.total??(grades.every(g=>g.total!==null)?sumValues(grades.map(g=>g.total)):null);
      const names=new Map(plan.teachers.map(t=>[t.id,t.name]));
      const subjectNames=[...new Set(terms.flatMap(t=>t.groups.map(g=>g.subject)))].filter(isWorkforceTeaching).sort();
      const teachers=(term,predicate)=>[...new Set(term.groups.filter(predicate).flatMap(g=>g.assigned))].filter(id=>names.has(id));
      view.append(planningCards([
        ['Students',total??'Not recorded'],['Staff',names.size],
        ['Classes',sumValues(grades.map(g=>g.sections)),grades.map(g=>'G'+g.grade+' '+g.sections).join(' · ')],
        ['Teaching spaces',plan.rooms.length]
      ]),tabs,element('p','A figure spanning both columns applies to both semesters.','muted'),body);
      const pages={
        'Staff projections':()=>body.append(renderManualStaffProjection(plan)),
        'Compare scenarios':()=>body.append(renderStaffingScenarioComparison(plan)),
        Overview:()=>{
          const rows=[
            ['Weekly bell periods',...terms.map(t=>sumValues(t.daily.map(d=>d.slots)))],
            ['Weekly class periods',...terms.map(t=>sumValues(t.groups.map(g=>g.periods)))],
            ...staffingTimetableRows(terms),
            ...grades.map(g=>['Teachers in Grade '+g.grade,...terms.map(t=>teachers(t,row=>row.grade===g.grade&&isWorkforceTeaching(row.subject)).length)])
          ];
          for(const count of [1,2,3])rows.push(['Teachers across '+count+(count===1?' grade':' grades'),...terms.map(t=>
            [...names.keys()].filter(id=>new Set(t.groups.filter(g=>isWorkforceTeaching(g.subject)&&g.assigned.includes(id)).map(g=>g.grade)).size===count).length)]);
          body.append(staffingComparison('At a glance','Measure',rows,termNames));
          body.append(element('p','Weekly hours count each teacher named on placed lesson, planning or meeting blocks. Break duties are excluded. Partial hours describe saved blocks only.','muted'));
          const enrolled=staffingValueTable('Enrolment by grade',['Grade','Classes','Students','Projected classes'],
            grades.map(g=>['Grade '+g.grade,g.sections,g.total??'—',g.projected??'—']));
          body.append(enrolled);
        },
        'Data checks':()=>{
          const roster=new Set(names.keys());
          const audit=terms.map((term,index)=>{
            const key=termIds[index], groups=staffingPlanGroups(plan,key,{});
            const rooms=staffingRoomPressure(plan,key,groups,{});
            const load=new Map();
            for(const group of groups)for(const id of new Set(group.assigned))if(roster.has(id))load.set(id,(load.get(id)||0)+group.periods);
            return {rooms,gap:projectStaffingCapacity(plan,key,groups,{}),
              open:sumValues(groups.filter(g=>!g.assigned.some(id=>roster.has(id))).map(g=>g.periods)),
              over:sumValues([...load].map(([id,n])=>Math.max(0,n-term.allowances[id]))),
              overNames:[...load].filter(([id,n])=>n>term.allowances[id]).map(([id,n])=>names.get(id)+' ('+n+' / '+term.allowances[id]+')').join(' · ')};
          });
          body.append(staffingComparison('Saved plan checks','Measure',[
            ['Timetable coverage',...terms.map(staffingTimetableStatus)],
            ['Unassigned weekly class periods',...audit.map(a=>a.open)],
            ['Weekly periods above staff limits',...audit.map(a=>a.over)],
            ['Staff above their limit · load / limit',...audit.map(a=>a.overNames||'—')],
            ['Weekly periods with no group size recorded or inferred',...audit.map(a=>sumValues(a.rooms.pressure.map(r=>r.unknownSeats)))],
            ['Scheduled class periods without a room',...terms.map(t=>t.placed?t.missingRoom:'—')]
          ],termNames),staffingProjectionAlerts(plan,audit,grades));
        },
        Subjects:()=>{
          const picker=element('select'), label=element('label','Subject '), detail=element('div');
          scheduleOptions(picker,[['','All subjects'],...subjectNames.map(name=>[name,name])],
            subjectNames.includes(staffingYearSubject)?staffingYearSubject:'');
          label.append(picker);body.append(label,detail);
          function draw(){
            const subject=picker.value;
            const periods=(t,name)=>sumValues(t.groups.filter(g=>g.subject===name).map(g=>g.periods));
            const staff=(t,name)=>teachers(t,g=>g.subject===name);
            if(!subject){
              detail.replaceChildren(staffingComparison('Weekly periods / teachers','Subject',subjectNames.map(name=>
                [name,...terms.map(t=>periods(t,name)+' / '+staff(t,name).length)])));
              return;
            }
            const rows=[
              ['Weekly periods',...terms.map(t=>periods(t,subject))],
              ['Teachers',...terms.map(t=>staff(t,subject).map(id=>names.get(id)).sort().join(' · ')||'—')]
            ];
            for(const [index,label] of ['Before Break 1','Between breaks','After Break 2'].entries()){
              rows.push([label,...terms.map(t=>t.placed?sumValues(Object.values(t.timing[subject]||{}).map(days=>days[index])):'—')]);
            }
            detail.replaceChildren(staffingComparison(subject,'Measure',rows));
            if(terms.some(t=>t.placed))detail.append(workforceChart('Lesson timing',[['Sem 1','#146557'],['Sem 2','#3b72ab']],
              rows.slice(2).map(([name,a,b])=>[name,[typeof a==='number'?a:0,typeof b==='number'?b:0]])));
          }
          picker.onchange=()=>{staffingYearSubject=picker.value;draw();};draw();
        },
        Timetable:()=>{
          body.append(staffingComparison('Coverage and hours','Measure',staffingTimetableRows(terms)));
          body.append(staffingComparison('Bell periods / scheduled teacher periods','Day',terms[0].daily.map(({day})=>
            [scheduleDays[day],...terms.map(t=>{const d=t.daily.find(row=>row.day===day);return d?d.slots+' / '+(t.placed?d.teacherPeriods:'—'):'—';})])));
          const picker=element('select'), label=element('label','Teacher '), detail=element('div');
          const scheduled=[...new Set(terms.flatMap(t=>Object.values(t.slotTeachers).flatMap(day=>Object.keys(day))))].sort();
          scheduleOptions(picker,[['','Choose a teacher'],...scheduled.map(name=>[name,name])],'');
          label.append(picker);body.append(label,detail);
          picker.onchange=()=>detail.replaceChildren(...(picker.value?[staffingComparison('Scheduled teacher periods','Day',
            terms[0].daily.map(({day})=>[scheduleDays[day],...terms.map(t=>t.placed?(t.slotTeachers[day]?.[picker.value]||0):'—')]))]:[]));
        },
        Rooms:()=>{
          body.append(staffingComparison('Room snapshot','Measure',[
            ['Class periods without a room',...terms.map(t=>t.placed?t.missingRoom:'—')],
            ['Rooms used by multiple teachers',...terms.map(t=>t.placed?Object.values(t.roomUse).filter(r=>r.teachers.length>1).length:'—')]
          ]));
          const picker=element('select'), label=element('label','Room '), detail=element('div');
          scheduleOptions(picker,[['','Choose a room'],...plan.rooms.map(r=>[r.id,r.name])],'');
          label.append(picker);body.append(label,detail);
          picker.onchange=()=>{
            const room=plan.rooms.find(r=>r.id===picker.value);
            if(!room){detail.replaceChildren();return;}
            detail.replaceChildren(planningCards([
              ['Work base',room.bases.map(id=>names.get(id)).join(' · ')||room.holder||'—'],
              ['Capacity',room.capacity??'—']
            ]),staffingComparison(room.name,'Measure',[
              ['Used periods',...terms.map(t=>t.placed?t.roomUse[room.id]?.used||0:'—')],
              ['Overlapping periods',...terms.map(t=>t.placed?t.roomUse[room.id]?.overlaps||0:'—')],
              ['Teachers using the room',...terms.map(t=>t.roomUse[room.id]?.teachers.join(' · ')||'—')]
            ]));
          };
        },
        'What if?':()=>body.append(staffingPlanningScenario(plan,'year',[],true))
      };
      function draw(){
        tabs.replaceChildren(...Object.keys(pages).map(page=>pill(page,page===staffingYearPage,()=>{staffingYearPage=page;draw();})));
        body.replaceChildren();pages[staffingYearPage]();
      }
      draw();return view;
    }
    function renderStaffingPlanning(){
      const panel=byId('staffing-planning'),plan=staffingPlanning;
      if(!plan?.active){panel.replaceChildren(element('p','This year has no saved plan.','muted'));return;}
      const selector=element('select'), label=element('label','Show ');
      const terms=projectionTerms(plan);
      if(staffingPlanningTerm!=='year'&&!terms.includes(staffingPlanningTerm))staffingPlanningTerm='year';
      scheduleOptions(selector,[...terms.map(term=>[term,staffingTermName(plan,term)]),['year','Whole Year']],staffingPlanningTerm);
      label.append(selector);
      selector.onchange=()=>{staffingPlanningTerm=selector.value;renderStaffingPlanning();};
      const view=staffingPlanningTerm==='year'?renderStaffingYear(plan):element('section');
      if(staffingPlanningTerm!=='year')renderStaffingSemester(view,plan,staffingPlanningTerm,[],true);
      panel.replaceChildren(label,view);
    }
    function renderStaffingSemester(panel,plan,term,updates,showControls){
      const stats=plan.terms[term];
      const gradeRows=planningEnrolment(plan), people=new Map(plan.teachers.map(t=>[t.id,t.name]));
      const subjects=new Map(), teacherGrades=new Map(), teachersByGrade=new Map(gradeRows.map(g=>[g.grade,new Set()]));
      for(const group of stats.groups){
        if(!isWorkforceTeaching(group.subject))continue;
        if(!subjects.has(group.subject))subjects.set(group.subject,{teachers:new Set(),periods:0});
        const subject=subjects.get(group.subject);subject.periods+=group.periods;
        for(const id of new Set(group.assigned)){
          if(!people.has(id))continue;
          subject.teachers.add(id);teachersByGrade.get(group.grade)?.add(id);
          if(!teacherGrades.has(id))teacherGrades.set(id,new Set());
          teacherGrades.get(id).add(group.grade);
        }
      }
      const schoolTotal=plan.studentRecord?.total??(gradeRows.every(g=>g.total!==null)?sumValues(gradeRows.map(g=>g.total)):null);
      const weekly=sumValues(stats.daily.map(day=>day.slots)), minutes=sumValues(stats.daily.map(day=>day.minutes));
      const base=staffingRoomPressure(plan,term,stats.groups,{});
      const activeTeaching=teacherGrades.size, noGroups=plan.teachers.length-activeTeaching;
      const numberByGrade=count=>[...teacherGrades.values()].filter(grades=>grades.size===count).length;
      const cards=planningCards([
        ['Active staff',plan.teachers.length,activeTeaching+' assigned to subjects'],
        ['Students',schoolTotal??'Not recorded',schoolTotal!==null?(plan.year>2026?'Projected enrolment':'Saved enrolment'):
          sumValues(gradeRows.map(g=>g.known))+' sections with counts'],
        ['Classes',sumValues(gradeRows.map(g=>g.sections)),gradeRows.map(g=>'G'+g.grade+' '+g.sections).join(' · ')],
        ['Teaching spaces',plan.rooms.length,base.bases+' staff with a matched work base'],
        ['Bell periods per week',weekly,stats.daily.map(day=>day.slots).join(' / ')],
        ['Scheduled teacher hours',staffingScheduledHours(stats,minutes),staffingTimetableStatus(stats)]
      ]);
      const pair=element('div',undefined,'planning-pair');
      pair.append(workforceChart('Sections and teachers by grade',[['Sections','#3b72ab'],['Teachers','#146557']],
        gradeRows.map(g=>['Grade '+g.grade,[g.sections,teachersByGrade.get(g.grade).size]])),
        workforceChart('How many grades each teacher teaches',[['Teachers','#146557']],
          [['1 grade',[numberByGrade(1)]],['2 grades',[numberByGrade(2)]],['3 grades',[numberByGrade(3)]],['No subjects assigned',[noGroups]]]));
      const subjectRows=[...subjects].sort(([a],[b])=>a.localeCompare(b));
      const subjectView=planningDetails('Teachers by subject · '+subjectRows.length+' subjects',
        workforceChart('Teachers assigned by subject',[['Teachers','#146557']],subjectRows.map(([subject,m])=>[subject,[m.teachers.size]])),
        planningDetails('Show teacher names and period counts',workforceTable('Subject allocations',['Subject','Teachers','Weekly periods'],
          subjectRows.map(([s,m])=>[s,[...m.teachers].map(id=>people.get(id)).sort().join(', ')||'Unassigned',m.periods]))));
      const daily=element('div',undefined,'planning-pair');
      daily.append(workforceChart('Bell periods by day',[['Periods','#3b72ab']],stats.daily.map(d=>[scheduleDays[d.day],[d.slots]])),
        stats.placed?workforceChart('Scheduled teacher periods by day',[['Teacher periods','#146557']],
          stats.daily.map(d=>[scheduleDays[d.day],[d.teacherPeriods]])):element('p','Save a timetable to see when staff are teaching.','muted'));
      const dailyDetail=planningDetails('Daily and weekly workload details',
        workforceTable('Scheduled load and peak concurrency',['Day','Bell periods','Teacher periods','Teacher hours','Most teachers at once'],
          stats.daily.map(d=>[scheduleDays[d.day],d.slots,stats.placed?d.teacherPeriods:'—',stats.placed?(d.minutes/60).toFixed(1):'—',stats.placed?d.peak:'—'])),
        workforceTable('Teacher periods by day',['Teacher',...stats.daily.map(d=>scheduleDays[d.day]),'Week'],
          [...new Set(stats.daily.flatMap(d=>Object.keys(stats.slotTeachers[d.day])))].sort().map(name=>{
            const loads=stats.daily.map(d=>stats.slotTeachers[d.day][name]||0);return [name,...loads,sumValues(loads)];
          })));
      const timing=element('section',undefined,'planning-section');
      timing.append(element('h3','When subjects are taught'));
      const timingGrid=element('div'), dayFilter=element('select'), timeLabel=element('label','Day ');
      scheduleOptions(dayFilter,[['','All week'],...stats.daily.map(d=>[d.day,scheduleDays[d.day]])],'');
      timeLabel.append(dayFilter);timing.append(timeLabel,timingGrid);
      const updateTiming=()=>{
        if(!stats.placed){timingGrid.replaceChildren(element('p','Save a timetable to see lesson timing.','muted'));return;}
        const series=[['Before Break 1','#146557'],['Between breaks','#3b72ab'],['After Break 2','#bd792f']];
        const rows=subjectRows.map(([subject])=>{
          const days=stats.timing[subject]||{};
          const counts=(dayFilter.value===''?Object.values(days):[days[dayFilter.value]||[0,0,0]])
            .reduce((sum,counts)=>sum.map((value,i)=>value+counts[i]),[0,0,0]);
          return [subject,counts];
        });
        timingGrid.replaceChildren(workforceChart('Lesson periods in each part of the day',series,rows),
          planningDetails('Exact timing counts',workforceTable('Lesson periods',['Subject',...series.map(item=>item[0])],
            rows.map(([subject,counts])=>[subject,...counts]))));
      };
      dayFilter.onchange=updateTiming;updateTiming();
      const roomUse=element('section',undefined,'planning-section');
      roomUse.append(element('h3','Rooms and teacher work bases'),planningCards([
        ['Staff with a matched work base',base.bases],
        ['Teaching spaces',plan.rooms.length],
        ['Scheduled class periods without a room',stats.placed?stats.missingRoom:'—'],
        ['Rooms used by multiple teachers',stats.placed?Object.values(stats.roomUse).filter(r=>r.teachers.length>1).length:'—']
      ]),planningDetails('Room list, work bases and weekly use',workforceTable('Teaching spaces',
        ['Space','Recorded work base','Usual subjects','Max students','Used periods','Periods with overlaps','Other teachers using the room'],
        plan.rooms.map(r=>{
          const use=stats.roomUse[r.id], holders=r.bases.map(id=>people.get(id));
          const normalize=name=>String(name).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
          const isHolder=name=>holders.some(holder=>normalize(holder).every(token=>normalize(name).includes(token)));
          return [r.name,holders.join(', ')||r.holder||'—',r.subjects.join(' / '),r.capacity??'—',
            stats.placed?use?.used||0:'—',stats.placed?use?.overlaps||0:'—',
            use?.teachers.filter(name=>!isHolder(name)).join(', ')||'—'];
        }))));
      panel.append(cards,pair,staffingPlanningScenario(plan,term,updates,showControls),subjectView,daily,dailyDetail,timing,roomUse,
        planningDetails('Students and sections by grade',workforceTable('Saved enrolment',['Grade','Sections','Projected sections','Grade students','Sections with counts'],
          gradeRows.map(g=>['Grade '+g.grade,g.sections,g.projected??'—',g.total??'—',g.known+' / '+g.sections]))));
    }
    let projectionReportRequest=0;
    async function renderProjectionReport(year){
      const panel=byId('report-staffing-projection');
      if(!panel)return;
      const request=++projectionReportRequest;
      panel.replaceChildren();
      try{
        const saved=localStorage.getItem(staffingDraftStorageKey(year));
        if(!saved)return;
        const plan=JSON.parse(await projectionRpc('getStaffingPlanningData',year));
        if(request!==projectionReportRequest||year!==workforceYear||!plan.active)return;
        const draft=readStaffingDraft(plan);
        if(!draft)return;
        const confirmed=projectionTerms(plan).map(term=>calculateStaffProjection(plan,draft,term,false));
        const proposed=projectionTerms(plan).map(term=>calculateStaffProjection(plan,draft,term));
        const subjects=[...new Set(proposed.flatMap(r=>[...r.totals.keys()]))].sort();
        const pair=(runs,subject,key)=>runs.map(r=>r.totals.get(subject)?.[key]||0).join(' / ');
        panel.replaceChildren(projectionStaffingTable(draft,confirmed),workforceTable('Your staffing draft · '+workforceYearLabel(draft.targetYear??year+1),['Subject','Required','Open with confirmed staff','Open with proposed hires'],subjects.map(s=>[s,pair(proposed,s,'demand'),pair(confirmed,s,'open'),pair(proposed,s,'open')])),...projectionQuestions(plan,draft,proposed).map(issue=>element('p',issue,'issue')));
      }catch(error){if(request===projectionReportRequest&&year===workforceYear)panel.replaceChildren(element('p',error.message,'issue'));}
    }
    function renderWorkforce() {
      if(byId('report-type')?.value==='staffing'&&!byId('reports-view').hidden)renderProjectionReport(workforceYear);
      setOptions(byId('workforce-year'), workforceYears.map(({year}) =>
        ({id: String(year), name: workforceYearLabel(year)})), String(workforceYear), 'Choose school year');
      if(byId('report-staffing-year'))setOptions(byId('report-staffing-year'),workforceYears.map(({year})=>
        ({id:String(year),name:workforceYearLabel(year)})),String(workforceYear),'Choose school year');
      if(!byId('workforce').hidden)loadStaffingPlanning();
      renderWorkforceRequirements();
      renderWorkforceBrief();
      const rows = workforceYears.map(year => {
        if(!year.active)return [workforceYearLabel(year.year),'Plan not set up','—','—','—','—','—','—'];
        const terms=workforceTerms(year),totals=terms.map(term=>workforceTotals(year,term));
        return [workforceYearLabel(year.year),year.headcount,year.plannedHires,
          year.sectionsByGrade.map(row=>'G'+row.grade+': '+row.sections.length).join(' / '),
          semesterOrder(terms,year.structure),totals.map(term=>term.periods).join(' / '),
          totals.map(term=>term.open).join(' / '),year.teachers.filter(teacher=>!teacher.active).length];
      });
      byId('workforce-summary').replaceChildren(workforceTable('Year-by-year comparison',
        ['School year','Active roster','New hire placeholders','Sections by grade','Semester order',
          'Teaching periods','Teaching without a teacher','Inactive teachers with classes'],rows));
      const year = workforceYears.find(item => item.year === workforceYear);
      const details = byId('workforce-details');
      const audit=byId('workforce-audit');
      if (!year?.active) {
        details.replaceChildren(element('p', 'This school year has no allocation plan yet.'));
        audit.replaceChildren();
        byId('workforce-inputs').replaceChildren();
        return;
      }
      const terms=workforceTerms(year);
      const loadTotals = term => {
        const totals = {teaching: 0, lifeSkills: term['Life Skills'] || 0, duties: 0};
        for (const [id, periods] of Object.entries(term||{})) {
          if (id === 'Life Skills') continue;
          if (isAdditionalResponsibility({id, breakDuty: id === 'Break Monitor Duty'})) totals.duties += periods;
          else totals.teaching += periods;
        }
        return totals;
      };
      details.replaceChildren(
        workforceTable(workforceYearLabel(year.year) + ' · Weekly allocation by subject and duty',
          ['Subject or duty',...terms.flatMap(term=>['periods','unassigned'].map(label=>semesterName(term,year.structure)+' '+label))],
          year.subjects.map(subject=>[subject.name,...terms.flatMap(term=>[subject[term]?.periods||0,subject[term]?.open||0])])),
        workforceTable('Teacher workload · '+semesterOrder(terms,year.structure),
          ['Teacher','Teaching','Life Skills','Other responsibilities','Total'],
          year.teachers.map(teacher=>{
            const loads=terms.map(term=>loadTotals(teacher[term]||{}));
            const column=read=>loads.map(read).join(' / ');
            return [teacher.name+(teacher.active?'':' (inactive)'),column(load=>load.teaching),
              column(load=>load.lifeSkills),column(load=>load.duties),column(load=>load.teaching+load.lifeSkills+load.duties)];
          }))
      );
      if (year.plannedGroups.length) details.append(workforceTable(
        'How subject groups change the plan',
        ['Subject','Grade','Semester','Group','Status','Teacher','Students','Group periods',
          'Current periods per student','Weekly periods check','Change in teacher and room periods'],
        year.plannedGroups.map(group=>[group.subject,group.grade,group.term,group.name,group.active?'Active':'Draft',
          group.teacher||'Unassigned',group.seats??'Unknown',group.periods,group.requirement.join(' / ')||'Unknown',
          group.requirement.length!==1?'Check by pupil':group.periods===group.requirement[0]?'Matches weekly periods':
            (group.periods-group.requirement[0])+' periods per group member',group.net])));
      audit.replaceChildren(renderCoverageAudit(year),renderEnrollment(year),renderWorkloadAudit(year));
      const limits=element('section',undefined,'portal-display');
      limits.append(element('h3','Set teaching limits and staff time'),renderWorkloadAudit(year,true));
      const enrollment=renderEnrollment(year,true);
      const monitors=element('section',undefined,'portal-display');
      monitors.append(element('h3','Set break duty cover'),renderMonitorInputs(year));
      byId('workforce-inputs').replaceChildren(limits,enrollment,monitors);
    }
    function renderMonitorInputs(year){
      const rows=year.gradeCoverage.filter(row=>row.subject==='Break Monitor Duty');
      const grid=workforceTable('Break monitor requirements',['Semester','Duty','Required monitors',''],
        rows.map(row=>[row.term,row.name,row.requiredMonitors??'Unknown','']));
      [...grid.querySelectorAll('tbody tr')].forEach((row,index)=>{
        const item=rows[index],key='monitors|'+year.year+'|'+item.term+'|'+item.row;
        row.lastElementChild.append(pill('Edit',false,()=>editNumber(item.name,key,year.inputs[key],50,refreshWorkforce)));
      });
      return grid;
    }
    function renderEnrollment(year,edit=false){
      const panel=element('section',undefined,'portal-display');
      panel.append(element('h3','Enrollment and class size'));
      const sections=year.sectionsByGrade.flatMap(({grade,sections})=>sections.map(number=>({grade,number,
        key:'enrollment|'+year.year+'|'+grade+'|'+number})));
      const complete=sections.every(({key})=>year.inputs[key]!=null);
      const counts=sections.map(({key})=>year.inputs[key]).filter(value=>value!=null);
      const fteValues=year.teachers.filter(t=>t.active).map(t=>year.inputs['fte|'+year.year+'|'+t.id]);
      const fte=fteValues.every(value=>value!=null)?sumValues(fteValues):null;
      panel.append(workforceTable('Student numbers and class sizes',['Measure','Value'],[
        ['Entered sections',counts.length+' / '+sections.length],
        ['Enrollment entered',sumValues(counts)+(complete?'':' · partial')],
        ['Mean class size',complete?(sumValues(counts)/sections.length).toFixed(1):'Incomplete'],
        ['Middle School staff FTE',fte??'Incomplete'],
        ['Students per Middle School staff FTE',complete&&fte>0?(sumValues(counts)/fte).toFixed(1):'Incomplete']
      ]));
      const table=workforceTable('Student numbers by class',['Grade','Section','Students','Seats at 22',''],sections.map(({grade,number,key})=>[
        grade,number,year.inputs[key]??'Unknown',year.inputs[key]==null?'Unknown':22-year.inputs[key],'']));
      [...table.querySelectorAll('tbody tr')].forEach((row,i)=>{
        const {grade,number,key}=sections[i];
        if(edit)row.lastElementChild.append(pill('Edit',false,()=>editNumber('Grade '+grade+' · Section '+number,key,year.inputs[key],500,refreshWorkforce)));
      });
      if(year.year===2026)panel.append(element('p','School-reported reference: 316 students across Grades 6–8. Enter section counts to verify distribution and capacity.','muted'));
      if(year.year===2027)panel.append(element('p','Grade 6 planning reference: six sections of 22, or 132 students. Enter section counts to include them in the detailed projections.','muted'));
      panel.append(table);return panel;
    }
    function renderCoverageAudit(year){
      const panel=element('section',undefined,'portal-display');
      panel.append(element('h3','Coverage by grade and semester'));
      const rows=year.gradeCoverage.filter(row=>row.grade);
      const subjects=[...new Set(rows.map(row=>row.subject))].sort();
      const select=element('select');select.setAttribute('aria-label','Coverage semester');
      const terms=workforceTerms(year);
      for(const term of terms) select.add(new Option(semesterName(term,year.structure),term));
      const output=element('div');
      const previous=byId('workforce-audit').querySelector('select')?.value;
      if(terms.includes(previous))select.value=previous;
      const render=()=>{
        const affected=rows.filter(row=>row.term===select.value);
        const capacity=new Map(year.teachers.filter(t=>t.active&&!t.newHire&&workforceHireType(year,t)==='Unclassified'&&
          !year.posts.some(post=>post.replaces===t.id))
          .filter(t=>!['staff:7','staff:27'].includes(t.id)||year.inputs['allowance|'+year.year+'|'+select.value+'|'+t.id]!=null)
          .map(t=>[t.id,Math.max(0,(year.inputs['allowance|'+year.year+'|'+select.value+'|'+t.id]??
            year.inputs['cap|'+year.year]??25)-contactPeriods(t[select.value]))]));
        const subjectsByTeacher=new Map(year.teachers.map(t=>[t.id,new Set(Object.keys(t[select.value]||{}))]));
        const absorbed=new Map();
        const candidates=group=>group.eligible.filter(id=>subjectsByTeacher.get(id)?.has(group.subject)&&capacity.has(id));
        for(const group of affected.filter(row=>row.missing&&
          (isWorkforceTeaching(row.subject)||row.subject==='Life Skills')).sort((a,b)=>
          candidates(a).length-candidates(b).length||b.missing-a.missing)){
          const teacher=candidates(group).filter(id=>capacity.get(id)>=group.missing)
            .sort((a,b)=>capacity.get(a)-capacity.get(b))[0];
          if(teacher){capacity.set(teacher,capacity.get(teacher)-group.missing);absorbed.set(group,group.missing);}
        }
        const table=workforceTable('Uncovered weekly periods',['Subject','Grade 6','Grade 7','Grade 8','Current staff could cover','Still to cover'],
          subjects.map(subject=>{
            const open=affected.filter(row=>row.subject===subject);
            const room=sumValues(open.map(row=>absorbed.get(row)||0));
            return [subject,...[6,7,8].map(grade=>sumValues(open.filter(row=>row.grade===grade).map(row=>row.missing))),
              room,sumValues(open.map(row=>row.missing))-room];
          }));
        const exceptions=affected.filter(row=>row.missing||row.duplicate||row.inactive.length);
        const evidence=element('div');
        function show(rows){
          const list=workforceTable('Classes to check',['Subject','Grade','Class/Group','Open periods','Issue'],
            rows.map(row=>[row.subject,row.grade,row.name,row.missing,[
              row.inactive.length?'Inactive: '+row.inactive.join(', '):'',row.duplicate?'Check duplicate assignment':'',
              row.missing&&!row.inactive.length?'Unassigned':''].filter(Boolean).join(' · ')]));
          [...list.querySelectorAll('tbody tr')].forEach((tr,index)=>{
            const group=rows[index], issue=tr.lastElementChild.textContent;
            linkReportFigure(tr.lastElementChild,group.subject+' Grade '+group.grade+' '+group.name+' '+issue,()=>showGridIssue(
              group.subject+' · Grade '+group.grade+' '+group.name,[issue,group.missing+' weekly periods still unassigned.'],
              [['Open class allocation',()=>openScenarioSource('Classes',{year:year.year,subject:group.subject,term:group.term,
                groupGrade:group.grade,groupName:group.name})]]));
          });
          evidence.replaceChildren(list);
          if(!rows.length)evidence.append(element('p','No coverage exceptions in this selection.','muted'));
        }
        [...table.querySelectorAll('tbody tr')].forEach((row,index)=>{
          for(let column=1;column<=3;column++){
            const cell=row.cells[column],value=Number(cell.textContent);
            if(!value)continue;
            cell.style.backgroundColor='rgba(190,83,36,'+(0.15+Math.min(value,24)/60)+')';
            cell.replaceChildren(pill(String(value),false,()=>show(exceptions.filter(item=>
              item.subject===subjects[index]&&item.grade===column+5))));
          }
        });
        const duty=year.gradeCoverage.filter(row=>row.term===select.value&&row.subject==='Break Monitor Duty');
        const monitors=workforceTable('Break duty cover',['Duty','Assigned monitors','Required monitors','Open monitors'],
          duty.map(row=>[row.name,row.activeAssigned,row.requiredMonitors??'Unknown',row.requiredMonitors==null?'Unknown':row.missing/row.periods]));
        output.replaceChildren(table,element('p','Potential absorption places whole teaching groups with active existing staff who already teach the subject, using each teacher’s remaining allowance once. Timetable availability still needs checking. Shared staff require a confirmed allowance.','muted'),evidence,monitors);
        show(exceptions);
      };
      select.onchange=render;panel.append(select,output);render();
      return panel;
    }
    function staffingIsVisible(){
      return !byId('workforce').hidden||(!byId('reports-view').hidden&&byId('report-type').value==='staffing');
    }
    function refreshWorkforce() {
      if (workforceLoading || !staffingIsVisible()) return;
      if (editsOutstanding()) {
        byId("workforce-status").textContent="Wait for your allocation changes to save, then refresh.";
        return;
      }
      workforceLoading = true;
      byId('workforce-refresh').disabled = true;
      if (!workforceYears.length) byId('workforce-status').textContent = 'Loading workforce data…';
      const finish = message => {
        workforceLoading = false;
        byId('workforce-refresh').disabled = false;
        byId('workforce-status').textContent = message;
      };
      google.script.run.withSuccessHandler(years => {
        workforceYears = years;
        if(staffingIsVisible())renderWorkforce();
        finish('Updated ' + new Date().toLocaleTimeString());
      }).withFailureHandler(error => finish('Could not refresh workforce data. ' + error.message))
        .getWorkforceDashboard();
    }
    const siteAreas={
      home:{label:'Home',page:'home',links:[]},
      scheduler:{label:'Timetable',page:'scheduler',links:[]},
      cover:{label:'Cover',page:'cover',links:[]},
      planner:{label:'Classes',page:'planner',links:[]},
      workforce:{label:'Staffing',page:'workforce',links:[]},
      people:{label:'People',page:'teachers',links:[['Teachers','teachers'],['People manifest','resources'],['Permissions','permissions']]},
      students:{label:'Students',page:'students',links:[]},
      rooms:{label:'Rooms',page:'rooms',links:[]},
      reports:{label:'Reports',page:'reports',links:[]},
      observations:{label:'Observations',page:'observations',links:[]}
    };
    let sitePage='home', siteTeacherReturn=null, siteHomeRequest=0;
    let resourcesData, resourcesRequest=0, resourceEdit;
    function openSchedulingResources(){
      const year=byId('resources-year');
      if(!year.options.length)scheduleOptions(year,timetableYears,allocationYear);
      loadSchedulingResources();
    }
    function loadSchedulingResources(){
      const request=++resourcesRequest;
      const status=byId('resources-status');
      byId('resources-add').disabled=true;
      byId('resources-staff').replaceChildren();
      status.textContent='Loading staff…';
      google.script.run.withSuccessHandler(data=>{
        if(request!==resourcesRequest)return;
        resourcesData=data;
        renderSchedulingResources();
      }).withFailureHandler(error=>{
        if(request===resourcesRequest)status.textContent='Could not load staff. '+error.message;
      }).getSchedulingResources(byId('resources-year').value);
    }
    const staffPreferenceFields=[['grades','Grade preferences','Set grades'],['subjects','Subject preferences','Set subjects'],
      ['level','Essential / Enriched','Set level']];
    function renderSchedulingResources(){
      const {staff}=resourcesData;
      const teachers=staff.filter(person=>person.role==='Teacher').length;
      const actual=staff.filter(person=>!person.placeholder).length;
      byId('resources-status').textContent=actual+' staff · '+staff.filter(person=>person.role==='Teacher'&&!person.placeholder).length+
        ' teachers · '+(staff.length-teachers)+' other staff'+(staff.length>actual?' · '+(staff.length-actual)+' placeholders':'');
      byId('resources-add').disabled=false;
      byId('resources-add-hr').hidden=!resourcesData.canEditHr;
      const table=workforceTable('People manifest',['Name','Role','Grade preferences','Subject preferences','Essential / Enriched','Edit'],
        staff.map(person=>[person.name,person.placeholder?'Placeholder':person.label||person.job||person.role,
          person.grades?.join(', ')||'N/A',person.subjects?.join(', ')||'N/A',person.level||'N/A','']));
      [...table.querySelectorAll('tbody tr')].forEach((row,index)=>{
        const person=staff[index];
        if(person.role==='HR Emergency Cover'){
          linkReportFigure(row.cells[0],'Open '+person.name+' HR Emergency Cover profile',()=>openHrCoverProfile(person));
          row.lastElementChild.replaceChildren(pill(resourcesData.canEditHr?'Edit availability':'View profile',false,()=>openHrCoverProfile(person)));
          row.cells[2].textContent=person.availability.some(day=>day.length)?'Availability entered':'Availability blank';
          return;
        }
        const button=pill('Edit',false,()=>openResourceStaff(person));
        button.setAttribute('aria-label','Edit '+person.name);
        row.lastElementChild.replaceChildren(button);
        if(person.role==='Teacher')linkReportFigure(row.cells[0],'Open '+person.name+' profile',()=>{
          const year=byId('resources-year').value;
          const open=()=>{showPage('teachers');chooseSiteTeacher(person.id);};
          if(String(allocationYear)===year)open();
          else refresh(year==='contingency'?year:Number(year),open);
        });
        staffPreferenceFields.forEach(([field,,action],column)=>{
          if(!person.confirmed.includes(field))
            row.cells[column+2].replaceChildren(gridIssueButton(action,action+' for '+person.name,()=>openResourceStaff(person,field)));
        });
      });
      byId('resources-staff').replaceChildren(table);
    }
    function openResourceStaff(person={},quickField=''){
      resourceEdit={...person,year:byId('resources-year').value,quickField};
      const dialogForm=byId('resources-form'), form=dialogForm.elements, teacher=person.role==='Teacher';
      const confirmed=person.confirmed||[];
      const quickLabel=staffPreferenceFields.find(([field])=>field===quickField)?.[1];
      byId('resources-edit-title').textContent=quickLabel?quickLabel+' for '+person.name:
        person.id?'Edit '+person.name:'Add other staff';
      for(const row of dialogForm.querySelectorAll('.form-row'))row.hidden=Boolean(quickField)&&!row.contains(form[quickField]);
      for(const field of dialogForm.querySelectorAll('input,select')){
        field.disabled=Boolean(quickField)&&field.name!==quickField;
        field.closest('label').hidden=field.disabled;
      }
      form.staffName.value=person.name||'';
      form.staffName.readOnly=teacher;
      byId('resources-role').hidden=teacher||Boolean(quickField);
      form.job.required=!teacher;
      form.job.value=person.job||'';
      for(const [field,choices] of [[form.grades,[6,7,8].map(value=>[value,'Grade '+value])],
        [form.subjects,resourcesData.subjects.map(value=>[value,value])]]){
        scheduleOptions(field,[['?','Not entered'],['','N/A'],...choices],'?');
        const values=(person[field.name]||[]).map(String);
        for(const option of field.options)option.selected=values.length?values.includes(option.value):
          option.value===(confirmed.includes(field.name)?'':'?');
        let previous=[...field.selectedOptions].map(option=>option.value);
        field.onchange=()=>{
          const chosen=[...field.selectedOptions].map(option=>option.value);
          const added=chosen.find(value=>!previous.includes(value));
          if(added==='?'||added==='')field.value=added;
          else if(chosen.some(value=>value&&value!=='?'))field.options[0].selected=field.options[1].selected=false;
          else if(!chosen.length)field.value='?';
          previous=[...field.selectedOptions].map(option=>option.value);
        };
      }
      form.level.value=confirmed.includes('level')?person.level||'':'?';
      byId('resources-edit-status').textContent='';
      byId('resources-dialog').showModal();
      if(quickField)form[quickField].focus();
    }
    function openHrCoverProfile(person={}){
      const dialog=byId('resources-hr-dialog'),form=byId('resources-hr-form'), output=byId('resources-hr-periods');
      const canEdit=resourcesData.canEditHr;
      byId('resources-hr-title').textContent=person.name?person.name+' · HR Emergency Cover':'Add HR Emergency Cover';
      form.elements.staffName.value=person.name||'';form.elements.staffName.readOnly=!canEdit;
      output.replaceChildren(element('h3','Periods available for cover'),element('p','Choose the periods this person can work. Leave the day blank until their availability is known.','muted'));
      for(const [day,name] of ['Sunday','Monday','Tuesday','Wednesday','Thursday'].entries()){
        const group=element('fieldset');group.append(element('legend',name));
        for(let p=1;p<=(day===4?6:8);p++){
          const label=element('label',' P'+p+' '), input=element('input');input.type='checkbox';input.name='availability-'+day;
          input.value=p;input.checked=Boolean(person.availability?.[day]?.includes(p));input.disabled=!canEdit;
          label.prepend(input);group.append(label);
        }
        output.append(group);
      }
      const status=byId('resources-hr-status'), save=byId('resources-hr-save');
      status.textContent='';save.hidden=!canEdit;save.disabled=false;
      form.onsubmit=event=>{
        event.preventDefault();if(!canEdit||save.disabled)return;
        const fields=new FormData(form), availability=Array.from({length:5},(_,day)=>fields.getAll('availability-'+day).map(Number));
        save.disabled=true;
        google.script.run.withSuccessHandler(()=>{
          dialog.close();loadSchedulingResources();window.dispatchEvent(new Event('hr-cover-profiles-changed'));
        }).withFailureHandler(error=>{status.textContent=error.message;save.disabled=false;})
          .saveHrEmergencyCoverProfile({id:person.id,name:fields.get('staffName'),revision:person.revision,availability});
      };
      dialog.showModal();
    }
    byId('resources-hr-cancel').onclick=()=>byId('resources-hr-dialog').close();
    byId('resources-add-hr').onclick=()=>openHrCoverProfile();
    byId('resources-year').onchange=loadSchedulingResources;
    byId('resources-add').onclick=()=>openResourceStaff();
    byId('resources-cancel').onclick=()=>byId('resources-dialog').close();
    byId('resources-form').onsubmit=event=>{
      event.preventDefault();
      const form=event.target, save=form.querySelector('button[type="submit"]'), fields=new FormData(form), edit=resourceEdit;
      const confirmed=staffPreferenceFields.map(([field])=>field)
        .filter(field=>fields.has(field)&&!fields.getAll(field).includes('?'));
      save.disabled=true;
      const status=byId('resources-edit-status');
      status.textContent='Saving…';
      google.script.run.withSuccessHandler(()=>{
        save.disabled=false;
        byId('resources-dialog').close();
        loadSchedulingResources();
      }).withFailureHandler(error=>{
        save.disabled=false;
        status.textContent=error.message;
      }).saveSchedulingStaff(edit.year,{id:edit.id||'',revision:edit.revision||'',name:fields.get('staffName'),
        job:fields.get('job'),grades:fields.getAll('grades').filter(value=>value&&value!=='?'),
        subjects:fields.getAll('subjects').filter(value=>value&&value!=='?'),
        level:confirmed.includes('level')?fields.get('level'):'',confirmed,quickField:edit.quickField});
    };
    let siteTeacherTab='Overview',siteTeacherTerm='S1',siteTeacherSearch='',siteTeacherDepartment='';
    function siteTeacherGroups(id,term){
      return (data?.semesters?.[term]||[]).flatMap(section=>overviewGroups(section,term)
        .filter(group=>group.assigned.some(teacher=>teacherKey(teacher)===teacherKey(id)))
        .map(group=>({section,group})));
    }
    function siteTeacherDepartments(id){
      const departments=new Set();
      for(const term of activeAllocationTerms())for(const {section} of siteTeacherGroups(id,term))
        if(isWorkforceTeaching(section.id))departments.add(workloadDepartment(section.id));
      return [...departments].sort();
    }
    function chooseSiteTeacher(id){
      directoryTeacher=id;
      const select=byId('teacher-list');
      if([...select.options].some(option=>option.value===id)){
        select.value=id;byId('teacher-name').value=displayTeacher(id);byId('delete-teacher').disabled=busy;
      }
      siteTeacherTab='Overview';renderSiteTeacher();
    }
    function renderTeacherPicker(root){
      root.replaceChildren();
      if(sitePage!=='teachers'||!data?.semesters)return;
      const label=element('h2','Find a teacher','visually-hidden'), input=element('input'), department=element('select'), list=element('div',undefined,'site-teacher-list');
      const people=data.teachers.map(teacher=>({...teacher,departments:siteTeacherDepartments(teacher.id)}));
      const allDepartments=[...new Set(people.flatMap(person=>person.departments))].sort();
      input.type='search';input.placeholder='Search teachers';input.value=siteTeacherSearch;input.setAttribute('aria-label','Search teachers');
      if(!allDepartments.includes(siteTeacherDepartment))siteTeacherDepartment='';
      scheduleOptions(department,[['','All departments'],...allDepartments.map(name=>[name,name])],siteTeacherDepartment);
      department.setAttribute('aria-label','Filter teachers by department');
      function draw(){
        const query=siteTeacherSearch.trim().toLowerCase();
        const filtered=people.filter(teacher=>teacher.name.toLowerCase().includes(query)&&
          (!siteTeacherDepartment||teacher.departments.includes(siteTeacherDepartment)));
        list.replaceChildren(...filtered.map(teacher=>siteButton(teacher.name,directoryTeacher===teacher.id,()=>chooseSiteTeacher(teacher.id))));
        if(!filtered.length)list.append(element('p','No teachers match.','muted'));
      }
      input.oninput=()=>{siteTeacherSearch=input.value;draw();};
      department.onchange=()=>{siteTeacherDepartment=department.value;draw();};
      root.append(label,input,department,list);draw();
    }
    function rememberSiteTeacher(teacher){
      siteTeacherReturn={id:teacher.id,name:teacher.name,year:allocationYear,tab:siteTeacherTab,term:siteTeacherTerm,scroll:window.scrollY};
    }
    function returnToSiteTeacher(){
      const context=siteTeacherReturn;if(!context)return;
      const restore=()=>{
        directoryTeacher=context.id;siteTeacherTab=context.tab;siteTeacherTerm=context.term;
        siteTeacherReturn=null;showPage('teachers');renderDirectory(data.semesters.S1);
        byId('teacher-name').value=displayTeacher(directoryTeacher);
        requestAnimationFrame(()=>window.scrollTo(0,context.scroll));
      };
      if(allocationYear!==context.year)refresh(context.year,restore);
      else restore();
    }
    function openSiteTeacherTimetable(teacher){
      rememberSiteTeacher(teacher);showPage('scheduler');
      const year=byId('schedule-year');
      if(!year.options.length)scheduleOptions(year,availableYears.map(item=>[item.id,item.name]),allocationYear);
      year.value=String(allocationYear);byId('schedule-term').value=siteTeacherTerm;
      loadSchedule(()=>{
        byId('schedule-view-mode').value='teacher';renderSchedule();
        const filter=byId('schedule-view-filter'), name=schedule.catalog?.teachers.find(item=>item.id===teacher.id)?.name||teacher.name;
        if([...filter.options].some(option=>option.value===name)){filter.value=name;renderSchedule();}
      });
    }
    function renderTeacherProfileBalance(teacherId){
      const panel=element('section',undefined,'site-profile-balance');
      const status=element('p','Loading reviewed balance…','muted');
      status.setAttribute('role','status');
      panel.append(element('h3','Deficit and surplus','section-heading'),status);
      function load(){
        status.textContent='Loading reviewed balance…';
        google.script.run.withSuccessHandler(balance=>{
          if(!panel.isConnected)return;
          if(balance.restricted){panel.remove();return;}
          status.textContent=balance.hasActivity?
            'From reviewed Cover and duty records across all dates. Figures are in contact periods.':
            'No reviewed Cover or duty credits have been recorded.';
          if(balance.hasActivity)panel.append(weeklyLoadTable(['Reviewed load','Periods'],[
            ['Deficit',balance.deficit],['Surplus',balance.surplus],
            ['Leave covered',balance.leave],['Cover completed',balance.cover],['Extra duty credit',balance.duty]
          ]));
        }).withFailureHandler(()=>{
          if(panel.isConnected){
            status.textContent='Could not load the reviewed balance. ';
            status.append(pill('Retry',false,load));
          }
        }).getTeacherProfileBalance(allocationYear,teacherId);
      }
      queueMicrotask(load);
      return panel;
    }


    const observationStudioUrl='https://script.google.com/a/macros/bayanschool.edu.bh/s/AKfycby6A2JE_rovzL2Kv2UNuQQNuJpauX9dCdqcFyHO2fI_g2k5o_w74AU0okIBmL22jhrR/exec';
