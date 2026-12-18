    let roomPlan, editedRoom;
    const roomLabels = {current:'Current',one:'Contingency',all:'Expansion'};
    const roomStatus = text => { byId('room-status').textContent = text; };
    let roomRegisterRequest, roomRequest=0, roomUseRequest=0;
    function roomRpc(method,...args){
      return new Promise((resolve,reject)=>google.script.run.withSuccessHandler(resolve)
        .withFailureHandler(reject)[method](...args));
    }
    async function loadRooms(afterLoad,refreshRegister=false){
      const request=++roomRequest;
      const yearField=byId('room-scenario'), selected=yearField.value;
      const options=timetableYears.map(([year,label])=>[year===2026?'current':String(year),label]);
      scheduleOptions(yearField,options,options.some(([year])=>year===selected)?selected:options[0]?.[0]);
      const scenario=yearField.value, term=byId('room-term').value;
      if(refreshRegister)roomRegisterRequest=null;
      if(!roomRegisterRequest)roomRegisterRequest=roomRpc('getRoomRegister').catch(error=>{
        roomRegisterRequest=null;
        throw error;
      });
      roomStatus('Loading rooms…');
      try{
        const [register,period]=await Promise.all([roomRegisterRequest,roomRpc('getRoomPeriodPlan',scenario,term)]);
        if(request!==roomRequest)return;
        roomPlan={...period,rooms:register.rooms,inputs:{...register.inputs,...period.inputs}};
        if(period.structure)scheduleOptions(byId('room-term'),period.structure.terms.filter(item=>!item.archived)
          .map(item=>[item.id,item.name]),period.term);
        renderRooms();
        roomStatus('');
        afterLoad?.();
      }catch(error){
        if(request===roomRequest)roomStatus('Could not load rooms: '+error.message);
      }
    }
    async function loadRoomUseSummary(){
      const request=++roomUseRequest,output=byId('room-demand');
      output.replaceChildren(element('p','Loading room use…','muted'));
      try{
        const totals=await roomRpc('getRoomUseSummary');
        if(request===roomUseRequest)renderRoomUseSummary(totals);
      }catch(error){
        if(request===roomUseRequest)output.replaceChildren(element('p','Could not load room use: '+error.message));
      }
    }
    function renderRoomUseSummary(totals){
      const scenarios = Object.keys(roomLabels);
      const terms=[...new Set(scenarios.flatMap(scenario=>Object.keys(totals[scenario]||{})))];
      const subjects = [...new Set(scenarios.flatMap(scenario =>
        terms.flatMap(term => Object.keys(totals[scenario]?.[term]||{}))))].sort();
      const periodPairs = (scenario, subject) => terms.map(term => totals[scenario]?.[term]?.[subject] || 0);
      const pair = values => values.join(' / ');
      const demand = subjects.map(subject => {
        const [baseline, contingency, expansion] = scenarios.map(scenario => periodPairs(scenario,subject));
        return [subject,pair(baseline),pair(contingency),pair(contingency.map((value,i) => value-baseline[i])),
          pair(expansion),pair(expansion.map((value,i) => value-baseline[i]))];
      });
      byId('room-demand').replaceChildren(workforceTable('Room periods · '+terms.join(' / '),
        ['Subject','Current','Contingency','Change','Expansion','Change'],demand));
      byId('room-arts-check').replaceChildren(workforceTable('Published timetable observations · September 2026',
        ['Area','6 / 5 / 5','6 / 6 / 6','Room constraint'],[
          ['Art','One whole Grade 6 group needs two periods with one teacher.',
            'Grade 7 and 8 each add a two-period block when both rooms and both teachers are available. Only one common double remains if the current timetable is held fixed.',
            'Confirm a practical room for 22 Grade 6 students. Grade 7–8 use two separate rooms for the simultaneous halves.'],
          ['Music and Drama','One additional common single period for the Grade 6 rotation.',
            'Two common doubles for Grades 7 and 8 use both remaining shared doubles if taught together. The Grade 6 rotation also needs one common single.',
            'Both rooms cap at 12. A 22-student section fits as two balanced rotation groups if each has at most 12.']
        ]));
    }
    function renderRooms(){
      const scenario=byId('room-scenario').value, term=byId('room-term').value;
      const subjects=[...new Set(roomPlan.scenarios[scenario][term].map(group=>group.subject))].sort();
      const subjectSelect = byId('room-subject');
      setOptions(subjectSelect, subjects.map(name => ({id:name,name})), subjectSelect.value || 'Visual Art', 'Choose subject');
      renderRoomAssignments();
    }
    let manifestRoomId='';
    function roomLocation(room){
      return ['MS1','MS2/1','MS2/2'].includes(room.building)?room.building:room.location||'';
    }
    function renderRoomManifest(scenario,term,context){
      const query=byId('room-search').value.trim().toLowerCase();
      const locationFilter=byId('room-building-filter').value;
      const rooms=[...roomPlan.rooms].sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true})).filter(room=>!['gym-published','admin141'].includes(room.id)&&(!locationFilter||
        (locationFilter==='other'?!['MS1','MS2/1','MS2/2'].includes(roomLocation(room)):roomLocation(room)===locationFilter))&&[room.name,room.building,room.location,room.use,room.subject,room.department,room.holder]
        .some(value=>String(value||'').toLowerCase().includes(query)));
      const linkedRooms=room=>room.parentRoom?roomPlan.rooms.filter(space=>space.id===room.parentRoom):
        roomPlan.rooms.filter(space=>space.parentRoom===room.id);
      const bookings=room=>context.slots.filter(slot=>context.occupancy.has(room.id+'|'+slot.key));
      const blocked=room=>roomPlan.inputs['blocked|'+scenario+'|'+term+'|'+room.id];
      const availability=room=>blocked(room)?(blocked(room).length?blocked(room).length+' unavailable':'Confirmed'):
        room.shared?'Needs confirmation':'Not recorded';
      const detail=byId('room-record');
      if(roomCategories.selected==='week'){
        const room=roomPlan.rooms.find(item=>item.id===manifestRoomId);
        if(room)selectRoom(room);else detail.replaceChildren(element('p','Choose a room from the Room manifest.','muted'));
        return;
      }
      const table=workforceTable('Room manifest',['Space','Location','Department / subject','Work base','Capacity','Use','Linked spaces','Booked periods','Availability'],
        rooms.map(room=>[room.name,roomLocation(room),[...new Set([room.department,room.subject].filter(Boolean))].join(' / ')||'—',
          room.holder||'—',room.capacity==null?'Unknown':(room.practical!=null&&room.practical!==room.capacity?
            room.practical+' comfortable / '+room.capacity+' max':room.capacity+' max'),
          [room.use||(room.teaching===false?'Other space':'Teaching'),room.shared?'Shared':''].filter(Boolean).join(' · '),
          linkedRooms(room).map(space=>space.name).join(', ')||'—',
          bookings(room).length,availability(room)]));
      function selectRoom(room){
        manifestRoomId=room.id;
        const actions=element('div',undefined,'choice');
        actions.append(pill('Edit space',false,()=>openRoomEditor(room)),
          pill('Set availability',false,()=>editRoomAvailability(room,scenario,term,context.slots)));
        if(!room.parentRoom)actions.append(pill('Add side room',false,()=>openRoomEditor({
          parentRoom:room.id,location:roomLocation(room),use:'Office',teaching:false
        })));
        for(const space of linkedRooms(room))actions.append(pill(space.name,false,()=>selectRoom(space).focus()));
        const heading=element('h3',room.name,'workflow-heading');heading.tabIndex=-1;
        detail.replaceChildren(heading,actions,element('p',[
          bookings(room).length+' booked periods',availability(room),room.note].filter(Boolean).join(' · ')),
          renderRoomWeek(room,scenario,term,context,blocked(room)));
        return heading;
      }
      [...table.querySelectorAll('tbody tr')].forEach((row,index)=>{
        const room=rooms[index];
        linkReportFigure(row.cells[0],'Open '+room.name,()=>{roomCategories.select("week");selectRoom(room).focus();});
        const edit=pill('Edit',false,()=>openRoomEditor(room));
        edit.setAttribute('aria-label','Edit '+room.name);
        row.cells[0].append(' ',edit);
        const location=roomLocation(room), podUnknown=/^ms2$/i.test(location);
        const locationText=podUnknown?'MS2 · pod unconfirmed':location||'Set location';
        const openLocation=()=>openRoomEditor(room,'location');
        const locationButton=!location||podUnknown?gridIssueButton(locationText,'Set location for '+room.name,openLocation):
          pill(locationText,false,openLocation);
        locationButton.setAttribute('aria-label','Edit location for '+room.name+(location?' ('+locationText+')':''));
        row.cells[1].replaceChildren(locationButton);
        for(const [column,missing,field,title] of [
          [2,!room.department&&!room.subject,'department','Set department'],
          [3,!room.holder,'holder','Set work base'],
          [4,room.capacity==null,'capacity','Set capacity'],
          [5,!room.use,'use','Set room use']
        ])if(missing)row.cells[column].replaceChildren(gridIssueButton(title,title+' for '+room.name,()=>openRoomEditor(room,field)));
      });
      byId('room-inventory').replaceChildren(rooms.length?table:element('p','No matching spaces.','muted'));
    }
    function renderRoomWeek(room,scenario,term,context,availability){
      const {days,occupancy,published}=context;
      const orderedDays=[...days].sort((a,b)=>b[1].length-a[1].length);
      const labels=new Map();
      for(const [,periods] of orderedDays)for(const period of periods)if(!labels.has(period.id))labels.set(period.id,period.label);
      const week=[...labels].map(([id,label])=>({label,slots:days.map(([day,periods])=>{
        if(!periods.some(period=>period.id===id))return null;
        const key=day+':'+id;
        const slot={key,label:scheduleDays[day]+' · '+label};
        const events=occupancy.get(room.id+'|'+key)||[];
        const issue=roomConflictAt(context,room,slot,scenario,term);
        const status=roomSlotStatus(room,key,occupancy,availability);
        const noAvailabilityRecord=(room.teaching===false&&!availability)||!context.events.length;
        const state=issue?'Clash':{used:'Booked',blocked:'Unavailable',unknown:'Unconfirmed',
          free:noAvailabilityRecord?'Unconfirmed':'Free'}[status];
        const names=[...new Set(events.map(event=>event.label))];
        return {slot,events,issue,state,text:[state,...names].join(' · ')};
      })}));
      const table=workforceTable((published?'Published timetable':'Saved draft timetable')+' · Semester '+term.slice(1),
        ['Period',...days.map(([day])=>scheduleDays[day])],week.map(({label,slots})=>[label,...slots.map(slot=>slot?.text||'—')]));
      table.classList.add('room-week');
      [...table.querySelectorAll('tbody tr')].forEach((row,index)=>{
        week[index].slots.forEach((record,column)=>{
          if(!record)return;
          const {slot,events,issue,state}=record, cell=row.cells[column+1];
          cell.classList.add('room-week-'+state.toLowerCase());
          if(issue)linkReportFigure(cell,'Review clash at '+slot.label,()=>openRoomConflict(issue,context,scenario,term));
          else if(events.length&&!published)linkReportFigure(cell,'Open bookings at '+slot.label,()=>showGridIssue(
            room.name+' · '+slot.label,events.map(event=>event.label),
            events.map(event=>['Open '+event.label,()=>goToDraftRoomBlock(scenario,term,event)])));
        });
      });
      return table;
    }
    function roomBookingKey(event,room){
      if(/^gym[A-D]$|^pitch[1-4]$/.test(room)){
        const match=event.label.match(/^PE · Grade ([678]) (\d+)[AB](?:$|,)/i);
        if(match)return 'PE|'+match[1]+'|'+match[2];
      }
      return event.id;
    }
    function roomSlotStatus(room,slot,occupancy,availability){
      if(occupancy.has(room.id+'|'+slot))return 'used';
      if(availability?.includes(slot))return 'blocked';
      if((room.shared&&!availability)||(/^gym[A-D]$/.test(room.id)&&occupancy.has('gym-published|'+slot)))return 'unknown';
      return 'free';
    }
    function renderRoomDailyTotals(rooms,days,occupancy,scenario,term){
      const departmentOf=room=>room.department||room.subject||'Unassigned department';
      const totals=new Map(),departments=new Map();
      for(const room of rooms){
        if(room.id==='gym-published')continue;
        const availability=roomPlan.inputs['blocked|'+scenario+'|'+term+'|'+room.id];
        const summaries=days.map(([day,periods])=>{
          const summary={used:0,free:0,blocked:0,unknown:0};
          for(const period of periods)summary[roomSlotStatus(room,day+':'+period.id,occupancy,availability)]++;
          return summary;
        });
        totals.set(room.id,summaries);
        const department=departmentOf(room);
        if(!departments.has(department))departments.set(department,[]);
        departments.get(department).push(room.id);
      }
      const headers=days.map(([day])=>scheduleDays[day]);
      const format=({used,free,blocked,unknown})=>used+' / '+free+
        (blocked?' · '+blocked+' blocked':'')+(unknown?' · '+unknown+' unknown':'');
      const departmentsTable=workforceTable('Daily room periods by department',['Department','Rooms',...headers],
        [...departments].sort(([a],[b])=>a.localeCompare(b)).map(([department,ids])=>[
          department,ids.length,...days.map((_,index)=>format(ids.reduce((combined,id)=>{
            for(const [status,count] of Object.entries(totals.get(id)[index]))combined[status]+=count;
            return combined;
          },{used:0,free:0,blocked:0,unknown:0})))
        ]));
      const roomsTable=workforceTable('Daily periods by room',['Room','Department',...headers],
        rooms.filter(room=>totals.has(room.id)).map(room=>[room.name,departmentOf(room),
          ...totals.get(room.id).map(format)]));
      const context=roomIssueContext(scenario,term), availableRooms=rooms.filter(room=>totals.has(room.id));
      function explainRoomDay(room,dayIndex){
        const [day,periods]=days[dayIndex], input=roomPlan.inputs['blocked|'+scenario+'|'+term+'|'+room.id];
        const actions=[], lines=[];
        for(const period of periods){
          const slot=context.slots.find(item=>item.key===day+':'+period.id);
          if(!slot)continue;
          const events=occupancy.get(room.id+'|'+slot.key)||[];
          const conflict=roomConflictAt(context,room,slot,scenario,term);
          const state=roomSlotStatus(room,slot.key,occupancy,input);
          lines.push(period.label+' · '+(conflict?'Clash':state==='unknown'?'Unconfirmed':state)+' '+events.map(event=>event.label).join(' / '));
          if(conflict)actions.push([period.label+' · Review clash',()=>openRoomConflict(conflict,context,scenario,term)]);
          else for(const event of events)actions.push([period.label+' · '+event.label,()=>
            context.published?goToRoomAssignment(event.id):goToDraftRoomBlock(scenario,term,event)]);
        }
        showGridIssue(room.name+' · '+scheduleDays[day],lines,[
          ...actions,['Edit room availability',()=>editRoomAvailability(room,scenario,term,context.slots)],
          ['Open room record',()=>openRoomEditor(room)]
        ]);
      }
      [...roomsTable.querySelectorAll('tbody tr')].forEach((tr,index)=>{
        for(const [dayIndex,cell] of [...tr.cells].slice(2).entries()){
          const room=availableRooms[index];
          linkReportFigure(cell,room.name+' · '+headers[dayIndex]+' room usage',()=>explainRoomDay(room,dayIndex));
        }
      });
      const departmentNames=[...departments.keys()].sort((a,b)=>a.localeCompare(b));
      [...departmentsTable.querySelectorAll('tbody tr')].forEach((tr,index)=>{
        const department=departmentNames[index];
        for(const [dayIndex,cell] of [...tr.cells].slice(2).entries())linkReportFigure(cell,department+' · '+headers[dayIndex]+' room usage',()=>{
          showGridIssue(department+' · '+headers[dayIndex],'Used / free periods. Select a room to see its bookings.',availableRooms
            .filter(room=>departmentOf(room)===department).map(room=>[room.name+' · '+format(totals.get(room.id)[dayIndex]),
              ()=>explainRoomDay(room,dayIndex)]));
        });
      });
      const roomsDetail=element('section',undefined,'portal-display');
      roomsDetail.append(element('h3','Daily totals by room'),roomsTable);
      const description=element('p','Each cell shows used / free teaching periods. Blocked periods and unverified availability are listed separately. A double booking uses one room period. Department totals add the rooms assigned to that department.','muted');
      return [description,departmentsTable,roomsDetail];
    }
    function publishedRoomFinder(term) {
      const assignments = roomPlan.assignments.current;
      const groups = roomPlan.published[term];
      // Both Life Skills blocks on Thursday P1 list Room 21 in the PDF.
      const room = group => assignments[group.id] ??
        (group.subject === 'Life Skills' && ((group.grade === 8 && group.name === '4') ||
          (group.grade === 6 && group.name === '4')) ? 'm21' : '');
      const maryam = new Set(groups.filter(group => group.grade === 8 &&
        ['Islamic Studies','Arabic Social Studies','Life Skills'].includes(group.subject) && room(group) === 'm21')
        .flatMap(group => group.slots));
      const unconfirmed = (group, slot) => room(group) === 'm21' && maryam.has(slot) &&
        ((group.subject === 'Arabic Social Studies' && group.grade < 8) ||
          (group.subject === 'Life Skills' && group.grade === 6 && group.name === '4'));
      return {room, unconfirmed};
    }
    function roomIssueContext(scenario,term){
      const draft=roomPlan.drafts[scenario][term];
      const published=byId('room-timing').value==='published'&&scenario==='current';
      const finder = published ? publishedRoomFinder(term) : null;
      const events=published?roomPlan.published[term].filter(group=>group.slots.length).flatMap(group=>{
        const toKey = slot => Math.floor(slot/8)+':p'+(slot%8+1);
        const label = group.subject+' · Grade '+group.grade+' '+group.name;
        const unconfirmed = group.slots.filter(slot => finder.unconfirmed(group, slot));
        const confirmed = group.slots.filter(slot => !finder.unconfirmed(group, slot));
        return [
          ...(confirmed.length ? [{id:group.id,label,room:finder.room(group),slots:confirmed.map(toKey)}] : []),
          ...(unconfirmed.length ? [{id:group.id,label,room:'',slots:unconfirmed.map(toKey),floater:true}] : [])
        ];
      }):draft.events;
      const setup=published?roomPlan.publishedSetup:draft.setup;
      const days=[...analysisDayPeriods(setup)].sort(([a],[b])=>
        (a-setup.weekStart+7)%7-(b-setup.weekStart+7)%7);
      const slots=days.flatMap(([day,periods])=>periods.map(period=>({
        key:day+':'+period.id,label:scheduleDays[day].slice(0,3)+' '+period.label.replace('Period ','P')
      })));
      const occupancy=new Map();
      for(const event of events) for(const slot of event.slots){
        const key=event.room+'|'+slot;
        if(!occupancy.has(key))occupancy.set(key,[]);
        occupancy.get(key).push(event);
      }
      const rooms=roomPlan.rooms.filter(room=>room.teaching!==false);
      return {published,events,days,slots,occupancy,rooms};
    }
    function editRoomAvailability(room,scenario,term,slots){
      const key='blocked|'+scenario+'|'+term+'|'+room.id,input=roomPlan.inputs[key];
      openAnalyticsInput(room.name+' · unavailable periods',key,input,
        [{name:'value',label:'Slot codes (e.g. 0:p1, 4:p6). Enter none to confirm all available.',type:'text'}],fields=>{
          const value=fields.value.trim();
          if(value.toLowerCase()==='none')return [];
          if(!value)return null;
          const keys=[...new Set(value.split(/[ ,]+/).map(key=>key.toLowerCase().replace(/^0*(\d+):p0*(\d+)$/,(_,day,period)=>Number(day)+':p'+Number(period))))];
          if(keys.some(key=>!slots.some(slot=>slot.key===key)))throw Error('Use the selected timetable’s slot codes. Sunday is 0, Thursday is 4.');
          return keys;
        },loadRooms,{value:input?.length?input.join(', '):input?'none':''});
    }
    function roomConflictAt(context,room,slot,scenario,term){
      const bookings=context.occupancy.get(room.id+'|'+slot.key)||[];
      const blocked=roomPlan.inputs['blocked|'+scenario+'|'+term+'|'+room.id]?.includes(slot.key);
      const count=new Set(bookings.map(event=>roomBookingKey(event,room.id))).size;
      return count>1&&room.id!=='gym-published'||blocked&&count>0?{room,slot,bookings,blocked}:null;
    }
    function goToRoomAssignment(groupId,editSize=false){
      const term=byId('room-term').value, scenario=byId('room-scenario').value;
      const group=roomPlan.scenarios[scenario][term].find(item=>item.id===groupId);
      if(!group)return;
      showPage('rooms');roomCategories.select('assignments');byId('room-subject').value=group.subject;renderRoomAssignments();
      const row=[...byId('room-allocations').querySelectorAll('tr[data-room-group]')].find(item=>item.dataset.roomGroup===groupId);
      if(editSize)row?.querySelector('[data-room-size]')?.click();
      else row?.querySelector('select')?.focus();
    }
    function goToDraftRoomBlock(scenario,term,event){
      const year={current:2026,one:'contingency',all:2027}[scenario];
      showPage('scheduler');
      const field=byId('schedule-year');
      scheduleOptions(field,timetableYears,year);
      field.value=String(year);byId('schedule-term').value=term;
      loadSchedule(()=>{
        const block=schedule.entries.find(item=>item.id===event.id);
        if(block)openScheduleEntry(block);
        else scheduleStatus('This block has changed. Return to Rooms and refresh the room bookings.');
      });
    }
    function openRoomConflict(issue,context,scenario,term){
      const {room,slot,bookings,blocked}=issue;
      const actions=bookings.map(event=>[context.published?'Change room for '+event.label:'Edit '+event.label+' timetable block',
        ()=>context.published?goToRoomAssignment(event.id):goToDraftRoomBlock(scenario,term,event)]);
      if(blocked)actions.push(['Edit room availability',()=>editRoomAvailability(room,scenario,term,context.slots)]);
      showGridIssue(room.name+' · '+slot.label,[
        blocked?'The room is marked unavailable during this period.':'More than one teaching group uses this room at the same time.',
        ...bookings.map(event=>event.label+(event.teachers?.length?' · '+event.teachers.join(', '):''))
      ],actions);
    }
    function openRoomAvailabilityIssue(room,scenario,term,context,partition=false){
      const actions=[['Record availability',()=>editRoomAvailability(room,scenario,term,context.slots)]];
      showGridIssue(room.name+' · availability unconfirmed',partition?
        'A published PE booking names the gym but does not identify the partition. Verify which half is occupied before using the space.':
        'This shared room has no availability record for '+roomLabels[scenario]+' · Semester '+term.slice(1)+
        '. Confirm the unavailable periods before assigning more lessons.',actions);
    }
    function renderRoomAvailability(scenario,term,{rooms,slots}){
      const availability=workforceTable('Unavailable periods',['Room','Blocked periods',''],
        rooms.map(room=>[room.name,roomPlan.inputs['blocked|'+scenario+'|'+term+'|'+room.id]?.join(', ')||
          (room.shared&&!roomPlan.inputs['blocked|'+scenario+'|'+term+'|'+room.id]?'Unknown':'None'),'']));
      [...availability.querySelectorAll('tbody tr')].forEach((row,index)=>{
        const room=rooms[index],input=roomPlan.inputs['blocked|'+scenario+'|'+term+'|'+room.id];
        row.lastElementChild.append(pill(input?'Edit unavailable times':'Set unavailable times',false,
          ()=>editRoomAvailability(room,scenario,term,slots)));
      });
      const settings=element('section',undefined,'portal-display');settings.append(element('h3','Room-to-room walking minutes'));
      const options=rooms.map(room=>[room.id,room.name]);
      const from=element('select'),to=element('select');
      for(const [id,name] of options){from.add(new Option(name,id));to.add(new Option(name,id));}
      const controls=element('div',undefined,'form-row');
      from.setAttribute('aria-label','From room');to.setAttribute('aria-label','To room');
      controls.append(from,to,pill('Edit minutes',false,()=>{
        if(from.value===to.value)return;
        const key='travel|'+[from.value,to.value].sort().join('|');
        editNumber('Walking minutes between rooms',key,roomPlan.inputs[key],120,()=>loadRooms(undefined,true));
      }));
      settings.append(controls);
      byId('room-settings').replaceChildren(availability,settings);
    }
    function renderRoomHeatmap(scenario,term,context){
      const area=byId('room-heatmap');
      const {published,events,days,slots,occupancy,rooms}=context;
      const table=workforceTable(published?'Published room occupancy':'Saved draft room occupancy',
        ['Room',...slots.map(slot=>slot.label)],rooms.map(room=>[room.name,...slots.map(()=>'')]));
      const detail=element('p','Select a booking to see its classes.','muted');
      [...table.querySelectorAll('tbody tr')].forEach((row,index)=>{
        const room=rooms[index],key='blocked|'+scenario+'|'+term+'|'+room.id,input=roomPlan.inputs[key];
        for(const [column,slot] of slots.entries()){
          const cell=row.cells[column+1],bookings=occupancy.get(room.id+'|'+slot.key)||[];
          const blocked=input?.includes(slot.key),count=new Set(bookings.map(event=>roomBookingKey(event,room.id))).size;
          const ambiguous=room.id==='gym-published';
          const issue=roomConflictAt(context,room,slot,scenario,term);
          const conflict=Boolean(issue);
          cell.style.backgroundColor=conflict?'#f7c9bf':blocked?'#f3ddae':count?'#c6e3d5':
            roomSlotStatus(room,slot.key,occupancy,input)==='unknown'?'#edf0f2':'';
          cell.textContent=count?(ambiguous?'?'+count:String(count)):blocked?'×':'';
          if(issue){
            cell.replaceChildren(gridIssueButton('!',room.name+' '+slot.label+' clash',()=>openRoomConflict(issue,context,scenario,term)));
          }else if(roomSlotStatus(room,slot.key,occupancy,input)==='unknown'||(room.shared&&!input)){
            const partition=/^gym[A-D]$/.test(room.id)&&occupancy.has('gym-published|'+slot.key);
            cell.replaceChildren(gridIssueButton('?',room.name+' '+slot.label+' availability unconfirmed',
              ()=>openRoomAvailabilityIssue(room,scenario,term,context,partition)));
          }else if(bookings.length){
            const description=room.name+' · '+slot.label+' · '+bookings.map(event=>event.label).join(' / ');
            cell.title=description;cell.onclick=()=>{detail.textContent=description;};
          }
        }
      });
      const unknown=events.filter(event=>!event.room).length;
      const floaterSlots = events.filter(event => event.floater).reduce((sum,event) => sum + event.slots.length,0);
      area.replaceChildren(element('p',new Set(events.map(event => event.id)).size+' timed entries · '+unknown+
        ' without a verified room match. '+(published?'Published timetable. ':'Saved draft only. Unplaced lessons do not use room periods. ')+
        (floaterSlots ? 'Zahra Alaali: '+floaterSlots+' periods with an unconfirmed room. ' : '')+
        'Green is booked, amber is blocked, red is a conflict, and grey is unverified. “?” marks gym bookings with no partition recorded.','muted'),
        ...renderRoomDailyTotals(rooms,days,occupancy,scenario,term),table,detail);
    }
    function renderRoomAssignments() {
      if (!roomPlan) return;
      const scenario = byId('room-scenario').value;
      const term = byId('room-term').value;
      const subject = byId('room-subject').value;
      if(!roomPlan.scenarios[scenario]?.[term])return;
      const assignments = roomPlan.assignments[scenario];
      const groups = roomPlan.scenarios[scenario][term].filter(group => group.subject === subject);
      byId('room-timing').querySelector('[value=published]').disabled=scenario!=='current';
      if(scenario!=='current')byId('room-timing').value='draft';
      for(const id of ['room-scenario','room-term','room-timing']){
        const mirror=byId('report-'+id);
        if(mirror){
          mirror.value=byId(id).value;
          if(id==='room-timing')mirror.querySelector('[value=published]').disabled=scenario!=='current';
        }
      }
      if(!byId('report-rooms').hidden&&!byId('reports-view').hidden){
        if(!byId('room-heatmap').closest('.portal-display').hidden)
          renderRoomHeatmap(scenario,term,roomIssueContext(scenario,term));
        return;
      }
      if(byId('rooms-view').hidden)return;
      const context=roomIssueContext(scenario,term);
      const category=roomCategories.selected;
      if(category==='manifest'||category==='week'){renderRoomManifest(scenario,term,context);return;}
      if(category==='availability'){renderRoomAvailability(scenario,term,context);return;}
      const finder = scenario === 'current' && byId('room-timing').value === 'published' ? publishedRoomFinder(term) : null;
      const flags=element('div',undefined,'planning-controls');
      const clashes=context.rooms.flatMap(room=>context.slots.map(slot=>roomConflictAt(context,room,slot,scenario,term)).filter(Boolean));
      if(clashes.length)flags.append(gridIssueButton('Room clashes ('+clashes.length+')','Review room clashes',()=>showGridIssue('Room clashes',
        'Choose a room and period to see the conflicting lessons or availability record.',
        clashes.map(issue=>[issue.room.name+' · '+issue.slot.label,()=>openRoomConflict(issue,context,scenario,term)]))));
      const unconfirmed=context.rooms.filter(room=>room.shared&&room.id!=='gym-published'&&
        !roomPlan.inputs['blocked|'+scenario+'|'+term+'|'+room.id]);
      if(unconfirmed.length)flags.append(gridIssueButton('Availability unconfirmed ('+unconfirmed.length+')','Review unconfirmed room availability',()=>showGridIssue(
        'Unconfirmed room availability','These shared resources need availability recorded for the selected school year and semester.',
        unconfirmed.map(room=>[room.name,()=>openRoomAvailabilityIssue(room,scenario,term,context)]))));
      const checks=roomPlan.scenarios[scenario][term].flatMap(group=>{
        const id=assignments[group.id]??finder?.room(group);
        const room=context.rooms.find(item=>item.id===id);
        if(!room||group.seats==null)return [];
        const limit=room.capacity!=null&&group.seats>room.capacity?room.capacity:room.practical!=null&&group.seats>room.practical?room.practical:null;
        return limit===null?[]:[{group,room,limit}];
      });
      if(checks.length)flags.append(gridIssueButton('Capacity checks ('+checks.length+')','Review room capacity checks',()=>showGridIssue('Room capacity checks',
        'Choose a group to compare its recorded or estimated size against its room limit.',
        checks.map(({group,room,limit})=>[group.subject+' · Grade '+group.grade+' '+group.name+' · '+room.name,
          ()=>openRoomFitIssue(group,room,limit)]))));
      const table = workforceTable(byId('room-scenario').selectedOptions[0]?.textContent + ' · ' + subject,
        ['Grade','Class/Group','Weekly periods','Group size','Room','Check'],
        groups.map(group => [group.grade,group.name,group.periods,
          group.seats==null?'Unknown':group.seats+' · '+group.seatSource,'','']));
      [...table.querySelectorAll('tbody tr')].forEach((row,index) => {
        const group = groups[index];
        row.dataset.roomGroup=group.id;
        const inherited = scenario === 'current' ? '' : undefined || '';
        const current = assignments[group.id] ?? inherited;
        const room = roomPlan.rooms.find(room => room.id === current);
        const options = roomPlan.rooms.filter(room=>room.teaching!==false&&(room.id!=='gym-published'||room.id===current)).sort((a,b) =>
          Number(b.subject.includes(subject)) - Number(a.subject.includes(subject)) ||
          a.name.localeCompare(b.name,undefined,{numeric:true}));
        const select = element('select');
        select.setAttribute('aria-label','Room for Grade ' + group.grade + ' ' + group.name + ' ' + subject);
        setOptions(select,options,current,'Unassigned');
        select.onchange = () => {
          select.disabled = true;
          roomStatus('Saving room assignment…');
          google.script.run.withSuccessHandler(value => {
            assignments[group.id] = value;
            loadRooms();
            roomStatus('Room assignment saved.');
          }).withFailureHandler(error => {
            select.value = current;
            select.disabled = false;
            roomStatus(error.message);
          }).saveRoomAssignment(scenario,group.id,select.value,assignments[group.id] ?? null);
        };
        row.cells[4].append(select);
        const sizeKey='size|'+scenario+'|'+group.id;
        const editSize=pill('Edit',false,()=>openAnalyticsInput(
          subject+' · Grade '+group.grade+' '+group.name,sizeKey,group.sizeInput,[
            {name:'count',label:'Students',type:'number',min:1,max:500},
            {name:'source',label:'Source',options:[['actual','Actual'],['estimate','Estimate']]}
          ],fields=>fields.count===''?null:{count:Number(fields.count),source:fields.source},loadRooms));
        editSize.dataset.roomSize='true';row.cells[3].append(document.createTextNode(' '),editSize);
        const check = row.cells[5];
        if (room) {
          const over = group.seats != null && room.capacity != null && group.seats > room.capacity;
          const practical=group.seats!==null&&room.practical!=null&&group.seats>room.practical;
          if(over||practical||room.capacity==null||group.seats==null){
            const caption=over?'Too small':practical?'Above comfortable size':room.capacity==null?'Capacity unconfirmed':'Group size unconfirmed';
            check.append(gridIssueButton(caption,caption+' for '+subject+' Grade '+group.grade+' '+group.name,
              ()=>openRoomFitIssue(group,room,over?room.capacity:practical?room.practical:null)));
          }
          if(room.shared&&unconfirmed.includes(room))check.append(gridIssueButton('Availability unconfirmed',
            room.name+' availability for Grade '+group.grade+' '+group.name,()=>openRoomAvailabilityIssue(room,scenario,term,context)));
        }
        if (finder) {
          const unresolved = group.slots.filter(slot => finder.unconfirmed(group, slot));
          if (unresolved.length) {
            const times = unresolved.map(slot => ['Sun','Mon','Tue','Wed','Thu'][Math.floor(slot/8)] + ' P' + (slot%8+1));
            check.append(gridIssueButton('Room unconfirmed','Room 21 overlap for '+subject+' Grade '+group.grade+' '+group.name,
              ()=>showGridIssue(subject+' · Grade '+group.grade+' '+group.name,[
                'Room 21 is reserved for Maryam where these bookings overlap.',
                'Room still unconfirmed at '+times.join(', ')+'.'
              ],[['Edit group room assignment',()=>select.focus()]])));
          } else if (!current && finder.room(group)) {
            check.textContent = 'Published timetable: Room 21';
          }
        }
      });
      byId('room-allocations').replaceChildren(flags,table);
    }
    function openRoomFitIssue(group,room,limit){
      const size=group.seats==null?'Group size is unconfirmed.':
        'Group size: '+group.seats+' students'+(group.seatSource==='estimate'?' (estimate)':'')+'.';
      const capacity=room.capacity==null?'Room maximum is unconfirmed.':'Room maximum: '+room.capacity+' students.';
      const practical=room.practical==null?'':'Comfortable room size: '+room.practical+' students.';
      const issue=limit===null?'':(group.seatSource==='estimate'?'With the estimated size, the group exceeds':'The group exceeds')+
        ' the room '+(limit===room.capacity?'maximum':'comfortable size')+' by '+(group.seats-limit)+'.';
      showGridIssue(room.name+' · '+group.subject+' Grade '+group.grade+' '+group.name,[size,capacity,practical,issue].filter(Boolean),[
        ['Change group room',()=>goToRoomAssignment(group.id)],
        ['Edit group size',()=>goToRoomAssignment(group.id,true)],
        ['Edit room capacity',()=>openRoomEditor(room)]
      ]);
    }
    function openRoomEditor(room = {},quickField='') {
      editedRoom = room;
      const form = byId('room-form');
      form.dataset.quickField=quickField;
      const fieldLabels={location:'Location',department:'Department',holder:'Work base',capacity:'Capacity',use:'Room use'};
      form.querySelector('h2').textContent=quickField?fieldLabels[quickField]+' for '+room.name:room.id?'Edit '+room.name:'Add a room or space';
      for(const row of form.querySelectorAll('.form-row')){
        if(!row.contains(byId('room-save')))row.hidden=Boolean(quickField)&&!row.contains(form.elements[quickField]);
      }
      for(const field of form.querySelectorAll('input,select,textarea')){
        field.disabled=Boolean(quickField)&&field.name!==quickField;
        field.closest('label').hidden=field.disabled;
      }
      for (const name of ['name','use','subject','department','holder','capacity','practical','note']) form.elements[name].value = room[name] ?? '';
      form.elements.location.value=roomLocation(room);
      scheduleOptions(form.elements.parentRoom,[['','No main room'],...roomPlan.rooms
        .filter(space=>!['gym-published','admin141'].includes(space.id)&&!space.parentRoom&&space.id!==room.id).map(space=>[space.id,space.name])],room.parentRoom||'');
      form.elements.use.onchange=()=>{
        if(['Office','Storage','Staff room'].includes(form.elements.use.value))form.elements.teaching.checked=false;
      };
      form.elements.shared.checked=room.shared===true;
      form.elements.teaching.checked=room.teaching!==false;
      byId('room-form-status').textContent = '';
      byId('room-dialog').showModal();
      if(quickField)form.elements[quickField].focus();
    }
    for (const id of ['room-scenario','room-term']) byId(id).onchange=()=>loadRooms();
    for (const id of ['room-subject','room-timing']) byId(id).onchange = renderRoomAssignments;
    byId('room-search').oninput=()=>{
      if(!roomPlan)return;
      const scenario=byId('room-scenario').value, term=byId('room-term').value;
      renderRoomManifest(scenario,term,roomIssueContext(scenario,term));
    };
    byId('room-add').onclick = () => { if (roomPlan) openRoomEditor(); };
    byId('room-cancel').onclick = () => byId('room-dialog').close();
    byId('room-form').onsubmit = event => {
      event.preventDefault();
      const fields = Object.fromEntries(new FormData(event.target));
      const save = byId('room-save');
      save.disabled = true;
      google.script.run.withSuccessHandler(room => {
        roomRegisterRequest=null;
        const index = roomPlan.rooms.findIndex(item => item.id === room.id);
        if (index < 0) roomPlan.rooms.push(room);
        else roomPlan.rooms[index] = room;
        byId('room-dialog').close();
        save.disabled = false;
        renderRooms();
        roomStatus('Room resource saved.');
      }).withFailureHandler(error => {
        save.disabled = false;
        byId('room-form-status').textContent = error.message;
      }).saveRoomResource({...fields,id:editedRoom.id || '',revision:editedRoom.revision || '',
        quickField:event.target.dataset.quickField});
    };
