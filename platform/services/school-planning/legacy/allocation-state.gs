const BREAK_DUTY_ID = 'Break Monitor Duty';
const TEACHER_ALIASES = {
  'Amy Pearson': 'Amy', 'Jayden Summers': 'Jayden', 'Joshua DeBeer': 'Josh',
  'Thushara Dileepkumar': 'Thushara', 'Mohamed Soliman': 'Soliman',
  'Yosra Al Jannadi': 'Yosra', 'Iqra (Somaira Bilal)': 'Iqra',
  'Filipa Domingues': 'Filipa', 'Fatima Kilani': 'Fatima',
  'Shasneem Abdulkhayum': 'Shasneem', 'Tamer Youssef': 'Tamer',
  'Reem Abdulla Al Doy': 'Reem', 'Anthony Kuykendall': 'Anthony',
  'Mahmoud Ibrahim Hassan': 'Mahmoud', 'Mohamed AbdelBaky': 'AbdelBaky',
  'Farah Kilani': 'Farah', 'Michael William': 'Michael', 'Karl Harrington': 'Karl'
};

// These shared planning areas use the existing school-wide collaboration policy.
// Cover, leave review and Observations have their own narrower permissions.
function requireSchoolPlannerEditor_() {
  const email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  if (!/^[^@\s]+@bayanschool\.edu\.bh$/.test(email)) {
    throw new Error('Sign in with your Bahrain Bayan School account to edit the plan.');
  }
}

// Editor-only diagnostic. Reports sizes and counts without returning property names or values.
function inspectPortalPropertyStorage_() {
  const caller = Session.getActiveUser().getEmail();
  if (!caller || caller !== Session.getEffectiveUser().getEmail()) {
    throw new Error('The project owner must run this diagnostic.');
  }
  const totals = { properties:0, bytes:0, largestValueBytes:0, areas:{} };
  const utf8Bytes = value => {
    let bytes = 0;
    for (const character of value) {
      const code = character.codePointAt(0);
      bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    }
    return bytes;
  };
  for (const [key,value] of Object.entries(PropertiesService.getScriptProperties().getProperties())) {
    const area = key.split(/[|:-]/,1)[0];
    // Group unknown or historic key names under Other to keep the report free of record identifiers.
    const category = ['AY','SCHEDULE','RESOURCE','ROOM','ANALYTICS','REVIEW','COVER','OBSERVATION'].includes(area)
      ? area : 'Other';
    if (!totals.areas[category]) totals.areas[category] = { properties:0, bytes:0 };
    const bucket = totals.areas[category];
    const size = utf8Bytes(value);
    const bytes = utf8Bytes(key) + size;
    bucket.properties++;
    bucket.bytes += bytes;
    totals.properties++;
    totals.bytes += bytes;
    totals.largestValueBytes = Math.max(totals.largestValueBytes,size);
  }
  console.log(JSON.stringify(totals));
  return totals;
}

function doGet(event) {
  if(event?.parameter?.shared)return HtmlService.createHtmlOutputFromFile('StudioIndex')
    .setTitle('Shared observation').addMetaTag('viewport','width=device-width, initial-scale=1');
  return HtmlService.createHtmlOutputFromFile('Index').setTitle('The Periodic Table')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function getProductionStorageLinks() {
  const email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  if (!email.endsWith('@bayanschool.edu.bh')) return [];
  const {store, admin} = reviewWorkflowAccess_();
  if (!admin) return [];

  const cover = JSON.parse(store.getProperty('COVER_PORTAL_STORE') || '{}');
  const drive = 'https://drive.google.com/drive/folders/';
  const sheets = 'https://docs.google.com/spreadsheets/d/';
  const entries = [
    ['Cover workbook', sheets, cover.id],
    ['Observation index', sheets, store.getProperty('OBSERVATION|TBO_INDEX')],
    ['Private observation records', drive, store.getProperty('OBSERVATION|TBO_FOLDER')],
    ['Portal uploads', drive, PERIODIC_UPLOAD_FOLDER_ID]
  ];
  return entries.filter(([, , id]) => /^[\w-]+$/.test(id || '')).map(([label, base, id]) =>
    ({label, url: base + id}));
}

function iqraDisplayName_(name) {
  return typeof name==='string'?name.replace(/\b(?:Bilal, Somaira|Somaira Bilal)(?:\s*\(Iqra\))?/gi,'Bilal, Somaira (Iqra)'):name;
}

const PUBLISHED_TIMETABLE = [["A. Rasool, Jameela","AbdelBaky, Mohamed A.","Abdulkhayum, Shasneem","Abuawdah, Layla","Al Aali, Maryam Abdali","Al Doy, Reem Abdulla","Al Jannadi, Yosra","Alaali, Zahra","Ali, Zahra","Asfoor, Enas","Bilal, Somaira","Chaaban, Layal","DeBeer, Joshua","Dileepkumar, Thushara","Domingues, Filipa","Harrington, Karl","Hassan, Mahmood Ibrahim","Ibraheem, Sukaina","Kilani, Farah","Kilani, Fatima","Kuykendall, Anthony","Merabi, Khaled","Mohammed, Mariam Abdulla","Pearson, Amy Louise","Soliman, Mohamed","Summers, Jayden","Tiope , Ronaldo","Tudorascu, Ciprian","William, Michael","Youssef, Tamer"],["Arabic","Arabic Social Studies","Design/Digital Technology","Drama","English","Islamic Studies","Life Skills","Maths","Maths Enriched","Maths Essential","Music","PE","RAIL","STEM","Science","Social Studies English","Visual Art","Arabic Reading Challenge","Common Planning Time","Data Analysis - Admin","Math Coordinator","Student Activity/Program Coordinator","Subject Leader"],{"S1":[[0,"1",12,19,2],[6,"1",0,6,6],[6,"2",0,6,6],[6,"3",0,6,6],[6,"4",0,6,6],[6,"5",0,29,6],[6,"1",1,7,2],[6,"2",1,7,2],[6,"3",1,7,2],[6,"4",1,7,2],[6,"5",1,7,2],[6,"4",2,8,3],[6,"5",2,8,3],[6,"11",3,17,1],[6,"12",3,17,1],[6,"13",3,17,1],[6,"14",3,17,1],[6,"15",3,17,1],[6,"1",4,12,6],[6,"2",4,12,6],[6,"3",4,12,6],[6,"4",4,12,6],[6,"5",4,23,6],[6,"1",5,22,2],[6,"2",5,22,2],[6,"3",5,22,2],[6,"4",5,22,2],[6,"5",5,22,2],[6,"1",6,6,1],[6,"2",6,24,1],[6,"3",6,14,1],[6,"4",6,7,1],[6,"5",6,12,1],[6,"1",7,24,6],[6,"2",7,24,6],[6,"3",7,24,6],[6,"4",7,24,6],[6,"5",7,16,6],[6,"11",10,28,1],[6,"12",10,28,1],[6,"13",10,28,1],[6,"14",10,28,1],[6,"15",10,28,1],[6,"11",11,26,2],[6,"12",11,5,2],[6,"21",11,26,2],[6,"22",11,5,2],[6,"31",11,26,2],[6,"32",11,5,2],[6,"41",11,26,2],[6,"42",11,27,2],[6,"51",11,26,2],[6,"52",11,27,2],[6,"1",13,8,1],[6,"2",13,8,1],[6,"3",13,8,1],[6,"4",13,8,1],[6,"5",13,8,1],[6,"1",14,11,6],[6,"2",14,11,6],[6,"3",14,11,6],[6,"4",14,11,6],[6,"5",14,10,6],[6,"1",15,20,3],[6,"2",15,20,3],[6,"3",15,20,3],[6,"1",16,14,2],[6,"2",16,14,2],[6,"3",16,18,2],[6,"4",16,18,2],[6,"5",16,14,2],[7,"1",0,29,6],[7,"2",0,29,6],[7,"3",0,29,6],[7,"4",0,3,6],[7,"5",0,3,6],[7,"1",1,7,2],[7,"2",1,7,2],[7,"3",1,7,2],[7,"4",1,7,2],[7,"5",1,7,2],[7,"3",2,13,3],[7,"4",2,13,3],[7,"5",2,13,3],[7,"11",3,17,2],[7,"12",3,17,2],[7,"13",3,17,2],[7,"14",3,17,2],[7,"15",3,17,2],[7,"1",4,25,6],[7,"2",4,25,6],[7,"3",4,25,6],[7,"4",4,25,6],[7,"5",4,23,6],[7,"1",5,22,2],[7,"2",5,22,2],[7,"3",5,22,2],[7,"4",5,22,2],[7,"5",5,22,2],[7,"1",6,22,1],[7,"2",6,2,1],[7,"3",6,18,1],[7,"4",6,29,1],[7,"5",6,28,1],[7,"1",7,9,6],[7,"2",7,9,6],[7,"3",7,9,6],[7,"4",7,9,6],[7,"5",7,19,6],[7,"11",10,28,2],[7,"12",10,28,2],[7,"13",10,28,2],[7,"14",10,28,2],[7,"15",10,28,2],[7,"11",11,26,2],[7,"12",11,5,2],[7,"21",11,26,2],[7,"22",11,5,2],[7,"31",11,27,2],[7,"32",11,5,2],[7,"41",11,26,2],[7,"42",11,27,2],[7,"51",11,27,2],[7,"52",11,5,2],[7,"1",14,2,6],[7,"2",14,2,6],[7,"3",14,2,6],[7,"4",14,10,6],[7,"5",14,10,6],[7,"1",15,20,3],[7,"2",15,20,3],[7,"11",16,14,2],[7,"12",16,18,2],[7,"21",16,14,2],[7,"22",16,18,2],[7,"31",16,14,2],[7,"32",16,18,2],[7,"41",16,14,2],[7,"42",16,18,2],[7,"51",16,14,2],[7,"52",16,18,2],[8,"1",0,0,6],[8,"2",0,0,6],[8,"3",0,0,6],[8,"4",0,3,6],[8,"5",0,3,6],[8,"1",1,4,2],[8,"2",1,4,2],[8,"3",1,4,2],[8,"4",1,4,2],[8,"5",1,4,2],[8,"3",2,13,3],[8,"4",2,13,3],[8,"5",2,13,3],[8,"11",3,17,2],[8,"12",3,17,2],[8,"13",3,17,2],[8,"14",3,17,2],[8,"15",3,17,2],[8,"1",4,15,6],[8,"2",4,15,6],[8,"3",4,15,6],[8,"4",4,15,6],[8,"5",4,23,6],[8,"1",5,4,2],[8,"2",5,4,2],[8,"3",5,4,2],[8,"4",5,4,2],[8,"5",5,4,2],[8,"1",6,17,1],[8,"2",6,15,1],[8,"3",6,16,1],[8,"4",6,4,1],[8,"5",6,23,1],[8,"1",8,21,6],[8,"2",8,21,6],[8,"3",8,16,6],[8,"1",9,16,6],[8,"2",9,19,6],[8,"3",9,16,6],[8,"4",9,19,6],[8,"5",9,19,6],[8,"11",10,28,2],[8,"12",10,28,2],[8,"13",10,28,2],[8,"14",10,28,2],[8,"15",10,28,2],[8,"11",11,26,2],[8,"12",11,5,2],[8,"21",11,26,2],[8,"22",11,5,2],[8,"31",11,26,2],[8,"32",11,5,2],[8,"41",11,26,2],[8,"42",11,5,2],[8,"51",11,26,2],[8,"52",11,5,2],[8,"1",14,1,6],[8,"2",14,1,6],[8,"3",14,1,6],[8,"4",14,1,6],[8,"5",14,10,6],[8,"1",15,20,3],[8,"2",15,20,3],[8,"11",16,14,2],[8,"12",16,18,2],[8,"21",16,14,2],[8,"22",16,18,2],[8,"31",16,14,2],[8,"32",16,18,2],[8,"41",16,14,2],[8,"42",16,18,2],[8,"51",16,14,2],[8,"52",16,18,2],[0,"",22,0,5],[0,"",21,0,3],[0,"",17,0,1],[0,"",22,11,5],[0,"",18,14,2],[0,"",18,18,2],[0,"",20,21,6],[0,"",22,21,5],[0,"",19,21,4],[0,"",22,23,5]],"S2":[[0,"1",12,19,2],[6,"1",0,6,6],[6,"2",0,6,6],[6,"3",0,6,6],[6,"4",0,6,6],[6,"5",0,29,6],[6,"1",1,7,2],[6,"2",1,7,2],[6,"3",1,7,2],[6,"4",1,7,2],[6,"5",1,7,2],[6,"1",2,8,3],[6,"2",2,8,3],[6,"3",2,8,3],[6,"21",3,17,1],[6,"22",3,17,1],[6,"23",3,17,1],[6,"24",3,17,1],[6,"25",3,17,1],[6,"1",4,12,6],[6,"2",4,12,6],[6,"3",4,12,6],[6,"4",4,12,6],[6,"5",4,23,6],[6,"1",5,22,2],[6,"2",5,22,2],[6,"3",5,22,2],[6,"4",5,22,2],[6,"5",5,22,2],[6,"1",6,6,1],[6,"2",6,24,1],[6,"3",6,14,1],[6,"4",6,7,1],[6,"5",6,12,1],[6,"1",7,24,6],[6,"2",7,24,6],[6,"3",7,24,6],[6,"4",7,24,6],[6,"5",7,16,6],[6,"21",10,28,1],[6,"22",10,28,1],[6,"23",10,28,1],[6,"24",10,28,1],[6,"25",10,28,1],[6,"11",11,26,2],[6,"12",11,5,2],[6,"21",11,26,2],[6,"22",11,5,2],[6,"31",11,26,2],[6,"32",11,5,2],[6,"41",11,26,2],[6,"42",11,27,2],[6,"51",11,26,2],[6,"52",11,27,2],[6,"1",13,8,1],[6,"2",13,8,1],[6,"3",13,8,1],[6,"4",13,8,1],[6,"5",13,8,1],[6,"1",14,11,6],[6,"2",14,11,6],[6,"3",14,11,6],[6,"4",14,11,6],[6,"5",14,10,6],[6,"4",15,20,3],[6,"5",15,20,3],[6,"1",16,14,2],[6,"2",16,14,2],[6,"3",16,18,2],[6,"4",16,18,2],[6,"5",16,14,2],[7,"1",0,29,6],[7,"2",0,29,6],[7,"3",0,29,6],[7,"4",0,3,6],[7,"5",0,3,6],[7,"1",1,7,2],[7,"2",1,7,2],[7,"3",1,7,2],[7,"4",1,7,2],[7,"5",1,7,2],[7,"1",2,13,3],[7,"2",2,13,3],[7,"21",3,17,2],[7,"22",3,17,2],[7,"23",3,17,2],[7,"24",3,17,2],[7,"25",3,17,2],[7,"1",4,25,6],[7,"2",4,25,6],[7,"3",4,25,6],[7,"4",4,25,6],[7,"5",4,23,6],[7,"1",5,22,2],[7,"2",5,22,2],[7,"3",5,22,2],[7,"4",5,22,2],[7,"5",5,22,2],[7,"1",6,22,1],[7,"2",6,2,1],[7,"3",6,18,1],[7,"4",6,29,1],[7,"5",6,28,1],[7,"1",7,9,6],[7,"2",7,9,6],[7,"3",7,9,6],[7,"4",7,9,6],[7,"5",7,19,6],[7,"21",10,28,2],[7,"22",10,28,2],[7,"23",10,28,2],[7,"24",10,28,2],[7,"25",10,28,2],[7,"11",11,26,2],[7,"12",11,5,2],[7,"21",11,26,2],[7,"22",11,5,2],[7,"31",11,27,2],[7,"32",11,5,2],[7,"41",11,26,2],[7,"42",11,27,2],[7,"51",11,27,2],[7,"52",11,5,2],[7,"1",14,2,6],[7,"2",14,2,6],[7,"3",14,2,6],[7,"4",14,10,6],[7,"5",14,10,6],[7,"3",15,20,3],[7,"4",15,20,3],[7,"5",15,20,3],[7,"11",16,14,2],[7,"12",16,18,2],[7,"21",16,14,2],[7,"22",16,18,2],[7,"31",16,14,2],[7,"32",16,18,2],[7,"41",16,14,2],[7,"42",16,18,2],[7,"51",16,14,2],[7,"52",16,18,2],[8,"1",0,0,6],[8,"2",0,0,6],[8,"3",0,0,6],[8,"4",0,3,6],[8,"5",0,3,6],[8,"1",1,4,2],[8,"2",1,4,2],[8,"3",1,4,2],[8,"4",1,4,2],[8,"5",1,4,2],[8,"1",2,13,3],[8,"2",2,13,3],[8,"21",3,17,2],[8,"22",3,17,2],[8,"23",3,17,2],[8,"24",3,17,2],[8,"25",3,17,2],[8,"1",4,15,6],[8,"2",4,15,6],[8,"3",4,15,6],[8,"4",4,15,6],[8,"5",4,23,6],[8,"1",5,4,2],[8,"2",5,4,2],[8,"3",5,4,2],[8,"4",5,4,2],[8,"5",5,4,2],[8,"1",6,17,1],[8,"2",6,15,1],[8,"3",6,16,1],[8,"4",6,4,1],[8,"5",6,23,1],[8,"1",8,21,6],[8,"2",8,21,6],[8,"3",8,16,6],[8,"1",9,16,6],[8,"2",9,19,6],[8,"3",9,16,6],[8,"4",9,19,6],[8,"5",9,19,6],[8,"21",10,28,2],[8,"22",10,28,2],[8,"23",10,28,2],[8,"24",10,28,2],[8,"25",10,28,2],[8,"11",11,26,2],[8,"12",11,5,2],[8,"21",11,26,2],[8,"22",11,5,2],[8,"31",11,26,2],[8,"32",11,5,2],[8,"41",11,26,2],[8,"42",11,5,2],[8,"51",11,26,2],[8,"52",11,5,2],[8,"1",14,1,6],[8,"2",14,1,6],[8,"3",14,1,6],[8,"4",14,1,6],[8,"5",14,10,6],[8,"3",15,20,3],[8,"4",15,20,3],[8,"5",15,20,3],[8,"11",16,14,2],[8,"12",16,18,2],[8,"21",16,14,2],[8,"22",16,18,2],[8,"31",16,14,2],[8,"32",16,18,2],[8,"41",16,14,2],[8,"42",16,18,2],[8,"51",16,14,2],[8,"52",16,18,2],[0,"",22,0,5],[0,"",21,0,3],[0,"",17,0,1],[0,"",22,11,5],[0,"",18,14,2],[0,"",18,18,2],[0,"",20,21,6],[0,"",22,21,5],[0,"",19,21,4],[0,"",22,23,5]]}];

const FIRST_ALLOCATION_YEAR = 2026;
const LAST_ALLOCATION_YEAR = 2031;
const CONTINGENCY_PLAN = 'contingency';
const PLANNED_HIRE_YEAR = 2027;

function schoolCalendarYears_(saved){
  const stored=JSON.parse(saved['AY-calendar-years']||'null');
  return stored||Array.from({length:LAST_ALLOCATION_YEAR-FIRST_ALLOCATION_YEAR+1},(_,index)=>({
    year:FIRST_ALLOCATION_YEAR+index,archived:false
  }));
}

function schoolYearChoices_(saved){
  return schoolCalendarYears_(saved).filter(record=>!record.archived).map(record=>record.year);
}

function schoolStructure_(year,saved){
  return JSON.parse(saved['AY-structure|'+year]||'null')||{
    grades:[{id:6,name:'Grade 06'},{id:7,name:'Grade 07'},{id:8,name:'Grade 08'}],
    terms:[{id:'S1',name:'Semester 01'},{id:'S2',name:'Semester 02'}],revision:''};
}

function schoolGradeIds_(structure){
  return structure.grades.filter(row=>!row.archived).map(row=>row.id);
}

function schoolTermIds_(structure){
  return structure.terms.filter(row=>!row.archived).map(row=>row.id);
}

function requireSchoolTerm_(year,term,saved){
  if(!schoolTermIds_(schoolStructure_(year,saved)).includes(term))throw new Error('Choose an active semester for this school year.');
  return term;
}

function changeSchoolStructure(year,input){
  requireSchoolPlannerEditor_();
  allocationYear_(year);
  if(year===FIRST_ALLOCATION_YEAR||!Number.isInteger(year))throw new Error('The Bayan preset is protected.');
  const {kind,action,revision,id}=input||{};
  if(!['grades','terms'].includes(kind)||!['add','archive','restore','rename'].includes(action))throw new Error('Choose a valid change.');
  const lock=LockService.getScriptLock();lock.waitLock(10000);
  try{
    const store=PropertiesService.getScriptProperties(),saved=store.getProperties(),structure=schoolStructure_(year,saved);
    if(structure.revision!==revision)throw new Error('The year structure changed. Reopen it before editing.');
    const rows=structure[kind], name=String(input.name||'').trim().slice(0,60);
    const entry=rows.find(row=>row.id===id);
    if((action==='add'||action==='rename')&&(!name||rows.some(row=>row!==entry&&row.name.toLowerCase()===name.toLowerCase())))
      throw new Error('Enter a unique name.');
    if(action==='add'){
      if(kind==='grades'&&(!Number.isInteger(id)||id<1||id>99||entry))throw new Error('Enter a new grade number between 1 and 99.');
      if(rows.length>=30)throw new Error('Use at most 30 definitions for this year.');
      const nextId=kind==='grades'?id:'S'+(1+Math.max(0,...rows.map(row=>Number(row.id.slice(1)))));
      rows.push({id:nextId,name});
    }else{
      if(!entry)throw new Error('That definition no longer exists.');
      if(action==='rename')entry.name=name;
      else entry.archived=action==='archive';
    }
    if(!schoolTermIds_(structure).length)throw new Error('Keep at least one active semester.');
    structure.revision=Utilities.getUuid();
    store.setProperties({['AY-structure|'+year]:JSON.stringify(structure)});
    return structure;
  }finally{lock.releaseLock();}
}

function getSchoolCalendar(){
  const saved=PropertiesService.getScriptProperties().getProperties();
  return {years:schoolCalendarYears_(saved),revision:saved['AY-calendar-revision']||''};
}

function changeSchoolCalendarYear(input){
  requireSchoolPlannerEditor_();
  const {year,action,revision}=input||{};
  if(!Number.isInteger(year)||year<1900||year>2199||!['add','archive','restore'].includes(action))
    throw new Error('Enter a valid school year and action.');
  if(year===FIRST_ALLOCATION_YEAR)throw new Error('The 2026/27 Bayan preset is protected.');
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try{
    const store=PropertiesService.getScriptProperties(),saved=store.getProperties();
    if((saved['AY-calendar-revision']||'')!==revision)throw new Error('The school calendar changed. Reopen it and try again.');
    const years=schoolCalendarYears_(saved), existing=years.find(record=>record.year===year);
    if(action==='add'){
      if(existing)throw new Error(existing.archived?'Restore this year from the archive.':'This school year already exists.');
      years.push({year,archived:false});
    }else{
      if(!existing)throw new Error('This school year does not exist.');
      existing.archived=action==='archive';
    }
    years.sort((a,b)=>a.year-b.year);
    const nextRevision=Utilities.getUuid();
    store.setProperties({'AY-calendar-years':JSON.stringify(years),'AY-calendar-revision':nextRevision});
    return {years,revision:nextRevision};
  }finally{lock.releaseLock();}
}

function extraClassGroups_(grade, number, term) {
  const name = String(number);
  const rotation = term === 'S1' ? '1' : '2';
  const techFirst = grade === 6 ? number % 2 === 0 : number % 2 !== 0;
  const takesTech = (term === 'S1') === techFirst;
  const artsPeriods = grade === 6 ? 1 : 2;
  const paired = [name + '1', name + '2'];
  const groups = [
    ['Arabic', 6, [name]], ['Arabic Social Studies', 2, [name]],
    ['English', 6, [name]], ['Islamic Studies', 2, [name]],
    ['Science', 6, [name]], ['Life Skills', 1, [name]],
    [takesTech ? 'Design/Digital Technology' : 'Social Studies English', 3, [name]],
    ['Drama', artsPeriods, [rotation + name]], ['Music', artsPeriods, [rotation + name]],
    ['PE', 2, paired], ['Visual Art', 2, grade === 6 ? [name] : paired]
  ];
  if (grade === 6) groups.push(['STEM', 1, [name]]);
  if (grade === 8) groups.push(['Maths Essential', 6, [name]], ['Maths Enriched', 6, [name]]);
  else groups.push(['Maths', 6, [name]]);
  return groups;
}

function allocationYear_(year) {
  if (year === CONTINGENCY_PLAN) return year;
  if (!Number.isInteger(year)||year<1900||year>2199||
      ((year<FIRST_ALLOCATION_YEAR||year>LAST_ALLOCATION_YEAR)&&
        !schoolCalendarYears_(PropertiesService.getScriptProperties().getProperties()).some(record=>record.year===year))) {
    throw new Error('Choose a school year from the school calendar.');
  }
  return year;
}

function schoolYearState_(year, props) {
  const [names, subjects, timetable] = PUBLISHED_TIMETABLE;
  const linkedYears = [FIRST_ALLOCATION_YEAR,...schoolCalendarYears_(props).map(record=>record.year)
    .filter(value=>value!==FIRST_ALLOCATION_YEAR&&props['AY-link|'+value])].sort((a,b)=>a-b);
  const schoolYears=schoolYearChoices_(props);
  const structure=schoolStructure_(year,props);
  const activeGrades=new Set(schoolGradeIds_(structure));
  const contingency = year === CONTINGENCY_PLAN;
  if (contingency ? props['AY-contingency-retired'] || !props['AY-contingency-ready'] : !linkedYears.includes(year)) {
    return {linkedYears, schoolYears, structure, semesters: null};
  }
  const sources = contingency ? ['contingency-base', CONTINGENCY_PLAN] : allocationLineage_(year,props);
  const teachers = new Map(names.map((name, index) => ['staff:' + index, {id: 'staff:' + index, name}]));
  const eligibility = new Map();
  const extraClasses = contingency ? [{grade: 6, number: 6}] : [];
  for (const source of sources) {
    if(JSON.parse(props['AY-setup|'+source]||'null')?.scratch){
      teachers.clear();
      eligibility.clear();
      extraClasses.length=0;
    }
    const rosterEdits = JSON.parse(props['AY-roster|' + source] || '{}');
    if (source === PLANNED_HIRE_YEAR && !props['AY-setup|'+source]) {
      const existingNames = new Set([...teachers.values(), ...Object.values(rosterEdits)]
        .map(teacher => teacher.name?.toLowerCase()));
      for (let number = 1; number <= 7; number++) {
        const name = 'New ' + String(number).padStart(2, '0');
        const id = 'planned-hire:' + number;
        if (!existingNames.has(name.toLowerCase()) || Object.hasOwn(rosterEdits, id)) {
          teachers.set(id, {id, name});
        }
      }
    }
    for (const [id, edit] of Object.entries(rosterEdits)) {
      teachers.set(id, {...teachers.get(id), ...edit, id});
    }
    if (!contingency) {
      const values=JSON.parse(props['AY-classes|' + source] || '[]');
      for(const item of values)if(!extraClasses.some(section=>section.grade===item.grade&&section.number===item.number))extraClasses.push(item);
    }
    for (const [key, included] of Object.entries(JSON.parse(props['AY-eligibility|' + source] || '{}'))) {
      eligibility.set(key, included);
    }
  }
  const roster = [...teachers.values()].map(teacher=>({...teacher,name:iqraDisplayName_(teacher.name)}))
    .sort((a,b) => a.name.localeCompare(b.name));
  const semesters = {}, removedPlanning = {};
  for (const term of schoolTermIds_(structure)) {
    const records=timetable[term]||[];
    removedPlanning[term]=[];
    const sections = new Map();
    records.forEach(([grade, name, course, teacher, periods], index) => {
      const label = subjects[course];
      if (!sections.has(label)) sections.set(label, {id: label, label, groups: [], teacherDropdown: true});
      sections.get(label).groups.push({
        row: index + 1, grade, name: name || '—', periods, assigned: ['staff:' + teacher]
      });
    });
    if(!records.length)for(const label of subjects)sections.set(label,{id:label,label,groups:[],teacherDropdown:true});
    for (const {grade, number} of extraClasses) {
      if(!activeGrades.has(grade)||!timetable[term]||![6,7,8].includes(grade))continue;
      for (const [subject, periods, groups] of extraClassGroups_(grade, number, term)) {
        groups.forEach((name, index) => sections.get(subject).groups.push({
          row: -(grade * 10000 + number * 10 + index), grade, name, periods, assigned: []
        }));
      }
    }
    if (year === PLANNED_HIRE_YEAR) {
      const enriched = sections.get('Maths Enriched');
      if (enriched?.groups.some(group => group.grade === 8 && group.name === '6')) {
        for (let number = 1; number <= 6; number++) {
          const name = String(number);
          if (!enriched.groups.some(group => group.grade === 8 && group.name === name)) {
            enriched.groups.push({row: -88000 - number, grade: 8, name, periods: 6, assigned: []});
          }
        }
        enriched.groups.sort((a, b) => a.grade - b.grade || Number(a.name) - Number(b.name));
      }
    }
    const setup=JSON.parse(props['AY-setup|'+year]||'null');
    if(setup)for(const section of sections.values()){
      section.groups=section.groups.filter(group=>{
        if(!group.grade)return true;
        if(!activeGrades.has(group.grade))return false;
        if(setup.scratch&&!(setup.patterns||[]).some(pattern=>
          pattern.term===term&&pattern.grade===group.grade&&pattern.subject===section.id&&pattern.periods>0))return false;
        const split=section.id==='PE'||section.id==='Visual Art'&&group.grade>6;
        const rotation=section.id==='Drama'||section.id==='Music';
        const name=String(group.name);
        const number=Number(split?name.slice(0,-1):rotation?name.slice(1):name);
        return !number||number<=setup.counts[group.grade];
      });
      for(const pattern of (setup.patterns||[]).filter(p=>p.subject===section.id&&p.term===term&&p.periods>0)){
        if(!activeGrades.has(pattern.grade)||section.groups.some(group=>group.grade===pattern.grade))continue;
        for(let number=1;number<=setup.counts[pattern.grade];number++){
          const useBayanTemplate=timetable[term]&&[6,7,8].includes(pattern.grade);
          const template=(useBayanTemplate?extraClassGroups_(pattern.grade,number,term).find(([subject])=>subject===section.id)||
            extraClassGroups_(pattern.grade,number,term==='S1'?'S2':'S1').find(([subject])=>subject===section.id):null)||
            [section.id,pattern.periods,[String(number)]];
          for(const [index,name] of template[2].entries())section.groups.push({
            grade:pattern.grade,name,row:-1000000-pattern.grade*10000-number*10-index,periods:pattern.periods,assigned:[]
          });
        }
      }
      for(const group of section.groups){
        const pattern=(setup.patterns||[]).find(p=>p.grade===group.grade&&p.subject===section.id&&p.term===term);
        if(pattern){
          group.periods=pattern.periods??pattern.singles+2*pattern.doubles;
          if(pattern.periods==null){group.singles=pattern.singles;group.doubles=pattern.doubles;}
        }
      }
      section.groups=section.groups.filter(group=>group.periods>0);
    }
    const duty = {id: BREAK_DUTY_ID, label: 'Duties', breakDuty: true, groups: []};
    ['Sunday','Monday','Tuesday','Wednesday','Thursday'].forEach((day, i) => {
      for (const number of [1,2]) duty.groups.push({
        row: 2 * i + number, grade: 0, name: day + ' · Break ' + number, periods: 0.5, assigned: []
      });
    });
    sections.set(duty.id, duty);
    const dismissal={id:'End of Day Duty',label:'End of Day Duty',breakDuty:true,dismissalDuty:true,groups:[]};
    ['Sunday','Monday','Tuesday','Wednesday','Thursday'].forEach((day,index)=>{
      dismissal.groups.push({row:index+1,grade:0,name:day+' · Pickup',periods:0,assigned:[],locations:[]});
    });
    sections.set(dismissal.id,dismissal);
    const workStart = sources.findIndex(source => JSON.parse(props['AY-setup|' + source] || 'null')?.copy === false);
    for (const source of workStart < 0 ? sources : sources.slice(workStart)) {
      const prefix = 'AY-working-group|' + source + '|';
      for (const [key, value] of Object.entries(props)) {
        if (!key.startsWith(prefix)) continue;
        const {subject, terms, groups} = JSON.parse(value);
        if (terms.includes(term)) sections.get(subject)?.groups.push(...groups);
      }
    }
    for (const section of sections.values()) {
      const overrides = {};
      const blankFrom=sources.findIndex(source=>JSON.parse(props['AY-setup|'+source]||'null')?.copy===false);
      const allocationSources=blankFrom<0?sources:sources.slice(blankFrom);
      for (const source of allocationSources) {
        Object.assign(overrides, JSON.parse(props[schoolYearSectionKey_(source, term, section.id)] || '{}'));
      }
      const combinations = JSON.parse(inheritedPlanValue_(props,allocationSources,source=>combinationKey_(source,term,section.id)) || '[]');
      for (const {row, members, assigned} of combinations) {
        const groups = members.map(member => section.groups.find(group => group.row === member));
        if (groups.some(group => !group)) continue;
        const first = groups[0];
        const names = groups.map(group => group.name);
        const merged = {row, members: names, name: names.join(' + '), grade: first.grade,
          periods:first.periods,singles:first.singles,doubles:first.doubles,assigned};
        section.groups.splice(section.groups.indexOf(first), 1, merged);
        section.groups = section.groups.filter(group => !members.includes(group.row));
      }
      for (const group of section.groups) {
        if(blankFrom>=0 && !group.workingAllocation)group.assigned=[];
        if (Object.prototype.hasOwnProperty.call(overrides, group.row)) group.assigned = overrides[group.row];
        if (group.workingAllocation) {
          group.placement = inheritedPlanValue_(props,allocationSources,
            source => workingPlacementKey_(source,term,group.row)) || group.placement || 'manual';
        }
        const renamed = props[workingNameKey_(year,term,section.id,group.row)];
        if (renamed) group.name = renamed;
      }
      if(!section.breakDuty && !isResourceTeachingSubject_(section.id) && section.id!=='Life Skills') {
        section.groups=section.groups.filter(group=>{
          if(group.grade||props[removedPlanningKey_(year,term,section.id,group.row)]!=='true')return true;
          removedPlanning[term].push({subject:section.id,group});
          return false;
        });
      }
      if (section.breakDuty) {
        const pitch = JSON.parse(props['AY-pitch-duty|' + year + '|' + term] || '{}');
        for (const group of section.groups) {
          const legacy = !section.dismissalDuty && pitch[group.row] ? [{id:'football-pitch',name:'Football pitch',teacher:pitch[group.row]}] : [];
          const locations = JSON.parse(inheritedPlanValue_(props,sources,
            source=>breakDutyLocationsKey_(source,term,section.id)+'|'+group.row) || 'null');
          group.locations = (locations || legacy).map(location=>({...location,
            teacher:group.assigned.includes(location.teacher)?location.teacher:''}));
        }
      }
      const assigned = new Set(section.groups.flatMap(group => group.assigned));
      section.teachers = roster.filter(t => assigned.has(t.id) ||
        (!t.deleted && eligibility.get(JSON.stringify([section.id,t.id])) !== false)).map(t => t.id);
    }
    semesters[term] = [...sections.values()].sort((a,b) => Number(Boolean(a.breakDuty)) -
      Number(Boolean(b.breakDuty)) || a.label.localeCompare(b.label));
  }
  const subjectGroups={};
  const blankStart=sources.findIndex(source=>JSON.parse(props['AY-setup|'+source]||'null')?.copy===false);
  for(const source of blankStart<0?sources:sources.slice(blankStart)){
    const prefix='AY-subject-groups|'+source+'|';
    for(const [key,value] of Object.entries(props)){
      if(!key.startsWith(prefix))continue;
      const plan=JSON.parse(value);
      subjectGroups[key.slice(prefix.length)]=Array.isArray(plan)?{active:false,groups:plan}:plan;
    }
  }
  const yearSetup=JSON.parse(props['AY-setup|'+year]||'null');
  for(const pattern of yearSetup?.patterns||[]){
    const key=[pattern.term,encodeURIComponent(pattern.subject),pattern.grade].join('|');
    if(subjectGroups[key]?.active){
      const periods=pattern.periods??pattern.singles+2*pattern.doubles;
      subjectGroups[key]={...subjectGroups[key],groups:periods?subjectGroups[key].groups.map(group=>({...group,periods})):[]};
    }
  }
  return { linkedYears, schoolYears, sources, structure, setup:yearSetup, semesters, removedPlanning, extraClasses:extraClasses.filter(section=>activeGrades.has(section.grade)&&(!yearSetup||section.number<=yearSetup.counts[section.grade])), subjectGroups, aliases: {}, teachers: roster.filter(t => !t.deleted),
    deletedTeachers: roster.filter(t => t.deleted) };
}

function allocationLineage_(year,saved){
  const years=[year], seen=new Set(years);
  let current=year;
  while(saved['AY-link|'+current]){
    const reference=saved['AY-link|'+current];
    if(reference==='scratch')break;
    const source=/^\d{4}$/.test(reference)?Number(reference):current-1;
    if(!Number.isInteger(source)||source>=current||seen.has(source))break;
    years.unshift(source);seen.add(source);current=source;
  }
  return years;
}

function inheritedPlanValue_(props,sources,key){
  for(const source of sources.slice().reverse())if(props[key(source)]!==undefined)return props[key(source)];
  return '';
}

function planSources_(year,state){
  return state.sources||state.linkedYears.filter(source=>source<=year);
}

function splitPair_(section,group){
  if(section.id!=='PE'&&(section.id!=='Visual Art'||group.grade<7))return '';
  const half=String(group.name).match(/^(\d+)[12]$/);
  return half?group.grade+'|'+half[1]:'';
}

function schoolYearSectionKey_(year, term, section) {
  return 'AY-rows|' + year + '|' + term + '|' + section;
}

function combinationKey_(year, term, section) {
  return 'AY-combinations|' + year + '|' + term + '|' + section;
}

function allocationGroupSignature_(group) {
  return JSON.stringify([group.grade, group.name, group.periods]);
}

function updateAllocationCombination(year, term, subject, action, rows) {
  requireSchoolPlannerEditor_();
  allocationYear_(year);
  const terms = term === 'both' && action === 'combine' ? ['S1', 'S2'] : [term];
  if (terms.some(item => !['S1', 'S2'].includes(item)) || !Array.isArray(rows)) {
    throw new Error('Choose a semester and teaching groups.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties = PropertiesService.getScriptProperties();
    const saved = properties.getProperties();
    const state = schoolYearState_(year, saved);
    const semesters=state.semesters;
    const changes = {};
    let signatures;
    for (const semester of terms) {
      const section = semesters?.[semester].find(item => item.id === subject);
      if (!section || section.breakDuty) throw new Error('Choose a subject with teaching groups.');
      const key = combinationKey_(year, semester, subject);
      let combinations = JSON.parse(inheritedPlanValue_(saved,planSources_(year,state),
        source=>combinationKey_(source,semester,subject))||'[]');
      if (action === 'combine' && rows.length === 2 && rows[0] !== rows[1]) {
        const groups = section.groups.filter(group => signatures
          ? signatures.includes(allocationGroupSignature_(group))
          : rows.includes(group.row));
        if (groups.length !== 2 || groups.some(group => group.members || !group.grade) ||
            groups[0].grade !== groups[1].grade || groups[0].periods !== groups[1].periods) {
          throw new Error('Choose two separate groups in the same grade with equal weekly periods.');
        }
        if (terms.length === 2) {
          signatures = signatures || groups.map(allocationGroupSignature_);
          if (signatures.some(signature => section.groups.filter(group =>
            allocationGroupSignature_(group) === signature).length !== 1)) {
            throw new Error('Choose groups that can be identified uniquely in both semesters.');
          }
        }
        const teachers = [...new Set(groups.flatMap(group => group.assigned))];
        combinations.push({row: 'combined:' + Utilities.getUuid(), members: groups.map(group => group.row),
          assigned: teachers.length === 1 ? teachers : []});
      } else if (action === 'split' && rows.length === 1 && combinations.some(group => group.row === rows[0])) {
        combinations = combinations.filter(group => group.row !== rows[0]);
      } else {
        throw new Error('The groups changed elsewhere. Refresh and try again.');
      }
      changes[key] = JSON.stringify(combinations);
    }
    const updated = schoolYearState_(year, {...saved, ...changes});
    properties.setProperties(changes);
    return updated;
  } finally {
    lock.releaseLock();
  }
}

function subjectGroupPlanKey_(year, term, subject, grade) {
  return ['AY-subject-groups', year, term, encodeURIComponent(subject), grade].join('|');
}

function getSubjectGroupPlan(year, term, subject, grade) {
  allocationYear_(year);
  const saved = PropertiesService.getScriptProperties().getProperties();
  const structure=schoolStructure_(year,saved);
  if (!schoolTermIds_(structure).includes(term) || !schoolGradeIds_(structure).includes(grade)) {
    throw new Error('Choose a grade and semester.');
  }
  const state = schoolYearState_(year, saved);
  const course = state.semesters?.[term]?.find(item => item.id === subject);
  if (!course || course.breakDuty) throw new Error('Choose a teaching subject in an active year.');
  const key = subjectGroupPlanKey_(year, term, subject, grade);
  const revision=inheritedPlanValue_(saved,planSources_(year,state),source=>subjectGroupPlanKey_(source,term,subject,grade));
  const stored=JSON.parse(revision||'[]');
  return {
    groups:Array.isArray(stored)?stored:stored.groups,
    active:stored.active===true,
    revision,
    periods: course.groups.find(group => group.grade === grade)?.periods || 1,
    teachers: [...new Set([...course.teachers, ...state.teachers.map(teacher => teacher.id)])]
  };
}

function saveSubjectGroupPlan(year, term, subject, grade, revision, groups, active) {
  requireSchoolPlannerEditor_();
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const plan = getSubjectGroupPlan(year, term, subject, grade);
    if (revision !== plan.revision) throw new Error('This plan changed elsewhere. Reopen it before editing.');
    if (!Array.isArray(groups) || !groups.length || groups.length > 30) {
      throw new Error('Enter between 1 and 30 subject groups.');
    }
    const normalized = groups.map(({name, periods, teacher, seats}) => ({
      name: String(name || '').trim(), periods: Number(periods), teacher: String(teacher || ''),
      seats:seats===''||seats==null?null:Number(seats)
    }));
    if (normalized.some(group => !group.name || group.name.length > 60 ||
        !Number.isFinite(group.periods) || group.periods <= 0 || group.periods > 40 ||
        (group.teacher && !plan.teachers.includes(group.teacher))||
        (group.seats!==null&&(!Number.isInteger(group.seats)||group.seats<1||group.seats>500)))) {
      throw new Error('Enter a valid name, weekly period count and teacher for each group.');
    }
    if (new Set(normalized.map(group => group.name.toLowerCase())).size !== normalized.length) {
      throw new Error('Give each group a different name.');
    }
    PropertiesService.getScriptProperties().setProperty(
      subjectGroupPlanKey_(year, term, subject, grade), JSON.stringify({active:active===true,groups:normalized}));
    return normalized;
  } finally {
    lock.releaseLock();
  }
}

function clearActiveSubjectGroupTeachers(year,subject,terms,grade,expected){
  requireSchoolPlannerEditor_();
  allocationYear_(year);
  if(!Array.isArray(terms)||!terms.length||terms.some(term=>!['S1','S2'].includes(term))||
    ![0,6,7,8].includes(grade))throw new Error('Choose a grade and semester.');
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try{
    const props=PropertiesService.getScriptProperties(),saved=props.getProperties(),state=schoolYearState_(year,saved);
    if(!state.semesters)throw new Error('Choose an active year.');
    const writes={};
    for(const term of terms)for(const level of grade?[grade]:[6,7,8]){
      const relative=[term,encodeURIComponent(subject),level].join('|'),plan=state.subjectGroups[relative];
      if(!plan?.active)continue;
      if(JSON.stringify(plan)!==JSON.stringify(expected[relative]))throw new Error('Subject groups changed. Refresh first.');
      writes[subjectGroupPlanKey_(year,term,subject,level)]=JSON.stringify({...plan,groups:plan.groups.map(group=>({...group,teacher:''}))});
    }
    if(Object.keys(writes).length)props.setProperties(writes);
    return schoolYearState_(year,{...saved,...writes}).subjectGroups;
  }finally{lock.releaseLock();}
}

