

async function openPeopleObservations(parameters) {
  const person=String(parameters.person||'');
  const year=String(parameters.year||'');
  const back=new URL('https://script.google.com/a/macros/bayanschool.edu.bh/s/AKfycby6A2JE_rovzL2Kv2UNuQQNuJpauX9dCdqcFyHO2fI_g2k5o_w74AU0okIBmL22jhrR/exec');
  back.searchParams.set('person',person);
  if(/^20(?:26|27|28|29|30|31)$/.test(year))back.searchParams.set('year',year);
  const call=(teacherId)=>new Promise((resolve,reject)=>google.script.run.withSuccessHandler(resolve)
    .withFailureHandler(reject).observationPersonLink(person,teacherId));
  const link=await call(null);
  const profiles=teacherProfiles();
  const teacher=profiles.find(item=>item.id===link.teacherId);
  studioChrome('Observations','<section class="studio-card" id="peopleObservations"></section>');
  const panel=document.getElementById('peopleObservations');
  function add(tag,text){
    const node=document.createElement(tag);node.textContent=text;panel.append(node);return node;
  }
  function action(label,callback){
    const button=add('button',label);button.type='button';button.className='button';button.onclick=callback;return button;
  }
  const returnLink=add('a','Back to staff profile');
  returnLink.href=back.href;returnLink.target='_top';returnLink.className='button';
  if(teacher){
    add('h2',teacher.name+' · Observations');
    if(teacherRegistry.canManage)action('Edit observation profile',()=>editTeacherProfile(teacher));
    if(!teacher.archived){
      action('New Trust Based Observation',()=>chooseTeacher('tbo',teacher.id));
      action('New Probation Observation',()=>chooseTeacher('probation',teacher.id));
    }
    const records=[...teacher.records].sort((a,b)=>String(b.meta?.date||'').localeCompare(String(a.meta?.date||'')));
    if(!records.length)add('p','No observations recorded.');
    for(const record of records)action(
      [record.meta?.date||'Undated',record.protocol==='probation'?'Probation review':'Trust Based Observation',
        record.meta?.subject].filter(Boolean).join(' · '),()=>studioOpen(record.id));
    return;
  }
  if(link.teacherId){add('p','The linked Studio record is unavailable. Ask a Studio administrator to check it.');return;}
  if(!link.canLink){add('p','Ask a Studio administrator to link this staff member’s observation history.');return;}
  add('h2','Link existing observation history');
  add('p','Choose the Studio record for '+String(parameters.name||'the staff member you opened in People')+'. Verify the school email before linking.');
  const choices=add('select','');
  choices.setAttribute('aria-label','Existing Observation Studio record');
  choices.add(new Option('Choose an existing record',''));
  for(const item of profiles.filter(item=>!item.archived&&item.email)){
    choices.add(new Option(item.name+' · '+item.email,item.id));
  }
  const status=add('p','');status.setAttribute('role','status');
  const save=action('Link this record',async()=>{
    if(!choices.value)return;
    save.disabled=true;
    try{await call(choices.value);await openPeopleObservations(parameters);}
    catch(error){status.textContent=error.message;save.disabled=false;}
  });
  save.disabled=true;
  choices.onchange=()=>{save.disabled=!choices.value;};
}

google.script.url.getLocation(({parameter})=>{
  if(!parameter.person||parameter.shared||parameter.visit)return;
  const open=()=>openPeopleObservations(parameter).catch(error=>toast(error.message));
  const loading=document.getElementById('studioLoading');
  if(!loading){open();return;}
  const observer=new MutationObserver(()=>{
    if(loading.isConnected)return;
    observer.disconnect();open();
  });
  observer.observe(loading.parentNode,{childList:true});
});
