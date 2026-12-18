    function renderSiteTeacher(){
      const root=byId('teacher-profile');root.replaceChildren();
      if(!data?.semesters)return;
      const teacher=data.teachers.find(person=>person.id===directoryTeacher);
      if(!teacher){
        pendingProfileHistory=null;
        const picker=element('section',undefined,'site-card people-picker');
        root.append(picker);renderTeacherPicker(picker);return;
      }
      if(siteTeacherTab==='Overview')prepareProfileObservationHistory(allocationYear,teacher.id);
      loadObservationShell().catch(()=>{});
      const departments=siteTeacherDepartments(teacher.id), tabs=element('nav',undefined,'category-tiles'), content=element('div',undefined,'site-card');
      const identity=element('div');
      const title=element('h2',teacher.name,'site-heading'), departmentLinks=element('div',undefined,'site-profile-nav');
      identity.append(title);
      if(departments.length)identity.append(departmentLinks);
      for(const department of departments)departmentLinks.append(pill(department,false,()=>{
        siteTeacherDepartment=department;siteTeacherTab='Department';renderSiteTeacher();
      }));
      const edit=pill('Edit teacher record',false,()=>{
        byId('teacher-list').value=teacher.id;byId('teacher-name').value=teacher.name;byId('teacher-name').focus();
      });
      const toolbar=element('div',undefined,'toolbar'), actions=element('div',undefined,'choice');
      actions.append(pill('All teachers',false,()=>{
        directoryTeacher='';byId('teacher-list').value='';byId('teacher-name').value='';
        byId('delete-teacher').disabled=true;renderSiteTeacher();
        byId('teacher-profile').querySelector('input[type="search"]')?.focus();
      }),edit);toolbar.append(identity,actions);
      root.append(toolbar,tabs);
      const week=element('section',undefined,'site-card site-teacher-week');
      const weekToolbar=element('div',undefined,'toolbar'), weekActions=element('div',undefined,'choice');
      const termSelector=element('select');termSelector.setAttribute('aria-label','Teacher profile semester');
      const teacherTerms=activeAllocationTerms();
      if(!teacherTerms.includes(siteTeacherTerm))siteTeacherTerm=teacherTerms[0]||'';
      scheduleOptions(termSelector,teacherTerms.map(term=>[term,allocationTermLabel(term)]),siteTeacherTerm);
      termSelector.onchange=()=>{siteTeacherTerm=termSelector.value;renderSiteTeacher();};
      actions.prepend(termSelector);
      weekActions.append(pill('Open in Timetable',false,()=>openSiteTeacherTimetable(teacher)));
      weekToolbar.append(element('h3','Weekly timetable'),weekActions);
      const weekStatus=element('p',undefined,'muted');weekStatus.setAttribute('role','status');
      const weekGrid=element('div');
      week.append(weekToolbar,weekStatus,weekGrid);
      const weekLayout = element('div', undefined, 'teacher-week-layout');
      const workload = element('aside', undefined, 'panel');
      workload.append(element('h3', 'Weekly workload', 'section-heading'), renderWeeklyTeacherLoad(teacher.id));
      if(siteTeacherTab==='Overview')workload.append(renderTeacherProfileBalance(teacher.id));
      weekLayout.append(week, workload);
      tabs.setAttribute('aria-label','Teacher profile views');
      for(const label of ['Overview','Classes','Duties','Department','Observations'])tabs.append(pill(label,siteTeacherTab===label,()=>{
        siteTeacherTab=label;renderSiteTeacher();
        root.querySelector('.category-tiles [aria-pressed="true"]')?.focus();
      }));
      if(siteTeacherTab==='Overview'){
        root.append(weekLayout);
        loadTeacherWeek({id:teacher.id,name:teacher.name,term:siteTeacherTerm,grid:weekGrid,status:weekStatus});
        return;
      }
      root.append(content);
      if(siteTeacherTab==='Observations'){
        renderProfileObservations(content,teacher);
        return;
      }
      const groups=siteTeacherGroups(teacher.id,siteTeacherTerm);
      function openAllocation(section,group){
        rememberSiteTeacher(teacher);
        openScenarioSource('Classes',{year:allocationYear,subject:section.id,term:siteTeacherTerm,
          groupGrade:group.grade,groupName:groupDisplayName(section.id,group)});
      }
      function groupTable(rows,title){
        if(!rows.length)return element('p','No records in this semester.','muted');
        const table=workforceTable(title,['Subject or duty','Class / group','Weekly periods'],rows.map(({section,group})=>[section.label,
          (group.grade?'Grade '+group.grade+' ':'')+groupDisplayName(section.id,group),group.periods]));
        [...table.querySelectorAll('tbody tr')].forEach((row,index)=>linkReportFigure(row.cells[1],
          'Open '+row.cells[0].textContent+' '+row.cells[1].textContent,()=>openAllocation(rows[index].section,rows[index].group)));
        return table;
      }
      const teaching=groups.filter(({section})=>isWorkforceTeaching(section.id));
      const duties=groups.filter(({section})=>isAdditionalResponsibility(section));
      if(siteTeacherTab==='Classes')content.append(groupTable(teaching,'Assigned classes and groups'));
      else if(siteTeacherTab==='Duties'){
        duties.sort((a,b)=>compareDuties(a.section.id,a.group.periods,b.section.id,b.group.periods)||
          (a.section.id===b.section.id?a.group.row-b.group.row:0));
        content.append(groupTable(duties,'Assigned duties'));
      }else{
        const chosen=departments.includes(siteTeacherDepartment)?siteTeacherDepartment:departments[0];
        if(!chosen){content.append(element('p','No teaching department is linked to this teacher.','muted'));return;}
        const rows=data.teachers.map(person=>[person,siteTeacherGroups(person.id,siteTeacherTerm).filter(({section})=>
          isWorkforceTeaching(section.id)&&workloadDepartment(section.id)===chosen)])
          .filter(([person,work])=>work.length||person.id===teacher.id);
        const table=workforceTable(chosen+' · Semester '+siteTeacherTerm.slice(1),['Teacher','Department periods','Assigned groups'],
          rows.map(([person,work])=>[person.name,sumValues(work.map(({group})=>group.periods)),work.length]));
        [...table.querySelectorAll('tbody tr')].forEach((row,i)=>linkReportFigure(row.cells[0],
          'Open '+rows[i][0].name+' teacher profile',()=>chooseSiteTeacher(rows[i][0].id)));
        content.append(table);
      }
    }
    function siteButton(label,active,action){
      const node=element('button',label);node.type='button';node.onclick=action;
      if(active)node.setAttribute('aria-current','page');
      return node;
    }
    function siteGo(page,report=''){
      if(sitePage==='scheduler'&&report==='timetable')byId('analysis-term').value=byId('schedule-term').value;
      if(sitePage==='cover'&&report==='cover')byId('cover-report-term').value=byId('cover-semester').value;
      if(report)byId('report-type').value=report;
      if(page==='home')siteTeacherReturn=null;
      if(page==='planner'){classesLanding=true;planningSettings=false;}
      showPage(page);
      switch(page){
        case 'cover': window.openPlannerCover(); break;
        case 'resources': openSchedulingResources(); break;
        case 'students': openStudents(); break;
        case 'planner': if(data)render(); break;
        case 'teachers': if(data?.semesters)renderTeacherRecordFlags(); break;
        case 'rooms': loadRooms(); break;
        case 'scheduler': loadSchedule(); break;
      }
    }
    function siteAreaFor(page){
      if(['teachers','resources','permissions'].includes(page))return 'people';
      return page;
    }
    function siteSectionLinks(area){
      if(area==='observations')return observationSectionButtons();
      const subnav=area==='reports'?Object.entries(reportLabels).map(([id,label])=>[label,'reports',id]):siteAreas[area].links;
      return subnav.map(([label,page,report])=>siteButton(label,page===sitePage&&(!report||byId('report-type').value===report),
        ()=>siteGo(page,report)));
    }
    function updateSiteNavigation(){
      syncObservationNotifications();
      const area=siteAreaFor(sitePage), section=siteAreas[area];
      byId('site-menu').replaceChildren(...Object.entries(siteAreas).map(([id,item])=>
        siteButton(item.label,id===area,()=>siteGo(item.page))));
      const context=byId('site-context');
      context.replaceChildren();
      if(sitePage!=='home'){
        const links=siteSectionLinks(area);
        const subnav=element('nav',undefined,'portal-menu-tiles');subnav.setAttribute('aria-label',section.label+' navigation');
        subnav.append(...links);
        if(siteTeacherReturn&&sitePage!=='teachers')subnav.prepend(siteButton('Back to '+siteTeacherReturn.name,false,returnToSiteTeacher));
        if(subnav.childElementCount)context.append(subnav);
        if(area==='observations'){
          const status=element('span',undefined,'visually-hidden');
          status.id='observation-navigation-status';
          status.setAttribute('role','status');
          context.append(status);
          paintObservationNavigationFeedback();
        }
      }
    }
    function followTableHeadings(){
      const layout=byId('site-layout'), header=byId('site-header');
      const visible=new Set();
      const offsets=new WeakMap();
      let frame=0;
      function positionHeaders(){
        frame=0;
        const bannerBottom=header.getBoundingClientRect().bottom;
        const offsetsToApply=[];
        for(const table of visible){
          const head=table.tHead;
          if(!head)continue;
          let scrollArea=null;
          for(let parent=table.parentElement;parent&&parent!==layout;parent=parent.parentElement){
            if(parent.scrollHeight>parent.clientHeight+1&&/auto|scroll/.test(getComputedStyle(parent).overflowY)){
              scrollArea=parent;
              break;
            }
          }
          const previous=offsets.get(head)||0;
          let offset=0;
          if(!scrollArea){
            const top=table.closest('dialog[open]')?.getBoundingClientRect().top??bannerBottom;
            const box=head.getBoundingClientRect();
            const start=box.top-previous;
            offset=Math.max(0,Math.min(top-start,table.getBoundingClientRect().bottom-start-box.height));
          }
          if(offset!==previous)offsetsToApply.push([head,offset]);
        }
        for(const [head,offset] of offsetsToApply){
          offsets.set(head,offset);
          if(offset>0)head.style.setProperty('--table-heading-offset',offset+'px');
          else head.style.removeProperty('--table-heading-offset');
        }
      }
      function schedule(){
        if(!frame)frame=requestAnimationFrame(positionHeaders);
      }
      const observer=new IntersectionObserver(entries=>{
        for(const {target,isIntersecting} of entries){
          if(isIntersecting&&target.isConnected)visible.add(target);
          else visible.delete(target);
        }
        schedule();
      });
      function observeTables(node,action){
        if(node.nodeType!==1)return;
        if(node.matches('table'))action(node);
        node.querySelectorAll('table').forEach(action);
      }
      observeTables(layout,table=>observer.observe(table));
      new MutationObserver(records=>{
        for(const {addedNodes,removedNodes} of records){
          removedNodes.forEach(node=>observeTables(node,table=>{
            observer.unobserve(table);visible.delete(table);
          }));
          addedNodes.forEach(node=>observeTables(node,table=>observer.observe(table)));
        }
        schedule();
      }).observe(layout,{childList:true,subtree:true});
      window.addEventListener('scroll',schedule,{passive:true});
      new ResizeObserver(schedule).observe(layout);
    }
    function initializeSiteShell(){
      followTableHeadings();
      const header=byId('site-header');
      new ResizeObserver(()=>byId('site-layout').style.setProperty('--site-header-height',header.offsetHeight+'px')).observe(header);
      byId('site-brand').onclick=()=>siteGo('home');
      byId('site-account').onclick=()=>{
        const dialog=byId('site-account-dialog'), links=byId('production-storage-links');
        const status=element('p','Loading account access…','muted');
        links.replaceChildren(status);
        dialog.showModal();
        google.script.run.withSuccessHandler(items=>{
          if(!items.length){status.textContent='Signed in with your Bayan account.';return;}
          const list=element('ul');
          for(const {label,url} of items){
            const anchor=element('a',label);
            Object.assign(anchor,{href:url,target:'_blank',rel:'noopener noreferrer'});
            const item=element('li');
            item.append(anchor);
            list.append(item);
          }
          links.replaceChildren(element('h3','Production storage'),list);
        }).withFailureHandler(()=>{status.textContent='Could not load account access. Close and try again.';})
          .getProductionStorageLinks();
      };
      showPage('home');
    }
    function renderSiteHome(){
      const request=++siteHomeRequest, root=byId('site-home-content');
      const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bahrain',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
      const part=type=>date.find(value=>value.type===type).value;
      const iso=[part('year'),part('month'),part('day')].join('-');
      const day=new Date(iso+'T12:00:00Z'), weekday=day.getUTCDay();
      const calendarYear=day.getUTCFullYear(), month=day.getUTCMonth()+1;
      const year=Math.max(2026,Math.min(2031,calendarYear-(month<8?1:0))),term=month>=8||month===1?'S1':'S2';
      const intro=element('p',new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Bahrain',weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(day),'muted home-date');
      const card=(title,...items)=>{const section=element('section',undefined,'site-card');section.append(element('h2',title),...items);return section;};
      const feature=(eyebrow,title,...items)=>{const section=card(title,...items);section.prepend(element('div',eyebrow,'home-eyebrow'));return section;};
      const actions=element('div',undefined,'site-cards');
      const actionRow=(...buttons)=>{const row=element('div',undefined,'home-actions');row.append(...buttons);return row;};
      actions.append(feature('Daily operations','The school day',element('p','Open the weekly timetable or allocate cover.'),
        actionRow(pill('Open timetable',false,()=>siteGo('scheduler')),pill('Allocate cover',false,()=>siteGo('cover')))),
      feature('Staff and resources','People and planning',element('p','Find a teacher’s classes, duties and workload, or review staffing for the year.'),
        actionRow(pill('Open Teachers',false,()=>siteGo('teachers')),pill('Assign classes',false,()=>siteGo('planner')),
          pill('Open Staffing',false,()=>siteGo('workforce')))));
      const today=element('div',undefined,'home-day-row'), timetable=element('div'), cover=element('div'), attention=element('div');
      timetable.textContent=weekday>4?'No regular lessons today.':'Loading today’s timetable…';
      cover.textContent=weekday>4?'No regular cover today.':'Loading this week’s cover…';
      const schedulePanel=element('div'),coverPanel=element('div');
      schedulePanel.append(element('h3','Timetable'),timetable);coverPanel.append(element('h3','Cover'),cover);
      today.append(schedulePanel,coverPanel);
      attention.textContent='Checking saved plans…';
      attention.className='home-attention';
      root.replaceChildren(intro,actions,card('Your Next Actions',attention),card('Today',today));
      google.script.run.withSuccessHandler(raw=>{
        if(request!==siteHomeRequest||sitePage!=='home')return;
        const plan=JSON.parse(raw);
        if(!plan.active){attention.textContent='No saved plan for '+workforceYearLabel(year)+'.';return;}
        const lines=[];
        for(const [sem,stats] of Object.entries(plan.terms)){
          if(stats.coverage&&!stats.coverage.complete)lines.push(['Semester '+sem.slice(1)+' · '+staffingTimetableStatus(stats),()=>{
            openScenarioSource('Timetable',{year,term:sem});
          }]);
          const active=new Set(plan.teachers.map(person=>person.id));
          const open=sumValues(stats.groups.filter(group=>!group.assigned.some(id=>active.has(id))).map(group=>group.periods));
          if(open)lines.push(['Semester '+sem.slice(1)+' · '+open+' weekly periods without a teacher',()=>{
            showPage('planner');
            const openClasses=()=>{classesLanding=false;semester=sem;showAllSubjects=true;grade=0;render();};
            if(allocationYear===year)openClasses();else refresh(year,openClasses);
          }]);
        }
        if(!plan.studentRecord?.total&&Object.values(plan.enrolment).some(rows=>rows.some(([,n])=>n==null)))
          lines.push(['School enrolment total missing',()=>siteGo('students')]);
        if(lines.length)attention.replaceChildren(...lines.map(([label,action])=>{
          const row=element('div');row.append(pill(label,false,action));return row;
        }));
        else attention.textContent='No timetable coverage or allocation gaps were flagged in the saved plan.';
      }).withFailureHandler(()=>{if(request===siteHomeRequest)attention.textContent='Open Staffing to review saved plan checks.';}).getStaffingPlanningData(year);
      if(weekday>4)return;
      google.script.run.withSuccessHandler(draft=>{
        if(request!==siteHomeRequest||sitePage!=='home')return;
        const lessons=draft.entries.filter(e=>e.day===weekday&&e.type==='class');
        timetable.textContent=(lessons.length?lessons.length+' lesson blocks in the saved timetable.':'No lesson blocks placed today in the saved timetable.')+
          ' '+workforceYearLabel(year)+' · Semester '+term.slice(1)+'.';
      }).withFailureHandler(()=>{if(request===siteHomeRequest)timetable.textContent='Today’s saved timetable could not be loaded.';}).getScheduleDraft(year,term);
      const sunday=new Date(day);sunday.setUTCDate(day.getUTCDate()-weekday);
      google.script.run.withSuccessHandler(rows=>{
        if(request!==siteHomeRequest||sitePage!=='home')return;
        const count=rows.filter(row=>row[0]===iso&&row[6]==='Confirmed').length;
        cover.textContent=count?count+' confirmed cover periods.':'No confirmed cover records today.';
      }).withFailureHandler(()=>{if(request===siteHomeRequest)cover.textContent='Open Cover to see today’s records.';}).readPlannerCoverHistory(sunday.toISOString().slice(0,10));
    }
    function showPage(page) {
      if(page!==sitePage)window.scrollTo(0,0);
      sitePage=page;
      byId('site-home').hidden=page!=='home';
      const visible = page === 'workforce';
      const wasVisible = !byId('workforce').hidden;
      byId('workforce').hidden = !visible;
      byId('planner-view').hidden = page !== 'planner';
      byId('teacher-view').hidden = page !== 'teachers';
      byId('cover-view').hidden = page !== 'cover';
      if(page==='cover')refreshCoverSemesterChoices();
      byId('students-view').hidden = page !== 'students';
      byId('reports-view').hidden=page!=='reports';
      byId('rooms-view').hidden = page !== 'rooms';
      byId('resources-view').hidden=page!=='resources';
      byId('scheduler-view').hidden = page !== 'scheduler';
      if (visible) {
        if (!wasVisible && Number.isInteger(allocationYear)) workforceYear = allocationYear;
        refreshWorkforce();
      } else if(page==='reports')showReport();
      updateSiteNavigation();
      if(page==='home')renderSiteHome();
      if(page==='teachers')renderSiteTeacher();
      byId('observation-workspace').hidden=page!=='observations';
      notifyObservationWorkspaceActive?.();
      byId('portal-permissions').hidden=page!=='permissions';
      if(page==='permissions')openPortalPermissions();
      if(page==='observations')loadObservationWorkspace();
    }
    byId('workforce-refresh').onclick = refreshWorkforce;
    byId('workforce-year').onchange = event => {
      if (!event.target.value) return;
      workforceYear = Number(event.target.value);
      renderWorkforce();
    };
    let planningSettings=false, planningSettingsSubject='';
    const activeAllocationTerms=()=>orderedSemesterIds(data?.structure,data?.semesters);
    const activeAllocationGrades=()=>data?.structure?.grades.filter(row=>!row.archived)||[6,7,8].map(id=>({id,name:'Grade '+id}));
    const allocationTermLabel=term=>data?.structure?.terms.find(item=>item.id===term)?.name||'Semester '+term.slice(1);
    let coverSemesterRequest=0;
    function refreshCoverSemesterChoices(){
      const date=byId('cover-date').value;
      if(!date)return;
      const request=++coverSemesterRequest;
      google.script.run.withSuccessHandler(terms=>{
        if(request!==coverSemesterRequest||!terms.length)return;
        const field=byId('cover-semester');
        scheduleOptions(field,terms,terms.some(([id])=>String(id)===field.value)?field.value:terms[0][0]);
      }).getCoverSemesterChoices(date);
    }
    byId('cover-date').addEventListener('change',refreshCoverSemesterChoices);
    function render() {
      if (!data) return;
      const activeYear = Boolean(data.semesters);
      setOptions(byId('allocation-year'), availableYears, String(allocationYear), 'Choose school year');
      byId('allocation-year').disabled = busy || editsOutstanding();
      setOptions(byId('teacher-year'), availableYears, String(allocationYear), 'Choose school year');
      byId('teacher-year').disabled = busy || editsOutstanding();
      setOptions(byId('report-teacher-year'),availableYears,String(allocationYear),'Choose school year');
      byId('report-teacher-year').disabled=busy||editsOutstanding();
      if(!byId('report-teachers').hidden){
        renderTeacherWorkloadSummary();
        if(activeYear&&byId('report-workload-view').value!=='week')renderOverview('teacher-stats-grid');
        if(!busy)loadReportTeacherSchedule();
      }
      byId('teacher-empty').hidden = activeYear;
      byId('teacher-stats').hidden = !activeYear||byId('report-workload-view').value==='week';
      const duplicate = byId('duplicate-year');
      duplicate.hidden = !activeYear || allocationYear === 'contingency' || allocationYear === 2031 ||
        data.linkedYears.includes(allocationYear + 1);
      duplicate.disabled = busy || editsOutstanding() || mustRefresh;
      const editTeachingRules=byId('edit-teaching-rules');
      editTeachingRules.hidden=!data.setup;
      editTeachingRules.disabled=duplicate.disabled;
      byId('empty-year').hidden = activeYear;
      if(!activeYear&&!busy&&!byId('planner-view').hidden)renderYearSetup(allocationYear);
      byId('terms').hidden = byId('grades').hidden = byId('subjects').hidden = !activeYear;
      byId('add-class-controls').hidden = !activeYear || allocationYear === 'contingency';
      byId('add-class').disabled = busy || editsOutstanding() || mustRefresh;
      byId('directory').hidden = !activeYear;
      byId('allocation-workspace').style.display = !activeYear || classesLanding ? 'none' : '';
      byId('planning-settings-page').hidden=!activeYear||!planningSettings;
      if(planningSettings)byId('allocation-workspace').style.display='none';
      byId('refresh').disabled = busy || editsOutstanding();
      const copySemester=byId('copy-semester-allocations');
      copySemester.hidden=!activeYear||!['S1','S2'].every(term=>activeAllocationTerms().includes(term));
      copySemester.disabled=busy||mustRefresh||editsOutstanding();
      copySemester.onclick=()=>openSemesterAllocationCopy();
      if (!activeYear) return;
      
      const activeTerms=activeAllocationTerms();
      if(semester!=='both'&&!activeTerms.includes(semester))semester=activeTerms[0];
      const sections = [...data.semesters[semester === 'both' ? activeTerms[0] : semester]].sort((a,b)=>compareSubjectOrder(a.id,b.id));
      const section = sections.find(item => item.id === selected) || sections[0];
      if (!section) return;
      selected = section.id;
      byId('refresh').disabled = busy || editsOutstanding();
      renderDirectory(sections);
      byId('terms').replaceChildren(...[...activeTerms.map(term=>[term,allocationTermLabel(term)]), ['both','All Semesters']]
        .map(([term, label]) => pill(label, term === semester, () => { semester = term; render(); })));
      const activeGrades=activeAllocationGrades();
      if(grade&&!activeGrades.some(item=>item.id===grade))grade=0;
      byId('grades').replaceChildren(...[{id:0,name:'All Grades'},...activeGrades].map(g =>
        pill(g.name, g.id === grade, () => { grade = g.id; render(); })));
      scheduleOptions(byId('add-class-grade'),activeGrades.map(item=>[item.id,item.name]),
        grade||byId('add-class-grade').value||activeGrades[0]?.id);
      byId('subjects').replaceChildren(
        pill('All subjects', !classesLanding && !planningSettings && showAllSubjects, () => {
          classesLanding=false;planningSettings=false;showAllSubjects = true; render();
        }),
        ...sections.filter(item=>!item.dismissalDuty).map(item =>
          pill(item.label, !classesLanding && !planningSettings && !showAllSubjects && item.id === selected, () => {
            classesLanding=false;planningSettings=false;showAllSubjects = false; selected = item.id; render();
          })),
        pill('Planning Settings',planningSettings,()=>{
          planningSettingsSubject=sections.some(section=>section.id===selected&&isPlanningResponsibility(section))?selected:'';
          planningSettings=true;render();
        }));
      if(planningSettings){renderPlanningSettings();return;}
      if(classesLanding)return;
      const terms = activeTerms.map(term => workloadLedger(term));
      renderAllocationContactTotal(terms);
      allocationWorkload = {terms, index:createTeachingWorkloadIndex(terms), subject:null};
      setAllocationWorkloadSubject(showAllSubjects ? null : section.id);
      const scroll = byId('grid');
      const dutySummary = byId('duty-summary');
      const showDutySummary = !showAllSubjects && section.id === 'Break Monitor Duty';
      if (!showDutySummary || dutyStaffYear !== allocationYear) dutyStaffYear = null;
      const showDutyStaff = showDutySummary && dutyStaffYear === allocationYear;
      byId('allocation-workspace').classList.toggle('duties-layout', showDutySummary);
      byId('allocation-workspace').classList.toggle('duty-staff-layout', showDutyStaff);
      dutySummary.hidden = !showDutySummary || showDutyStaff;
      if (showDutySummary && !showDutyStaff) {
        const summaryTop = dutySummary.querySelector('.duty-summary-scroll')?.scrollTop || 0;
        dutySummary.replaceChildren(...renderWeeklyDutyCounts());
        dutySummary.querySelector('.duty-summary-scroll').scrollTop = summaryTop;
      }
      const top = scroll.scrollTop, left = scroll.scrollLeft;
      byId('allocation-workspace').classList.toggle('all-subjects', showAllSubjects || semester === 'both');
      byId('all-teacher-filter').hidden = !showAllSubjects;
      byId('subject-clear').replaceChildren();
      if (showAllSubjects) {
        byId('heading').textContent = 'All subjects';
        renderAllSubjects(sections, scroll);
        return;
      }
      if (showDutyStaff) {
        byId('heading').textContent = 'Staff duty roster';
        byId('progress').textContent = 'Weekly limits count breaks and pickup together, separately for each semester.';
        byId('subject-clear').append(pill('Back to duties', false, () => { dutyStaffYear = null; render(); }));
        scroll.replaceChildren(dutyStaffTable);
        return;
      }
      byId('heading').textContent = section.label;
      const {table, summary, courses = []} = semester === 'both' ? renderSemesterComparison(section) : renderSubject(section);
      byId('progress').textContent = summary;
      byId('subject-clear').append(clearAssignmentControls(section));
      if (showDutySummary) byId('subject-clear').prepend(
        pill('Staff duty roster', false, openDutyStaffRoster), pill('Duty setup', false, openDutySetup));
      scroll.replaceChildren(table, ...[section.id, ...courses.filter(id => id !== section.id)]
        .map(subject => renderSavedSubjectGroups(subject)).filter(Boolean));
      scroll.scrollTop = top; scroll.scrollLeft = left;
      if (semester === 'both') {
        const partner = sections.find(item => item.id !== section.id && courses.includes(item.id));
        if (partner) byId('subject-clear').append(clearAssignmentControls(partner,true));
      }
    }
    function renderAllSubjects(sections, scroll) {
      const assignedIds = new Set(Object.values(data.semesters).flatMap(term =>
        term.flatMap(section => section.groups.flatMap(group => group.assigned))));
      const choices = [...data.teachers, ...data.deletedTeachers.filter(teacher => assignedIds.has(teacher.id))]
        .map(({id}) => ({id, name: displayTeacher(id)})).sort((a,b) => a.name.localeCompare(b.name));
      if (!choices.some(teacher => teacher.id === allTeacher)) allTeacher = '';
      setOptions(byId('all-teacher'), choices, allTeacher, 'All teachers');
      const subjects = [], duties = [];
      for (const section of sections) {
        if (section.dismissalDuty) continue;
        const {table, summary, count} = semester === 'both'
          ? renderSemesterComparison(section, allTeacher, undefined, false) : renderSubject(section, allTeacher);
        const plans = [renderSavedSubjectGroups(section.id, allTeacher)].filter(Boolean);
        if (!count && !plans.length) continue;
        const card = element('article');
        const heading = element('div', undefined, 'section-heading');
        heading.append(element('h3', section.label));
        if (isWorkforceTeaching(section.id)) card.dataset.workloadSubject = section.id;
        if (summary) heading.append(element('p', summary));
        heading.append(clearAssignmentControls(section));
        const content = element('div', undefined, 'subject-table');
        if (count) content.append(table);
        content.append(...plans);
        card.append(heading, content);
        if (isAdditionalResponsibility(section)) {
          const terms = semester==='both'?activeAllocationTerms():[semester];
          const volume = terms.reduce((sum, term) => {
            const course = data.semesters[term].find(item => item.id === section.id);
            return sum + (course ? overviewGroups(course, term).reduce((total, group) =>
              total + group.periods * new Set(group.assigned.map(teacherKey)
                .filter(id => !allTeacher || id === teacherKey(allTeacher))).size, 0) : 0);
          }, 0);
          duties.push({id:section.id, volume, card});
        } else subjects.push(card);
      }
      if (duties.length) {
        const heading = element('div', undefined, 'section-heading');
        heading.append(element('h2', 'Additional responsibilities'));
        duties.sort((a,b) => compareDuties(a.id, a.volume, b.id, b.volume));
        subjects.push(heading, ...duties.map(duty => duty.card));
      }
      if (!subjects.length) subjects.push(element('p', 'No assignments match these filters.', 'section-heading'));
      byId('progress').textContent = '';
      scroll.replaceChildren(...subjects);
      updateVisibleAllocationWorkload();
    }
    function subjectGroupsKey(term, subject, grade) {
      return [term, encodeURIComponent(subject), grade].join('|');
    }
    function renderSavedSubjectGroups(subject, teacher = '') {
      const table = element('table');
      const title = subject + ' · Saved subject groups';
      table.setAttribute('aria-label', title);
      const heading = table.createTHead().insertRow();
      const terms=activeAllocationTerms();
      for (const label of ['Grade', ...terms.map(allocationTermLabel)]) {
        const cell = element('th', label);
        cell.scope = 'col';
        heading.append(cell);
      }
      const body = table.createTBody();
      for (const groupGrade of grade ? [grade] : activeAllocationGrades().map(item=>item.id)) {
        const byTerm = terms.map(term => {
          const plan=data.subjectGroups?.[subjectGroupsKey(term, subject, groupGrade)];
          return (plan?.groups||[]).map(group=>({...group,active:plan.active}));
        });
        for (let index = 0; index < Math.max(0,...byTerm.map(groups=>groups.length)); index++) {
          const groups = byTerm.map(groups=>groups[index]).map(group =>
            group && (!teacher || teacherKey(group.teacher) === teacherKey(teacher)) ? group : null);
          if (groups.every(group => !group)) continue;
          const row = body.insertRow();
          row.append(element('td', 'Grade ' + groupGrade));
          for (const [termIndex,group] of groups.entries()) {
            const cell = row.insertCell();
            if (!group) {
              cell.textContent = '—';
              continue;
            }
            cell.style.whiteSpace = 'normal';
            cell.append(element('strong', group.name+' · '+(group.active?'Active':'Draft')),
              element('div', (group.teacher ? displayTeacher(group.teacher) : 'Unassigned') +
                ' · ' + group.periods + (group.periods === 1 ? ' period' : ' periods'), 'muted'));
            if(group.active&&(!group.teacher||isDeleted(group.teacher))){
              const term=terms[termIndex], course=data.semesters[term].find(item=>item.id===subject);
              const title=subject+' · Grade '+groupGrade+' '+group.name+' · '+allocationTermLabel(term);
              if(course)cell.append(gridIssueButton('!',title+' allocation gap',()=>showGridIssue(title,
                group.teacher?displayTeacher(group.teacher)+' is archived.':'This active subject group has no teacher for '+group.periods+' weekly periods.',
                [['Edit subject group',()=>openSubjectGroups(course,{term,grade:groupGrade})]])));
            }
          }
        }
      }
      if (!body.rows.length) return null;
      const panel = element('section', undefined, 'subject-table');
      panel.append(element('h3', title, 'section-heading'), table);
      return panel;
    }
    const subjectDisplayOrder = new Map([
      'English', 'Drama', 'Music', 'Social Studies English', 'Design/Digital Technology', 'STEM',
      'Visual Art', 'Maths', 'Maths Essential', 'Maths Enriched', 'Science', 'Arabic',
      'Arabic Social Studies', 'Islamic Studies', 'PE', 'Life Skills', 'Break Monitor Duty'
    ].map((subject, index) => [subject, index]));
    function compareSubjectOrder(a, b) {
      return (subjectDisplayOrder.get(a) ?? subjectDisplayOrder.size) -
        (subjectDisplayOrder.get(b) ?? subjectDisplayOrder.size) || a.localeCompare(b);
    }
    function compareDuties(a, aVolume, b, bVolume) {
      const priority = ['Life Skills', 'Break Monitor Duty', 'Subject Leader'];
      const rank = id => priority.includes(id) ? priority.indexOf(id) : priority.length;
      return rank(a) - rank(b) || bVolume - aVolume || a.localeCompare(b);
    }
    function clearAssignmentControls(section, pairedSubject=false) {
      const controls = element('div', undefined, 'clear-actions');
      if (isPlanningResponsibility(section)) {
        controls.append(pill('Planning Settings',false,()=>{
          planningSettingsSubject=section.id;planningSettings=true;render();
        }));
      }
      const copy=pill(pairedSubject?'Copy '+section.label+' To Semester 02':'Copy To Semester 02',
        false,()=>openSemesterAllocationCopy(section));
      copy.title='Copy '+section.label+' To Semester 02';
      copy.disabled=busy||mustRefresh||editsOutstanding();
      controls.append(copy);
      const terms = semester==='both'?activeAllocationTerms():[semester];
      const rows = terms.flatMap(term => {
        const course = data.semesters[term].find(item => item.id === section.id);
        return (course?.groups || []).map(group => ({course, group, term}));
      });
      const grades = [...new Set(rows.map(({group}) => group.grade).filter(Boolean))].sort();
      for (const targetGrade of [0, ...grades]) {
        const targets = rows.filter(({group}) =>
          group.assigned.length && (!targetGrade || group.grade === targetGrade));
        const scope = targetGrade ? 'Grade ' + targetGrade : section.label;
        const label = targetGrade ? 'Clear ' + scope : 'Remove all ' + scope + ' assignments';
        const active=terms.some(term=>(targetGrade?[targetGrade]:[6,7,8]).some(level=>{
          const plan=data.subjectGroups?.[subjectGroupsKey(term,section.id,level)];
          return plan?.active&&plan.groups.some(group=>group.teacher);
        }));
        const button = pill(label, false, () => clearAssignments(section.id, targetGrade, targets));
        button.classList.add('danger');
        button.setAttribute('aria-label', 'Remove all ' + section.label + ' assignments' +
          (targetGrade ? ' for Grade ' + targetGrade : ''));
        button.disabled = busy || mustRefresh || editsOutstanding() || (!targets.length&&!active);
        controls.append(button);
      }
      controls.append(groupControls(section));
      if (!section.breakDuty && section.groups.some(group => group.grade)) {
        const create = pill('Create subject groups', false, () => openSubjectGroups(section));
        create.setAttribute('aria-label', 'Create subject groups for ' + section.label);
        create.disabled = busy || mustRefresh || editsOutstanding();
        controls.append(create);
      }
      return controls;
    }
    function openSemesterAllocationCopy(section) {
      if(busy||mustRefresh||editsOutstanding())return;
      const year=allocationYear, subject=section?.id||'';
      const dialog=element('dialog'), status=element('p','Checking Semester 02…');
      status.setAttribute('role','status');
      const apply=pill('Copy To Semester 02',false,commit);
      const close=pill('Cancel',false,()=>dialog.close());
      apply.disabled=true;
      let token;
      function run(expected){
        google.script.run.withSuccessHandler(result=>{
          if(expected){
            data=result.state;busy=false;dialog.close();render();
            message('Semester 02 allocations copied.');
            return;
          }
          token=result.token;
          status.textContent=result.copied+' assignment rows will change, including '+result.replacements+
            ' with existing Semester 02 staff.';
          if(result.skipped.length){
            const list=element('ul');
            list.append(...result.skipped.map(text=>element('li',text)));
            status.after(list);
          }
          apply.disabled=!result.updates;
        }).withFailureHandler(error=>{
          busy=false;close.disabled=false;status.textContent=error.message;
        }).copySemesterOneAllocations(year,subject,expected);
      }
      function commit(){
        if(!token||allocationYear!==year||busy||mustRefresh||editsOutstanding())return;
        busy=apply.disabled=close.disabled=true;
        status.textContent='Copying…';
        run(token);
      }
      dialog.oncancel=event=>{if(busy)event.preventDefault();};
      dialog.onclose=()=>dialog.remove();
      dialog.append(element('h2','Copy Semester 01 To Semester 02'),
        element('p',subject==='Break Monitor Duty'?'Break And Pickup Duties':section?.label||'All Classes allocations'),
        element('p','Matching rows take the Semester 01 staff and duty locations. Semester 02 rotations stay in place.'),
        status,apply,close);
      document.body.append(dialog);dialog.showModal();
      run(null);
    }
    function isPlanningResponsibility(section) {
      return workloadKind(section)==='other';
    }
    function renderPlanningSettings() {
      const page=byId('planning-settings-page');
      const terms=semester==='both'?activeAllocationTerms():[semester];
      const categories=[...new Map(Object.values(data.semesters).flat()
        .filter(isPlanningResponsibility).map(section=>[section.id,section])).values()];
      const section=categories.find(section=>section.id===planningSettingsSubject)||
        categories.find(section=>section.id==='Common Planning Time')||categories[0];
      const heading=element('h2','Planning Settings');
      const chooser=element('label','Responsibility ');
      const select=element('select');
      setOptions(select,categories.map(({id,label})=>({id,name:label})),section?.id||'','Choose Responsibility');
      select.onchange=()=>{planningSettingsSubject=select.value;render();};
      chooser.append(select);
      if(!section){page.replaceChildren(heading);return;}
      const add=pill('+ Add Planning Period',false,()=>openWorkingAllocation(section));
      add.disabled=busy||mustRefresh||editsOutstanding();
      const tools=element('div',undefined,'form-row');
      tools.append(chooser,add,pill('Open Allocations',false,()=>{
        selected=section.id;showAllSubjects=false;planningSettings=false;classesLanding=false;render();
      }));
      const rows=terms.flatMap(term=> (data.semesters[term].find(item=>item.id===section.id)?.groups||[])
        .filter(group=>!group.grade).map(group=>({term,group})))
        .concat(terms.flatMap(term=>(data.removedPlanning?.[term]||[]).filter(item=>item.subject===section.id)
          .map(({group})=>({term,group,removed:true}))));
      const table=workforceTable(section.label,['Planning Period','Semester','Weekly Periods','Staff','Settings'],
        rows.map(({term,group,removed})=>[group.name==='—'?section.label:group.name,
          'Semester '+term.slice(1),group.periods,group.assigned.map(displayTeacher).join(', ')||'—',removed?'Removed ':'']));
      [...table.querySelectorAll('tbody tr')].forEach((tr,index)=>{
        const {term,group,removed}=rows[index];
        const actions=tr.cells[4];
        const change=pill(removed?'Restore Group':'Remove Group',false,()=>{
          if(busy||mustRefresh||editsOutstanding())return;
          busy=true;render();
          google.script.run.withSuccessHandler(result=>{
            data=result;busy=false;render();
            message(removed?'Planning group restored.':'Planning group removed.');
          }).withFailureHandler(error=>{
            busy=false;render();message(error.message,true);
          }).setPlanningGroupRemoved(allocationYear,term,section.id,group.row,!removed);
        });
        change.disabled=add.disabled;
        if(removed){actions.append(change);return;}
        const rename=pill('Rename',false,()=>openWorkingRename(section,group,term));
        rename.disabled=add.disabled;
        actions.append(rename);
        if(!group.workingAllocation&&['Common Planning Time','RAIL'].includes(section.id)){
          const link=pill('Link Timetable Blocks',false,()=>openWorkingLinks(section,group,term));
          link.disabled=add.disabled;actions.append(link);
        }
        actions.append(change);
      });
      page.replaceChildren(heading,tools,table);
    }
    function openWorkingAllocation(section) {
      const dialog = element('dialog');
      const form = element('form');
      const mode = element('select'), department = element('select'), term = element('select');
      const placement = workingPlacementSelect('manual');
      const name = element('input'), periods = element('input'), status = element('p');
      const teachers = [...data.teachers].sort((a,b) => a.name.localeCompare(b.name));
      const departments = new Map();
      for (const {id} of teachers) {
        for (const subject of siteTeacherDepartments(id)) {
          if (!departments.has(subject)) departments.set(subject, []);
          departments.get(subject).push(id);
        }
      }
      scheduleOptions(mode,[['individuals','Individuals'],['group','Working Group']], 'individuals');
      scheduleOptions(department,[['','Choose Department'], ...[...departments.keys()].sort().map(id => [id,id])],'');
      const terms=activeAllocationTerms();
      scheduleOptions(term,[...terms.map(id=>[id,allocationTermLabel(id)]),['both','All Semesters']],semester);
      name.maxLength = 80;
      periods.type = 'number'; periods.min = '1'; periods.max = '38'; periods.value = '1'; periods.required = true;
      const field = (label, control) => {
        const wrapper = element('label', label + ' ', 'form-row');
        wrapper.append(control);
        return wrapper;
      };
      const nameField = field('Group Name', name);
      const participants = element('fieldset', undefined, 'working-allocation-staff');
      participants.append(element('legend','Participants'));
      const checks = new Map();
      for (const teacher of teachers) {
        const check = element('input');
        check.type = 'checkbox';
        checks.set(teacher.id, check);
        const label = element('label');
        label.append(check, ' ' + teacher.name);
        participants.append(label);
      }
      const selectDepartment = pill('+ Add Department Staff', false, () => {
        const staff = departments.get(department.value);
        if (!staff) { department.focus(); return; }
        for (const id of staff) checks.get(id).checked = true;
        mode.value = 'group';
        if (!name.value.trim()) name.value = department.value + ' Planning';
        syncMode();
      });
      const syncMode = () => {
        nameField.hidden = mode.value !== 'group';
        name.required = !nameField.hidden;
      };
      mode.onchange = syncMode;
      syncMode();
      status.setAttribute('role','status');
      const submit = element('button','Save','pill');
      submit.type = 'submit';
      const cancel = pill('Cancel',false,() => dialog.close());
      form.append(element('h2','Add Staff · ' + section.label),field('Add As',mode),nameField,
        field('Semester',term),field('Weekly Periods Per Person',periods),field('Timetable Placement',placement),
        field('Department', department),selectDepartment,participants,status,submit,cancel);
      const requestId = crypto.randomUUID();
      let pending = false;
      form.onsubmit = event => {
        event.preventDefault();
        if (pending || busy || mustRefresh || editsOutstanding()) return;
        const members = [...checks].filter(([,check]) => check.checked).map(([id]) => id);
        if (!members.length) { status.textContent = 'Choose at least one participant.'; return; }
        const input = {requestId,subject:section.id,mode:mode.value,placement:placement.value,name:name.value.trim() || section.label,
          terms:term.value === 'both' ? terms : [term.value],periods:Number(periods.value),members};
        pending = busy = true;
        for (const control of form.elements) control.disabled = true;
        status.textContent = 'Saving…';
        google.script.run.withSuccessHandler(result => {
          data = result; busy = false; pending = false;
          dialog.close();
          render();
          message('Staff added to ' + section.label + '.');
        }).withFailureHandler(error => {
          busy = false; pending = false;
          for (const control of form.elements) control.disabled = false;
          status.textContent = error.message;
        }).addWorkingAllocation(allocationYear,input);
      };
      dialog.append(form);
      dialog.oncancel = event => { if (pending) event.preventDefault(); };
      dialog.onclose = () => dialog.remove();
      document.body.append(dialog);
      dialog.showModal();
    }
    function workingPlacementSelect(value) {
      const select = element('select');
      scheduleOptions(select,[['manual','Place Manually'],['individual','Best Fit For Each Teacher'],
        ['together','Plan Together']],value);
      return select;
    }
    function workingPlacementControl(section, group, term, rowLabel) {
      const select = workingPlacementSelect(group.placement);
      select.setAttribute('aria-label','Timetable placement for ' + rowLabel);
      select.disabled = busy || mustRefresh || editsOutstanding();
      select.onchange = () => {
        const previous = group.placement || 'manual';
        if (busy || mustRefresh || editsOutstanding()) { select.value = previous; return; }
        const placement = select.value;
        busy = select.disabled = true;
        google.script.run.withSuccessHandler(value => {
          group.placement = value;
          busy = select.disabled = false;
          message('Placement saved. Use Fill Empty Slots in Timetable to apply it.');
        }).withFailureHandler(error => {
          busy = select.disabled = false;
          select.value = previous;
          message(error.message,true);
        }).setWorkingAllocationPlacement(allocationYear,term,section.id,group.row,previous,placement);
      };
      return select;
    }
    function openWorkingRename(section, group, term) {
      if (busy || mustRefresh || editsOutstanding()) return;
      const dialog = element('dialog'), form = element('form'), input = element('input');
      const label = element('label','Name ');
      const status = element('p');
      const saveName = element('button','Save Name','pill');
      const cancel = pill('Cancel',false,() => dialog.close());
      saveName.type = 'submit';
      input.value = group.name === '—' ? '' : group.name;
      input.maxLength = 80;
      input.required = true;
      status.setAttribute('role','status');
      label.append(input);
      form.append(element('h2','Rename · ' + section.label),element('p','Semester ' + term.slice(1),'muted'),
        label,status,saveName,cancel);
      dialog.append(form);
      dialog.oncancel = event => { if (saveName.disabled) event.preventDefault(); };
      dialog.onclose = () => dialog.remove();
      form.onsubmit = event => {
        event.preventDefault();
        if (busy || mustRefresh || editsOutstanding()) return;
        busy = input.disabled = saveName.disabled = cancel.disabled = true;
        status.textContent = 'Saving…';
        google.script.run.withSuccessHandler(name => {
          group.name = name;
          busy = false;
          dialog.close();
          render();
          message('Name saved.');
        }).withFailureHandler(error => {
          busy = input.disabled = saveName.disabled = cancel.disabled = false;
          status.textContent = error.message;
        }).renameWorkingAllocation(allocationYear,term,section.id,group.row,group.name,input.value);
      };
      document.body.append(dialog);
      dialog.showModal();
      input.focus();
      input.select();
    }
    function openWorkingLinks(section, group, term) {
      if (busy || mustRefresh || editsOutstanding()) return;
      const dialog = element('dialog'), form = element('form'), list = element('fieldset',undefined,'working-link-list');
      const status = element('p','Loading timetable blocks…');
      const filter = element('select');
      filter.setAttribute('aria-label','Timetable blocks to show');
      scheduleOptions(filter,[['subject','This Responsibility'],['all','All Older Staff Blocks']],'subject');
      const saveLinks = element('button','Link Selected Blocks','pill');
      saveLinks.type = 'submit';
      saveLinks.disabled = true;
      const cancel = pill('Close',false,() => dialog.close());
      status.setAttribute('role','status');
      form.append(element('h2','Link Timetable Blocks'),element('p',
        section.label + ' · ' + group.name + ' · Semester ' + term.slice(1),'muted'),filter,status,list,saveLinks,cancel);
      dialog.append(form);
      dialog.onclose = () => dialog.remove();
      dialog.oncancel = event => { if (cancel.disabled) event.preventDefault(); };
      document.body.append(dialog);
      dialog.showModal();
      const year = allocationYear;
      const selected = new Set();
      google.script.run.withSuccessHandler(result => {
        if (!dialog.isConnected) return;
        const renderBlocks = () => {
          const subjectBlocks = result.blocks.filter(block => block.matched || block.linked || block.unmatched ||
            block.title === section.label || block.title.startsWith(section.label + ' · '));
          const count = subjectBlocks.filter(block => block.unmatched).length;
          status.textContent = count ? count + ' block(s) in this semester need a manual match.' :
            'No unmatched blocks with this responsibility’s standard label.';
          list.replaceChildren(element('legend','Timetable Blocks'));
          const visible = filter.value === 'all' ? result.blocks : subjectBlocks;
          if (!visible.length) list.append(element('p','No matching blocks in this timetable draft.','muted'));
          for (const block of visible) {
            const check = element('input');
            check.type = 'checkbox';
            check.checked = block.linked || selected.has(block.id);
            check.disabled = block.linked;
            check.onchange = () => {
              if (check.checked) selected.add(block.id); else selected.delete(block.id);
              saveLinks.disabled = !selected.size;
            };
            const label = element('label',undefined,'working-link-row');
            const state = block.linked ? ' · Linked' : block.matched ? ' · Automatic match' : block.unmatched ? ' · Needs a match' : '';
            label.append(check,element('span',block.title + ' · ' + block.when + ' · ' + block.periods +
              ' period(s) · ' + block.teachers.join(', ') + state));
            list.append(label);
          }
          saveLinks.disabled = !selected.size;
        };
        filter.onchange = renderBlocks;
        renderBlocks();
        form.onsubmit = event => {
          event.preventDefault();
          if (!selected.size || saveLinks.disabled) return;
          saveLinks.disabled = filter.disabled = cancel.disabled = list.disabled = true;
          status.textContent = 'Linking…';
          google.script.run.withSuccessHandler(count => {
            dialog.close();
            message(count + ' timetable block(s) linked.');
          }).withFailureHandler(error => {
            saveLinks.disabled = filter.disabled = cancel.disabled = list.disabled = false;
            status.textContent = error.message;
          }).linkWorkingTimetableBlocks(year,term,section.id,group.row,result.revision,[...selected]);
        };
      }).withFailureHandler(error => { status.textContent = error.message; })
        .getWorkingTimetableLinks(year,term,section.id,group.row);
    }
    function groupControls(section) {
      const controls = element('span', undefined, 'choice');
      const terms = semester==='both'?activeAllocationTerms():[semester];
      const groups = terms.flatMap(term =>
        data.semesters[term].find(course => course.id === section.id)?.groups || []);
      if (section.breakDuty || !groups.some(group => group.grade)) return controls;
      for (const [action, label] of [['combine', 'Combine groups'], ['split', 'Split combined group']]) {
        if (action === 'split' && !groups.some(group => group.members)) continue;
        const button = pill(label, false, () => openGroupDialog(section, action));
        button.setAttribute('aria-label', label + ' for ' + section.label);
        button.disabled = busy || mustRefresh || editsOutstanding();
        controls.append(button);
      }
      return controls;
    }
    function openSubjectGroups(section, target) {
      if (busy || mustRefresh || editsOutstanding()) return;
      subjectGroupPlan = {subject: section.id, year: allocationYear};
      byId('subject-groups-title').textContent = section.label + ' subject groups';
      byId('subject-groups-grade').value = String(target?.grade || grade || section.groups.find(group => group.grade)?.grade || 6);
      byId('subject-groups-term').value = target?.term || (semester === 'S2' ? 'S2' : 'S1');
      byId('subject-groups-dialog').showModal();
      loadSubjectGroups();
    }
    function loadSubjectGroups() {
      const request = ++subjectGroupRequest;
      const plan = subjectGroupPlan;
      plan.grade = Number(byId('subject-groups-grade').value);
      plan.term = byId('subject-groups-term').value;
      byId('subject-groups-rows').replaceChildren();
      byId('subject-groups-status').textContent = 'Loading subject groups…';
      byId('subject-groups-save').disabled = byId('subject-groups-resize').disabled = true;
      google.script.run.withSuccessHandler(result => {
        if (request !== subjectGroupRequest) return;
        Object.assign(plan, result);
        byId('subject-groups-active').checked=plan.active;
        const count = plan.groups.length || 5 + data.extraClasses.filter(item => item.grade === plan.grade).length;
        byId('subject-groups-count').value = count;
        renderSubjectGroupRows(plan.groups, count);
        byId('subject-groups-status').textContent = '';
        byId('subject-groups-save').disabled = byId('subject-groups-resize').disabled = false;
      }).withFailureHandler(error => {
        if (request === subjectGroupRequest) byId('subject-groups-status').textContent = error.message;
      }).getSubjectGroupPlan(plan.year, plan.term, plan.subject, plan.grade);
    }
    function readSubjectGroupRows() {
      return [...byId('subject-groups-rows').querySelectorAll('tbody tr')].map(row => {
        const [name, periods, teacher, seats] = row.querySelectorAll('input, select');
        return {name: name.value, periods: periods.value, teacher: teacher.value,seats:seats.value};
      });
    }
    function renderSubjectGroupRows(groups, count) {
      const plan = subjectGroupPlan;
      const table = element('table');
      const header = table.createTHead().insertRow();
      for (const title of ['Group name', 'Periods per week', 'Teacher','Students']) header.append(element('th', title));
      const body = table.createTBody();
      const teachers = plan.teachers.filter(id => !isDeleted(id))
        .map(id => ({id, name: displayTeacher(id)})).sort((a, b) => a.name.localeCompare(b.name));
      for (let index = 0; index < count; index++) {
        const group = groups[index] || {name: 'Group ' + (index + 1), periods: plan.periods, teacher: ''};
        const row = body.insertRow();
        const name = element('input'), periods = element('input'), teacher = element('select'), seats=element('input');
        seats.type='number';seats.min=1;seats.max=500;seats.value=group.seats??'';
        seats.setAttribute('aria-label','Students in group '+(index+1));
        name.type = 'text'; name.required = true; name.maxLength = 60; name.value = group.name;
        periods.type = 'number'; periods.required = true; periods.min = '0.5';
        periods.max = '40'; periods.step = '0.5'; periods.value = group.periods;
        name.setAttribute('aria-label', 'Name for group ' + (index + 1));
        periods.setAttribute('aria-label', 'Weekly periods for group ' + (index + 1));
        teacher.setAttribute('aria-label', 'Teacher for group ' + (index + 1));
        const choices = group.teacher && !teachers.some(item => item.id === group.teacher)
          ? [...teachers, {id: group.teacher, name: displayTeacher(group.teacher)}] : teachers;
        setOptions(teacher, choices, group.teacher, 'Unassigned');
        for (const field of [name, periods, teacher,seats]) row.insertCell().append(field);
      }
      byId('subject-groups-rows').replaceChildren(table);
    }
    byId('subject-groups-grade').onchange = loadSubjectGroups;
    byId('subject-groups-term').onchange = loadSubjectGroups;
    byId('subject-groups-close').onclick = () => byId('subject-groups-dialog').close();
    byId('subject-groups-dialog').onclose = () => { subjectGroupRequest++; };
    byId('subject-groups-resize').onclick = () => {
      const count = byId('subject-groups-count');
      if (count.reportValidity()) renderSubjectGroupRows(readSubjectGroupRows(), Number(count.value));
    };
    byId('subject-groups-form').onsubmit = event => {
      event.preventDefault();
      const plan = subjectGroupPlan;
      const groups = readSubjectGroupRows();
      const count = Number(byId('subject-groups-count').value);
      if (count !== groups.length) {
        byId('subject-groups-status').textContent = 'Select Set number of groups before saving.';
        return;
      }
      byId('subject-groups-save').disabled = true;
      byId('subject-groups-status').textContent = 'Saving subject groups…';
      const request = subjectGroupRequest;
      const year = plan.year, term = plan.term, subject = plan.subject, groupGrade = plan.grade;
      const active=byId('subject-groups-active').checked;
      google.script.run.withSuccessHandler(result => {
        if (allocationYear === year) {
          if (!data.subjectGroups) data.subjectGroups = {};
          data.subjectGroups[subjectGroupsKey(term, subject, groupGrade)] = {active,groups:result};
          render();
        }
        if (request !== subjectGroupRequest) return;
        plan.groups = result;
        plan.revision = JSON.stringify({active,groups:result});
        byId('subject-groups-save').disabled = false;
        byId('subject-groups-status').textContent = 'Subject groups saved.';
      }).withFailureHandler(error => {
        if (request !== subjectGroupRequest) return;
        byId('subject-groups-save').disabled = false;
        byId('subject-groups-status').textContent = error.message;
      }).saveSubjectGroupPlan(year, term, subject, groupGrade, plan.revision, groups,active);
    };
    function openGroupDialog(section, action) {
      if (busy || mustRefresh || editsOutstanding()) return;
      groupEdit = {subject: section.id, action};
      const term = byId('group-term');
      term.querySelector('[value="both"]').hidden = action === 'split';
      term.value = semester === 'both' && action === 'split' ? 'S1' : semester;
      term.disabled = action === 'split' && semester !== 'both';
      byId('group-title').textContent = (action === 'combine' ? 'Combine groups in ' : 'Split groups in ') + section.label;
      byId('group-second-label').hidden = action === 'split';
      byId('group-note').textContent = action === 'combine'
        ? 'The pair counts as one teaching load. If the groups have different teachers, choose a teacher after combining.'
        : 'The two groups regain their separate assignments. Any assignment made to the combined group is cleared.';
      updateGroupChoices(true);
      byId('group-dialog').returnValue = 'cancel';
      byId('group-dialog').showModal();
    }
    function updateGroupChoices(reset) {
      const {subject, action} = groupEdit;
      const {value: term} = byId('group-term');
      const groupsIn = semester => data.semesters[semester].find(course => course.id === subject)?.groups || [];
      const groups = groupsIn(term === 'both' ? 'S1' : term);
      const signature = group => JSON.stringify([group.grade, group.name, group.periods]);
      const otherGroups = term === 'both' ? groupsIn('S2') : [];
      const choices = groups.filter(group => group.grade &&
        (action === 'split' ? group.members : !group.members) &&
        (term !== 'both' || (
          groups.filter(item => signature(item) === signature(group)).length === 1 &&
          otherGroups.filter(item => signature(item) === signature(group)).length === 1 &&
          otherGroups.some(item => signature(item) === signature(group) && !item.members)
        )));
      const first = byId('group-first'), second = byId('group-second');
      const options = list => list.map(group => ({id: String(group.row),
        name: 'Grade ' + group.grade + ' · ' + groupDisplayName(subject, group) + ' · ' + group.periods + ' periods'}));
      if (reset) setOptions(first, options(choices), '', 'Choose a group');
      const selectedGroup = choices.find(group => String(group.row) === first.value);
      const matches = choices.filter(group => selectedGroup && group.row !== selectedGroup.row &&
        group.grade === selectedGroup.grade && group.periods === selectedGroup.periods);
      setOptions(second, options(matches), reset ? '' : second.value, 'Choose a group');
      byId('group-apply').disabled = !first.value || (action === 'combine' && !second.value);
    }
    byId('group-term').onchange = () => updateGroupChoices(true);
    byId('group-first').onchange = () => updateGroupChoices(false);
    byId('group-second').onchange = () => updateGroupChoices(false);
    byId('group-dialog').onclose = event => {
      if (event.target.returnValue !== 'apply' || !groupEdit || busy || editsOutstanding()) return;
      const {subject, action} = groupEdit;
      const term = byId('group-term').value;
      const rows = [byId('group-first').value, ...(action === 'combine' ? [byId('group-second').value] : [])]
        .map(id => action === 'combine' ? Number(id) : id);
      busy = true; render(); message('Saving teaching groups…');
      google.script.run.withSuccessHandler(result => {
        data = result; busy = false; render(); message(action === 'combine' ? 'Groups combined.' : 'Groups split.');
      }).withFailureHandler(error => {
        busy = false; render(); message(error.message, true);
      }).updateAllocationCombination(allocationYear, term, subject, action, rows);
    };
    function clearAssignments(subject, targetGrade, targets) {
      if (busy || mustRefresh || editsOutstanding()) return;
      const scope = targetGrade ? subject + ', Grade ' + targetGrade : subject + ', all grades and groups';
      const termLabel = semester === 'both' ? 'both semesters' : 'Semester ' + semester.slice(1);
      const year = availableYears.find(item => item.id === String(allocationYear)).name;
      const terms=semester==='both'?activeAllocationTerms():[semester];
      const plans={};
      for(const term of terms)for(const level of targetGrade?[targetGrade]:[6,7,8]){
        const key=subjectGroupsKey(term,subject,level),plan=data.subjectGroups?.[key];
        if(plan?.active)plans[key]=plan;
      }
      const count = targets.reduce((total, {group}) => total + group.assigned.length, 0)+
        Object.values(plans).reduce((total,plan)=>total+plan.groups.filter(group=>group.teacher).length,0);
      if (!window.confirm('Remove ' + count + ' teacher assignment(s) from ' + scope + ' in ' + year +
          ' (' + termLabel + ')? This includes assignments outside the current filters. Class and duty rows are kept.')) return;
      const clearHomerooms=()=>{
        saveError = '';
        for (const {course, group, term} of targets) {
          if (course.breakDuty) {
            for (const teacher of group.assigned) queueAllocationEdit(course, group, '', teacher, term);
          } else {
            queueAllocationEdit(course, group, '', '', term);
          }
        }
        scheduleAllocationSave();
        render();
      };
      if(!Object.keys(plans).length){clearHomerooms();return;}
      busy=true;
      google.script.run.withSuccessHandler(groups=>{busy=false;data.subjectGroups=groups;clearHomerooms();})
        .withFailureHandler(error=>{busy=false;message(error.message,true);render();})
        .clearActiveSubjectGroupTeachers(allocationYear,subject,terms,targetGrade||0,plans);
    }
    function matchingGroups(section, teacher) {
      return section.groups.filter(group =>
        (!group.grade || !grade || grade === group.grade) && (!teacher || group.assigned.includes(teacher)));
    }
    // The master uses Enriched teaching group numbers. Essential uses homeroom numbers.
    const currentEnrichedSections={1:[1,2],2:[3,4],3:[5]};
    function currentMathsSections(subject,label,year){
      if(year!==2026||subject!=='Maths Enriched')return null;
      const group=label.match(/^Grade 8 ([123])A?$/i)?.[1];
      return currentEnrichedSections[group]||null;
    }
    function currentMathsGroupLabel(subject,label,year){
      const sections=currentMathsSections(subject,label,year);
      return sections?'Grade 8 Enriched group '+label.match(/\d+A?$/i)[0].replace(/A$/i,'')+
        ' (sections '+sections.join(' + ')+')':label;
    }
    function displayClassNumber(label) {
      return String(label).replace(/\b(\d+)(?=[AB]\b)/gi, digits => digits.padStart(2, '0'));
    }
    function groupDisplayName(subject, group) {
      const split = subject === 'PE' || (subject === 'Visual Art' && [7, 8].includes(group.grade));
      const rotation = subject === 'Drama' || subject === 'Music';
      if (!split && !rotation) return group.name;
      return (group.members || [group.name]).map(name => {
        if (rotation) return /^[12]\d+$/.test(name) ? name.slice(1) : name;
        const half = /^(\d+)([12])$/.exec(name);
        return half ? half[1] + (half[2] === '1' ? 'A' : 'B') : name;
      }).join(' + ');
    }
    function renderWeeklyDutyCounts() {
      const counts = new Map();
      const terms=activeAllocationTerms(), countFields=()=>Array(terms.length*2).fill(0);
      for (const [index, term] of terms.entries()) {
        for (const course of data.semesters[term].filter(item => item.breakDuty)) {
          for (const group of course.groups) {
            for (const id of new Set(group.assigned)) {
              if (!counts.has(id)) counts.set(id,countFields());
              counts.get(id)[index * 2 + Number(Boolean(course.dismissalDuty))]++;
            }
          }
        }
      }
      const title = element('h3', 'Weekly duties by person', 'section-heading');
      title.id = 'duty-summary-title';
      const scroller = element('div', undefined, 'duty-summary-scroll');
      scroller.tabIndex = 0;
      scroller.setAttribute('aria-label', 'Scroll weekly duty counts');
      const table = element('table');
      table.setAttribute('aria-labelledby', title.id);
      const columns = element('colgroup');
      for (let index = 0; index < 1+terms.length*2; index++) columns.append(element('col'));
      table.append(columns);
      const head = table.createTHead();
      const header = head.insertRow();
      const nameHeader = element('th', 'Staff member');
      nameHeader.scope = 'col';
      nameHeader.rowSpan = 2;
      header.append(nameHeader);
      for (const term of terms.map(allocationTermLabel)) {
        const th = element('th', term);
        th.colSpan = 2;
        header.append(th);
      }
      const kinds = head.insertRow();
      for (const name of terms.flatMap(()=>['Breaks','Pickup'])) {
        const th = element('th', name);
        th.scope = 'col';
        kinds.append(th);
      }
      const body = table.createTBody();
      const total = countFields();
      for (const [id, duties] of [...counts].sort(([a], [b]) => displayTeacher(a).localeCompare(displayTeacher(b)))) {
        const row = body.insertRow();
        const name = element('th', displayTeacher(id));
        name.scope = 'row';
        row.append(name);
        duties.forEach((count, index) => { total[index] += count; row.append(element('td', count)); });
      }
      const footer = table.createTFoot().insertRow();
      const label = element('th', 'Weekly total');
      label.scope = 'row';
      footer.append(label, ...total.map(count => element('td', count)));
      scroller.append(table);
      return [title, scroller];
    }
    function renderSemesterComparison(section, teacher = '', terms = activeAllocationTerms(), pairRotations = true) {
      const rotation = [
        ['Design/Digital Technology', 'Social Studies English'],
        ['Drama', 'Music']
      ].find(courses => courses.includes(section.id));
      const combinedDuty=section.id==='Break Monitor Duty'&&data.semesters[terms[0]].some(course=>course.dismissalDuty);
      const courses = combinedDuty ? [section.id,'End of Day Duty'] : (pairRotations && rotation) || [section.id];
      const label = section.breakDuty ? section.label : courses.join(' / ');
      const rows = new Map();
      for (const [index, term] of terms.entries()) {
        const occurrences = new Map();
        for (const course of courses.map(id=>data.semesters[term].find(item=>item.id===id)).filter(Boolean)) {
          for (const group of matchingGroups(course, '')) {
            // Drama and Music use semester-prefixed group numbers in the published timetable.
            const arts = rotation?.[0] === 'Drama';
            const name = groupDisplayName(course.id, group);
            const half = !group.members && /^(\d+)([AB])$/.exec(name);
            if (half) {
              const key = JSON.stringify([group.grade, half[1], 'split']);
              if (!rows.has(key)) rows.set(key, {grade: group.grade, name: half[1], split: true, allocations: []});
              const allocations = rows.get(key).allocations;
              if (!allocations[index]) allocations[index] = {};
              allocations[index][half[2]] = {course, group, term};
              continue;
            }
            const lane = arts && pairRotations ? (courses.indexOf(course.id) + index) % 2 : 0;
            const key = JSON.stringify([group.grade, group.workingAllocation ? group.row : name, lane]);
            const occurrence = occurrences.get(key) || 0;
            occurrences.set(key, occurrence + 1);
            const rowKey = JSON.stringify([key, occurrence]);
            if (!rows.has(rowKey)) rows.set(rowKey, {grade: group.grade, name, allocations: []});
            rows.get(rowKey).allocations[index] = {course, group, term};
          }
        }
      }
      const visible = [...rows.values()].filter(row => !teacher ||
        row.allocations.some(allocation => row.split
          ? Object.values(allocation).some(({group}) => group.assigned.includes(teacher))
          : allocation.group.assigned.includes(teacher)));
      if (combinedDuty) {
        const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
        const slots = ['Break 1', 'Break 2', 'Pickup'];
        const order = row => {
          const [day, slot] = row.name.split(' · ');
          return days.indexOf(day) * slots.length + slots.indexOf(slot);
        };
        visible.sort((a, b) => order(a) - order(b));
      }
      if (!section.breakDuty) {
        visible.sort((a, b) => a.grade - b.grade || a.name.localeCompare(b.name, undefined, {numeric: true}));
      }
      const planning=isPlanningResponsibility(section);
      const table = element('table', undefined, section.breakDuty?'duty-table':planning?'planning-allocations':'');
      table.setAttribute('aria-label', label + ' semester allocations');
      const header = table.createTHead().insertRow();
      const labels = section.breakDuty ? [section.dismissalDuty ? 'Day' : 'Day / break'] :
        planning?['Responsibility']:['Grade', 'Class/Group'];
      for (const text of [...labels, ...terms.map(allocationTermLabel)]) {
        const heading = element('th', text); heading.scope = 'col'; header.append(heading);
      }
      const body = table.createTBody();
      let previousGrade;
      for (const row of visible) {
        const tr = body.insertRow();
        if (previousGrade !== row.grade) tr.className = 'row-group';
        previousGrade = row.grade;
        if (!section.breakDuty&&!planning) tr.append(element('td', row.grade ? 'Grade ' + row.grade : '—'));
        const mathsName=currentMathsGroupLabel(section.id,'Grade '+row.grade+' '+row.name,allocationYear);
        tr.append(element('td',planning&&row.name==='—'?section.label:
          mathsName.startsWith('Grade 8 Enriched group')?mathsName.slice(8):displayClassNumber(row.name)));
        for (const [index, term] of terms.entries()) {
          const allocation = row.allocations[index];
          if (row.split) {
            const cell = element('td');
            const controls = element('div', undefined, 'split-group-controls');
            for (const half of ['A', 'B']) {
              const groupAllocation = allocation?.[half];
              const control = element('div', undefined, 'split-group-control');
              const halfLabel = element('strong', half);
              if (groupAllocation) halfLabel.title = groupAllocation.group.periods + ' weekly periods';
              control.append(halfLabel);
              if (groupAllocation) {
                const {course, group} = groupAllocation;
                const rowLabel = course.label + ', Grade ' + row.grade + ' ' + row.name + half +
                  ', Semester ' + term.slice(1);
                if (group.assigned.length) control.classList.add('picked');
                control.append(...allocationCell(course, group, rowLabel, term).childNodes);
              } else control.append(element('span', '—'));
              controls.append(control);
            }
            cell.append(controls);
            tr.append(cell);
            continue;
          }
          if (!allocation) {
            tr.append(element('td', '—'));
            continue;
          }
          const {course, group} = allocation;
          const rowLabel = course.label + ', ' + (row.grade ? 'Grade ' + row.grade + ' ' : '') +
            row.name + ', Semester ' + term.slice(1);
          const cell = allocationCell(course, group, rowLabel, term);
          if (!section.breakDuty) {
            cell.prepend(element('div', (rotation ? course.label + ' · ' : '') +
              group.periods + (group.periods === 1 ? ' period' : ' periods'), 'muted'));
          }
          tr.append(cell);
        }
      }
      const summary = section.breakDuty ? 'Each break adds 0.5 to the separate duty load. Pickup follows the second break on each day.' : '';
      return {table, label, courses, summary, count: visible.length};
    }
    function renderSubject(section, teacher = '') {
      const rows = matchingGroups(section, teacher).sort((a, b) => a.grade - b.grade);
      const allocatedPeriods = rows.reduce((total, group) => total + group.periods, 0);
      const teacherDropdown = section.teacherDropdown || section.lifeSkills || section.breakDuty;
      const assigned = rows.filter(group => section.breakDuty || group.workingGroup
        ? group.assigned.length > 0 : group.assigned.length === 1).length;
      const summary = section.dismissalDuty ? assigned + ' of ' + rows.length + ' dismissal days staffed' : section.breakDuty
        ? assigned + ' of ' + rows.length + ' breaks staffed · 0.5 periods per teacher per break'
        : assigned + ' of ' + rows.length + ' groups assigned · ' +
          allocatedPeriods + ' weekly periods';
      if (section.breakDuty||isPlanningResponsibility(section)) return renderSemesterComparison(section, teacher, [semester]);
      if (section.id === 'PE' || section.id === 'Visual Art') {
        return {...renderSemesterComparison(section, teacher, [semester]), summary, allocatedPeriods};
      }

      const table = element('table', undefined, section.breakDuty ? 'duty-table single-semester' : '');
      const headings = element('tr');
      const rowHeadings = section.breakDuty ? [section.dismissalDuty ? 'Day' : 'Day / break'] : ['Grade','Class/Group'];
      for (const label of [...rowHeadings,'Periods',...(teacherDropdown ? [section.breakDuty ? 'Teachers' : 'Teacher'] : [...section.teachers.map(displayTeacher),'Status'])]) {
        const th = element('th', label); th.scope = 'col'; headings.append(th);
      }
      const thead = element('thead'); thead.append(headings); table.append(thead);
      const tbody = element('tbody');
      let previousGrade;
      for (const group of rows) {
        const tr = element('tr', undefined, previousGrade !== group.grade ? 'row-group' : '');
        previousGrade = group.grade;
        const name = groupDisplayName(section.id, group);
        const rowLabel = group.grade ? 'Grade ' + group.grade + ' ' + name : name;
        if (!section.breakDuty) tr.append(element('td', group.grade ? 'Grade ' + group.grade : '—'));
        const mathsName=currentMathsGroupLabel(section.id,rowLabel,allocationYear);
        tr.append(element('td',mathsName===rowLabel?displayClassNumber(name):mathsName.slice(8)), element('td', group.periods));
        if (teacherDropdown) {
          tr.append(allocationCell(section, group, rowLabel, semester));
        } else {
          for (const teacher of section.teachers) {
            const checked = group.assigned.includes(teacher);
            const cell = element('td', undefined, checked ? 'picked' : '');
            const input = element('input');
            input.type = 'checkbox'; input.checked = checked;
            input.disabled = busy || (isDeleted(teacher) && !checked);
            input.setAttribute('aria-label', displayTeacher(teacher) + ', Grade ' + group.grade + ' ' + group.name);
            input.onchange = () => save(section, group, input.checked ? teacher : '');
            cell.append(input); tr.append(cell);
          }
        }
        if(!teacherDropdown){
          const status=element('td');
          const flag=allocationIssueFlag(section,group,rowLabel,semester,tr);
          if(flag)status.append(flag);
          tr.append(status);
        }
        tbody.append(tr);
      }
      table.append(tbody);
      table.setAttribute('aria-label', section.label);
      return {table, summary, count: rows.length, allocatedPeriods};
    }
    function dutySettingSelect(value = '') {
      const select = element('select');
      scheduleOptions(select,[['','Choose Inside / Outside'],['inside','Inside'],['outside','Outside']],value);
      return select;
    }
    let dutyStaffYear = null, dutyStaffTable = null;
    function openDutyStaffRoster() {
      if (busy || editsOutstanding() || mustRefresh) return;
      const year = allocationYear;
      dutyStaffYear = year;
      const panel = dutyStaffTable = element('div');
      const status = element('p','Loading staff…','section-heading');
      status.setAttribute('role','status');
      panel.append(status);
      render();
      google.script.run.withFailureHandler(error => {status.textContent = error.message;})
        .withSuccessHandler(({rules}) => {
          if (dutyStaffYear !== year || dutyStaffTable !== panel) return;
          status.textContent = 'Leave the weekly maximum blank for no limit. Enter 0 for a full duty exemption.';
          const table = element('table', undefined, 'duty-staff-table');
          const headings = table.createTHead().insertRow();
          for (const label of ['Staff member','Inside only','Maximum duties per week','']) {
            const heading = element('th',label);
            heading.scope = 'col';
            headings.append(heading);
          }
          const body = table.createTBody();
          for (const {id,name} of data.teachers.slice().sort((a,b) => a.name.localeCompare(b.name))) {
            const row = body.insertRow();
            const label = element('th',name);
            label.scope = 'row';
            row.append(label);
            const inside = element('input');
            inside.type = 'checkbox';
            inside.checked = Boolean(rules[id]?.insideOnly);
            inside.setAttribute('aria-label','Inside only for ' + name);
            const max = element('input');
            max.type = 'number';
            max.min = '0';
            max.step = '1';
            max.value = rules[id]?.maxDuties ?? '';
            max.setAttribute('aria-label','Maximum duties per week for ' + name);
            const save = pill('Save', false, () => {
              if (!max.reportValidity()) return;
              save.disabled = inside.disabled = max.disabled = true;
              google.script.run.withFailureHandler(error => {
                save.disabled = inside.disabled = max.disabled = false;
                status.textContent = error.message;
              }).withSuccessHandler(() => {
                inside.disabled = max.disabled = false;
                status.textContent = 'Saved duty restrictions for ' + name + '.';
              }).saveStaffDutyExemptions(year,id,{insideOnly:inside.checked,maxDuties:max.value});
            });
            save.disabled = true;
            const changed = () => {save.disabled = false;};
            inside.onchange = changed;
            max.oninput = changed;
            for (const control of [inside,max,save]) row.insertCell().append(control);
          }
          panel.append(table);
        }).getDutyPlanningRules(year);
    }
    function openDutySetup() {
      if (busy || editsOutstanding() || mustRefresh || byId('duty-setup-dialog')) return;
      const year = allocationYear;
      const dialog = element('dialog');
      dialog.id = 'duty-setup-dialog';
      dialog.style.width = 'min(760px, 95vw)';
      dialog.setAttribute('aria-labelledby', 'duty-setup-title');
      const title = element('h3', 'Duty setup');
      title.id = 'duty-setup-title';
      const status = element('p', 'Loading staff and locations…', 'muted');
      status.setAttribute('role', 'status');
      const content = element('div');
      const close = pill('Close', false, () => dialog.close());
      dialog.append(title, status, content, close);
      dialog.addEventListener('close', () => dialog.remove());
      document.body.append(dialog);
      dialog.showModal();
      const failure = error => { status.textContent = error.message; };
      google.script.run.withFailureHandler(failure).withSuccessHandler(({rules}) => {
        if (!dialog.open) return;
        const teacher = element('select');
        setOptions(teacher, data.teachers.slice().sort((a,b) => a.name.localeCompare(b.name)), '', 'Choose a staff member');
        const editor = element('div'), preview = element('div');
        const teacherLabel = element('label', 'Staff member ');
        teacherLabel.append(teacher);
        const location = element('select');
        const locationLabel = element('label', 'Choose location ');
        locationLabel.append(location);
        const filters = element('div', undefined, 'form-row');
        filters.append(locationLabel, teacherLabel);
        const locationSummary = element('div');
        const locationList = element('div');
        locationList.style.cssText = 'max-height:24vh;overflow:auto';
        const locationForm = element('form', undefined, 'form-row');
        const nameInput = element('input');
        nameInput.required = true;
        nameInput.maxLength = 60;
        nameInput.setAttribute('aria-label','Location name');
        nameInput.placeholder = 'Location name';
        const newType = dutySettingSelect();
        newType.required = true;
        newType.setAttribute('aria-label','New location Inside or Outside');
        const addLocation = element('button', 'Add location', 'pill');
        addLocation.type = 'submit';
        locationForm.append(nameInput, newType, addLocation);
        const locationsSection = element('section');
        locationsSection.append(element('h3','Locations'), locationForm,
          element('p','New locations are added to every break in both semesters.','muted'), locationList);
        function renderLocationList() {
          const known = new Map();
          for (const sections of Object.values(data.semesters)) {
            for (const section of sections.filter(item => item.breakDuty)) {
              for (const group of section.groups) for (const item of group.locations) {
                const key = item.name.toLowerCase();
                if (!known.has(key)) known.set(key, {name:item.name, settings:new Set()});
                known.get(key).settings.add(item.setting || '');
              }
            }
          }
          const entries = [...known.values()].sort((a,b) => a.name.localeCompare(b.name,undefined,{numeric:true}));
          const labelFor = ({name, settings}) => {
            const value = settings.size === 1 ? [...settings][0] : '';
            return name + (value ? ' (' + value + ')' : '');
          };
          setOptions(location, entries.map(item => ({id:item.name,name:labelFor(item)})), location.value, 'All locations');
          locationList.replaceChildren();
          for (const item of entries) {
            const {name, settings} = item;
            const row = element('div', undefined, 'form-row');
            const type = dutySettingSelect(settings.size === 1 ? [...settings][0] : '');
            type.setAttribute('aria-label','Inside or Outside for ' + name);
            const save = pill('Save', false, () => {
              if (!type.value) { status.textContent = 'Choose Inside or Outside.'; return; }
              save.disabled = true;
              preview.replaceChildren();
              google.script.run.withFailureHandler(error => {save.disabled = false; failure(error);})
                .withSuccessHandler(state => {
                  data = state;
                  if (dialog.open) renderLocationList();
                  render();
                  status.textContent = name + ' saved as ' + type.value + '.';
                }).setDutyLocationSetting(year, name, type.value);
            });
            row.append(element('strong',labelFor(item)),type,save);
            locationList.append(row);
          }
        }
        locationForm.onsubmit = event => {
          event.preventDefault();
          addLocation.disabled = true;
          preview.replaceChildren();
          google.script.run.withFailureHandler(error => {addLocation.disabled = false; failure(error);})
            .withSuccessHandler(result => {
              data = result.state;
              addLocation.disabled = false;
              if (result.added) locationForm.reset();
              if (dialog.open) renderLocationList();
              render();
              status.textContent = result.added ? 'Location added to ' + result.added + ' break slots.' :
                'That location is already on every break. Edit its classification in the list.';
            }).addBreakDutyLocationToAll(year, nameInput.value, newType.value);
        };
        const refreshLocationSummary = () => {
          locationSummary.replaceChildren();
          if (!location.value) return;
          for (const [key, label] of [['preferred','Preferred staff'],['only','Restricted to this location or other selected locations'],['blocked','Excluded from this location']]) {
            const names = data.teachers.filter(({id}) => rules[id]?.[key]?.includes(location.value))
              .map(({name}) => name).sort((a,b) => a.localeCompare(b));
            if (names.length) locationSummary.append(element('p', label + ' · ' + names.join(', '), 'muted'));
          }
        };
        let dirty = false;
        const generate = pill('Preview rota', false, () => {
          if (dirty) { status.textContent = 'Save the staff rule before generating a rota.'; return; }
          generate.disabled = true;
          preview.replaceChildren();
          status.textContent = 'Building a draft rota…';
          google.script.run.withFailureHandler(error => { generate.disabled = false; failure(error); })
            .withSuccessHandler(result => {
              generate.disabled = false;
              const filled = result.preview.filter(row => row.teacher).length;
              status.textContent = result.preview.length
                ? filled + ' suggested assignments · ' + (result.preview.length - filled) + ' still open'
                : 'There are no unassigned locations. Add locations or clear individual slots on the rota to generate assignments.';
              if (result.warnings.length) preview.append(element('p', result.warnings.join(' '), 'muted'));
              if (!result.preview.length) return;
              const table = workforceTable('Proposed changes', ['Semester', 'Duty', 'Location', 'Staff member'],
                result.preview.map(row => [row.term.replace('S', 'Semester '), row.slot, row.location,
                  row.teacher ? displayTeacher(row.teacher) : 'Unassigned']));
              table.style.maxHeight = '35vh';
              const apply = pill('Apply suggestions', false, () => {
                apply.disabled = generate.disabled = true;
                google.script.run.withFailureHandler(error => {
                  apply.disabled = generate.disabled = false;
                  failure(error);
                }).withSuccessHandler(state => {
                  data = state;
                  dialog.close();
                  render();
                  message('Duty rota saved. You can edit the assignments in the rota.');
                }).applyDutyRoster(year, result.token);
              });
              apply.disabled = !filled;
              preview.append(table, apply);
            }).previewDutyRoster(year);
        });
        let previousTeacher = '';
        let previousLocation = '';
        location.onchange = () => {
          if (dirty && !confirm('Discard unsaved changes to this staff rule?')) {
            location.value = previousLocation;
            return;
          }
          dirty = false;
          previousLocation = location.value;
          refreshLocationSummary();
          teacher.onchange();
          status.textContent = location.value
            ? 'Choose a staff member to set their rules for ' + location.value + '.'
            : 'Choose a staff member to set rules across all locations.';
        };
        teacher.onchange = () => {
          if (dirty && !confirm('Discard unsaved changes to this staff rule?')) {
            teacher.value = previousTeacher;
            return;
          }
          dirty = false;
          previousTeacher = teacher.value;
          preview.replaceChildren();
          editor.replaceChildren();
          if (!teacher.value) return;
          const id = teacher.value, rule = rules[id] || {};
          const preference = element('select'), timing = element('select');
          scheduleOptions(preference, [['','Either break'],['1','First break'],['2','Second break']], rule.breakPreference || '');
          scheduleOptions(timing, [['','No preference'],['before-class','Duty before a class'],
            ['after-class','Duty after a class'],['before-free','Duty before a free period'],
            ['after-free','Duty after a free period']], rule.timing || '');
          const line = (label, input) => {
            const field = element('label', label + ' ');
            field.append(input);
            return field;
          };
          const excluded = element('input');
          excluded.type = 'checkbox';
          excluded.checked = Boolean(rule.excluded);
          const insideOnly = element('input');
          insideOnly.type = 'checkbox';
          insideOnly.checked = Boolean(rule.insideOnly);
          const maxDuties = element('input');
          maxDuties.type = 'number';
          maxDuties.min = '0';
          maxDuties.step = '1';
          maxDuties.style.width = '7ch';
          maxDuties.value = rule.maxDuties ?? '';
          const exemptions = element('fieldset');
          const exemptionFields = element('div', undefined, 'form-row');
          exemptionFields.append(line('Inside only', insideOnly), line('Maximum duties per week', maxDuties));
          exemptions.append(element('legend','Exceptions and exemptions'), exemptionFields,
            element('p','Counts breaks and pickup together, separately for each semester. Leave blank for no limit.','muted'));
          const types = [['blocked','Never assign here'],['only','Only assign at these locations'],
            ['preferred','Prefer these locations']];
          const choices = types.map(([key, label]) => {
            const field = element('fieldset');
            field.append(element('legend', label));
            const savedLocations = [...location.options].map(option => option.value).filter(Boolean);
            const visibleLocations = location.value ? [location.value] : [...new Set([...savedLocations, ...(rule[key] || [])])];
            const options = visibleLocations.map(name => {
              const check = element('input');
              check.type = 'checkbox';
              check.checked = Boolean(rule[key]?.includes(name));
              field.append(line(name, check));
              return [name, check];
            });
            if (!options.length) field.append(element('p','Add locations to the rota first.','muted'));
            editor.append(field);
            return [key, options];
          });
          const settings = element('div', undefined, 'form-row');
          settings.append(line('Exclude from automatic duties', excluded), line('Preferred break', preference), line('Timing', timing));
          editor.prepend(exemptions, settings);
          const saveRule = pill('Save staff rule', false, () => {
            if (!maxDuties.reportValidity()) return;
            saveRule.disabled = teacher.disabled = location.disabled = true;
            const values = Object.fromEntries(choices.map(([key, options]) => [
              key, [...(location.value ? (rule[key] || []).filter(name => name !== location.value) : []),
                ...options.filter(([,check]) => check.checked).map(([name]) => name)]
            ]));
            google.script.run.withFailureHandler(error => { saveRule.disabled = teacher.disabled = location.disabled = false; failure(error); })
              .withSuccessHandler(saved => {
                saveRule.disabled = teacher.disabled = location.disabled = false;
                Object.assign(rule, saved);
                rules[id] = rule;
                dirty = false;
                refreshLocationSummary();
                status.textContent = 'Staff rule saved.';
              }).saveDutyPlanningRule(year, id, {...values, excluded:excluded.checked,
                insideOnly:insideOnly.checked, maxDuties:maxDuties.value,
                breakPreference:preference.value, timing:timing.value});
          });
          editor.append(saveRule);
        };
        editor.addEventListener('change', () => { dirty = true; preview.replaceChildren(); });
        status.textContent = 'Generate assignments for empty location slots in both semesters. Existing assignments stay in place.';
        content.append(locationsSection, element('h3','Staff rules'), filters, locationSummary, editor, generate, preview);
        renderLocationList();
        content.append(element('p', 'Break and timing preferences can be saved now. The generator uses the selected semester’s saved timetable to match timing.', 'muted'));
      }).getDutyPlanningRules(year);
    }

    function changeBreakLocation(section,group,term,change) {
      if(busy||editsOutstanding()||mustRefresh)return;
      busy=true;
      render();
      google.script.run.withSuccessHandler(result=>{
        group.assigned=result.assigned;
        group.locations=result.locations;
        busy=false;
        render();
        message('Break duty saved.');
      }).withFailureHandler(error=>{
        busy=false;
        render();
        message(error.message,true);
        if (change.action === 'assign') showGridIssue(group.name + ' · Semester ' + term.slice(1), error.message);
      }).saveBreakDutyLocation(allocationYear,term,group.row,[group.assigned,group.locations||[]],change,section.id);
    }
    function addLocationToAllBreaks(name, setting) {
      if(busy||editsOutstanding()||mustRefresh)return;
      busy=true;
      render();
      google.script.run.withSuccessHandler(result=>{
        data=result.state;
        busy=false;
        render();
        message(result.added?'Location added to '+result.added+' break slots.':'This location is already on every break.');
      }).withFailureHandler(error=>{
        busy=false;
        render();
        message(error.message,true);
      }).addBreakDutyLocationToAll(allocationYear,name,setting);
    }
    function renderBreakLocations(section,group,rowLabel,term) {
      const panel=element('div',undefined,'duty-locations');
      const locations=group.locations||[];
      const located=new Set(locations.map(location=>location.teacher).filter(Boolean));
      const active=section.teachers.filter(id=>!isDeleted(id)).map(id=>({id,name:displayTeacher(id)}))
        .sort((a,b)=>a.name.localeCompare(b.name));
      for(const location of locations){
        const row=element('div',undefined,'duty-location');
        const select=element('select');
        select.setAttribute('aria-label',location.name+' teacher for '+rowLabel);
        prepareAllocationTeacherMenu(select,()=>active.filter(({id})=>id===location.teacher||!located.has(id)),
          location.teacher,'Unassigned');
        select.onchange=()=>changeBreakLocation(section,group,term,{action:'assign',id:location.id,teacher:select.value});
        const remove=pill('Remove',false,()=>changeBreakLocation(section,group,term,{action:'remove',id:location.id}));
        remove.setAttribute('aria-label','Remove location '+location.name+' from '+rowLabel);
        row.append(element('strong',location.name),...(location.setting ? [element('span',location.setting === 'inside' ? 'Inside' : 'Outside','muted')] : []),select,remove);
        if(!location.teacher||isDeleted(location.teacher))row.append(gridIssueButton('!',location.name+' allocation gap for '+rowLabel,
          ()=>showGridIssue(location.name+' · '+rowLabel,location.teacher?
            displayTeacher(location.teacher)+' is archived.':'This break location has no assigned teacher.',
          [['Choose teacher',()=>select.focus()]])));
        panel.append(row);
      }
      const form=element('form',undefined,'duty-location');
      form.hidden=true;
      form.style.display='none';
      const input=element('input');
      input.type='text';input.maxLength=60;input.required=true;
      input.setAttribute('aria-label','Location name for '+rowLabel);
      const setting = dutySettingSelect();
      setting.required = true;
      setting.setAttribute('aria-label','Inside or Outside for '+rowLabel);
      const add=element('button','Add','pill');add.type='submit';
      const cancel=pill('Cancel',false,()=>{form.hidden=true;form.style.display='none';open.hidden=false;});
      const open=pill('+ Location',false,()=>{open.hidden=true;form.hidden=false;form.style.display='';input.focus();});
      open.setAttribute('aria-label','Add location to '+rowLabel);
      const all=element('input');all.type='checkbox';
      const scope=element('label');scope.append(all,document.createTextNode(' All breaks in both semesters'));
      form.onsubmit=event=>{
        event.preventDefault();
        if(all.checked&&!section.dismissalDuty)addLocationToAllBreaks(input.value,setting.value);
        else changeBreakLocation(section,group,term,{action:'add',name:input.value,setting:setting.value});
      };
      form.append(input,setting,...(section.dismissalDuty?[]:[scope]),add,cancel);
      panel.append(open,form);
      return {panel,located};
    }
    function prepareAllocationTeacherMenu(select, choices, value, placeholder, currentLabel) {
      const selected = element('option', currentLabel || (value ? displayTeacher(value) : placeholder));
      selected.value = value || '';
      select.append(selected);
      select.disabled = busy;
      // Build the native menu only when this control is used. The grid can have hundreds of these.
      function populate() {
        const options = document.createDocumentFragment();
        for (const {id,name,disabled} of [{id:'',name:placeholder}, ...choices()]) {
          const option = element('option',name);
          option.value = id;
          option.disabled = Boolean(disabled);
          options.append(option);
        }
        select.replaceChildren(options);
        select.value = value || '';
        select.removeEventListener('focus',populate);
        select.removeEventListener('pointerdown',populate);
      }
      select.addEventListener('focus',populate);
      select.addEventListener('pointerdown',populate);
    }
    function allocationCell(section, group, rowLabel, term) {
        const cell = element('td', undefined, group.assigned.length ? 'picked' : '');
        const planning=!group.grade&&isPlanningResponsibility(section);
        const multi=section.breakDuty||planning&&(!group.workingAllocation||group.workingGroup);
        if (section.breakDuty || planning) {
          const {panel,located}=section.breakDuty ? renderBreakLocations(section,group,rowLabel,term) :
            {panel:null,located:new Set()};
          const roster = element('div', undefined, planning?'planning-roster':'duty-roster');
          for (const name of group.assigned.filter(id=>!located.has(id))) {
            const remove = element('button', displayTeacher(name) + ' ×', 'pill');
            remove.type = 'button';
            remove.disabled = busy;
            remove.setAttribute('aria-label', 'Remove ' + displayTeacher(name) + ' from ' + rowLabel);
            remove.title='Remove '+displayTeacher(name);
            remove.onclick = () => save(section, group, '', name, term);
            roster.append(remove);
          }
          const select = element('select');
          select.setAttribute('aria-label', 'Add teacher to ' + rowLabel);
          prepareAllocationTeacherMenu(select,()=>(planning ? data.teachers.map(teacher => teacher.id) : section.teachers)
            .filter(id => !isDeleted(id) && !group.assigned.includes(id))
            .map(id => ({id,name:displayTeacher(id)})).sort((a,b) => a.name.localeCompare(b.name)), '', 'Add teacher');
          select.onchange = () => { if (select.value) save(section, group, select.value, '', term); };
          if(multi||!group.assigned.length)roster.append(select);
          if (panel) cell.append(panel);
          cell.append(roster);
        } else {
          const select = element('select');
          select.setAttribute('aria-label','Teacher for ' + rowLabel);
          const assigned = group.assigned[0] || '';
          prepareAllocationTeacherMenu(select,()=>(group.workingAllocation ? data.teachers.map(teacher => teacher.id) : section.teachers).map(id=>({
            id,name:displayTeacher(id),disabled:isDeleted(id) && id !== assigned
          })),assigned,'Unassigned');
          select.onchange = () => save(section, group, select.value, '', term);
          cell.append(select);
        }
        if (group.workingAllocation) cell.append(workingPlacementControl(section,group,term,rowLabel));
        const flag=allocationIssueFlag(section,group,rowLabel,term,cell);
        if(flag)cell.append(flag);
        return cell;
    }
    function allocationIssueFlag(section,group,rowLabel,term,root){
      const assigned=[...new Set(group.assigned)], reasons=[];
      const paired=group.pair&&section.groups.find(other=>other.row!==group.row&&other.pair===group.pair&&
        other.assigned.some(id=>assigned.includes(id)));
      const isGap=!assigned.length;
      if(isGap&&(!section.breakDuty||!group.locations?.length))reasons.push(section.breakDuty?
        (section.dismissalDuty?'Nobody is assigned to dismissal.':'Nobody is assigned to this break.'):'No teacher is assigned for '+group.periods+' weekly periods.');
      const inactive=assigned.filter(isDeleted);
      if(inactive.length)reasons.push(inactive.map(displayTeacher).join(', ')+' is archived.');
      if(!section.breakDuty&&!group.workingGroup&&!(isPlanningResponsibility(section)&&!group.grade&&!group.workingAllocation)&&assigned.length>1)reasons.push('This group has multiple teachers assigned: '+assigned.map(displayTeacher).join(', ')+'.');
      if(paired)reasons.push(assigned.filter(id=>paired.assigned.includes(id)).map(displayTeacher).join(', ')+
        ' is also assigned to '+groupDisplayName(section.id,paired)+'. The paired groups run together.');
      if(!reasons.length)return null;
      const title=section.label+' · '+rowLabel+(rowLabel.includes('Semester ')?'':' · Semester '+term.slice(1));
      return gridIssueButton('!',title+' · '+(isGap?'Allocation gap':'Allocation conflict'),event=>{
        showGridIssue(title,reasons,[[section.breakDuty?'Edit duty assignment':'Edit this allocation',()=>{
          const target=root.isConnected?root:event.target.parentElement;
          if(target)focusGridControl(target);
        }]]);
      });
    }
    function weeklyLoadTable(headers, rows) {
      const scroller = element('div', undefined, 'weekly-load-scroll');
      scroller.tabIndex = 0;
      scroller.setAttribute('aria-label', 'Weekly workload by semester');
      const table = element('table');
      const head = table.createTHead().insertRow();
      for (const label of headers) {
        const header = element('th', label.replace(/^S([12])/, 'S0$1'));
        header.scope = 'col';
        head.append(header);
      }
      const body = table.createTBody();
      for (const [label, ...values] of rows) {
        const row = body.insertRow();
        const name = element('th', label);
        name.scope = 'row';
        row.append(name, ...values.map(value => element('td', value)));
        row.classList.toggle('load-total', label === 'Grand total');
      }
      scroller.append(table);
      return scroller;
    }
    function renderAllocationContactTotal(terms) {
      const totals = terms.map(term => [...term.values()]
        .reduce((total, load) => total + allocationContactPeriods(load), 0));
      byId('allocation-contact-total').textContent = displayNumber(
        'Total Contact Periods · '+activeAllocationTerms().map((term,index)=>allocationTermLabel(term)+': '+totals[index]).join(' · '));
    }
    let allocationWorkload;
    function setAllocationWorkloadSubject(subject) {
      const visible = Boolean(subject && isWorkforceTeaching(subject));
      const panel = byId('allocation-workload');
      panel.hidden = !visible;
      byId('allocation-workspace').classList.toggle('has-allocation-workload', visible);
      if (!visible || allocationWorkload.subject === subject) return;
      allocationWorkload.subject = subject;
      const {terms, index} = allocationWorkload;
      const labels = new Map(Object.values(data.semesters).flatMap(sections =>
        sections.map(section => [section.id, section.label])));
      const periodsInSubject = id => terms.reduce((sum, term) => sum + (term.get(id)?.bySubject.get(subject) || 0), 0);
      const staff = [...(index.teachersBySubject.get(subject) || [])]
        .sort((a,b) => periodsInSubject(b) - periodsInSubject(a) || displayTeacher(a).localeCompare(displayTeacher(b)));
      byId('allocation-workload-heading').textContent = (labels.get(subject) || subject) + ' Workload';
      const records = byId('allocation-workload-records');
      if (!staff.length) {
        records.replaceChildren(element('p','No teachers assigned in any semester.','section-heading'));
        return;
      }
      const subjects = staff.map(id => [...index.subjectsByTeacher.get(id)].sort(compareSubjectOrder));
      const table = weeklyLoadTable(['Teacher',...activeAllocationTerms().map(allocationTermLabel)], staff.map(id => [
        displayTeacher(id), ...terms.map(term => term.get(id)?.teaching || 0)
      ]));
      [...table.querySelectorAll('tbody tr')].forEach((row, position) => {
        const id = staff[position], taught = subjects[position];
        if (taught.length < 2) return;
        row.cells[0].append(' ', element('em', '(' + taught.map(course => labels.get(course) || course).join(', ') + ')'));
        terms.forEach((term, semester) => {
          const periods = taught.map(course => displayNumber(String(term.get(id)?.bySubject.get(course) || 0)));
          row.cells[semester + 1].append(' ', element('em', '(' + periods.join(', ') + ')'));
        });
      });
      records.replaceChildren(table);
    }

    function updateVisibleAllocationWorkload() {
      if (!allocationWorkload || !showAllSubjects || byId('planner-view').hidden ||
          byId('allocation-workspace').style.display === 'none') return;
      const cards = byId('grid').querySelectorAll('[data-workload-subject]');
      const top = byId('site-header').getBoundingClientRect().bottom;
      const current = [...cards].find(card => {
        const rows = card.querySelectorAll('tbody tr');
        const penultimateRow = rows[rows.length - 2];
        if (penultimateRow) return penultimateRow.getBoundingClientRect().top > top;
        return (rows[0] || card).getBoundingClientRect().bottom > top;
      });
      setAllocationWorkloadSubject(current?.dataset.workloadSubject);
    }
    let workloadScrollFrame = 0;
    window.addEventListener('scroll', () => {
      if (!showAllSubjects || byId('planner-view').hidden || workloadScrollFrame) return;
      workloadScrollFrame = requestAnimationFrame(() => {
        workloadScrollFrame = 0;
        updateVisibleAllocationWorkload();
      });
    }, {passive:true});

    function renderWeeklyTeacherLoad(teacher) {
      const terms=activeAllocationTerms();
      const values = terms.map(term => {
        const {teaching = 0, life = 0, breaks = 0, pickup = 0, other = 0} =
          workloadLedger(term).get(teacherKey(teacher)) || {};
        const contact = teaching + life;
        return [teaching, life, breaks, pickup, workloadWithDuty(contact, breaks), other, workloadWithDuty(contact + other, breaks)];
      });
      return weeklyLoadTable(['Weekly periods', ...terms.map(allocationTermLabel)], [
        'Teaching', 'Life Skills', 'Break duty', 'Pickup duty', 'Total contact', 'Other responsibilities', 'Grand total'
      ].map((label, index) => [label, ...values.map(row=>row[index])]));
    }
    function save(section, group, teacher, remove, term = semester) {
      if (mustRefresh) { render(); message(saveError, true); return; }
      if (!editsOutstanding()) saveError = '';
      queueAllocationEdit(section, group, teacher, remove, term);
      scheduleAllocationSave();
    }
    function queueAllocationEdit(section, group, teacher, remove, term) {
      const change = {semester:term, section:section.id, row:group.row, grade:group.grade, name:group.name,
        previous:group.assigned, teacher, remove:remove || ''};
      const multiPlanning=!group.grade&&isPlanningResponsibility(section)&&(!group.workingAllocation||group.workingGroup);
      group.assigned = section.breakDuty || multiPlanning && (teacher || remove)
        ? [...new Set([...group.assigned.filter(id => id !== remove), ...(teacher ? [teacher] : [])])]
        : teacher ? [teacher] : [];
      pendingEdits.push({group, change});
    }
    function scheduleAllocationSave() {
      render(); message('Saving changes…');
      if (!savingEdits && !saveTimer) saveTimer = setTimeout(flushEdits, 180);
    }
    function flushEdits() {
      saveTimer = undefined;
      if (!pendingEdits.length) return;
      savingEdits = true;
      const batch = pendingEdits.splice(0, 100);
      google.script.run.withSuccessHandler(results => {
        const failed = new Set();
        const dutyWarnings = [];
        results.forEach((result, index) => {
          const {group, change} = batch[index];
          if (result.error && !failed.has(group)) {
            failed.add(group);
            group.assigned = change.previous;
            saveError = result.error;
            if (result.dutyRestriction) dutyWarnings.push(group.name + ' · S' + change.semester.slice(1) + ' — ' + result.error);
          }
        });
        pendingEdits = pendingEdits.filter(({group}) => !failed.has(group));
        savingEdits = false;
        render();
        if (pendingEdits.length) flushEdits();
        else message(saveError || 'Changes saved.', Boolean(saveError));
        if (dutyWarnings.length) showGridIssue('Duty assignment blocked', dutyWarnings.join(' '));
      }).withFailureHandler(error => {
        for (const {group, change} of [...batch, ...pendingEdits].reverse()) group.assigned = change.previous;
        pendingEdits = [];
        savingEdits = false;
        mustRefresh = true;
        saveError = 'Save could not be confirmed. Refresh to check which edits were saved. ' + error.message;
        render(); message(saveError, true);
      }).saveAllocationYear(allocationYear,batch.map(({change}) => change));
    }
    function openSchoolYear(year) {
      allocationYear = year;
      directoryTeacher = directorySubject = '';
      for (const id of ['teacher-name', 'transfer-from', 'transfer-to']) byId(id).value = '';
      semester = defaultSemesterView;
      showAllSubjects = true;
      allTeacher = '';
      grade = 0;
    }
    function refresh(year = allocationYear, afterLoad) {
      if (busy || editsOutstanding()) return;
      busy = true; byId('refresh').disabled = true; render(); message('Loading allocations…');
      google.script.run.withSuccessHandler(result => {
        if(result.schoolYears)updateSchoolYearChoices(result.schoolYears);
        if (year !== allocationYear) openSchoolYear(year);
        data = result; busy = false; mustRefresh = false; saveError = ''; render(); message('');afterLoad?.();
      }).withFailureHandler(error => {
        busy = false; byId('refresh').disabled = false; render(); message(error.message, true);
      }).getAllocationYear(year);
    }
    byId('refresh').onclick = () => refresh();
    byId('school-structure-close').onclick=()=>byId('school-structure-dialog').close();
    byId('manage-school-structure').onclick=()=>{
      const dialog=byId('school-structure-dialog'), editor=byId('school-structure-editor'), status=byId('school-structure-status');
      const year=allocationYear;
      let structure=data?.structure;
      if(!structure)return;
      const change=async(kind,action,id,name)=>{
        editor.querySelectorAll('button').forEach(button=>{button.disabled=true;});
        try{
          structure=await projectionRpc('changeSchoolStructure',year,{kind,action,id,name,revision:structure.revision});
          status.textContent='Year structure updated.';
          yearSetupPage=null;
          refresh(year);draw();
        }catch(error){status.textContent=error.message;draw();}
      };
      function draw(){
        editor.replaceChildren();
        for(const [kind,title] of [['grades','Grades'],['terms','Semesters']]){
          const section=element('section'), number=element('input'), name=element('input');
          number.type='number';number.min=1;number.max=99;number.setAttribute('aria-label','Grade Number');
          name.placeholder=kind==='grades'?'Grade name':'Semester name';name.setAttribute('aria-label',name.placeholder);
          section.append(element('h3',title));
          for(const row of structure[kind]){
            const line=element('div',null,'form-row'), edit=element('input');
            edit.value=row.name;edit.disabled=year===2026;edit.setAttribute('aria-label',row.name);
            line.append(edit);
            if(year!==2026)line.append(pill('Rename',false,()=>change(kind,'rename',row.id,edit.value)),
              pill(row.archived?'Restore':'Remove From Planning',false,()=>change(kind,row.archived?'restore':'archive',row.id)));
            section.append(line);
          }
          if(year!==2026)section.append(...(kind==='grades'?[number]:[]),name,
            pill(kind==='grades'?'Add Grade':'Add Semester',false,()=>change(kind,'add',kind==='grades'?Number(number.value):null,name.value)));
          editor.append(section);
        }
      }
      status.textContent='';draw();dialog.showModal();
    };
    function updateSchoolYearChoices(years){
      availableYears.splice(0,availableYears.length,...years.map(year=>({id:String(year),name:workforceYearLabel(year)})));
      timetableYears.splice(0,timetableYears.length,...years.map(year=>[year,workforceYearLabel(year)]));
    }
    byId('school-years-close').onclick=()=>byId('school-years-dialog').close();
    byId('manage-school-years').onclick=async()=>{
      const dialog=byId('school-years-dialog'), editor=byId('school-years-editor'), status=byId('school-years-status');
      editor.replaceChildren();status.textContent='Loading school years…';dialog.showModal();
      try{
        let calendar=await projectionRpc('getSchoolCalendar');
        const labelFor=year=>workforceYearLabel(year);
        const change=async(year,action)=>{
          editor.querySelectorAll('button').forEach(button=>{button.disabled=true;});
          try{
            calendar=await projectionRpc('changeSchoolCalendarYear',{year,action,revision:calendar.revision});
            const active=calendar.years.filter(record=>!record.archived).map(record=>record.year);
            updateSchoolYearChoices(active);
            if(!active.includes(allocationYear))refresh(active.at(-1));else render();
            status.textContent=action==='archive'?'Year removed from planning. Saved records are preserved.':'School years updated.';
            draw();
          }catch(error){status.textContent=error.message;draw();}
        };
        function draw(){
          const year=element('input'), field=element('label','Starting Year ');
          year.type='number';year.min=1900;year.max=2199;field.append(year);
          editor.replaceChildren(...calendar.years.map(record=>{
            const row=element('div',null,'form-row');
            row.append(element('span',labelFor(record.year)+(record.archived?' · Archived':'')));
            if(record.year!==2026)row.append(pill(record.archived?'Restore Year':'Remove From Planning',false,
              ()=>change(record.year,record.archived?'restore':'archive')));
            return row;
          }),field,pill('Add School Year',false,()=>change(Number(year.value),'add')));
        }
        status.textContent='';draw();
      }catch(error){status.textContent=error.message;}
    };
    byId('add-class').onclick = () => {
      if (!data?.semesters || busy || editsOutstanding() || mustRefresh) return;
      const classGrade = Number(byId('add-class-grade').value);
      const number = data.setup ? data.setup.counts[classGrade]+1 : 6 + data.extraClasses.filter(section => section.grade === classGrade).length;
      const schoolYear = availableYears.find(item => Number(item.id) === allocationYear).name;
      if (!window.confirm('Add Grade ' + classGrade + ' Section ' + number +
          ' to both semesters of ' + schoolYear + '?')) return;
      busy = true; render(); message('Adding class…');
      google.script.run.withSuccessHandler(result => {
        data = result; busy = false; grade = classGrade; render();
        message('Grade ' + classGrade + ' Section ' + number + ' is ready to allocate in both semesters.');
      }).withFailureHandler(error => {
        busy = false; render(); message(error.message, true);
      }).addAllocationClass(allocationYear, classGrade, number);
    };
    byId('all-teacher').onchange = event => { allTeacher = event.target.value; render(); };
    window.addEventListener('beforeunload', event => {
      if (editsOutstanding()) { event.preventDefault(); event.returnValue = ''; }
    });
    byId('allocation-year').onchange = event => {
      if (busy || editsOutstanding()) return;
      refresh(event.target.value === 'contingency' ? 'contingency' : Number(event.target.value));
    };
    byId('duplicate-year').onclick=()=>refresh(allocationYear+1);
    let yearSetupPage=null;
    byId('edit-teaching-rules').onclick=()=>renderYearSetup(allocationYear,true);
    async function renderYearSetup(year,editing=false){
      if(!Number.isInteger(year)||year===2026)return;
      const root=byId(editing?'edit-teaching-rules-content':'year-setup-content');
      const dialog=byId('teaching-rules-dialog');
      if(!editing&&yearSetupPage?.year===year&&root.childElementCount)return;
      if(editing){byId('edit-teaching-rules-title').textContent='Edit teaching rules · '+workforceYearLabel(year);dialog.showModal();}
      const state={year,startMode:'copy',counts:{},cap:27,leaderCap:22,maths:'review',notes:'',hires:'',patterns:[],people:new Map()};
      if(!editing)yearSetupPage=state;
      root.replaceChildren(element('p',editing?'Loading saved rules…':'Loading the previous school year…','muted'));
      try{
        const options=await projectionRpc('yearSetupOptions',year,editing);
        if((!editing&&yearSetupPage!==state)||allocationYear!==year)return;
        if(!options.ready&&editing){root.replaceChildren(element('p','Set up this school year first.'));return;}
        state.startMode=options.ready?'copy':'scratch';
        const grades=options.structure.grades.filter(row=>!row.archived), terms=options.structure.terms.filter(row=>!row.archived);
        const emptyCounts=()=>Object.fromEntries(grades.map(row=>[row.id,0]));
        state.counts=options.ready?{...options.counts}:emptyCounts();
        state.curriculumGrade=grades[0]?.id;
        let step=editing?2:0;
        const labels=['1 Starting point','2 Classes and staff','3 Teaching rules','4 Review'];
        function field(title,control){
          const label=element('label',title+' ');label.append(control);return label;
        }
        function number(title,value,min,max,change){
          const control=element('input');control.type='number';control.min=min;control.max=max;control.value=value;
          control.required=true;control.oninput=()=>change(control.value===''?null:Number(control.value));return field(title,control);
        }
        function choice(title,values,value,change){
          const control=element('select');scheduleOptions(control,values,value);
          control.onchange=()=>change(control.value);return field(title,control);
        }
        function draw(){
          const nav=element('nav',undefined,'planning-controls'), body=element('div',undefined,'planning-section');
          if(!editing)nav.append(...labels.map((label,index)=>pill(label,index===step,()=>{step=index;draw();})));
          if(step===0)body.append(
            choice('Starting point',[...(options.ready?[
              ['copy','Copy '+workforceYearLabel(options.sourceYear)+' Structure And Allocations'],
              ['blank','Reuse Structure And Staff With Unassigned Classes']]:[]),['scratch','Start From Scratch']],
            state.startMode,value=>{
              if(value===state.startMode)return;
              state.startMode=value;state.people.clear();state.patterns=[];
              state.counts=value==='scratch'?emptyCounts():{...options.counts};
              draw();
            }),
            element('p',state.startMode==='scratch'?'Start with no classes, staff allocations or staff roster. Add what you need to the new year.':
              'The previous year is the source. Your changes are saved against the new year.','muted'));
          if(step===1){
            body.append(element('h3','Sections by grade'),...Object.entries(state.counts).map(([grade,count])=>
              number('Grade '+grade,count,0,12,v=>state.counts[grade]=v)),element('h3','Departures and replacements'));
            for(const teacher of state.startMode==='scratch'?[]:options.teachers){
              const line=element('div',undefined,'form-row'), box=element('input'), replacement=element('input');
              const record=state.people.get(teacher.id);
              box.type='checkbox';box.checked=!!record;
              replacement.placeholder='Enter name';replacement.value=record?.replacement||'';
              replacement.maxLength=80;replacement.style.cssText='display:block;width:min(100%, 34rem);min-width:0;';
              const replacementField=field('Replacement or vacancy name',replacement);
              replacementField.style.cssText='flex:1 1 22rem;min-width:0;max-width:100%;';replacementField.hidden=!record;
              replacement.setAttribute('aria-label','Replacement for '+teacher.name);
              box.onchange=()=>{if(box.checked)state.people.set(teacher.id,{id:teacher.id,replacement:replacement.value});
                else state.people.delete(teacher.id);replacementField.hidden=!box.checked;};
              replacement.oninput=()=>state.people.get(teacher.id).replacement=replacement.value;
              line.append(field(teacher.name+' leaving',box),replacementField);body.append(line);
            }
            const hires=element('textarea');hires.rows=3;hires.value=state.hires;hires.oninput=()=>state.hires=hires.value;
            body.append(field('Expansion hires or vacancies, one per line',hires));
          }
          if(step===2){
            const limits=element('div',undefined,'form-row');
            limits.append(number('Weekly teaching limit',state.cap,1,40,v=>state.cap=v),
              number('Subject leader teaching limit',state.leaderCap,1,40,v=>state.leaderCap=v));
            const grades=element('div',undefined,'planning-controls');
            grades.append(...options.structure.grades.filter(row=>!row.archived).map(g=>
              pill(g.name,g.id===state.curriculumGrade,()=>{state.curriculumGrade=g.id;draw();})));
            const rows=options.curriculum.filter(row=>row.grade===state.curriculumGrade)
              .sort((a,b)=>compareSubjectOrder(a.subject,b.subject));
            const table=workforceTable('Grade '+state.curriculumGrade+' teaching load',['Subject','Runs In',...terms.map(term=>term.name+' Periods Per Week')],
              rows.map(row=>[row.subject,'',...terms.map(()=>'')]));
            table.querySelectorAll('tbody tr').forEach((tr,i)=>{
              const row=rows[i], value=term=>state.patterns.find(p=>p.grade===row.grade&&p.subject===row.subject&&p.term===term)?.periods;
              const baseline=term=>state.startMode==='scratch'?[]:row[term]||[];
              const update=()=>{
                const runs=terms.filter(({id})=>value(id)===undefined?baseline(id).length>0:value(id)>0);
                tr.cells[1].textContent=runs.map(term=>term.name).join(', ')||'No Semesters';
              };
              for(const [index,{id:term,name}] of terms.entries()){
                const previous=baseline(term);
                const label=number(row.subject+' '+term+' periods',value(term)??(previous.length===1?previous[0]:previous.length===0?0:''),0,38,v=>{
                  state.patterns=state.patterns.filter(p=>p.grade!==row.grade||p.subject!==row.subject||p.term!==term);
                  if(v!==null&&(previous.length!==1||v!==previous[0])&&(previous.length||v!==0))state.patterns.push({grade:row.grade,subject:row.subject,term,periods:v});
                  update();
                });
                const control=label.querySelector('input');
                control.setAttribute('aria-label',row.subject+' '+name+' periods per week');
                control.style.width='7rem';
                if(previous.length>1)control.placeholder=previous.join(' / ');
                tr.cells[index+2].append(control);
              }
              update();
            });
            if(!editing)body.append(limits);
            body.append(element('p',editing?'Edit the weekly periods for each teaching group. Enter 0 to take a subject out of a semester. Its saved assignments will reappear if you turn it back on. Review any existing timetable after changing demand.':
              state.startMode==='scratch'?'Enter weekly periods only for the subjects you want to run.':
                'These are the periods per teaching group from the previous year. Enter 0 if a subject does not run that semester.','muted'),grades,table);
          }
          if(step===3){
            const changes=[...state.people.values()];
            const startingPoint=state.startMode==='scratch'?'Start from scratch.':
              (state.startMode==='copy'?'Copy structure and allocations from ':'Reuse structure and staff from ')+workforceYearLabel(options.sourceYear)+'.';
            body.append(element('p',startingPoint),
              workforceTable('Plan summary',['Grade','Sections'],Object.entries(state.counts)),
              element('p',changes.length+' departures · '+changes.filter(item=>item.replacement.trim()).length+' replacements · '+state.hires.split(/\r?\n/).filter(s=>s.trim()).length+' expansion entries'),
              element('p',state.cap+' weekly teaching periods maximum · '+state.leaderCap+' for subject leaders'),
              element('p','New sections and classes left by departing staff will be open for department leaders to allocate. Review both semesters in Classes.','muted'));
            if(state.notes.trim())body.append(element('p',state.notes));
            const status=element('p'), save=element('button','Create Year Plan','pill');
            const preview=element('button','Preview Year Plan','pill');save.type=preview.type='button';
            const submit=async previewOnly=>{
              save.disabled=preview.disabled=true;
              status.textContent=previewOnly?'Calculating the preview…':'Creating the new year…';
              try{
                const result=await projectionRpc('completeYearSetup',year,{copy:state.startMode==='copy',scratch:state.startMode==='scratch',counts:state.counts,departures:changes,
                  hires:state.hires,patterns:state.patterns,rules:{cap:state.cap,leaderCap:state.leaderCap,maths:state.maths,notes:state.notes}},previewOnly);
                if(previewOnly){
                  status.className='';
                  status.textContent=[result.staff+' staff',...terms.map(term=>(result.periods[term.id]||0)+
                    ' allocated periods in '+term.name)].join(' · ')+'. Preview only.';
                  return;
                }
                if(allocationYear===year){data=result;render();message('School year setup saved. Review the open classes in both semesters.');}
              }catch(error){status.textContent=error.message||String(error);status.className='issue';}
              finally{save.disabled=preview.disabled=false;}
            };
            save.onclick=()=>submit(false);
            preview.onclick=()=>submit(true);
            body.append(preview,save,status);
          }
          const actions=element('div',undefined,'planning-controls');
          if(editing){
            const close=pill('Cancel',false,()=>dialog.close()), status=element('p'), save=pill('Save teaching rules',false,async()=>{
              if(!state.patterns.length){dialog.close();return;}
              save.disabled=close.disabled=true;status.textContent='Saving teaching rules…';
              try{
                const result=await projectionRpc('updateYearTeachingRules',year,{revision:options.revision,patterns:state.patterns});
                if(allocationYear===year){data=result;render();message('Teaching rules saved.');}
                dialog.close();
              }catch(error){status.textContent=error.message||String(error);status.className='issue';save.disabled=close.disabled=false;}
            });
            actions.append(close,save,status);
            root.replaceChildren(body,actions);return;
          }
          if(step>0)actions.append(pill('Back',false,()=>{step--;draw();}));
          if(step<3)actions.append(pill('Continue',false,()=>{step++;draw();}));
          root.replaceChildren(nav,body,actions);
        }
        draw();
      }catch(error){root.replaceChildren(element('p',error.message||String(error),'issue'));
        if(editing)root.append(pill('Close',false,()=>dialog.close()));else yearSetupPage=null;}
    }
    const teacherRecordDetails=element('section',undefined,'portal-display site-card');teacherRecordDetails.id='teacher-record-details';
    teacherRecordDetails.append(element('h3','Teacher records and roster actions'),byId('directory'));
    byId('teacher-stats').before(teacherRecordDetails,byId('swap-dialog'));
    byId('teacher-year').onchange = byId('allocation-year').onchange;
    byId('report-teacher-year').onchange=byId('allocation-year').onchange;
    byId('teacher-list').onchange = event => {
      directoryTeacher = event.target.value;
      byId('teacher-name').value = directoryTeacher ? displayTeacher(directoryTeacher) : '';
      byId('delete-teacher').disabled = !directoryTeacher;
      if(sitePage==='teachers'){siteTeacherTab='Overview';renderSiteTeacher();}
    };
    byId('teacher-subject').onchange = event => { directorySubject = event.target.value; };
    byId('save-name').onclick = () => updateDirectory('rename');
    byId('new-teacher').onclick = () => updateDirectory('create');
    byId('add-subject').onclick = () => updateDirectory('addToSubject');
    byId('remove-subject').onclick = () => updateDirectory('removeFromSubject');
    byId('delete-teacher').onclick = () => updateDirectory('delete');
    byId('restore-teacher').onclick = () => updateDirectory('restore');
    byId('transfer-teacher').onclick = () => updateDirectory('transfer');
    const swapDialog = byId('swap-dialog');
    byId('swap-teachers').onclick = () => {
      const from = byId('transfer-from').value, to = byId('transfer-to').value;
      if (!from || !to || from === to || isDeleted(from)) {
        message('Choose two different active teachers to swap.', true);
        return;
      }
      byId('swap-summary').textContent = 'Exchange all allocations for ' + displayTeacher(from) +
        ' and ' + displayTeacher(to) + ' across both semesters?';
      swapDialog.returnValue = 'cancel';
      swapDialog.showModal();
    };
    swapDialog.onclose = () => { if (swapDialog.returnValue === 'swap') updateDirectory('swap'); };
