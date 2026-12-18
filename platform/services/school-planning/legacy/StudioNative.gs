// Observation Studio runs in the portal. Its settings are isolated from Cover and staffing.
const STUDIO_PORTAL_URL = 'https://script.google.com/a/macros/bayanschool.edu.bh/s/AKfycby6A2JE_rovzL2Kv2UNuQQNuJpauX9dCdqcFyHO2fI_g2k5o_w74AU0okIBmL22jhrR/exec';
const STUDIO_PROPERTY_PREFIX = 'OBSERVATION|';
function portalStudioProperties_(store){
  const keyFor=key=>STUDIO_PROPERTY_PREFIX+key;
  const settings=()=>Object.fromEntries(Object.entries(store.getProperties())
    .filter(([key])=>key.startsWith(STUDIO_PROPERTY_PREFIX))
    .map(([key,value])=>[key.slice(STUDIO_PROPERTY_PREFIX.length),value]));
  const scoped={
    getProperty:key=>store.getProperty(keyFor(key)),
    getProperties:settings,
    setProperty:(key,value)=>{store.setProperty(keyFor(key),value);return scoped;},
    setProperties:values=>{store.setProperties(Object.fromEntries(Object.entries(values)
      .map(([key,value])=>[keyFor(key),value])));return scoped;},
    deleteProperty:key=>{store.deleteProperty(keyFor(key));return scoped;},
    getKeys:()=>Object.keys(settings())
  };
  return Object.freeze({getScriptProperties:()=>scoped});
}
const PortalObservation = (function(PropertiesService){
var STUDIO_TEMPLATE_DEFAULTS={"probation": {"revision": 1, "academicYear": "2026–2027", "schema": {"title": "New Teacher Evaluation Form", "subtitle": "Three-Month Probationary Review", "year": "2026–2027", "introduction": "This form is based on the BBS Trust-Based Observation (TBO) Rubric and is used during the three-month probationary period for newly hired teachers. It is a companion document to the BBS Teacher Job Description and Teacher Appraisal and Evaluation Framework.", "purpose": "This form is used to evaluate newly hired teachers during the three-month probationary period at Bahrain Bayan School. It is based on the BBS Trust-Based Observation (TBO) Rubric and is intended to provide structured, evidence-based feedback that supports the new teacher's development and informs the school's decision regarding confirmation of employment.\nEach of the nine domains below should be rated based on direct classroom observation and discussed with the teacher in a follow-up conversation. Ratings and comments should be specific, evidence-based, and growth-oriented. A teacher new to the role is not expected to perform at the Exemplary level during probation; the primary expectation is consistent movement toward Proficient practice by the end of the three-month period.", "levels": ["Beginning", "Developing", "Proficient", "Exemplary"], "reviewPurposes": ["Month 1 Check-in", "Month 2 Check-in", "Final Probation Review (Month 3)"], "recommendations": ["Confirm employment — probation successfully completed", "Extend probation period (specify duration below)", "Do not confirm employment", "Continue probation — proceed to Observation 2", "Continue probation — proceed to Observation 3"], "domains": [{"id": "domain1", "title": "Learning Intentions & Success Criteria", "descriptors": ["Learning target unclear or absent.", "Learning target communicated; some students understand the goal.", "Learning targets and success criteria guide learning; most students can explain them.", "Students independently use learning targets and success criteria to monitor progress."]}, {"id": "domain2", "title": "Classroom Culture & Relationships", "descriptors": ["Student voice limited; relationships are not consistently evident.", "Positive relationships evident; participation occurs when prompted.", "Students feel safe, respected, and valued.", "Students contribute to a culture of trust, belonging, and academic risk-taking."]}, {"id": "domain3", "title": "Classroom Management & Learning Environment", "descriptors": ["Expectations and routines are inconsistent.", "Routines are established but inconsistently followed.", "Clear routines maximize learning time.", "Students independently manage routines and transitions."]}, {"id": "domain4", "title": "Instructional Design & Engagement", "descriptors": ["Activities focus primarily on task completion.", "Activities align with goals and engage many students.", "Learning experiences are purposeful, engaging, and aligned.", "Students drive learning through inquiry and authentic application."]}, {"id": "domain5", "title": "Cooperative Learning & Student Discourse", "descriptors": ["Student talk is limited.", "Structured discussion opportunities exist.", "Cooperative structures promote meaningful discourse.", "Students independently engage in rich academic discourse."]}, {"id": "domain6", "title": "Questioning & Higher-Order Thinking", "descriptors": ["Questions focus on recall.", "Some questions require analysis or reasoning.", "Questions challenge students to analyze, evaluate, and justify.", "Students generate questions and engage in deep thinking."]}, {"id": "domain7", "title": "Formative Assessment & Feedback", "descriptors": ["Limited checks for understanding.", "Assessment informs some instructional decisions.", "Frequent formative assessment guides instruction.", "Students use self and peer assessment to improve learning."]}, {"id": "domain8", "title": "Differentiation & Learner Access", "descriptors": ["Instruction is largely one-size-fits-all.", "Some adjustments are evident.", "Instruction is intentionally differentiated.", "Personalized pathways maximize growth and independence."]}, {"id": "domain9", "title": "Student Ownership & Agency", "descriptors": ["Students rely heavily on teacher direction.", "Students demonstrate some independence.", "Students monitor progress and reflect on growth.", "Students set goals and demonstrate strong self-direction."]}], "acknowledgements": ["Director of Teaching and Learning", "Section Principal", "New Teacher"], "confidentiality": "Confidential — For internal use only | Bahrain Bayan School | Reviewed 2026–2027"}}, "tbo": {"revision": 1, "academicYear": "2026–2027", "wording": {}}};
function studioTemplates_(){
 const id=PropertiesService.getScriptProperties().getProperty('STUDIO_TEMPLATES_FILE');
 return id?JSON.parse(DriveApp.getFileById(id).getBlob().getDataAsString('UTF-8')):JSON.parse(JSON.stringify(STUDIO_TEMPLATE_DEFAULTS));
}
function studioTemplateRpc_(body,user){
 const lock=LockService.getScriptLock();if(body&&!lock.tryLock(10000))throw Error('Another template is saving. Try again.');
 try{
  const templates=studioTemplates_(),canManage=studioAccess_().users.some(u=>u.email===user&&u.role==='administrator');
  if(!body)return {ok:true,data:{templates,canManage}};
  if(!canManage)throw Error('Only administrators can edit templates.');
  const protocol=body.protocol;if(!['tbo','probation'].includes(protocol))throw Error('Choose a template.');
  if(body.baseRevision!==templates[protocol].revision)return {ok:false,error:'This template was updated by another administrator. Reopen Templates before saving.',conflict:true};
  const value=body.value,short=s=>typeof s==='string'&&s.trim().length>0&&s.length<=20000;
  if(!value||!short(value.academicYear)||value.academicYear.length>80)throw Error('Enter an academic year (up to 80 characters).');
  let next={revision:templates[protocol].revision+1,academicYear:value.academicYear,updatedAt:Date.now(),updatedBy:user};
  if(protocol==='tbo'){
   if(!value.wording||Array.isArray(value.wording)||typeof value.wording!=='object'||Object.keys(value.wording).length>500)throw Error('Invalid template wording.');
   if(Object.entries(value.wording).some(([k,v])=>!short(k)||!short(v)||k.length>2000||v.length>4000))throw Error('Enter text for each wording item.');
   next.wording=value.wording;
  }else{
   const s=value.schema,base=STUDIO_TEMPLATE_DEFAULTS.probation.schema;
   if(!s||['title','subtitle','introduction','purpose','confidentiality'].some(k=>!short(s[k])))throw Error('Complete the template text fields.');
   if(JSON.stringify(s.levels)!==JSON.stringify(base.levels))throw Error('Rating levels must retain their original data values.');
   if(!Array.isArray(s.domains)||s.domains.length!==base.domains.length||s.domains.some((d,i)=>d.id!==base.domains[i].id||!short(d.title)||!Array.isArray(d.descriptors)||d.descriptors.length!==4||d.descriptors.some(v=>!short(v))))throw Error('Complete every domain title and descriptor.');
   for(const k of ['reviewPurposes','recommendations','acknowledgements'])if(!Array.isArray(s[k])||s[k].length!==base[k].length||s[k].some(v=>!short(v))||new Set(s[k]).size!==s[k].length)throw Error('Complete each '+k+' option with unique text.');
   next.schema={...base,...Object.fromEntries(['title','subtitle','introduction','purpose','confidentiality','domains','reviewPurposes','recommendations','acknowledgements'].map(k=>[k,s[k]])),year:value.academicYear};
  }
  templates[protocol]=next;const text=JSON.stringify(templates);if(text.length>200000)throw Error('Template text is too large.');
  const props=PropertiesService.getScriptProperties(),id=props.getProperty('STUDIO_TEMPLATES_FILE');
  if(id)DriveApp.getFileById(id).setContent(text);else props.setProperty('STUDIO_TEMPLATES_FILE',DriveApp.getFolderById(props.getProperty('TBO_FOLDER')).createFile('studio-templates.json',text,MimeType.PLAIN_TEXT).getId());
  return {ok:true,data:{templates,canManage:true}};
 }finally{if(body)lock.releaseLock();}
}

var PROBATION_SCHEMA={
  "title": "New Teacher Evaluation Form",
  "subtitle": "Three-Month Probationary Review",
  "year": "2026–2027",
  "introduction": "This form is based on the BBS Trust-Based Observation (TBO) Rubric and is used during the three-month probationary period for newly hired teachers. It is a companion document to the BBS Teacher Job Description and Teacher Appraisal and Evaluation Framework.",
  "purpose": "This form is used to evaluate newly hired teachers during the three-month probationary period at Bahrain Bayan School. It is based on the BBS Trust-Based Observation (TBO) Rubric and is intended to provide structured, evidence-based feedback that supports the new teacher's development and informs the school's decision regarding confirmation of employment.\nEach of the nine domains below should be rated based on direct classroom observation and discussed with the teacher in a follow-up conversation. Ratings and comments should be specific, evidence-based, and growth-oriented. A teacher new to the role is not expected to perform at the Exemplary level during probation; the primary expectation is consistent movement toward Proficient practice by the end of the three-month period.",
  "levels": [
    "Beginning",
    "Developing",
    "Proficient",
    "Exemplary"
  ],
  "reviewPurposes": [
    "Month 1 Check-in",
    "Month 2 Check-in",
    "Final Probation Review (Month 3)"
  ],
  "recommendations": [
    "Confirm employment — probation successfully completed",
    "Extend probation period (specify duration below)",
    "Do not confirm employment",
    "Continue probation — proceed to Observation 2",
    "Continue probation — proceed to Observation 3"
  ],
  "domains": [
    {
      "id": "domain1",
      "title": "Learning Intentions & Success Criteria",
      "descriptors": [
        "Learning target unclear or absent.",
        "Learning target communicated; some students understand the goal.",
        "Learning targets and success criteria guide learning; most students can explain them.",
        "Students independently use learning targets and success criteria to monitor progress."
      ]
    },
    {
      "id": "domain2",
      "title": "Classroom Culture & Relationships",
      "descriptors": [
        "Student voice limited; relationships are not consistently evident.",
        "Positive relationships evident; participation occurs when prompted.",
        "Students feel safe, respected, and valued.",
        "Students contribute to a culture of trust, belonging, and academic risk-taking."
      ]
    },
    {
      "id": "domain3",
      "title": "Classroom Management & Learning Environment",
      "descriptors": [
        "Expectations and routines are inconsistent.",
        "Routines are established but inconsistently followed.",
        "Clear routines maximize learning time.",
        "Students independently manage routines and transitions."
      ]
    },
    {
      "id": "domain4",
      "title": "Instructional Design & Engagement",
      "descriptors": [
        "Activities focus primarily on task completion.",
        "Activities align with goals and engage many students.",
        "Learning experiences are purposeful, engaging, and aligned.",
        "Students drive learning through inquiry and authentic application."
      ]
    },
    {
      "id": "domain5",
      "title": "Cooperative Learning & Student Discourse",
      "descriptors": [
        "Student talk is limited.",
        "Structured discussion opportunities exist.",
        "Cooperative structures promote meaningful discourse.",
        "Students independently engage in rich academic discourse."
      ]
    },
    {
      "id": "domain6",
      "title": "Questioning & Higher-Order Thinking",
      "descriptors": [
        "Questions focus on recall.",
        "Some questions require analysis or reasoning.",
        "Questions challenge students to analyze, evaluate, and justify.",
        "Students generate questions and engage in deep thinking."
      ]
    },
    {
      "id": "domain7",
      "title": "Formative Assessment & Feedback",
      "descriptors": [
        "Limited checks for understanding.",
        "Assessment informs some instructional decisions.",
        "Frequent formative assessment guides instruction.",
        "Students use self and peer assessment to improve learning."
      ]
    },
    {
      "id": "domain8",
      "title": "Differentiation & Learner Access",
      "descriptors": [
        "Instruction is largely one-size-fits-all.",
        "Some adjustments are evident.",
        "Instruction is intentionally differentiated.",
        "Personalized pathways maximize growth and independence."
      ]
    },
    {
      "id": "domain9",
      "title": "Student Ownership & Agency",
      "descriptors": [
        "Students rely heavily on teacher direction.",
        "Students demonstrate some independence.",
        "Students monitor progress and reflect on growth.",
        "Students set goals and demonstrate strong self-direction."
      ]
    }
  ],
  "acknowledgements": [
    "Director of Teaching and Learning",
    "Section Principal",
    "New Teacher"
  ],
  "confidentiality": "Confidential — For internal use only | Bahrain Bayan School | Reviewed 2026–2027",
  "originalTemplate": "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"
};
function validateProbation_(p,schema=PROBATION_SCHEMA){

 if(!p||typeof p!=='object'||Array.isArray(p))return false;

 const fields=['startDate','observer','reviewPurpose','strengths','growth','actionPlan','recommendation','extensionDuration','newReviewDate','summaryComments','status'];

 if(Object.keys(p).some(k=>!fields.includes(k)&&!['domains','acknowledgements'].includes(k)))return false;

 if(fields.some(k=>(typeof p[k]!=='string'||p[k].length>25000)))return false;

 if(p.reviewPurpose&&!schema.reviewPurposes.includes(p.reviewPurpose))return false;

 if(p.recommendation&&!schema.recommendations.includes(p.recommendation))return false;

 if(p.status&&!['Draft','Complete'].includes(p.status))return false;

 if(!p.domains||Object.keys(p.domains).length!==9||Object.keys(p.domains).some(k=>!schema.domains.some(d=>d.id===k)))return false;

 for(const d of Object.values(p.domains))if(!d||Object.keys(d).some(k=>!['rating','evidence','followUp'].includes(k))||typeof d.evidence!=='string'||d.evidence.length>25000||!['',...PROBATION_SCHEMA.levels].includes(d.rating)||!['','Yes','No'].includes(d.followUp))return false;

 if(!Array.isArray(p.acknowledgements)||p.acknowledgements.length!==3)return false;

 return p.acknowledgements.every(a=>a&&Object.keys(a).every(k=>['name','signature','date','signatureImage'].includes(k))&&['name','signature','date'].every(k=>typeof a[k]==='string'&&a[k].length<=500)&&(a.signatureImage===undefined||a.signatureImage===''||validSignatureImage_(a.signatureImage)));

}

function observationListItem_(s,revision) {
  const meta=s.meta||{};
  return {id:s.id,revision,meta:{teacherId:meta.teacherId||'',teacher:meta.teacher||'',subject:meta.subject||'',date:meta.date||''},
    protocol:s.protocol||'tbo',workflow:s.workflow?{stage:s.workflow.stage}:null,
    probation:s.probation?{status:s.probation.status,reviewPurpose:s.probation.reviewPurpose}:null,
    evidenceCount:s.evidenceCount??observationEvidenceCount_(s),
    demoRemoved:!!s.demoRemoved,demoBatch:s.demoBatch||null,demoScenario:s.demoScenario||null,
    deleted:!!(s.deletedVisit||s.deleted),isOwner:true,ownership:'studio'};
}
function observationEvidenceCount_(record) {
  return (record.notes||[]).filter(note=>!note.deleted&&!note.formRecordId&&
    (String(note.text||'').trim()||Object.values(note.fields||{}).some(value=>String(value).trim()))).length+
    Object.values(record.formRecords||{}).filter(row=>!row.deleted&&Object.values(row.fields||{}).some(value=>{
      const field=value?.value??value;
      return typeof field==='boolean'?field:!!String(field??'').trim();
    })).length;
}
function studioSummary_(s,revision) {
  return signatureFreeCopy_({...observationListItem_(s,revision),workflow:s.workflow||null,probation:s.probation||null,
    evidenceReviews:s.evidenceReviews||{},notes:(s.notes||[]).filter(note=>!note.deleted),
    formRecords:s.formRecords||{},participants:s.participants||[],reflections:s.reflections||{},template:s.template||null});
}


function validSignatureImage_(value){return typeof value==='string'&&value.length<=90000&&/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(value)}



function studioAccess_(props=PropertiesService.getScriptProperties()){
 const saved=props.getProperty('STUDIO_ACCESS');
 if(saved)return JSON.parse(saved);
 const owner=props.getProperty('TBO_OWNER'),domain=props.getProperty('TBO_DOMAIN');
 const initial=[owner,...(domain==='bayanschool.edu.bh'?['creche.turner@bayanschool.edu.bh','amy.pearson@bayanschool.edu.bh']:[]),...JSON.parse(props.getProperty('STUDIO_DESIGNATED_USERS')||'[]')];
 return {revision:0,users:[...new Set(initial)].map(email=>({email,role:email===owner?'administrator':'observer'}))};
}
function studioReadTeacherRegistry_(id,file){
 return JSON.parse((file||DriveApp.getFileById(id)).getBlob().getDataAsString('UTF-8'));
}
var STUDIO_DIVISIONS_=['Pre-school','Elementary','Middle','High School'];
function studioDivision_(teacher){return teacher?.schoolDivision||'Middle'}
function studioScope_(user,access=studioAccess_(),registry){
  const member=access.users.find(item=>item.email===user);
  if(member?.role==='administrator')return null;
  const fileId=PropertiesService.getScriptProperties().getProperty('STUDIO_TEACHERS_FILE');
  const teachers=(registry||(fileId?studioReadTeacherRegistry_(fileId):{teachers:[]})).teachers;
  const matches=teachers.filter(teacher=>!teacher.demoArchived&&!teacher.archived&&String(teacher.email||'').toLowerCase()===user);
  const division=member?.schoolDivision||(matches.length===1?studioDivision_(matches[0]):'');
  return studioSectionScope_(member?division:'',teachers);
}
function studioSectionScope_(division,teachers){
  if(!STUDIO_DIVISIONS_.includes(division))return {division:'',ids:new Set()};
  return {division,ids:new Set(teachers.filter(teacher=>!teacher.demoArchived&&studioDivision_(teacher)===division).map(teacher=>teacher.id))};
}
function studioScopeAllows_(scope,id){return !scope||scope.ids.has(id)}
function studioAssertScope_(scope,id){
  if(!studioScopeAllows_(scope,id))throw Error('This observation is outside your school section.');
}
function studioObserversFor_(access,teacher,registry){
  const fileId=PropertiesService.getScriptProperties().getProperty('STUDIO_TEACHERS_FILE');
  registry=registry||(fileId?studioReadTeacherRegistry_(fileId):{teachers:[]});
  return access.users.filter(member=>member.role==='administrator'||
    studioScope_(member.email,access,registry)?.division===studioDivision_(teacher)).map(member=>member.email);
}
function studioManage_(path,body,user){
 const props=PropertiesService.getScriptProperties(),lock=LockService.getScriptLock();
 if(body&&!lock.tryLock(10000))throw new Error('Another update is saving. Try again.');
 try{
  const access=studioAccess_(),admin=access.users.some(u=>u.email===user&&u.role==='administrator');
  if(path==='administration'){
   if(!body)return {ok:true,data:{isAdmin:admin,email:user,...(admin?access:{})}};
   if(!admin)throw new Error('Only administrators can manage access.');
   if(body.baseRevision!==access.revision)return {ok:false,error:'Access changed. Refresh and try again.',conflict:true};
   const email=String(body.email||'').trim().toLowerCase();
   if(!/^[^\s@]+@[^\s@]+$/.test(email)||email.split('@')[1]!==props.getProperty('TBO_DOMAIN'))throw new Error('Enter a school email address.');
   if(!['save','remove'].includes(body.action))throw new Error('Invalid access action.');
   if(body.action==='save'&&!['administrator','observer'].includes(body.role))throw new Error('Choose a role.');
   if(email===user&&(body.action==='remove'||body.role!=='administrator'))throw new Error('You cannot remove or demote your own administrator account.');
   const users=access.users.filter(u=>u.email!==email);
   if(body.action==='save'){
    const previous=access.users.find(item=>item.email===email),schoolDivision=body.schoolDivision||previous?.schoolDivision||studioScope_(email,{users:[{email,role:'observer'}]}).division;
    const label=String(body.label??previous?.label??(body.role==='observer'?'Subject Leader':'Administrator')).trim();
    if(label.length>80)throw Error('Use a role label of 80 characters or fewer.');
    if(body.role==='observer'&&!STUDIO_DIVISIONS_.includes(schoolDivision))throw Error('Choose a school section for the observer.');
    users.push({email,role:body.role,label:label||(body.role==='observer'?'Subject Leader':'Administrator'),...(body.role==='observer'?{schoolDivision}:{})});
   }
   if(!users.some(u=>u.role==='administrator'))throw new Error('Keep at least one administrator.');
   if(users.length>80)throw new Error('The Studio supports up to 80 designated users.');
   const next={revision:access.revision+1,users,updatedBy:user,updatedAt:Date.now()};props.setProperty('STUDIO_ACCESS',JSON.stringify(next));return {ok:true,data:{...next,isAdmin:true,email:user}};
  }
  const fileId=props.getProperty('STUDIO_TEACHERS_FILE'),file=fileId?DriveApp.getFileById(fileId):null,registry=file?studioReadTeacherRegistry_(fileId,file):{revision:0,teachers:[]};
  const scope=studioScope_(user,access,registry);
  if(!body)return {ok:true,data:{...registry,teachers:registry.teachers.filter(t=>!t.demoArchived&&studioScopeAllows_(scope,t.id)),canManage:admin}};
  if(!admin)throw new Error('Only administrators can manage teacher profiles.');
  if(body.baseRevision!==registry.revision)return {ok:false,error:'Teacher profiles changed. Refresh and try again.',conflict:true};
  const id=String(body.id||'');if(!/^[a-zA-Z0-9:_-]{1,150}$/.test(id))throw new Error('Invalid teacher profile.');
  const action=body.action;if(!['save','archive','restore','delete'].includes(action))throw new Error('Invalid teacher action.');
  const sheet=indexSheet_(),rows=sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,3).getValues():[];
  if(action==='delete'){
   if(pdevStore_().sessions.some(e=>e.participants.some(p=>p.teacherId===id)))throw Error('This teacher has PD history. Archive the profile to preserve attendance and follow-up.');
   if(scheduleStore_().entries.some(e=>!e.deleted&&e.teacherId===id))throw Error('This teacher has scheduled observations. Archive the profile to retain the schedule history.');
   const linked=rows.some(r=>{const record=JSON.parse(DriveApp.getFileById(r[1]).getBlob().getDataAsString('UTF-8'));return (record.state.meta.teacherId||'legacy:'+record.state.id)===id});
   if(linked)throw new Error('This teacher has observations, including any deleted observations. Archive the profile to preserve their history.');
   registry.teachers=registry.teachers.filter(t=>t.id!==id);
  }else{
   const name=String(body.name||'').trim(),subject=String(body.subject||'').trim(),email=String(body.email||'').trim().toLowerCase();
   if(!name||name.length>500||subject.length>500||email.length>250)throw new Error('Enter a teacher name and valid profile details.');
   if(action==='save'&&(!/^[^\s@]+@[^\s@]+$/.test(email)||email.split('@')[1]!==props.getProperty('TBO_DOMAIN')))throw new Error('Enter the teacher’s school email address. This is required for sharing observations.');
   const previous=registry.teachers.find(t=>t.id===id);
   const schoolDivision=body.schoolDivision??previous?.schoolDivision??'Middle';
   if(!['Pre-school','Elementary','Middle','High School'].includes(schoolDivision))throw new Error('Choose a valid school division.');
   const next={...previous,id,name,subject,email,schoolDivision,archived:action==='archive'?true:action==='restore'?false:!!previous?.archived,updatedBy:user,updatedAt:Date.now()};
   registry.teachers=registry.teachers.filter(t=>t.id!==id);registry.teachers.push(next);
  }
  registry.revision++;const text=JSON.stringify(registry);if(text.length>1000000)throw new Error('Teacher registry is too large.');
  if(file)file.setContent(text);else{const f=DriveApp.getFolderById(props.getProperty('TBO_FOLDER')).createFile('studio-teachers.json',text,MimeType.PLAIN_TEXT);props.setProperty('STUDIO_TEACHERS_FILE',f.getId());}
  return {ok:true,data:{...registry,teachers:registry.teachers.filter(t=>!t.demoArchived&&studioScopeAllows_(scope,t.id)),canManage:admin}};
 }finally{if(body)lock.releaseLock();}
}


/** TBO Observation Studio — Google Apps Script, no Firebase or billing account. */
function doGet() {
 return HtmlService.createHtmlOutputFromFile('StudioIndex').setTitle('Observation Studio').addMetaTag('viewport','width=device-width, initial-scale=1');
}

/** Run this once from the Apps Script editor, signed in as the app owner. */
function setup() {
 const owner=(Session.getEffectiveUser().getEmail()||'').toLowerCase();
 const active=(Session.getActiveUser().getEmail()||'').toLowerCase();
 if(!owner||active!==owner)throw new Error('Only the app owner can run setup from the Apps Script editor.');
 const lock=LockService.getScriptLock();lock.waitLock(10000);
 try {
  const props=PropertiesService.getScriptProperties();
  if(props.getProperty('TBO_OWNER')&&props.getProperty('TBO_OWNER')!==owner)throw new Error('This app is already configured for a different owner.');
  let folderId=props.getProperty('TBO_FOLDER');
  if(!folderId){folderId=DriveApp.createFolder('TBO Observation Studio Records').getId();props.setProperty('TBO_FOLDER',folderId);}
  let indexId=props.getProperty('TBO_INDEX');
  if(!indexId){
   const ss=SpreadsheetApp.create('TBO Observation Studio Index');
   const sh=ss.getSheets()[0];sh.setName('Visits');sh.getRange(1,1,1,3).setValues([['VISIT_ID','RECORD_FILE_ID','SUMMARY_JSON']]);sh.setFrozenRows(1);
   indexId=ss.getId();props.setProperty('TBO_INDEX',indexId);
   DriveApp.getFileById(indexId).moveTo(DriveApp.getFolderById(folderId));
  }
  props.setProperties({TBO_OWNER:owner,TBO_DOMAIN:owner.split('@')[1],TBO_VERSION:'1'});
  console.log('SETUP COMPLETE. Your records folder: https://drive.google.com/drive/folders/'+folderId);
  return {ready:true,owner:owner,domain:owner.split('@')[1],folderUrl:'https://drive.google.com/drive/folders/'+folderId};
 }finally{lock.releaseLock();}
}

/** The only browser-callable data endpoint. Every call checks school identity. */
function rpc(request, profileTeacherId, preview) {
 let lock=null;
 try {
  if(request?.path==='teacher-sign')return teacherSign_(request.body);
  if(request?.path==='shared-observation')return sharedObservation_(request.body);
  const user=currentUser_();
  if(!request||typeof request.path!=='string')throw new Error('Invalid request.');
  const path=request.path,body=request.body,scope=preview?preview.scope:studioScope_(user);
  if(path==='preview-access')return studioPreviewAccess_(user,body);
  if(body!==undefined&&JSON.stringify(body).length>(path==='import-visit'?1800000:path==='templates'?220000:150000))throw new Error('This update is too large. Save fewer entries at once.');
  if(path==='notifications')return studioNotifications_(body,user);
  if(path==='sharing')return studioSharing_(body,user);
  if(path==='evidence-review-demo')return erSeedRpc_(body,user);
  if(path==='professional-development')return scope?(body===undefined?{ok:true,data:{sessions:[],removedSessions:[],revision:0}}:{ok:false,error:'Only administrators can manage professional development.'}):pdevRpc_(body,user);
  if(path==='scheduler')return scheduleRpc_(body,user);
  if(path==='demonstration')return demoRpc_(body,user);
  if(path==='templates')return studioTemplateRpc_(body,user);
  if(path==='administration'||path==='teachers')return studioManage_(path,body,user);
  if(path==='bootstrap')return {ok:true,data:{email:user,webAppUrl:ScriptApp.getService().getUrl()||'',domain:user.split('@')[1],canImport:user===PropertiesService.getScriptProperties().getProperty('TBO_OWNER')}};
  if(body!==undefined&&path!=='export-visit'){lock=LockService.getScriptLock();if(!lock.tryLock(10000))throw new Error('Another observer is saving. Please try again; your draft is kept.');}
  if(path==='guide-defaults'){
   const props=PropertiesService.getScriptProperties(),key='TBO_GUIDE_DEFAULTS:'+user,fileId=props.getProperty(key);
   const file=fileId?DriveApp.getFileById(fileId):null,existing=file?JSON.parse(file.getBlob().getDataAsString('UTF-8')):{passages:{},revision:0};
   if(body===undefined)return {ok:true,data:{passages:existing.passages,revision:existing.revision}};
   if(!validateGuideDefaults_(body.passages)||!Number.isInteger(body.baseRevision))throw new Error('Invalid default script');
   if(existing.revision!==body.baseRevision)return {ok:false,error:'Your default script changed on another screen. Reopen Save As My Default to review and retry.',conflict:true};
   const clean=Object.fromEntries(Object.entries(body.passages).map(([key,v])=>[key,{text:v.text,role:v.role}]));
   const next={passages:clean,revision:existing.revision+1,updatedAt:Date.now()};
   if(file)file.setContent(JSON.stringify(next));else{const created=DriveApp.getFolderById(props.getProperty('TBO_FOLDER')).createFile('observer-script-default-'+Utilities.getUuid()+'.json',JSON.stringify(next),MimeType.PLAIN_TEXT);props.setProperty(key,created.getId());}
   return {ok:true,data:{saved:true,revision:next.revision}};
  }
  if(path==='studio')return {ok:true,data:studioVisitList_({scope})};
  if(path==='studio-analysis'||path.startsWith('studio-analysis/')){
   const teacher=path==='studio-analysis'?'':decodeURIComponent(path.slice('studio-analysis/'.length));
   return {ok:true,data:studioVisitList_({analysis:true,teacher,scope})};
  }
  if(path==='studio-workspace'){
   return {ok:true,data:{index:studioVisitList_({scope}),access:studioManage_('administration',undefined,user).data,
    teachers:studioManage_('teachers',undefined,user).data}};
  }
  const sheet=indexSheet_();
  const listNeeded=path==='import-visit'||path==='visits';
  const rows=listNeeded&&sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,3).getValues():[];
  if(path==='import-visit'){
   if(user!==PropertiesService.getScriptProperties().getProperty('TBO_OWNER'))throw new Error('Only the application owner can import prototype records.');
   const source=body&&body.snapshot;
   if(!source||!/^[a-f0-9-]{36}$/i.test(source.id||'')||!source.meta||!Array.isArray(source.notes)||!Array.isArray(source.history)||!source.timer)throw new Error('Choose an exported TBO observation JSON file.');
   const found=rows.find(r=>r[0]===source.id);if(found){const existing=JSON.parse(DriveApp.getFileById(found[1]).getBlob().getDataAsString('UTF-8'));if((existing.createdBy===user||existing.owner===user)&&existing.state.migration&&existing.state.migration.sourceVisitId===source.id)return {ok:true,data:{id:source.id,alreadyImported:true}};throw new Error('A visit with this ID already exists. No existing record was changed.');}
   const folder=DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('TBO_FOLDER')),now=Date.now();
   const state=JSON.parse(JSON.stringify(source)),sourceOwner=source.ownerId||source.participants?.[0]?.user;
   const pause=t=>{if(!t)return t;t=JSON.parse(JSON.stringify(t));if(t.running&&t.current){t.segments=t.segments||[];t.segments.push(Object.assign({},t.current,{end:Math.max(t.current.start,source.serverTime||now),endedBy:'Migration'}));t.running=false;t.current=null;t.status='paused';t.version=(t.version||0)+1;}return t};
   state.timer=pause(state.timer);const personal=(source.reflectionTimers||{})[sourceOwner]||source.reflectionTimer;state.reflectionTimers=personal?{[user]:pause(personal)}:{};delete state.reflectionTimer;
   const sourceRows=source.rowReflectionTimers||{};const mine=Object.keys(sourceRows).some(key=>key.indexOf('processing-')===0)?sourceRows:(sourceRows[sourceOwner]||{});state.rowReflectionTimers={[user]:Object.fromEntries(Object.entries(mine).map(([key,timer])=>[key,pause(timer)]))};
   state.participants=(source.participants||[]).map(person=>Object.assign({},person,person.user===sourceOwner?{user:user}:{}));state.ownerId=user;delete state.serverTime;delete state.revision;delete state.deletedVisit;
   const original=folder.createFile('prototype-original-'+source.id+'.json',signatureFreeJson_(source),MimeType.PLAIN_TEXT);
   state.migration={source:'TBO Prototype',sourceVisitId:source.id,originalBackupFileId:original.getId(),importedAt:now,importedBy:user};state.history.push({at:now,by:'Migration',op:'prototype_import',detail:'Imported original evidence, form fields, scripts, timers and history; a signature-image-free copy of the original export is retained in Drive.'});
   const record={state:state,revision:0,owner:'studio',createdBy:user,members:[user],updatedAt:now};const text=JSON.stringify(record);if(text.length>2000000)throw new Error('This exported observation is too large to import.');
   const file=folder.createFile('visit-'+state.id+'.json',text,MimeType.PLAIN_TEXT);sheet.appendRow([state.id,file.getId(),JSON.stringify(summary_(record)),studioIndexCache_(record)]);return {ok:true,data:{id:state.id,imported:true}};
  }
  if(path==='visits'&&body===undefined){
   const visits=rows.map(function(r){return JSON.parse(r[2]);}).filter(v=>!v.demoRemoved&&studioScopeAllows_(scope,v.meta?.teacherId)).sort(function(a,b){return b.updatedAt-a.updatedAt;}).slice(0,100);
   return {ok:true,data:{visits:visits.map(function(v){return {id:v.id,revision:v.revision,meta:v.meta,deleted:!!v.deleted,isOwner:true};})}};
  }
  if(path==='visits'&&body!==undefined){
   studioAssertScope_(scope,body.teacherId);
   if(body.creationKey!==undefined){
    if(typeof body.creationKey!=='string'||!/^[a-zA-Z0-9-]{16,100}$/.test(body.creationKey))throw Error('Invalid creation request.');
    const prior=rows.find(r=>JSON.parse(r[2]).creationKey===body.creationKey);
    if(prior){const existing=studioReadRecord_(prior[1]);if(existing.state.deletedVisit)throw Error('This observation was deleted. Start a new creation request.');if(existing.state.meta.teacherId!==body.teacherId||(existing.state.protocol==='probation'?'probation':'tbo')!==body.protocol)throw Error('Creation request does not match the original observation.');return {ok:true,data:{id:prior[0],alreadyCreated:true}};}
   }
   const scheduled=body.scheduleEntryId?scheduleStartCheck_(body):null;
   const id=Utilities.getUuid(),now=Date.now();
   const state={id:id,workflow:{stage:'In Progress',updatedAt:now,updatedBy:user},meta:{teacher:'',subject:'',date:Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd'),phase:[],goal:'',annualQuestion:'',className:''},notes:[],reflections:{},participants:[],timer:{running:false,status:'idle',segments:[],current:null,version:0},history:[]};
   if(scheduled){state.meta.date=scheduled.date;if(scheduled.demoBatch)state.demoBatch=scheduled.demoBatch;}
   if(body.creationKey){state.creationKey=body.creationKey;if(!body.teacherId||!['probation','tbo'].includes(body.protocol))throw Error('Choose a teacher and observation type.');if(body.date!==undefined){if(!studioDateValid_(body.date))throw Error('Enter a valid observation date.');state.meta.date=body.date;}}
   state.template=studioTemplates_()[body.protocol==='probation'?'probation':'tbo'];
   if(body.templateRevision!==undefined&&body.templateRevision!==state.template.revision)throw Error('The template changed. Return Home and start the observation again.');
   if(body.teacherId){const teacher=studioTeacher_(body.teacherId);demoTagTeacher_(state,teacher);state.meta.teacherId=teacher.id;state.meta.teacher=teacher.name;state.meta.subject=String(body.subject||'').slice(0,500);}else if(body.requireTeacher)throw Error('Choose a teacher profile.');
   if(body.protocol==='probation'){
    if(!validateProbation_(body.probation,state.template.schema)||typeof body.teacherId!=='string'||!body.teacherId||body.teacherId.length>150||typeof body.teacher!=='string'||!body.teacher.trim()||body.teacher.length>500)throw new Error('Invalid probation review');
    state.protocol='probation';state.probation=body.probation;state.meta.teacherId=body.teacherId;state.meta.subject=String(body.subject||'').slice(0,500);
   }
   if(state.probation)studioReviewComplete_(state.probation,state.meta,state.template.schema);
   const defaultsId=PropertiesService.getScriptProperties().getProperty('TBO_GUIDE_DEFAULTS:'+user);if(defaultsId){const defaults=JSON.parse(DriveApp.getFileById(defaultsId).getBlob().getDataAsString('UTF-8'));state.observerGuide=Object.fromEntries(Object.entries(defaults.passages).map(([key,value])=>[key,{value:value,updatedBy:'Saved Default',updatedAt:now}]));state.observerGuideDefaultRevision=defaults.revision;}
   const record={state:state,revision:0,owner:'studio',createdBy:user,members:[user],updatedAt:now};
   const file=DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('TBO_FOLDER')).createFile('visit-'+id+'.json',JSON.stringify(record),MimeType.PLAIN_TEXT);
   sheet.appendRow([id,file.getId(),JSON.stringify(summary_(record)),studioIndexCache_(record)]);
   if(scheduled)scheduleLinkCreated_(scheduled,id);
   return {ok:true,data:{id:id}};
  }
  const id=(path==='join'||path==='export-visit')?String((body||{}).id||'').trim():path.replace(/^visits\//,'');
  if(!/^[a-f0-9-]{36}$/i.test(id))throw new Error('Enter the full visit code or a valid visit link.');
  const match=studioFindVisit_(sheet,id);
  if(!match)throw new Error('Visit not found. Check the full visit code.');
  studioAssertScope_(scope,match.summary.meta?.teacherId);
  if(profileTeacherId&&match.summary.meta?.teacherId!==profileTeacherId)
   throw new Error('This observation is unavailable for this staff member.');
  const rowIndex=match.row-2;
  const file=DriveApp.getFileById(match.fileId);
  const record=studioReadRecord_(match.fileId,file);
  studioAssertScope_(scope,record.state.meta.teacherId);
  if(profileTeacherId&&(record.state.meta.teacherId!==profileTeacherId||record.state.deletedVisit||record.state.demoRemoved))
   throw new Error('This observation is unavailable for this staff member.');
  if(!record.state.template)record.state.template=JSON.parse(JSON.stringify(STUDIO_TEMPLATE_DEFAULTS[record.state.protocol==='probation'?'probation':'tbo']));
  if(record.state.demoRemoved&&body?.op==='visitRestore')throw Error('Restore this test observation through Admin > Restore Test Dataset.');
  if(body&&body.op==='visitPurge'){
   if(!studioAccess_().users.some(item=>item.email===user&&item.role==='administrator'))
    throw new Error('Only administrators can permanently delete observations.');
   if(!record.state.deletedVisit||record.state.demoRemoved)
    throw new Error('Only observations in Deleted Observations can be permanently deleted.');
   if(body.confirmId!==id)throw new Error('Confirm the visit before permanently deleting it.');
   if(body.baseRevision!==record.revision)return {ok:false,error:'This visit changed. Refresh the homepage and review it before deleting.',conflict:true};
   const removed=UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(file.getId()),{method:'delete',headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true});
   if(removed.getResponseCode()!==204&&removed.getResponseCode()!==404)throw new Error('Could not permanently delete this visit. Try again.');
   sheet.deleteRow(rowIndex+2);
   return {ok:true,data:{id:id,permanentlyDeleted:true}};
  }
  if(record.state.deletedVisit&&(!body||!['visitRestore','visitDelete'].includes(body.op)))throw new Error('This visit is deleted. Restore it from Deleted Observations on the homepage.');
  if(preview){
   if(record.state.demoRemoved)throw Error('This observation is unavailable.');
   return {ok:true,data:observationListItem_(record.state,record.revision)};
  }
  if(path==='export-visit')return {ok:true,data:signatureFreeCopy_({...record.state,revision:record.revision,serverTime:Date.now()})};
  if(path==='join'){

   if(!body)throw new Error('A visit code is required.');
   if(record.members.indexOf(user)<0){record.members.push(user);record.updatedAt=Date.now();file.setContent(JSON.stringify(record));sheet.getRange(rowIndex+2,3,1,2).setValues([[JSON.stringify(summary_(record)),studioIndexCache_(record)]]);}
   return {ok:true,data:{id:id}};
  }

  if(body===undefined){
   if(request.knownRevision===record.revision)return {ok:true,data:{unchanged:true,revision:record.revision,serverTime:Date.now()}};
   return {ok:true,data:response_(record,user)};
  }
  if(body.op==='teacherLink'){studioAssertScope_(scope,body.teacherId);studioTeacher_(body.teacherId);}
  if(body.op==='meta'&&body.key==='teacher'&&record.state.meta.teacherId)throw Error('Use Teacher Profile to change the linked teacher.');
  if(body.op==='meta'&&body.key==='date'&&!studioDateValid_(body.value))throw Error('Enter a valid observation date.');
  let completionMissing=[];
  if(body.op==='probationSave'&&validateProbation_(body.value,record.state.template.schema))completionMissing=studioReviewComplete_(body.value,{...record.state.meta,subject:body.subject,date:body.date},record.state.template.schema,body.confirmIncomplete===true||record.state.probation?.status==='Complete');
  record.state.ownerId='studio';
  const result=applyOperation_(record.state,body,user,record.revision);
  if(result&&result.error)return {ok:false,error:result.error,conflict:!!result.conflict};
  record.state=result;if(body.op==='probationSave'&&body.value.status==='Complete'&&body.confirmIncomplete===true){record.state.completionAcknowledgement={at:Date.now(),by:user,missing:completionMissing};record.state.history.push({at:Date.now(),by:user,op:'completionConfirmed',detail:{missing:completionMissing}})}if(body.op==='teacherLink'){const teacher=studioTeacher_(body.teacherId);record.state.meta.teacher=teacher.name;demoTagTeacher_(record.state,teacher);}record.revision++;record.updatedAt=Date.now();
  const serialised=JSON.stringify(record);
  if(serialised.length>2000000)throw new Error('This visit is very large. Export it and start a new visit before adding more evidence.');
  file.setContent(serialised);
  sheet.getRange(rowIndex+2,3,1,2).setValues([[JSON.stringify(summary_(record)),studioIndexCache_(record)]]);
  const completedProbation=body.op==='probationSave'&&record.state.probation?.status==='Complete';
  const workflowScheduleWarning=(body.op==='workflowChange'||completedProbation)?workflowSyncSchedule_(record):'';
  return {ok:true,data:{...response_(record,user),...(workflowScheduleWarning?{workflowScheduleWarning}:{})}};
 }catch(error){return {ok:false,error:String(error.message||error)};}
 finally{if(lock)lock.releaseLock();}
}

function studioPreviewAccess_(user,body){
  const access=studioAccess_();
  if(!access.users.some(member=>member.email===user&&member.role==='administrator'))
    throw Error('Only Observation administrators can use View As.');
  if(!body||!['Middle','Elementary','Administrator'].includes(body.section))
    throw Error('Choose Middle School, Elementary or Administrator.');
  const registry=studioManage_('teachers',undefined,user).data.teachers;
  const scope=body.section==='Administrator'?null:studioSectionScope_(body.section,registry);
  if(body.visitId!==undefined){
    if(typeof body.visitId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.visitId))throw Error('Enter a valid observation link.');
    const result=rpc({path:'visits/'+body.visitId},undefined,{scope});
    if(!result.ok)return {ok:true,data:{allowed:false,message:result.error}};
    return {ok:true,data:{allowed:true,record:result.data}};
  }
  const index=studioVisitList_({scope});
  return {ok:true,data:{teachers:registry.filter(teacher=>!teacher.archived&&studioScopeAllows_(scope,teacher.id))
    .map(teacher=>({id:teacher.id,name:teacher.name,section:studioDivision_(teacher)})),
    records:index.records.filter(record=>!record.deleted).map(record=>({id:record.id,meta:record.meta,protocol:record.protocol})),
    truncated:index.truncated}};
}

function currentUser_(props=PropertiesService.getScriptProperties(),access){
 if(!props.getProperty('TBO_INDEX'))throw new Error('Setup has not been run. Ask the app owner to run setup once in the Apps Script editor.');
 const email=(Session.getActiveUser().getEmail()||'').trim().toLowerCase();
 if(!email)throw new Error('Google did not provide your school email. Open the deployed app in a browser signed in to your school account. The owner must deploy it for users in the same school organisation.');
 if(email.split('@')[1]!==props.getProperty('TBO_DOMAIN'))throw new Error('Use a Google account from the school organisation that owns this app.');
 access=access||studioAccess_(props);
 if(!access.users.some(u=>u.email===email))throw new Error('Only designated Studio observers and administrators can access observations.');
 return email;
}
function indexSheet_(){return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('TBO_INDEX')).getSheetByName('Visits');}
function summary_(r){
  return {...observationListItem_(r.state,r.revision),indexVersion:2,creationKey:r.state.creationKey||'',
    members:r.members,owner:r.owner,updatedAt:r.updatedAt};
}

function studioFindVisit_(sheet,id) {
  const last=sheet.getLastRow();
  if(last<2)return null;
  const cell=sheet.getRange(2,1,last-1,1).createTextFinder(id).matchEntireCell(true).findNext();
  if(!cell)return null;
  const row=cell.getRow(),[key,fileId,summaryText]=sheet.getRange(row,1,1,3).getValues()[0];
  return key===id?{row,fileId,summary:JSON.parse(summaryText)}:null;
}
function studioProfileVisit_(sheet,id,teacherId,user,rowHint,mark=()=>{}){
  let match;
  if(Number.isSafeInteger(rowHint)&&rowHint>=2&&rowHint<=2001){
    const [indexedId,fileId,summary]=sheet.getRange(rowHint,1,1,3).getValues()[0];
    if(indexedId===id)match={fileId,summary:JSON.parse(summary)};
  }
  return studioReadProfileMatch_(match||studioFindVisit_(sheet,id),teacherId,user,mark);
}
function studioReadProfileMatch_(match,teacherId,user,mark=()=>{}){
  studioAssertScope_(studioScope_(user),teacherId);
  if(!match||match.summary.meta?.teacherId!==teacherId||match.summary.deleted||match.summary.demoRemoved)
    throw new Error('This observation is unavailable for this staff member.');
  mark('Find and verify index row');
  const record=studioReadRecord_(match.fileId);
  if(record.state.meta.teacherId!==teacherId||record.state.deletedVisit||record.state.demoRemoved)
    throw new Error('This observation is unavailable for this staff member.');
  if(!record.state.template)record.state.template=STUDIO_TEMPLATE_DEFAULTS[record.state.protocol==='probation'?'probation':'tbo'];
  mark('Read and verify Drive record');
  return response_(record,user);
}
function studioIndexItem_(row,summary=JSON.parse(row[2])) {
  if(summary.indexVersion===2)return observationListItem_(summary,summary.revision);
  let cached;
  try{cached=row[3]?JSON.parse(row[3]):null;}catch(_){}
  if(cached?.id===row[0]&&cached.revision===summary.revision)return observationListItem_(cached,cached.revision);
  const record=studioReadRecord_(row[1]);
  return observationListItem_(record.state,record.revision);
}
function studioVisitList_(options={}) {
  const sheet=indexSheet_(),count=sheet.getLastRow()-1,limit=2000;
  const rows=count>0?sheet.getRange(2,1,Math.min(limit,count),4).getValues():[];
  const records=[],warnings=[];
  for(const row of rows) {
    try{
      const item=studioIndexItem_(row);
      if(item.demoRemoved||options.analysis&&item.deleted||!studioScopeAllows_(options.scope,item.meta.teacherId))continue;
      if(options.teacher&&options.teacher!==(item.meta.teacherId||'legacy:'+item.id))continue;
      if(!options.analysis)records.push(item);
      else {
        const cached=studioIndexedAnalysis_(row,item);
        if(cached)records.push(cached);
        else {
          const record=studioReadRecord_(row[1]);
          records.push(studioSummary_(record.state,record.revision));
        }
      }
    }catch(error){
      if(!options.scope)warnings.push('Observation '+row[0]+' could not be read. Ask the administrator to check its Drive record.');
    }
  }
  return {records,warnings,total:options.scope?records.length:Math.max(0,count),truncated:count>limit,limit};
}
function studioRebuildVisitIndex_(){
  const user=currentUser_();
  if(!studioAccess_().users.some(item=>item.email===user&&item.role==='administrator'))
    throw new Error('Only administrators can rebuild the observation index.');
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try{
    const sheet=indexSheet_(),count=sheet.getLastRow()-1;
    if(count<1)return 0;
    const rows=sheet.getRange(2,1,count,4).getValues();
    const compact=rows.map(row=>{
      const summary=JSON.parse(row[2]),item=studioIndexItem_(row);
      const metadata=signatureFreeJson_({...summary,...item,indexVersion:2});
      if(item.deleted||item.demoRemoved)return [metadata,JSON.stringify(item)];
      if(studioIndexedAnalysis_(row,item))return [metadata,row[3]];
      try{return [metadata,studioIndexCache_(studioReadRecord_(row[1]))];}
      catch(_){return [metadata,JSON.stringify(item)];}
    });
    sheet.getRange(2,3,count,2).setValues(compact);
    return count;
  }finally{lock.releaseLock();}
}

function response_(r,user){return Object.assign({},r.state,r.state.reflectionTimer?{legacySharedReflectionTimer:r.state.reflectionTimer}:{},{reflectionTimer:(r.state.reflectionTimers||{})[user]||{running:false,status:'idle',segments:[],current:null,version:0},rowReflectionTimers:(r.state.rowReflectionTimers||{})[user]||{},revision:r.revision,serverTime:Date.now()});}

/* The observation update rules are inserted below by the build script. */



function validateGuideDefaults_(passages){return passages&&typeof passages==='object'&&!Array.isArray(passages)&&Object.keys(passages).length<=150&&Object.entries(passages).every(([key,value])=>/^[a-zA-Z][a-zA-Z0-9]*-[1-9][0-9]{0,2}$/.test(key)&&value&&typeof value.text==='string'&&value.text.length<=40000&&['blue','yellow','cue'].includes(value.role))}


function applyOperation_(s,body,user,revision){
 const row={revision:revision};
 const json=function(value){return value;};
    const op=body.op,now=Date.now();const actor=String(body.actor||'').slice(0,80);const name=String(body.name||'Observer').trim().slice(0,70)||'Observer';

    if(!actor)return json({error:'Observer identity missing.'},400);

    const existing=s.participants.find(p=>p.actor===actor);if(existing){if(existing.user!==user)return json({error:'Observer identity conflict'},403);existing.name=name;existing.lastSeen=now;}else s.participants.push({actor,user,name,lastSeen:now});

    const conflict=message=>json({error:message,conflict:true},409);

    if(op==='probationSave'){

     if(s.protocol!=='probation'||!validateProbation_(body.value,s.template.schema))return json({error:'Invalid probation review'},400);

     if(row.revision!==body.baseRevision)return conflict('This review changed on another screen. Your draft is kept. Export it before reloading.');

     if(typeof body.subject!=='string'||body.subject.length>500||typeof body.date!=='string'||body.date.length>40)return json({error:'Invalid review information'},400);

     s.probation=body.value;s.meta.subject=body.subject;s.meta.date=body.date;

    }else if(op==='teacherLink'){

     if(typeof body.teacherId!=='string'||!body.teacherId||body.teacherId.length>150)return json({error:'Choose a teacher profile'},400);

     if((s.meta.teacherId||'')!==(body.base||''))return conflict('The teacher link changed. Reload before linking.');

     s.meta.teacherId=body.teacherId;

    }else if(op==='visitDelete'||op==='visitRestore'){



     if(row.revision!==body.baseRevision)return conflict('This observation changed. Refresh the homepage and try again.');

     s.deletedVisit=op==='visitDelete';s.visitDeletedAt=now;s.visitDeletedBy=name;

    }else if(op==='noteDelete'||op==='noteRestore'){

     const item=s.notes.find(n=>n.id===body.id);if(!item)return json({error:'Evidence not found'},404);

     if(item.version!==body.baseVersion)return conflict('This evidence changed. Review the latest version before deleting or restoring it.');

     item.deleted=op==='noteDelete';item.version++;item.deletedAt=now;item.deletedBy=name;

    }else if(op==='intervalDelete'||op==='intervalRestore'){

     const t=s.timer;if(t.version!==body.baseVersion)return conflict('The timeline changed. Review it before deleting or restoring an interval.');

     const item=t.segments.find(i=>i.id===body.id);if(!item)return json({error:'Interval not found'},404);

     item.deleted=op==='intervalDelete';item.deletedAt=now;item.deletedBy=name;t.version++;

    }else if(op==='observerGuide'){

     if(typeof body.id!=='string'||!/^([a-zA-Z][a-zA-Z0-9]*-[1-9][0-9]{0,2}|speaker-blue|speaker-yellow)$/.test(body.id))return json({error:'Invalid guide passage'},400);

     if(!body.value||typeof body.value.text!=='string'||body.value.text.length>(body.id.startsWith('speaker-')?120:40000)||!['blue','yellow','cue'].includes(body.value.role))return json({error:'Invalid observer guide'},400);

     s.observerGuide=s.observerGuide||{};const previous=s.observerGuide[body.id]?.value||null;

     if(JSON.stringify(previous)!==JSON.stringify(body.base||null))return conflict('Another observer changed this script passage. Review their version before saving.');

     if(!s.observerGuide[body.id]&&Object.keys(s.observerGuide).length>=200)return json({error:'Guide passage limit reached'},400);

     s.observerGuide[body.id]={value:{text:body.value.text,role:body.value.role},updatedBy:name,updatedAt:now};

     s.history.push({at:now,by:name,actor,op:'observer_guide_revision',key:body.id,detail:{previousValue:previous,value:s.observerGuide[body.id].value}});

    }else if(op==='phase'){

     if(!['Beginning','Middle','End'].includes(body.phase)||typeof body.selected!=='boolean')return json({error:'Invalid lesson phase'},400);

     const values=new Set(s.meta.phase);if(body.selected)values.add(body.phase);else values.delete(body.phase);s.meta.phase=['Beginning','Middle','End'].filter(p=>values.has(p));

    }else if(op==='form'){

     const schema={wm:['timestamp','principle','details'],processing:['timestamp','minutes','details'],target:['target','indicator0','indicator1','indicator2','indicator3','indicator4','indicator5','indicator6','indicator7','indicator8','rubrics','successCriteria','exemplars'],student:['name','target','value','evidence'],rapport:['strategy','details'],management:['strategy','details'],cooperative:['structure','frequency','details','piesP','piesI','piesE','piesS'],questioning:['thinkTime','respondents','question','activity'],assessment:['strategy','who','details'],feedback:['whoTeacher','whoPeer','whoSelf','basic','instructional','coaching','feedbackBasic','feedbackInstructional','feedbackCoaching','basicStrategy','instructionalStrategy','coachingStrategy'],differentiation:['intuitive','intentional','content','process','product','readiness','interest','preference','engagement','representation','actionExpression','details'],learning:['principle','duration','details','receptiveReading','receptiveDiscussion','activeReading','activeDiscussion'],intangibles:['details']};

     schema.differentiation.push(...Array.from({length:20},(_,i)=>'strategy'+i));schema.targetEvidence=[...schema.target,'details'];for(const keys of Object.values(schema))keys.push('additionalDetails');if(!schema[body.recordType]||typeof body.recordId!=='string'||!/^[a-zA-Z0-9_-]{1,90}$/.test(body.recordId))return json({error:'Invalid form row'},400);

     s.formRecords=s.formRecords||{};const existing=s.formRecords[body.recordId];

     if(existing&&existing.type!==body.recordType)return json({error:'Row type cannot change'},400);

     if(!['_create','_remove','_restore'].includes(body.field)&&!schema[body.recordType].includes(body.field))return json({error:'Invalid form field'},400);

     const entry=existing||{id:body.recordId,type:body.recordType,fields:{},author:name,user,createdAt:now};

     if(body.field==='_remove'||body.field==='_restore'){

      if(!['targetEvidence','wm','processing','student','rapport','management','cooperative','questioning','assessment','feedback','differentiation','learning','intangibles'].includes(body.recordType))return json({error:'This form item cannot be removed'},400);

      if(body.field==='_remove'){

       if(entry.deleted)return conflict('This row has already been removed.');

       if(JSON.stringify(entry.fields)!==JSON.stringify(body.baseFields||{}))return conflict('Another observer updated this row. Review their changes before removing it.');

       entry.deleted=true;entry.deletedAt=now;entry.deletedBy=name;

      }else{

       if(!entry.deleted||entry.deletedAt!==body.removalStamp)return conflict('This removal has already changed. Refresh the visit.');

       entry.deleted=false;entry.restoredBy=name;entry.restoredAt=now;

      }

     }else if(body.field!=='_create'){

      if(entry.deleted)return conflict('This row was removed. Its saved content is retained; restore it before editing.');

      if(JSON.stringify(entry.fields[body.field]??'')!==JSON.stringify(body.base??''))return conflict('Another observer changed this form field. Your draft is kept for review.');

      if((body.recordType==='differentiation'&&/^strategy\d+$/.test(body.field))||body.field.startsWith('indicator')||['rubrics','successCriteria','exemplars','piesP','piesI','piesE','piesS','whoTeacher','whoPeer','whoSelf','basic','instructional','coaching','intuitive','intentional','content','process','product','readiness','interest','preference','engagement','representation','actionExpression'].includes(body.field)){if(typeof body.value!=='boolean')return json({error:'Invalid tick box'},400);}

      else if(typeof body.value!=='string'||body.value.length>12000)return json({error:'Invalid form value'},400);

      entry.fields[body.field]=body.value;entry.fieldAuthors=entry.fieldAuthors||{};entry.fieldAuthors[body.field]={name,user,at:now};entry.updatedBy=name;entry.updatedAt=now;

     }

     s.formRecords[body.recordId]=entry;

    }else if(op==='presence'){}else if(op==='meta'||op==='reflection'){

     const allowed=op==='meta'?['teacher','subject','date','phase','goal','annualQuestion','className']:['pedagogy','reteach','year','progress','goalProgress','additions','next','support'];if(!allowed.includes(body.key))return json({error:'Unknown field'},400);

     const target=op==='meta'?s.meta:s.reflections;const old=target[body.key]??'';

     if(JSON.stringify(old)!==JSON.stringify(body.base??''))return conflict('Another observer changed this field. Your draft is kept; reload the latest value before replacing it.');

     if(body.key==='phase'){if(!Array.isArray(body.value)||body.value.some(v=>!['Beginning','Middle','End'].includes(v)))return json({error:'Invalid lesson phase'},400);}else if(typeof body.value!=='string'||body.value.length>(body.key==='goalProgress'?25000:12000))return json({error:'Invalid field value'},400);

     target[body.key]=body.value;

    }else if(op==='consolidateEntries'){

     if(s.reflections.goalProgress===undefined&&(s.meta.goal||s.reflections.progress)){s.reflections.goalProgress=[s.meta.goal?'Annual Pedagogical Goal:\n'+s.meta.goal:'',s.reflections.progress?'Progress:\n'+s.reflections.progress:''].filter(Boolean).join('\n\n');s.history.push({at:now,by:name,actor,op:'combined_goal_progress',detail:{goal:s.meta.goal||'',progress:s.reflections.progress||'',combined:s.reflections.goalProgress}});}

     s.formRecords=s.formRecords||{};

     const put=(id,type,fields,n)=>{if(!s.formRecords[id])s.formRecords[id]={id,type,fields,author:n.author||name,user:n.user||user,createdAt:n.createdAt||now,sourceNoteId:n.id};};

     for(const n of s.notes){if(n.deleted||n.formRecordId||['learning','bloom'].includes(n.kind))continue;const domain=n.domain||n.band;const id='import-'+n.id;const f=n.fields||{};const remaining={...f};const take=key=>{delete remaining[key];return f[key]||''};let type=['rapport','management','cooperative','assessment','feedback','differentiation','intangibles'].includes(domain)?domain:domain==='target'?'targetEvidence':domain==='memory'?'wm':'intangibles';const fields={};

      if(['rapport','management','cooperative'].includes(type)){fields.strategy=n.strategy||'';fields.details=n.text||'';}

      if(type==='cooperative'){fields.structure=n.strategy||'';delete fields.strategy;fields.frequency=take('frequency');const pies=take('pies');for(const [i,key] of ['piesP','piesI','piesE','piesS'].entries())fields[key]=Array.isArray(pies)&&pies.includes(['Positive interdependence','Individual accountability','Equal participation','Simultaneous interaction'][i]);}

      if(type==='assessment'){fields.details=[n.text,take('check')].filter(Boolean).join('\n\n');}

      if(type==='feedback'){const who=take('who'),types=take('type');for(const [key,value] of [['whoTeacher','Teacher'],['whoPeer','Peer-to-peer'],['whoSelf','Student self']])fields[key]=Array.isArray(who)&&who.includes(value);for(const [key,value] of [['basic','Basic'],['instructional','Instructional'],['coaching','Coaching / questions']])fields[key]=Array.isArray(types)&&types.includes(value);fields.feedbackBasic=take('basic');fields.feedbackInstructional=take('instructional');fields.feedbackCoaching=take('coaching');fields.additionalDetails=n.text||'';}

      if(type==='differentiation'){fields.details=n.text||'';for(const [source,items] of [['method',[['intuitive','Intuitive'],['intentional','Intentional']]],['area',[['content','Content'],['process','Process'],['product','Product']]],['access',[['readiness','Readiness'],['interest','Interest'],['preference','Learner preference']]],['udl',[['engagement','Engagement'],['representation','Representation'],['actionExpression','Action and expression']]]]){const values=take(source);for(const [key,label] of items)fields[key]=Array.isArray(values)&&values.includes(label);}}

      if(type==='intangibles')fields.details=n.text||'';

      if(type==='targetEvidence'){fields.target=take('target');fields.details=n.text||'';const indicators=take('indicators');const labels=['Student-friendly active statement','Accessing prior knowledge','Unpacked during class','Constantly displayed','Rubrics / success criteria / exemplars','Real-world connections','Performance / learning by doing','Formative check during class','Reviewed at end of class'];labels.forEach((label,i)=>fields['indicator'+i]=Array.isArray(indicators)&&indicators.includes(label));const student={name:take('student'),target:take('studentTarget'),value:take('studentValue'),evidence:take('studentEvidence')};if(Object.values(student).some(Boolean))put(id+'-student','student',student,n);}

      if(type==='wm'){fields.details=n.text||'';fields.timestamp=take('inputTime');fields.principle='';const processing={timestamp:take('processingTime'),details:take('processing')};if(Object.values(processing).some(Boolean))put(id+'-processing','processing',processing,n);}

      const extra=Object.entries(remaining).filter(([key,value])=>value!==''&&value!==undefined&&value!==null).map(([key,value])=>key+': '+(Array.isArray(value)?value.join(', '):typeof value==='object'?JSON.stringify(value):String(value))).join('\n');if(extra)fields.additionalDetails=[fields.additionalDetails,extra].filter(Boolean).join('\n\n');put(id,type,fields,n);n.formRecordId=id;

     }

    }else if(op==='learningImport'){

     const defaults={'learning-lecture':'lecture','learning-av':'av','learning-modeling':'modeling','learning-receptive':'rr','learning-active':'ar','learning-pair':'pair_team','learning-doing':'doing','learning-teaching':'teaching'};

     const names={'lecture / direct instruction':'lecture','audio / visual':'av','demonstration / modeling':'modeling','receptive reading (rr)':'rr','active reading (ar)':'ar','receptive class discussion (rcd)':'rcd','active class discussion (acd)':'acd','pair / team discussion':'pair_team','learning by doing':'doing','teaching others':'teaching','reading':'rr','class discussion':'rcd'};

     for(const entry of Object.values(s.formRecords||{})){if(entry.type!=='learning'||entry.deleted||entry.importedNoteId)continue;const f=entry.fields||{};if(!Object.values(f).some(v=>String(v).trim()))continue;const mode=defaults[entry.id]||names[String(f.principle||'').toLowerCase()]||'unknown';const band=['rr','ar','rcd','acd'].includes(mode)?'reading_discussion':mode==='unknown'?'unassigned':mode;const text=[f.details,f.receptiveReading?'Receptive Reading: '+f.receptiveReading:'',f.receptiveDiscussion?'Receptive Class Discussion: '+f.receptiveDiscussion:'',f.activeReading?'Active Reading: '+f.activeReading:'',f.activeDiscussion?'Active Class Discussion: '+f.activeDiscussion:''].filter(Boolean).join('\n\n');const noteId='learning-'+entry.id;if(!s.notes.some(n=>n.id===noteId))s.notes.push({id:noteId,text,fields:{duration:f.duration||'',originalPrinciple:f.principle||''},kind:'learning',band,mode,domain:'',author:entry.author||name,user:entry.user||user,actor,createdAt:entry.createdAt||now,version:1});entry.importedNoteId=noteId;}

    }else if(op==='questioningImport'){

     for(const entry of Object.values(s.formRecords||{})){if(entry.type!=='questioning'||entry.deleted||entry.importedNoteId)continue;const f=entry.fields||{};if(!Object.values(f).some(v=>String(v).trim()))continue;const noteId='questioning-'+entry.id;if(!s.notes.some(n=>n.id===noteId))s.notes.push({id:noteId,text:f.question||'',fields:{thinkTime:f.thinkTime??'',respondents:f.respondents??'',activity:f.activity||''},kind:'bloom',band:'unassigned',domain:'',author:entry.author||name,user:entry.user||user,actor,createdAt:entry.createdAt||now,version:1});entry.importedNoteId=noteId;}

    }else if(op==='notes'){

     if(!Array.isArray(body.notes)||body.notes.length>30)return json({error:'Too many boxes in one save'},400);

     for(const n of body.notes){if(typeof n.id!=='string'||typeof n.text!=='string'||n.text.length>12000)return json({error:'Invalid evidence box'},400);const old=s.notes.find(v=>v.id===n.id);if(old&&old.deleted)return conflict('This evidence was deleted. Restore it before editing.');if(old&&old.version!==n.baseVersion)return conflict('An evidence box was edited by another observer. Your draft is kept. Close and reopen the band to review the latest version.');}

     for(const n of body.notes){const old=s.notes.find(v=>v.id===n.id);if(old){old.text=n.text;if(old.kind==='learning'&&['lecture','av','modeling','reading_discussion','pair_team','doing','teaching','unassigned'].includes(n.band))old.band=n.band;if(old.kind==='bloom'&&['create','synthesize','evaluate','analyze','apply','understand','recognize','unassigned'].includes(n.band))old.band=n.band;old.fields=n.fields||{};old.mode=n.mode||old.mode;old.strategy=n.strategy||'';old.updatedBy=name;old.updatedAt=now;old.version++;}else if(n.text.trim()||(['bloom','learning'].includes(n.kind)&&Object.values(n.fields||{}).some(v=>String(v).trim())))s.notes.push({id:n.id,text:n.text,fields:n.fields||{},kind:String(n.kind||'domain'),band:String(n.band||''),domain:String(n.domain||''),mode:String(n.mode||''),strategy:String(n.strategy||''),actor,author:name,user,createdAt:now,version:1});}

    }else if(op==='timer'||op==='reflectionTimer'||op==='rowReflectionTimer'){

     if(op==='reflectionTimer'){

      if(s.reflectionTimer){const previous=s.reflectionTimer;const segments=[...(previous.segments||[]),...(previous.running&&previous.current?[{...previous.current,end:now}]:[])];s.legacySharedReflectionTimer={...previous,running:false,status:'archived',segments,current:null,archivedAt:now};if(segments.length)s.history.push({at:now,by:name,actor,op:'reflection_timer_archive',detail:{segments,status:previous.status||'paused',legacyShared:true}});delete s.reflectionTimer;}

      s.reflectionTimers=s.reflectionTimers||{};

     }

     if(op==='rowReflectionTimer'){if(typeof body.recordId!=='string'||!/^[a-zA-Z0-9_-]{1,90}$/.test(body.recordId)||(!s.formRecords?.[body.recordId]&&!body.recordId.startsWith('processing-'))||(s.formRecords?.[body.recordId]&&s.formRecords[body.recordId].type!=='processing')||s.formRecords?.[body.recordId]?.deleted)return json({error:'Choose an active reflection row'},400);s.rowReflectionTimers=s.rowReflectionTimers||{};s.rowReflectionTimers[user]=s.rowReflectionTimers[user]||{}}

     const t=op==='rowReflectionTimer'?(s.rowReflectionTimers[user][body.recordId]||(s.rowReflectionTimers[user][body.recordId]={running:false,status:'idle',segments:[],current:null,version:0,observer:user,recordId:body.recordId})):op==='timer'?s.timer:(s.reflectionTimers[user]||(s.reflectionTimers[user]={running:false,status:'idle',segments:[],current:null,version:0,observer:user}));if(t.version!==body.baseVersion)return conflict(op!=='timer'?'Your Reflection Timer changed on another screen. Review its latest state.':'The shared timer changed on another screen. The latest timeline has been loaded.');

     const valid=['unknown','lecture','av','modeling','rr','ar','rcd','acd','pair_team','doing','teaching'];if(!valid.includes(body.mode))return json({error:'Choose an activity'},400);

     if(!['start','pause','stop','reset','switch'].includes(body.action))return json({error:'Invalid timer action'},400);

     if(body.action==='start'&&t.status==='stopped')return conflict('Reset the stopped timer before starting again.');

     if(body.action==='start'&&t.running)return conflict('The timer is already running.');

     if(body.action==='switch'&&!t.running)return conflict('Start the observation timer first.');

     if(body.action==='pause'&&!t.running)return conflict('The timer is already paused.');

     if(body.action==='stop'&&t.status==='stopped')return conflict('The timer has already stopped.');

     if(body.action==='stop'&&!t.running&&!t.segments.length)return conflict('Start the timer before stopping it.');

     if(t.running&&t.current)t.segments.push({...t.current,end:now,endedBy:name});

     if(body.action==='reset'){s.history.push({at:now,by:name,actor,op:op!=='timer'?'reflection_timer_archive':'timer_archive',detail:{segments:t.segments,status:t.status||'paused',recordId:body.recordId||null}});t.segments=[];t.running=false;t.status='idle';t.current=null;}

     else{t.running=body.action==='start'||body.action==='switch';t.status=t.running?'running':body.action==='stop'?'stopped':'paused';t.current=t.running?{id:Utilities.getUuid(),mode:body.mode,start:now,author:name,actor}:null;}t.version++;

    }else if(op==='segment'){

     const t=s.timer;if(t.version!==body.baseVersion)return conflict('The timeline changed. Reopen the interval to edit it.');const seg=t.segments.find(v=>v.id===body.id);if(!seg)return json({error:'Interval not found'},404);if(!['unknown','lecture','av','modeling','rr','ar','rcd','acd','pair_team','doing','teaching'].includes(body.mode))return json({error:'Invalid activity'},400);seg.mode=body.mode;seg.editedBy=name;seg.editedAt=now;t.version++;

    }else return json({error:'Unknown update'},400);

    if(op!=='presence')s.history.push({at:now,by:name,actor,op,key:body.recordId||body.key||'',detail:(op==='timer'||op==='reflectionTimer'||op==='rowReflectionTimer')?body.action:op==='notes'?body.notes.map(n=>({id:n.id,text:n.text,kind:n.kind,band:n.band,domain:n.domain,mode:n.mode,fields:n.fields,strategy:n.strategy})):op==='form'?{recordId:body.recordId,recordType:body.recordType,field:body.field,value:body.value??null,previousValue:body.base??null,...(body.baseFields?{fields:body.baseFields}:{})}:body.value??body.mode});


 return s;
}

// Shared validation and compact index snapshots for normal and demonstration records.
function studioIndexedAnalysis_(row,item){
  try{
    const cached=JSON.parse(row[3]);
    if(cached?.analysisVersion===1&&cached.id===item.id&&cached.revision===item.revision){
      delete cached.analysisVersion;
      return cached;
    }
  }catch(_){}
  return null;
}

function studioIndexCache_(record){
  const item=observationListItem_(record.state,record.revision);
  if(!item.deleted&&!item.demoRemoved){
    const analytics=JSON.stringify({...studioSummary_(record.state,record.revision),analysisVersion:1});
    if(analytics.length<=49000)return analytics;
  }
  return JSON.stringify(item);
}
function studioReadRecord_(id,file){const r=JSON.parse((file||DriveApp.getFileById(id)).getBlob().getDataAsString('UTF-8'));if(!r.state||!r.state.id||!r.state.meta||!Array.isArray(r.state.notes))throw Error('Observation record is incomplete.');for(const n of r.state.notes)if(!Number.isInteger(n.version)||n.version<0)n.version=0;return r}
function studioTeacher_(id){const file=PropertiesService.getScriptProperties().getProperty('STUDIO_TEACHERS_FILE');const teachers=file?JSON.parse(DriveApp.getFileById(file).getBlob().getDataAsString('UTF-8')).teachers:[];const t=teachers.find(t=>t.id===id);if(!t||t.archived)throw Error('Choose an existing active teacher profile. Refresh Teacher Profiles if it was changed.');return t}
function studioDateValid_(s){return typeof s==='string'&&(!s||/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s)}
function studioReviewMissing_(p,meta,schema){
 const missing=[];
 for(const [value,label] of [[meta.teacher,'Teacher'],[meta.subject,'Section / Subject'],[meta.date,'Observation Date'],[p.startDate,'Start Date'],[p.observer,'Observer Name / Role'],[p.reviewPurpose,'Review Purpose'],[p.strengths,'Strengths Observed'],[p.growth,'Priority Growth Areas'],[p.actionPlan,'Action Plan'],[p.recommendation,'Probationary Recommendation'],[p.summaryComments,'Summary Comments']])if(!String(value||'').trim())missing.push(label);
 for(const d of schema.domains){const v=p.domains[d.id]||{},fields=[];if(!v.rating)fields.push('Rating');if(!String(v.evidence||'').trim())fields.push('Evidence');if(!v.followUp)fields.push('Follow-Up');if(fields.length)missing.push(d.title+': '+fields.join(', '));}
 if(p.recommendation===schema.recommendations[1]){if(!p.extensionDuration.trim())missing.push('Extension Duration');if(!p.newReviewDate)missing.push('New Review Date');}
 return missing;
}
function studioReviewComplete_(p,meta,schema,confirmed=false){
 if(!studioDateValid_(meta.date)||!studioDateValid_(p.startDate)||!studioDateValid_(p.newReviewDate)||p.acknowledgements.some(a=>!studioDateValid_(a.date)))throw Error('Enter valid dates using day/month/year.');
 const missing=studioReviewMissing_(p,meta,schema);
 if(p.status==='Complete'&&missing.length&&!confirmed)throw Error('Review the missing fields and confirm that you want to mark this observation complete.');
 return missing;
}

// Fictional, deterministic demonstration records. Never infer employment outcomes from live data.
var DEMO_BATCH='studio-demo-2021-2026-v1';
function demoPlan_(){
 const plan=[];for(let teacher=1;teacher<=20;teacher++){
  for(let visit=0;visit<3;visit++)plan.push({teacher,protocol:'probation',year:0,visit,date:'2021-'+['09','10','11'][visit]+'-15'});
  if(teacher===19)continue;
  for(let year=0;year<5;year++)for(let visit=0;visit<(teacher===20?6:4);visit++){
   const dates=teacher===20?[[9,24],[11,24],[1,24],[2,24],[4,24],[6,10]]:[[10,5],[12,5],[2,5],[5,5]];
   const [month,day]=dates[visit];plan.push({teacher,protocol:'tbo',year,visit,date:(2021+year+(month<8?1:0))+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0')});
  }
 }return plan;
}
function demoId_(p){if(p.id)return p.id;return 'de202126-0000-4000-8000-'+String(p.teacher).padStart(2,'0')+(p.protocol==='probation'?'1':'2')+String(p.year)+String(p.visit).padStart(8,'0')}
function demoScenario_(n){return n===19?'Unsuccessful Probation / Employment Ends':n===20?'Extended Probation / Intervention And Recovery':['Steady Growth','Early Growth Then Plateau','Regression After A Strong Start','Uneven Progress / Recovery','Consistent Proficient Practice','Subject Strength / Assessment Gap'][(n-1)%6]}
function demoLevel_(n,step,domain){
 if(n===19)return step===0?1:0;
 if(n===20)return Math.min(3,Math.max(0,Math.floor((step-1)/2)+(domain%3===0?0:1)));
 const patterns=[[1,1,2,2,3,3,3],[1,2,2,2,2,2,2],[3,3,2,2,1,1,2],[1,2,1,2,1,2,3],[2,2,2,2,2,2,2],[2,1,2,2,3,2,2]];
 return Math.max(0,Math.min(3,patterns[(n-1)%6][Math.min(step,6)]+(domain%4===0?-1:domain%5===0?1:0)));
}
function demoRecord_(p,teacher,templates,user){
 const now=Date.parse(p.date+'T09:00:00Z'),id=demoId_(p),label='[TEST DATA — FICTIONAL] ',scenario=demoScenario_(p.teacher),step=p.protocol==='probation'?p.visit:p.year+2;
 const level=demoLevel_(p.teacher,step,1),year=(2021+p.year)+'–'+(2022+p.year),template=JSON.parse(JSON.stringify(templates[p.protocol]));template.academicYear=year;if(template.schema)template.schema.year=year;
 const evidence=[
  'Six of 24 learners explained the success criteria. The teacher checked two volunteers; the exit task revealed 14 unresolved misconceptions. Instructions were repeated without a worked example.',
  'Thirteen of 24 learners explained the success criteria. Paired rehearsal increased participation, but eight learners still needed prompts to justify their answers. The teacher reviewed a sample of exit slips.',
  'Twenty of 24 learners explained the success criteria and justified a method. Exit slips identified four misconceptions; the teacher regrouped those learners and checked a second response.',
  'Twenty-three of 24 learners justified and compared methods. Learners used criteria to revise work and challenge explanations. The teacher used all responses to adapt the next task.'
 ][level];
 const s={id,protocol:p.protocol,demoBatch:DEMO_BATCH,demoScenario:scenario,meta:{teacher:teacher.name,teacherId:teacher.id,subject:teacher.subject,date:p.date,phase:['Beginning','Middle','End'],goal:label+'Explain reasoning and respond to misconceptions.',annualQuestion:label+'How does retrieval and feedback support independent explanations?',className:'TEST Class '+String(p.teacher).padStart(2,'0')},template,notes:[],formRecords:{},reflections:{},participants:[{user:'demo-observer-a',name:'TEST Observer A'},{user:'demo-observer-b',name:'TEST Observer B'}],timer:{running:false,status:'stopped',segments:[],current:null,version:0},history:[{at:now,by:'Demonstration Generator',op:'demo_import',detail:label+scenario}],ownerId:'studio'};
 if(p.protocol==='probation'){
  const schema=template.schema,recommendations=schema.recommendations;
  s.probation={startDate:'2021-09-01',observer:'TEST Observer A / TEST Observer B',reviewPurpose:schema.reviewPurposes[p.visit],status:'Complete',domains:{},strengths:label+scenario+'. Learners responded positively to personal greetings and clear routines.',growth:label+evidence,actionPlan:label+(p.teacher===19?'Weekly coaching and modelled instruction were offered. Persistent gaps remained at the final review.':p.teacher===20?'Extend probation for 12 weeks. Weekly mentor modelling, fortnightly planning checks and six TBOs each year. Revisit retrieval, scaffolding and exit-slip evidence.':'Use all-learner response checks, review misconceptions and revisit the agreed focus at the next observation.'),recommendation:recommendations[p.visit<2?p.visit+3:p.teacher===19?2:p.teacher===20?1:0]||recommendations[0],extensionDuration:p.teacher===20&&p.visit===2?'12 weeks':'',newReviewDate:p.teacher===20&&p.visit===2?'2022-02-15':'',summaryComments:label+scenario+'. '+(p.teacher===19&&p.visit===2?'Fictional outcome: employment ended on 30 November 2021. No later observations.':p.teacher===20&&p.visit===2?'Fictional outcome: initial probation standard not met; extension and support agreed. Later TBO evidence describes recovery.':'This is a synthetic demonstration, not an appraisal of a real person.'),acknowledgements:Array.from({length:3},()=>({name:'',signature:'',date:''}))};
  schema.domains.forEach((d,i)=>{const rating=demoLevel_(p.teacher,step,i);s.probation.domains[d.id]={rating:schema.levels[rating],evidence:label+d.title+'. '+['Practice needed repeated observer prompts; learners could not yet explain the intended outcome.','Practice was emerging but inconsistent across the sampled learners.','Practice was consistent; most sampled learners explained and applied the intended learning.','Learners independently transferred the practice and explained its effect on their learning.'][rating]+' Sample: '+(7+rating*5+i%3)+' of 24 learners. Review '+(p.visit+1)+'.',followUp:rating<2?'Yes':'No'}});
 }else{
  const form=(type,fields,key)=>{const rid=key||'demo-'+type;s.formRecords[rid]={id:rid,type,fields,author:'TEST Observer A',authorId:'demo-observer-a',createdAt:now,updatedAt:now}};
  form('target',{target:label+'Compare two approaches and justify the more efficient method.',successCriteria:true,exemplars:level>1,details:label+evidence},'target-main');
  form('student',{name:'TEST Student A',target:label+(level<2?'We are doing the worksheet.':'We are comparing methods and justifying our choice.'),value:label+'It helps explain a decision clearly.',evidence:label+(level<2?'I need help checking my answer.':'I can justify my choice and revise it using the criteria.')});
  form('rapport',{strategy:'Active Listening',details:label+'Teacher greeted learners by name and acknowledged contributions. '+scenario+'.'});
  form('management',{strategy:'Choices',details:label+(level<2?'Transition took four minutes; several learners waited for repeated instructions.':'Learners followed the displayed transition routine within one minute.')});
  form('assessment',{strategy:'Exit Slips',who:'Teacher',details:label+evidence});
  form('wm',{timestamp:'09:12:00',principle:'Demonstration/Modeling',details:label+(level<2?'Instructions contained six steps; learners requested clarification.':'Instructions were chunked into two steps and supported by a worked example.')});
  form('processing',{minutes:String(2+level*2+p.visit%2),details:label+(level<2?'Learners recalled two key terms with prompts; explanations remained incomplete.':'Learners retrieved yesterday’s methods, compared explanations and corrected one misconception.')});
  // Deliberate variation in recorded coverage, not inferred absence of a practice.
  if((p.teacher+p.visit+p.year)%5!==0)form('cooperative',{structure:'Pair Share',frequency:'2',details:label+(level<2?'One partner often dominated; individual accountability was not captured.':'Both partners rehearsed an explanation before independently recording a response.'),piesP:true,piesI:level>1,piesE:level>1,piesS:true});
  if((p.teacher+p.visit)%4!==0)form('feedback',{instructional:true,instructionalStrategy:'Conferring',feedbackInstructional:label+(level<2?'Teacher said “add more detail”; learners asked what to change.':'Teacher referred to the criteria and asked learners to justify one revision.'),coaching:level>1,coachingStrategy:level>1?'Peer Coaching':'',feedbackCoaching:level>1?label+'Partners checked whether the revised explanation used evidence.':''});
  if((p.teacher+p.year)%3!==0)form('differentiation',{intentional:true,process:true,readiness:true,representation:true,strategy0:true,details:label+(level<2?'A support sheet was offered to all; its impact was not checked.':'A worked example supported the focus group while others compared alternative solutions.')});
  const note=(kind,band,text,fields,mode)=>s.notes.push({id:id+'-'+kind+'-'+band,kind,band,mode:mode||'',text:label+text,fields,author:'TEST Observer B',authorId:'demo-observer-b',createdAt:now,updatedAt:now});
  note('bloom',level>1?'analyze':'understand',level>1?'How do these methods differ, and which evidence supports your choice?':'Explain the method in your own words.',{thinkTime:level>1?'20 seconds then paired rehearsal':'5 seconds',respondents:level>1?'whole class':'six volunteers',activity:evidence});
  note('learning','doing','Learners applied a method and checked their explanation against an example.',{duration:(6+level*3)+' minutes'},'doing');
  if(level>1)note('learning','pair_team','Partners compared reasoning and revised their explanations.',{duration:'6 minutes'},'pair_team');
  s.reflections={goalProgress:label+scenario+'. Academic year '+year+', visit '+(p.visit+1)+'. '+evidence,next:label+(level<2?'Rehearse clear explanations with a mentor; collect responses from all learners at the next visit.':'Extend independent explanation and check transfer in a new context.'),support:label+(p.teacher===20?'Intervention: weekly mentor coaching, joint planning and six annual TBO visits. '+(p.year>1?'Later evidence shows more independent learners; coaching continues.':'Early evidence remains inconsistent; keep the support cycle active.'):'Peer planning and a follow-up review of exit-slip responses.'),additions:label+'Synthetic scenario: '+scenario+'. These entries are for testing the Studio only.'};
 }
 return {state:s,revision:0,owner:'studio',createdBy:user,members:[],updatedAt:now};
}
function demoRpc_(body,user){
 if(!studioAccess_().users.some(u=>u.email===user&&u.role==='administrator'))throw Error('Only administrators can manage demonstration data.');
 const props=PropertiesService.getScriptProperties(),lock=LockService.getScriptLock();if(!lock.tryLock(10000))throw Error('Another update is saving. Try again.');
 try{
  const folder=DriveApp.getFolderById(props.getProperty('TBO_FOLDER')),manifestId=props.getProperty('STUDIO_DEMO_FILE');let file=manifestId?DriveApp.getFileById(manifestId):null,m=file?JSON.parse(file.getBlob().getDataAsString('UTF-8')):null;
  const plan=demoPlan_().concat(m?.schedulerExtra||[],(m?.schedulerCreatedIds||[]).map(id=>({id})),m?.evidenceScenarioPlans||[]),action=body?.action||'status';
  const save=()=>{if(file)file.setContent(JSON.stringify(m));else{file=folder.createFile('studio-demonstration-manifest.json',JSON.stringify(m),MimeType.PLAIN_TEXT);props.setProperty('STUDIO_DEMO_FILE',file.getId())}};
  const result=()=>({ok:true,data:{exists:!!m,total:plan.length,created:m?.created||0,status:m?.status||'not-created',processed:m?.processed||0,teacherCount:m?.teachers?.length||0}});
  if(action==='status')return result();
  if(!['create','remove','restore'].includes(action))throw Error('Invalid demonstration action.');
  const registryId=props.getProperty('STUDIO_TEACHERS_FILE'),registryFile=registryId?DriveApp.getFileById(registryId):null,registry=registryFile?JSON.parse(registryFile.getBlob().getDataAsString('UTF-8')):{revision:0,teachers:[]};
  const saveTeachers=()=>{registry.revision++;if(registryFile)registryFile.setContent(JSON.stringify(registry));else{const f=folder.createFile('studio-teachers.json',JSON.stringify(registry),MimeType.PLAIN_TEXT);props.setProperty('STUDIO_TEACHERS_FILE',f.getId())}};
  if(!m){
   if(action!=='create')throw Error('No demonstration dataset exists.');
   m={batch:DEMO_BATCH,status:'creating',created:0,processed:0,teachers:[],templates:studioTemplates_()};
   for(let n=1;n<=20;n++){const name='Test Teacher '+String(n).padStart(2,'0'),matches=registry.teachers.filter(t=>t.name===name);if(matches.length>1)throw Error('Duplicate test teacher names must be resolved first: '+name);const existing=matches[0],t=existing||{id:'demo-teacher-'+String(n).padStart(2,'0'),name,subject:'Test Section '+String(1+Math.floor((n-1)/5)).padStart(2,'0')+' / Test Subject '+String(1+(n-1)%3).padStart(2,'0'),email:'',archived:false,demoBatch:DEMO_BATCH,updatedBy:user,updatedAt:Date.now()};t.demoBatch=DEMO_BATCH;if(!existing)registry.teachers.push(t);m.teachers.push({...t,createdByDemo:!existing})}
   saveTeachers();save();
  }
  const sheet=indexSheet_(),rows=sheet.getLastRow()>1?sheet.getRange(2,1,sheet.getLastRow()-1,4).getValues():[],byId=new Map(rows.map((r,i)=>[r[0],{row:r,index:i+2}]));
  const cache=(r)=>JSON.stringify(studioSummary_(r.state,r.revision,true));
  if(action==='create'){
   if(m.status==='removed')throw Error('Restore the existing demonstration dataset instead of creating duplicates.');
   if(m.status==='ready')return result();if(m.status!=='creating')throw Error('Finish the current demonstration operation first.');
   for(let count=0;m.created<plan.length&&count<16;count++){
    const p=plan[m.created],id=demoId_(p),found=byId.get(id);
    if(found){const r=JSON.parse(DriveApp.getFileById(found.row[1]).getBlob().getDataAsString('UTF-8'));if(r.state.demoBatch!==DEMO_BATCH)throw Error('An unrelated observation has a matching ID. No overwrite was performed.');}
    else{const record=demoRecord_(p,m.teachers[p.teacher-1],m.templates,user),name='demo-visit-'+id+'.json',matches=folder.getFilesByName(name),f=matches.hasNext()?matches.next():folder.createFile(name,JSON.stringify(record),MimeType.PLAIN_TEXT);sheet.appendRow([id,f.getId(),JSON.stringify(summary_(record)),cache(record)]);}
    m.created++;
   }
   if(m.created===plan.length)m.status='ready';save();return result();
  }
  return demoLifecycleScan_(action,m,file,user);
 }finally{lock.releaseLock()}
}



function scheduleStore_(){const p=PropertiesService.getScriptProperties(),id=p.getProperty('STUDIO_SCHEDULE');return id?JSON.parse(DriveApp.getFileById(id).getBlob().getDataAsString('UTF-8')):{revision:0,entries:[]}}
function scheduleSave_(s){s.revision++;const p=PropertiesService.getScriptProperties(),id=p.getProperty('STUDIO_SCHEDULE'),text=JSON.stringify(s);if(id)DriveApp.getFileById(id).setContent(text);else p.setProperty('STUDIO_SCHEDULE',DriveApp.getFolderById(p.getProperty('TBO_FOLDER')).createFile('studio-schedule.json',text,MimeType.PLAIN_TEXT).getId())}
function scheduleDay_(d){return new Date(d+'T12:00:00Z')}
function scheduleISO_(d){return d.toISOString().slice(0,10)}
function scheduleMonth_(date,n){const d=scheduleDay_(date),day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+n);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,last));return scheduleISO_(d)}
function observationMinutes_(time){
  if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time||''))return NaN;
  const [hour,minute]=time.split(':').map(Number);
  return hour*60+minute;
}
function observationTime_(minutes){
  return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
}
function observationBellSlots_(saved=PropertiesService.getScriptProperties().getProperties()){
  const setups=new Map();
  return (date,protocol)=>{
    const month=Number(date.slice(5,7)),year=Number(date.slice(0,4))-(month<9?1:0),term=month>=9?'S1':'S2';
    const key='SCHEDULE|'+year+'|'+term;
    if(!setups.has(key))setups.set(key,readScheduleDraft_(saved,key).setup);
    const setup=setups.get(key);
    const day=setup.days.find(item=>Number(item.weekday)===scheduleDay_(date).getUTCDay());
    if(!day)return [];
    return schedulePeriods_(setup,day).flatMap(period=>protocol==='probation'
      ?[{time:observationTime_(period.start),durationMinutes:period.end-period.start,period:period.label}]
      :Array.from({length:Math.floor((period.end-period.start)/20)},(_,i)=>
        ({time:observationTime_(period.start+i*20),durationMinutes:20,period:period.label})));
  };
}
function observationDuration_(entry){
  return entry.durationMinutes||(entry.protocol==='tbo'?20:entry.protocol==='probation'?43:60);
}
function observationOverlaps_(entry,date,time,duration){
  if(entry.deleted||entry.status==='Cancelled'||entry.date!==date)return false;
  const from=observationMinutes_(entry.time),start=observationMinutes_(time);
  return from<start+duration&&start<from+observationDuration_(entry);
}
function observationSlot_(entry,date,time){
  if(date===entry.date&&time===(entry.time||''))return {durationMinutes:observationDuration_(entry),period:entry.period||''};
  const slots=observationBellSlots_()(date,entry.protocol);
  const slot=slots.find(candidate=>candidate.time===time);
  if(!slot)throw Error(entry.protocol==='probation'?'Choose the start of a full teaching period.':'Choose a 20-minute slot inside a teaching period.');
  return slot;
}
function scheduleRecommend_(teacher,protocol,start,end,observers,existing,slots=observationBellSlots_(),earliest=''){
  if(!studioDateValid_(start)||!start||!studioDateValid_(end)||end<start)throw Error('Enter a valid start and end date.');
  const first=+scheduleDay_(start),last=+scheduleDay_(end),day=86400000,count=3;
  if(protocol==='tbo'&&(last-first<120*day||last-first>366*day))throw Error('Choose a TBO year between 120 and 367 days.');
  const availableFirst=protocol==='tbo'&&earliest>start?+scheduleDay_(earliest):first;
  if(protocol==='tbo'&&last-availableFirst<2*day)throw Error('Choose a school year with enough time remaining for three TBOs.');
  const result=[];
  for(let i=0;i<count;i++){
    const low=protocol==='probation'?+scheduleDay_(scheduleMonth_(start,i)):availableFirst+Math.floor((last-availableFirst+day)*i/count/day)*day;
    const high=protocol==='probation'?+scheduleDay_(scheduleMonth_(start,i+1))-day:availableFirst+Math.floor((last-availableFirst+day)*(i+1)/count/day)*day-day;
    const mid=(low+high)/2,candidates=[];
    const bookings=existing.concat(result).filter(entry=>!entry.deleted&&entry.status!=='Cancelled');
    const loads=new Map(observers.map(observer=>[observer,bookings.filter(entry=>entry.observer===observer).length]));
    for(let date=low;date<=high;date+=day){
      const iso=scheduleISO_(new Date(date));
      if(iso<earliest)continue;
      const daily=bookings.filter(entry=>entry.date===iso);
      for(const slot of slots(iso,protocol)){
        const simultaneous=daily.filter(entry=>observationOverlaps_(entry,iso,slot.time,slot.durationMinutes));
        for(const observer of observers){
          if(simultaneous.some(entry=>entry.observer===observer||entry.teacherId===teacher.id))continue;
          const score=Math.abs(date-mid)/day+simultaneous.length*1000+daily.length*0.1+loads.get(observer)*0.15;
          candidates.push({...slot,date:iso,observer,score});
        }
      }
    }
    candidates.sort((a,b)=>a.score-b.score||a.date.localeCompare(b.date)||a.time.localeCompare(b.time)||a.observer.localeCompare(b.observer));
    const choice=candidates[0];
    if(!choice)throw Error('No available slot for observation '+(i+1)+' ('+scheduleISO_(new Date(low))+' to '+scheduleISO_(new Date(high))+'). Review the dates and observer availability.');
    const {score,...slot}=choice;
    result.push({...slot,id:Utilities.getUuid(),teacherId:teacher.id,teacher:teacher.name,protocol,cycleStart:start,cycleEnd:protocol==='probation'?scheduleMonth_(start,3):end,number:i+1,windowStart:scheduleISO_(new Date(low)),windowEnd:scheduleISO_(new Date(high)),status:'Planned',visitId:'',notes:''});
  }
  return result;
}
function scheduleRows_(){const sh=indexSheet_();return sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,4).getValues():[]}
function scheduleView_(s,user){
  const access=studioAccess_(),scope=studioScope_(user,access);
  const today=Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd');
  const records=new Map();
  for(const row of scheduleRows_()){
    try{records.set(row[0],studioIndexItem_(row));}catch(error){console.warn('Could not read observation index entry '+row[0]);}
  }
  const linked=new Set();
  const entries=s.entries.filter(e=>!e.deleted&&studioScopeAllows_(scope,e.teacherId)).map(e=>{
    const review=records.get(e.visitId);
    const linkedMissing=Boolean(e.visitId&&(!review||review.deleted||review.demoRemoved));
    if(e.visitId)linked.add(e.visitId);
    const probationDraft=e.protocol==='probation'&&review?.probation?.status!=='Complete';
    const probationComplete=e.protocol==='probation'&&review?.probation?.status==='Complete'&&!linkedMissing&&e.date<=today;
    const status=e.status==='Complete'&&(linkedMissing||probationDraft)?'Planned':e.status==='Planned'&&probationComplete?'Complete':e.status;
    return {...e,status,linkedMissing,probationDraft:Boolean(e.visitId&&!linkedMissing&&probationDraft),
      overdue:status==='Planned'&&e.date<today};
  });
  for(const review of records.values()){
    const {id,protocol,meta,probation}=review;
    if(!studioScopeAllows_(scope,meta.teacherId)||linked.has(id)||review.deleted||review.demoRemoved||review.demoBatch||protocol!=='probation'||
       probation?.status!=='Complete'||!studioDateValid_(meta.date)||meta.date>today)continue;
    entries.push({id:'history:'+id,visitId:id,teacherId:meta.teacherId,teacher:meta.teacher,protocol,date:meta.date,
      time:'',observer:'',status:'Complete',reviewOnly:true,notes:probation.reviewPurpose||''});
  }
  const registryId=PropertiesService.getScriptProperties().getProperty('STUDIO_TEACHERS_FILE');
  const registry=registryId?studioReadTeacherRegistry_(registryId):{teachers:[]};
  const divisions=scope?[scope.division]:STUDIO_DIVISIONS_;
  const observersByDivision=Object.fromEntries(divisions.filter(Boolean).map(division=>
    [division,studioObserversFor_(access,{schoolDivision:division},registry)]));
  return {revision:s.revision,demoSeeded:s.demoSeeded,entries,today,observersByDivision,
    observers:scope?(observersByDivision[scope.division]||[]):access.users.map(u=>u.email),
    isAdmin:access.users.some(u=>u.email===user&&u.role==='administrator')};
}
function scheduleDemoLifecycle_(action){const s=scheduleStore_();let changed=false;s.entries.forEach(e=>{if(e.demoBatch!==DEMO_BATCH)return;if(action==='remove'&&!e.deleted){e.deleted=true;e.demoRemoved=true;changed=true}if(action==='restore'&&e.demoRemoved){delete e.deleted;delete e.demoRemoved;changed=true}});if(changed)scheduleSave_(s)}
function scheduleRpc_(body,user){const lock=LockService.getScriptLock();if(body&&!lock.tryLock(10000))throw Error('Another observer is saving. Try again.');try{const s=scheduleStore_();if(!body)return {ok:true,data:scheduleView_(s,user)};if(JSON.stringify(body).length>30000)throw Error('Schedule update too large.');if(body.baseRevision!==s.revision)return {ok:false,error:'The schedule changed. Refresh it before saving.',conflict:true};const action=body.action,access=studioAccess_(),scope=studioScope_(user,access);
 if(body.id)studioAssertScope_(scope,s.entries.find(entry=>entry.id===body.id)?.teacherId);
 if(action==='seedDemo')return scheduleSeed_(s,user);
 if(action==='previewMove'||action==='reschedule'){
  const check=scheduleMoveCheck_(s,body);if(scope)check.conflicts=check.conflicts.map(item=>studioScopeAllows_(scope,s.entries.find(entry=>entry.id===item.id)?.teacherId)?item:{reason:item.reason,teacher:'Another school section',time:item.time});
  if(action==='previewMove')return {ok:true,data:check};
  if(check.conflicts.length)throw Error(check.conflicts.map(c=>c.reason+': '+c.teacher+' at '+c.time).join('. ')+'. Choose a free time.');
  if(check.outsideWindow&&body.acknowledgeWindow!==true)throw Error('This date is outside the required observation window. Review and explicitly acknowledge the warning.');
  if(!check.noChange){const e=check.entry;e.reschedules=(e.reschedules||[]).concat([{fromDate:e.date,fromTime:e.time,toDate:body.date,toTime:body.time,by:user,at:Date.now(),outsideWindow:check.outsideWindow}]).slice(-30);e.date=body.date;e.time=body.time;e.durationMinutes=check.durationMinutes;e.period=check.period;scheduleSave_(s);}
  return {ok:true,data:scheduleView_(s,user)};
 }

 if(action==='recommend'){
  studioAssertScope_(scope,body.teacherId);
  const teacher=studioTeacher_(body.teacherId),protocol=body.protocol;if(!['tbo','probation'].includes(protocol))throw Error('Choose a protocol.');const allowed=studioObserversFor_(access,teacher),observers=body.observers;if(!Array.isArray(observers)||!observers.length||observers.some(o=>!allowed.includes(o)))throw Error('Choose designated observers.');
  const end=protocol==='probation'?scheduleMonth_(body.start,3):body.end;if(s.entries.some(e=>!e.deleted&&e.status!=='Cancelled'&&e.teacherId===teacher.id&&e.protocol===protocol&&e.cycleStart<=end&&e.cycleEnd>=body.start))throw Error('This teacher already has an overlapping cycle. Edit the existing schedule.');
  const entries=scheduleRecommend_(teacher,protocol,body.start,end,[...new Set(observers)],s.entries,observationBellSlots_(),Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd'));if(body.preview)return {ok:true,data:{preview:entries,revision:s.revision}};if(demoIdentity_().ids.has(teacher.id))entries.forEach(e=>e.demoBatch=DEMO_BATCH);s.entries.push(...entries);
 }else{
  const e=s.entries.find(e=>e.id===body.id&&!e.deleted);if(!e)throw Error('Scheduled observation not found.');
  if(action==='remove'){e.deleted=true;}
  else if(action==='save'){
   if(!body.date||!studioDateValid_(body.date))throw Error('Choose a valid date.');
   const slot=observationSlot_(e,body.date,body.time);
   if(body.observer!==e.observer&&!studioObserversFor_(access,studioTeacher_(e.teacherId)).includes(body.observer))throw Error('Choose an observer in this school section or an administrator.');
   if(!['Planned','Complete','Cancelled'].includes(body.status))throw Error('Choose a valid status.');
   const linked=String(body.visitId||'').trim();if(linked){const row=scheduleRows_().find(r=>r[0]===linked);if(!row)throw Error('Linked observation not found.');const r=studioReadRecord_(row[1]);if(r.state.deletedVisit||r.state.meta.teacherId!==e.teacherId||(r.state.protocol||'tbo')!==e.protocol)throw Error('Choose an active observation for this teacher and protocol.');if(body.status==='Complete'&&e.protocol==='probation'&&r.state.probation.status!=='Complete')throw Error('Complete the probation form before completing this schedule item.');if(s.entries.some(x=>!x.deleted&&x.id!==e.id&&x.visitId===linked))throw Error('This observation is already linked to another schedule item.');}
   if(body.status==='Complete'&&(!linked||body.date>Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd')))throw Error('Completion requires a linked observation and a date no later than today.');
   if(body.status!=='Cancelled'&&(body.date!==e.date||body.time!==e.time||body.observer!==e.observer||e.status==='Cancelled')&&s.entries.some(x=>!x.deleted&&x.id!==e.id&&x.status!=='Cancelled'&&x.date===body.date&&observationOverlaps_(x,body.date,body.time,slot.durationMinutes)&&(x.observer===body.observer||x.teacherId===e.teacherId)))throw Error('The observer or teacher already has an observation at that time.');
   const moved=body.date!==e.date||body.time!==e.time, outside=!!(e.windowStart&&e.windowEnd&&(body.date<e.windowStart||body.date>e.windowEnd));
   if(moved&&body.status!=='Cancelled'&&outside&&body.acknowledgeWindow!==true)throw Error('This date is outside the required observation window. Acknowledge the warning before saving.');
   if(moved)e.reschedules=(e.reschedules||[]).concat([{fromDate:e.date,fromTime:e.time,toDate:body.date,toTime:body.time,by:user,at:Date.now(),outsideWindow:outside}]).slice(-30);
   Object.assign(e,{...slot,date:body.date,time:body.time,observer:body.observer,status:body.status,visitId:linked,notes:String(body.notes||'').slice(0,2000)});
  }else throw Error('Invalid schedule action.');
 }
 if(s.entries.length>6000)throw Error('Schedule limit reached.');scheduleSave_(s);return {ok:true,data:scheduleView_(s,user)};
 }finally{if(body)lock.releaseLock()}}
function scheduleSeed_(s,user){
 if(!studioAccess_().users.some(u=>u.email===user&&u.role==='administrator'))throw Error('Only administrators can prepare test schedules.');
 const props=PropertiesService.getScriptProperties(),mid=props.getProperty('STUDIO_DEMO_FILE');if(!mid)throw Error('Create the demonstration dataset in Admin first.');const mf=DriveApp.getFileById(mid),m=JSON.parse(mf.getBlob().getDataAsString('UTF-8'));if(m.status!=='ready')throw Error('Finish creating or restoring the test dataset first.');if(s.demoSeeded)return {ok:true,data:scheduleView_(s,user)};
 const observers=studioAccess_().users.map(u=>u.email),today=Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd'),year=Number(today.slice(0,4))-(Number(today.slice(5,7))<9?1:0),start=year+'-09-01',end=(year+1)+'-06-30',rows=scheduleRows_(),sh=indexSheet_(),folder=DriveApp.getFolderById(props.getProperty('TBO_FOLDER'));
 // Existing fictional evidence is retained and explicitly represented as completed history.
 const old=rows.map(r=>{try{return r[3]?JSON.parse(r[3]):studioSummary_(studioReadRecord_(r[1]).state,0,true)}catch(e){return null}}).filter(r=>r&&r.demoBatch===DEMO_BATCH&&!r.deleted);
 for(const r of old){if(s.entries.some(e=>e.visitId===r.id))continue;s.entries.push({id:'history-'+r.id,teacherId:r.meta.teacherId,teacher:r.meta.teacher,protocol:r.protocol,cycleStart:r.meta.date,cycleEnd:r.meta.date,number:0,date:r.meta.date,time:'09:00',observer:observers[0],status:'Complete',visitId:r.id,notes:'Historical test observation. Original date retained; observer assignment is illustrative.',demoBatch:DEMO_BATCH,historical:true})}
 let planned=[];for(let n=1;n<=20;n++){if(n===19)continue;const teacher=m.teachers[n-1];const entries=scheduleRecommend_(teacher,'tbo',start,end,observers,s.entries.concat(planned));entries.forEach(e=>{e.demoBatch=DEMO_BATCH;e.notes='TEST DATA — current-year demonstration schedule.';e.teacherNumber=n});planned.push(...entries)}
 if(m.schedulePlanned)planned=m.schedulePlanned;
 const past=planned.filter(e=>e.date<today).sort((a,b)=>b.date.localeCompare(a.date)||a.teacher.localeCompare(b.teacher));if(past.length<2)throw Error('The current cycle does not yet have two past-due visits. Prepare test dates manually.');const outstanding=new Set(past.slice(0,2).map(e=>e.id));m.schedulerExtra=m.schedulerExtra||[];m.schedulePlanned=planned;m.schedulerExtra=planned.filter(e=>e.date<=today&&!outstanding.has(e.id)).map(e=>({teacher:e.teacherNumber,protocol:'tbo',year:year-2021,visit:e.number-1,date:e.date}));m.created=demoPlan_().length+m.schedulerExtra.length+(m.schedulerCreatedIds||[]).length+(m.evidenceScenarioPlans||[]).length;mf.setContent(JSON.stringify(m));
 s.entries=s.entries.filter(e=>!m.schedulerExtra.some(p=>demoId_(p)===e.visitId));
 for(const e of planned){if(e.date>today||outstanding.has(e.id)){if(outstanding.has(e.id))e.notes='TEST DATA — intentionally outstanding. Follow up and reschedule.';continue;}const p={teacher:e.teacherNumber,protocol:'tbo',year:year-2021,visit:e.number-1,date:e.date};const id=demoId_(p);const found=rows.find(r=>r[0]===id);if(!found){const r=demoRecord_(p,m.teachers[p.teacher-1],m.templates,user);const f=folder.createFile('demo-visit-'+id+'.json',JSON.stringify(r),MimeType.PLAIN_TEXT);sh.appendRow([id,f.getId(),JSON.stringify(summary_(r)),studioIndexCache_(r)])}if(!m.schedulerExtra.some(x=>demoId_(x)===id))m.schedulerExtra.push(p);e.visitId=id;e.status='Complete';}
 m.created=demoPlan_().length+m.schedulerExtra.length+(m.schedulerCreatedIds||[]).length+(m.evidenceScenarioPlans||[]).length;mf.setContent(JSON.stringify(m));s.entries.push(...planned);s.demoSeeded=true;s.demoSeedDate=today;scheduleSave_(s);return {ok:true,data:scheduleView_(s,user)};
}
function scheduleStartCheck_(body){const s=scheduleStore_();if(s.revision!==body.scheduleBaseRevision)throw Error('The schedule changed. Refresh before starting this visit.');const e=s.entries.find(e=>e.id===body.scheduleEntryId&&!e.deleted);if(!e||e.status!=='Planned'||e.visitId)throw Error('This visit is already linked, completed or removed. Refresh the schedule.');if(e.teacherId!==body.teacherId||e.protocol!==body.protocol)throw Error('The scheduled teacher or protocol does not match.');return e;}
function scheduleLinkCreated_(e,id){const s=scheduleStore_(),item=s.entries.find(x=>x.id===e.id);item.visitId=id;if(e.demoBatch){const props=PropertiesService.getScriptProperties(),f=DriveApp.getFileById(props.getProperty('STUDIO_DEMO_FILE')),m=JSON.parse(f.getBlob().getDataAsString('UTF-8'));m.schedulerCreatedIds=m.schedulerCreatedIds||[];if(!m.schedulerCreatedIds.includes(id))m.schedulerCreatedIds.push(id);m.created=demoPlan_().length+(m.schedulerExtra||[]).length+m.schedulerCreatedIds.length+(m.evidenceScenarioPlans||[]).length;f.setContent(JSON.stringify(m))}scheduleSave_(s);}
function scheduleMoveCheck_(s,body){
 const e=s.entries.find(x=>x.id===body.id&&!x.deleted);if(!e||e.status!=='Planned')throw Error('Only planned observations can be rescheduled. Completed and cancelled visits keep their recorded dates.');
 if(!body.date||!studioDateValid_(body.date)||!body.time)throw Error('Choose a valid date and start time.');
 const slot=observationSlot_(e,body.date,body.time);
 const simultaneous=s.entries.filter(x=>x.id!==e.id&&observationOverlaps_(x,body.date,body.time,slot.durationMinutes));
 const conflicts=simultaneous.filter(x=>x.observer===e.observer||x.teacherId===e.teacherId).map(x=>({id:x.id,teacher:x.teacher,date:x.date,time:x.time,observer:x.observer,reason:x.observer===e.observer?'Observer Already Booked':'Teacher Already Booked'}));
 return {entry:e,durationMinutes:slot.durationMinutes,period:slot.period,conflicts,outsideWindow:!!(e.windowStart&&e.windowEnd&&(body.date<e.windowStart||body.date>e.windowEnd)),weekend:[5,6].includes(scheduleDay_(body.date).getUTCDay()),concurrent:simultaneous.length-conflicts.length,noChange:body.date===e.date&&body.time===e.time};
}


// Shared evidence references. Reviews point at entries, never rewrite them.
var ER_LABELS=['Development Needed','Secure Practice','Strength To Share','Not Enough Evidence'];
var ER_AREAS={domain1:['target','targetEvidence'],domain2:['rapport'],domain3:['management'],domain4:['wm','processing','learning'],domain5:['cooperative'],domain6:['questioning'],domain7:['assessment','feedback'],domain8:['differentiation'],domain9:['student']};
function erValue(v){return v&&typeof v==='object'&&!Array.isArray(v)&&'value'in v?v.value:v}
function erFilled(v){v=erValue(v);return typeof v==='boolean'?v:Array.isArray(v)?v.some(erFilled):v&&typeof v==='object'?Object.values(v).some(erFilled):String(v??'').trim()!==''}
function erEntries(s){const entries=[];for(const [id,e] of Object.entries(s.formRecords||{})){if(e.deleted)continue;const fields=Object.fromEntries(Object.entries(e.fields||{}).map(([k,v])=>[k,erValue(v)]));if(!Object.entries(fields).some(([k,v])=>!['timestamp','minutes','time'].includes(k)&&erFilled(v)))continue;entries.push({key:'form:'+id,type:e.type,content:fields,author:e.author||''})}for(const n of s.notes||[]){if(n.deleted||n.formRecordId||!erFilled([n.text,n.fields]))continue;entries.push({key:'note:'+n.id,type:n.kind==='bloom'?'questioning':n.kind==='learning'?'learning':n.domain||n.band,content:{text:n.text||'',fields:n.fields||{}},author:n.author||''})}return entries.map(e=>({...e,fingerprint:erFingerprint([e.type,e.content])}))}
function erFingerprint(value){const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;const text=JSON.stringify(canonical(value));let a=2166136261,b=5381;for(let i=0;i<text.length;i++){a=Math.imul(a^text.charCodeAt(i),16777619);b=Math.imul(b,33)^text.charCodeAt(i)}return (a>>>0).toString(16)+':'+(b>>>0).toString(16)+':'+text.length}
function erValid(s,review,domain){if(!review||review.removed)return false;const entries=erEntries(s);return review.teacherId===s.meta.teacherId&&review.date===s.meta.date&&review.domain===domain&&ER_LABELS.includes(review.classification)&&review.refs?.length>0&&review.refs.every(ref=>entries.some(e=>e.key===ref.key&&e.fingerprint===ref.fingerprint))}

// Uses the observation's normal revision and save transaction.
var erOriginalApply=applyOperation_;
applyOperation_=function(s,body,user,revision){
 if(body.op!=='evidenceReviewSave')return erOriginalApply(s,body,user,revision);
 if(body.baseRevision!==revision)return {error:'This observation changed. Reopen the evidence review before saving.',conflict:true};
 if((s.protocol||'tbo')!=='tbo'||s.deletedVisit)throw Error('Evidence reviews require an active TBO observation.');
 if(!s.meta.teacherId||!s.meta.date||!studioDateValid_(s.meta.date)||s.meta.date>Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd'))throw Error('Link a teacher and enter an observation date no later than today first.');
 const domain=PROBATION_SCHEMA.domains.find(d=>d.id===body.domain);if(!domain)throw Error('Choose a valid area.');
 const previous=s.evidenceReviews?.[domain.id]||null;let review;
 if(body.remove===true)review={removed:true,reviewedBy:user,reviewedAt:Date.now()};else{
 if(!ER_LABELS.includes(body.classification)||typeof body.rationale!=='string'||!body.rationale.trim()||body.rationale.length>4000)throw Error('Choose a conclusion and enter a rationale (up to 4,000 characters).');
 if(!Array.isArray(body.refs)||!body.refs.length||body.refs.length>20||new Set(body.refs).size!==body.refs.length)throw Error('Link between one and twenty evidence entries.');
 const entries=erEntries(s),refs=body.refs.map(key=>{const e=entries.find(x=>x.key===key);if(!e)throw Error('A linked entry was removed or is empty. Reopen the review.');return {key:e.key,fingerprint:e.fingerprint}});
 review={domain:domain.id,domainTitle:domain.title,classification:body.classification,rationale:body.rationale.trim(),refs,teacherId:s.meta.teacherId,date:s.meta.date,reviewedBy:user,reviewedAt:Date.now(),version:1};
 }
 s.evidenceReviews=s.evidenceReviews||{};s.evidenceReviews[domain.id]=review;s.history=s.history||[];s.history.push({at:Date.now(),by:user,op:'evidenceReview',detail:{domain:domain.id,previous,review}});return s;
};
function erSeedRpc_(body,user){
 if(!studioAccess_().users.some(u=>u.email===user&&u.role==='administrator'))throw Error('Only administrators can prepare test evidence reviews.');
 if(body?.action==='workflow')return workflowSeedDemo_(body,user);
 if(body?.action==='scenarios')return erScenarioRpc_(body,user);
 if(body?.action!=='seed')throw Error('Invalid test review action.');
 const lock=LockService.getScriptLock();if(!lock.tryLock(10000))throw Error('Another observer is saving. Try again.');
 try{const props=PropertiesService.getScriptProperties(),mid=props.getProperty('STUDIO_DEMO_FILE');if(!mid||JSON.parse(DriveApp.getFileById(mid).getBlob().getDataAsString('UTF-8')).status!=='ready')throw Error('Create or restore the test dataset first.');
 const today=Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd'),since=scheduleMonth_(today,-12),rows=scheduleRows_(),candidates=rows.map((row,i)=>({row,i,summary:JSON.parse(row[2])})).filter(x=>!x.summary.deleted&&x.summary.meta.date>=since&&x.summary.meta.date<=today),cursor=Number(body.cursor||0);if(!Number.isInteger(cursor)||cursor<0||cursor>candidates.length)throw Error('Invalid review batch cursor.');let added=0;
 for(const x of candidates.slice(cursor,cursor+10)){const record=studioReadRecord_(x.row[1]),s=record.state;if(s.demoBatch!==DEMO_BATCH||(s.protocol||'tbo')!=='tbo'||s.deletedVisit||s.workflow?.stage==='Closed')continue;
 const n=Number(/Test Teacher (\d+)/.exec(s.meta.teacher||'')?.[1]);if(!n)continue;
 const year=Number(s.meta.date.slice(0,4))-(Number(s.meta.date.slice(5,7))<8?1:0),level=demoLevel_(n,year-2021+2,1),entries=erEntries(s);let changed=false;s.evidenceReviews=s.evidenceReviews||{};
 for(const domain of PROBATION_SCHEMA.domains){if(s.evidenceReviews[domain.id])continue;const linked=entries.filter(e=>ER_AREAS[domain.id].includes(e.type));if(!linked.length)continue;
 // Explicit fictional interpretation of the generator's existing scenario, never an inference applied to real records.
 const colour=domain.id==='domain2'?1:level<2?0:level===2?1:2;
 const review={domain:domain.id,domainTitle:domain.title,classification:ER_LABELS[colour],rationale:'[TEST DATA — FICTIONAL EVIDENCE REVIEW] '+s.demoScenario+'. '+(domain.id==='domain2'?'The recorded personal greetings and acknowledgement of contributions illustrate secure relationships.':colour===0?'The linked entries describe emerging practice and an agreed need for support.':colour===1?'The linked entries illustrate secure practice in this fictional scenario.':'The linked entries illustrate strong practice to explore for peer learning.')+' Review the linked original entries; this demonstration interpretation is not a rating of a real teacher.',refs:linked.map(e=>({key:e.key,fingerprint:e.fingerprint})),teacherId:s.meta.teacherId,date:s.meta.date,reviewedBy:'TEST Evidence Review',reviewedAt:Date.now(),version:1,demoBatch:DEMO_BATCH};s.evidenceReviews[domain.id]=review;added++;changed=true;
 }
 if(changed){s.history.push({at:Date.now(),by:user,op:'demoEvidenceReview',detail:'Added clearly labelled fictional reviews; original observation entries retained.'});record.revision++;record.updatedAt=Date.now();DriveApp.getFileById(x.row[1]).setContent(JSON.stringify(record));indexSheet_().getRange(x.i+2,3,1,2).setValues([[JSON.stringify(summary_(record)),studioIndexCache_(record)]]);}
 }
 return {ok:true,data:{added,cursor:Math.min(cursor+10,candidates.length),total:candidates.length,done:cursor+10>=candidates.length}};
 }finally{lock.releaseLock()}
}
// Optional fictional follow-up visits: stored in the same demonstration lifecycle.
function erScenarioRecord_(p,teacher,templates,user){
 const record=demoRecord_({...p,protocol:'tbo',year:Number(p.date.slice(0,4))-2021,visit:p.visit},teacher,templates,user),s=record.state,label='[TEST DATA — FICTIONAL PD SCENARIO] ';
 s.demoScenario=p.teacher===3?'Sustained Classroom Management And Assessment Difficulty':p.teacher===6?'Sustained Assessment And Differentiation Difficulty':p.teacher===9?'Mixed Assessment Evidence / Improvement To Verify':'Mixed Classroom Management Evidence / Recent Setback';
 s.meta.className='TEST PD Follow-up '+(p.visit+1);s.meta.goal=label+s.demoScenario;s.meta.annualQuestion=label+'Which support and peer learning will improve the observed practice?';s.formRecords={};s.notes=[];s.evidenceReviews={};
 const colour=id=>id==='domain6'?2:(p.teacher===3&&['domain3','domain7'].includes(id)||p.teacher===6&&['domain7','domain8'].includes(id))?0:p.teacher===9&&id==='domain7'?(p.visit===0?0:1):p.teacher===12&&id==='domain3'?(p.visit===0?1:0):1;
 const form=(type,fields)=>{const id='pd-'+type;s.formRecords[id]={id,type,fields,author:'TEST Observer A',authorId:'demo-observer-a',createdAt:Date.now(),updatedAt:Date.now()}};
 form('target',{target:label+'Compare two methods and justify a choice.',successCriteria:true,exemplars:true,details:label+'Twenty of 24 learners explained the learning target and applied the displayed success criteria to a sample answer.'});
 form('student',{name:'TEST Student A',target:label+'I am comparing two methods and explaining my choice.',value:label+'It helps me justify a decision.',evidence:label+'I can check my answer against the criteria and explain one improvement.'});
 form('rapport',{strategy:'Active Listening',details:label+'Teacher greeted learners by name, listened to explanations and acknowledged different contributions respectfully.'});
 form('management',{strategy:'Choices',details:label+(colour('domain3')===0?'Transitions took five minutes. Nine learners waited for repeated instructions, four left their task, and the teacher did not check that the routine had been understood. Agree modelling and rehearsal of one clear transition routine.':'All groups followed the displayed transition routine within one minute. The teacher checked readiness and corrected a misunderstanding promptly.')});
 form('wm',{principle:'Demonstration/Modeling',details:label+'Instructions were chunked into two steps, with a worked example visible while learners began.'});
 form('processing',{minutes:'6',details:label+'Learners retrieved the previous method, compared explanations and corrected a misconception after checking the example.'});
 form('cooperative',{structure:'Pair Share',frequency:'2',details:label+'Both partners rehearsed an explanation and independently recorded an answer. Participation and individual accountability were checked.',piesP:true,piesI:true,piesE:true,piesS:true});
 form('assessment',{strategy:'Exit Slips',who:'Teacher',details:label+(colour('domain7')===0?'The teacher checked only two volunteers. Exit slips showed 11 of 24 learners still held the same misconception; the next task was unchanged and no follow-up check was made. Agree all-learner response checks and a response plan.':'The teacher checked all 24 exit slips, identified four misconceptions, regrouped those learners and checked a second response. Twenty learners justified a correct method independently.')});
 form('feedback',{instructional:true,instructionalStrategy:'Conferring',feedbackInstructional:label+(colour('domain7')===0?'Feedback was “try harder” or “add detail”, without a criterion or example. Six sampled learners could not describe their next step.':'Feedback named the criterion and requested one justified revision. Learners explained what they changed and why.')});
 form('differentiation',{intentional:true,process:true,readiness:true,representation:true,details:label+(colour('domain8')===0?'The same dense text and task were issued to everyone. Seven learners could not begin; the teacher repeated the directions but offered no scaffold or check of access. Agree a worked example and a short focus-group check.':'A worked example and vocabulary scaffold enabled the focus group to begin; the teacher checked access while other learners compared alternative solutions.')});
 s.notes.push({id:s.id+'-bloom',kind:'bloom',band:'evaluate',text:label+'Which method is more convincing, and what evidence would change your judgement?',fields:{thinkTime:'30 seconds then paired rehearsal',respondents:'whole class',activity:label+'Twenty-three learners justified and compared methods. Learners challenged counterexamples, revised an explanation and transferred the reasoning to a new problem.'},author:'TEST Observer B',authorId:'demo-observer-b',version:0});
 s.notes.push({id:s.id+'-learning',kind:'learning',band:'doing',mode:'doing',text:label+'Learners applied a method and revised their explanation after retrieval and paired feedback.',fields:{duration:'12 minutes'},author:'TEST Observer B',authorId:'demo-observer-b',version:0});
 s.reflections={goalProgress:label+s.demoScenario+'. Follow-up '+(p.visit+1)+'. Evidence is deliberately varied by area: questioning remains a strength while the named focus requires support or further review.',next:label+(p.teacher===9||p.teacher===12?'Review the contrasting findings in the next visit before confirming a current judgement.':'Revisit the named difficulty after modelling and practice; collect responses from every learner.'),support:label+'Targeted coaching and peer observation, with the linked evidence reviewed at the next meeting.',additions:label+'Entirely fictional follow-up for testing red flags, mixed evidence and PD recommendations.'};
 const entries=erEntries(s);for(const d of PROBATION_SCHEMA.domains){const refs=entries.filter(e=>ER_AREAS[d.id].includes(e.type)).map(e=>({key:e.key,fingerprint:e.fingerprint}));s.evidenceReviews[d.id]={domain:d.id,domainTitle:d.title,classification:ER_LABELS[colour(d.id)],rationale:label+(colour(d.id)===0?'The linked evidence identifies a repeated difficulty and a specific support need.':colour(d.id)===2?'Independent justification, challenge and transfer provide a concrete strength for peer learning.':'The linked evidence demonstrates secure practice in this visit.')+' '+s.demoScenario+'; visit '+(p.visit+1)+'.',refs,teacherId:s.meta.teacherId,date:s.meta.date,reviewedBy:'TEST Evidence Review',reviewedAt:Date.now(),version:1,demoBatch:DEMO_BATCH};}
 s.history=[{at:Date.now(),by:user,op:'demoPdScenario',detail:label+s.demoScenario}];return record;
}
function erScenarioRpc_(body,user){
 if(!studioAccess_().users.some(u=>u.email===user&&u.role==='administrator'))throw Error('Only administrators can add test scenarios.');const lock=LockService.getScriptLock();if(!lock.tryLock(10000))throw Error('Another update is saving. Try again.');
 try{const props=PropertiesService.getScriptProperties(),id=props.getProperty('STUDIO_DEMO_FILE');if(!id)throw Error('Prepare the test dataset first.');const file=DriveApp.getFileById(id),m=JSON.parse(file.getBlob().getDataAsString('UTF-8'));if(m.status!=='ready')throw Error('Finish creating or restoring the test dataset first.');
 if(!m.evidenceScenarioPlans){const today=Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd'),last=scheduleDay_(today);last.setUTCDate(last.getUTCDate()-1);while([5,6].includes(last.getUTCDay()))last.setUTCDate(last.getUTCDate()-1);const first=new Date(last);first.setUTCDate(first.getUTCDate()-3);while([5,6].includes(first.getUTCDay()))first.setUTCDate(first.getUTCDate()-1);m.evidenceScenarioPlans=[3,6,9,12].flatMap((teacher,i)=>[0,1].map(visit=>({id:'de202126-0000-4000-9000-'+String(teacher).padStart(2,'0')+'8'+String(visit).padStart(9,'0'),teacher,visit,protocol:'tbo',date:scheduleISO_(visit?last:first),time:String(9+i).padStart(2,'0')+':00'})));m.created=demoPlan_().length+(m.schedulerExtra||[]).length+(m.schedulerCreatedIds||[]).length+m.evidenceScenarioPlans.length;file.setContent(JSON.stringify(m));}
 const cursor=Number(body.cursor||0);if(!Number.isInteger(cursor)||cursor<0||cursor>m.evidenceScenarioPlans.length)throw Error('Invalid batch cursor.');const rows=scheduleRows_(),folder=DriveApp.getFolderById(props.getProperty('TBO_FOLDER')),schedule=scheduleStore_();let added=0,changed=false;
 for(const p of m.evidenceScenarioPlans.slice(cursor,cursor+2)){const teacher=studioTeacher_(m.teachers.find(t=>t.name==='Test Teacher '+String(p.teacher).padStart(2,'0'))?.id),found=rows.find(r=>r[0]===p.id);let record;
 if(found){record=studioReadRecord_(found[1]);if(record.state.demoBatch!==DEMO_BATCH)throw Error('Unrelated observation has a matching ID. Nothing overwritten.');}
 else{const name='demo-pd-scenario-'+p.id+'.json',matches=folder.getFilesByName(name);let f;if(matches.hasNext()){f=matches.next();record=studioReadRecord_(f.getId());if(record.state.demoBatch!==DEMO_BATCH)throw Error('Unrelated file found.')}else{record=erScenarioRecord_(p,teacher,m.templates,user);f=folder.createFile(name,JSON.stringify(record),MimeType.PLAIN_TEXT)}indexSheet_().appendRow([p.id,f.getId(),JSON.stringify(summary_(record)),studioIndexCache_(record)]);added++;}
 if(!record.state.deletedVisit&&!schedule.entries.some(e=>e.visitId===p.id)){schedule.entries.push({id:'pd-schedule-'+p.id,teacherId:teacher.id,teacher:teacher.name,protocol:'tbo',date:p.date,time:p.time,observer:user,status:'Complete',visitId:p.id,notes:'[TEST DATA] Additional PD scenario follow-up; completed fictional observation.',demoBatch:DEMO_BATCH});changed=true;}
 }if(changed)scheduleSave_(schedule);return {ok:true,data:{added,cursor:Math.min(cursor+2,m.evidenceScenarioPlans.length),total:m.evidenceScenarioPlans.length,done:cursor+2>=m.evidenceScenarioPlans.length}};
 }finally{lock.releaseLock()}
}

function workflowStage_(s){return s.workflow?.stage||'Not Yet Tracked'}
var workflowApplyBefore_=applyOperation_;
applyOperation_=function(s,body,user,revision){
 const stage=workflowStage_(s);
 if(body.op==='observationNoticeComment'){
  if(s.deletedVisit)throw Error('Restore the observation before editing.');
  if(body.baseRevision!==revision)return {error:'This observation changed. Refresh and try again.',conflict:true};
  if(typeof body.value!=='string'||body.value.length>5000)throw Error('Keep the comment within 5,000 characters.');
  const previous=s.meta.observationNoticeComment||'';s.meta.observationNoticeComment=body.value;
  s.history=s.history||[];s.history.push({at:Date.now(),by:user,op:'observationNoticeComment',detail:{from:previous,to:body.value}});
  return s;
 }
 if(body.op==='observationNotice'){
  if(s.deletedVisit)throw Error('Restore the observation before editing.');
  if(body.baseRevision!==revision)return {error:'This observation changed. Refresh and try again.',conflict:true};
  if(!['','Announced','Unannounced'].includes(body.value))throw Error('Choose Announced or Unannounced.');
  const previous=s.meta.observationNotice||'';s.meta.observationNotice=body.value;
  s.history=s.history||[];s.history.push({at:Date.now(),by:user,op:'observationNotice',detail:{from:previous,to:body.value}});
  return s;
 }

 if(body.op==='workflowChange'){
  if(body.baseRevision!==revision)return {error:'This observation changed. Refresh its status before trying again.',conflict:true};
  if(s.deletedVisit)throw Error('Restore the observation before changing its status.');
  const next=body.stage,forward={'Not Yet Tracked':'In Progress','In Progress':'Ready For Reflection','Ready For Reflection':'Reflection Complete','Reflection Complete':'Closed'},reason=String(body.reason||'').trim();
  const reopen=next==='In Progress'&&stage!=='Not Yet Tracked'&&stage!=='In Progress';
  if(!reopen&&forward[stage]!==next)throw Error('Choose the next lifecycle step.');
  if(reopen&&(reason.length<3||reason.length>1000))throw Error('Enter a reason for reopening (3–1,000 characters).');
  if(next==='Ready For Reflection'){
   if(!s.meta.teacherId||!s.meta.date||!studioDateValid_(s.meta.date)||s.meta.date>Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd'))throw Error('Link a teacher and enter an observation date no later than today.');
   if(s.protocol==='probation'&&s.probation?.status!=='Complete')throw Error('Complete the probation review before marking it ready for reflection.');
   if(s.protocol!=='probation'&&!erEntries(s).length)throw Error('Record observation evidence before marking it ready for reflection.');
  }
  if(next==='Reflection Complete'&&body.confirmReflection!==true)throw Error('Confirm that the reflection conversation has taken place.');
  if(next==='Closed'){
   if(s.protocol==='probation'&&s.probation?.status!=='Complete')throw Error('Mark the probation form complete before closing the observation.');
   const timers=[s.timer,...Object.values(s.reflectionTimers||{}),...Object.values(s.rowReflectionTimers||{}).flatMap(rows=>Object.values(rows||{}))];
   if(timers.some(t=>t?.running))throw Error('Stop all observers’ running timers before closing this observation.');
  }
  s.workflow={...(s.workflow||{}),stage:next,updatedAt:Date.now(),updatedBy:user};
  s.history=s.history||[];s.history.push({at:Date.now(),by:user,op:'workflowChange',detail:{from:stage,to:next,reason:reopen?reason:'',reflectionConfirmed:next==='Reflection Complete'}});return s;
 }
 if(stage==='Closed'&&!['visitDelete','visitRestore','presence','consolidateEntries'].includes(body.op))throw Error('This observation is closed. Reopen it with a reason before editing.');
 if(stage==='Closed'&&['presence','consolidateEntries'].includes(body.op))return s;
 return workflowApplyBefore_(s,body,user,revision);
};
function workflowSyncSchedule_(record){
 const state=record.state;
 if(state.protocol==='probation'?state.probation?.status!=='Complete':!['Ready For Reflection','Reflection Complete','Closed'].includes(state.workflow?.stage))return '';
 try{const schedule=scheduleStore_(),today=Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd');let changed=false,future=false;
 for(const e of schedule.entries){if(e.deleted||e.visitId!==record.state.id||e.status!=='Planned')continue;if(e.date>today){future=true;continue}e.status='Complete';e.completedByWorkflow=true;changed=true;}
 if(changed)scheduleSave_(schedule);return future?'The observation status was saved. Its future-dated schedule entry still needs reviewing.':'';
 }catch(e){return 'Observation status saved, but its schedule could not be updated. Refresh Scheduler and review the linked appointment.'}
}
function workflowSeedDemo_(body,user){
 if(!studioAccess_().users.some(u=>u.email===user&&u.role==='administrator'))throw Error('Only administrators can prepare test lifecycle examples.');
 const lock=LockService.getScriptLock();if(!lock.tryLock(10000))throw Error('Another update is saving. Try again.');
 try{const props=PropertiesService.getScriptProperties(),mid=props.getProperty('STUDIO_DEMO_FILE');if(!mid)throw Error('Create the test dataset first.');const mf=DriveApp.getFileById(mid),m=JSON.parse(mf.getBlob().getDataAsString('UTF-8'));if(m.status!=='ready')throw Error('Finish creating or restoring the test dataset first.');
 const rows=scheduleRows_(),today=Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd');
 if(!m.workflowDemoPlan){const candidates=rows.map(r=>{try{const s=r[3]?JSON.parse(r[3]):studioReadRecord_(r[1]).state;return {id:r[0],protocol:s.protocol||'tbo',date:s.meta.date,demoBatch:s.demoBatch,deleted:s.deleted||s.deletedVisit}}catch(e){return null}}).filter(s=>s&&s.demoBatch===DEMO_BATCH&&!s.deleted&&s.date<=today).sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));const active=candidates.filter(s=>s.protocol==='tbo').slice(0,9).concat(candidates.filter(s=>s.protocol==='probation').slice(0,3));const stages=['In Progress','Ready For Reflection','Reflection Complete'];m.workflowDemoPlan=candidates.map(s=>({id:s.id,stage:active.some(a=>a.id===s.id)?stages[active.findIndex(a=>a.id===s.id)%3]:'Closed'}));mf.setContent(JSON.stringify(m));}
 const cursor=Number(body.cursor||0);if(!Number.isInteger(cursor)||cursor<0||cursor>m.workflowDemoPlan.length)throw Error('Invalid batch cursor.');let changed=0,skipped=0;
 for(const plan of m.workflowDemoPlan.slice(cursor,cursor+20)){const index=rows.findIndex(r=>r[0]===plan.id);if(index<0){skipped++;continue}const record=JSON.parse(DriveApp.getFileById(rows[index][1]).getBlob().getDataAsString('UTF-8')),s=record.state;if(s.demoBatch!==DEMO_BATCH||s.deletedVisit||s.workflow){skipped++;continue}const timers=[s.timer,...Object.values(s.reflectionTimers||{}),...Object.values(s.rowReflectionTimers||{}).flatMap(r=>Object.values(r||{}))];if(plan.stage==='Closed'&&timers.some(t=>t?.running)){skipped++;continue}if(plan.stage!=='In Progress'&&((s.protocol==='probation'&&s.probation?.status!=='Complete')||(s.protocol!=='probation'&&!erEntries(s).length))){skipped++;continue}
 s.workflow={stage:plan.stage,updatedBy:user,updatedAt:Date.now(),demoBatch:DEMO_BATCH,fictional:true};s.history=s.history||[];s.history.push({at:Date.now(),by:user,op:'demoWorkflow',detail:{from:'Not Yet Tracked',to:plan.stage,note:'TEST DATA — fictional lifecycle example only; observation entries retained. No real reflection conversation asserted.'}});record.revision++;record.updatedAt=Date.now();DriveApp.getFileById(rows[index][1]).setContent(JSON.stringify(record));indexSheet_().getRange(index+2,3,1,2).setValues([[JSON.stringify(summary_(record)),studioIndexCache_(record)]]);changed++;}
 return {ok:true,data:{changed,skipped,cursor:Math.min(cursor+20,m.workflowDemoPlan.length),total:m.workflowDemoPlan.length,done:cursor+20>=m.workflowDemoPlan.length}};
 }finally{lock.releaseLock()}
}

// PD is stored separately: no observation evidence is rewritten.
function pdevStore_(){const id=PropertiesService.getScriptProperties().getProperty('STUDIO_PD');return id?JSON.parse(DriveApp.getFileById(id).getBlob().getDataAsString('UTF-8')):{revision:0,sessions:[]}}
function pdevSave_(s){s.revision++;const p=PropertiesService.getScriptProperties(),id=p.getProperty('STUDIO_PD'),text=JSON.stringify(s);if(text.length>1800000)throw Error('PD storage is full. Export and archive before adding more.');if(id)DriveApp.getFileById(id).setContent(text);else p.setProperty('STUDIO_PD',DriveApp.getFolderById(p.getProperty('TBO_FOLDER')).createFile('studio-pd.json',text,MimeType.PLAIN_TEXT).getId())}
function pdevView_(s){return {...s,sessions:s.sessions.filter(e=>!e.deleted),removedSessions:s.sessions.filter(e=>e.deleted&&!e.demoRemoved)}}
function pdevDemoTeacherIds_(){const id=PropertiesService.getScriptProperties().getProperty('STUDIO_DEMO_FILE');return id?JSON.parse(DriveApp.getFileById(id).getBlob().getDataAsString('UTF-8')).teachers.map(t=>t.id):[]}
function pdevTeachers_(){const id=PropertiesService.getScriptProperties().getProperty('STUDIO_TEACHERS_FILE');return id?JSON.parse(DriveApp.getFileById(id).getBlob().getDataAsString('UTF-8')).teachers:[]}
function pdevConflicts_(e,s){const min=t=>Number(t.slice(0,2))*60+Number(t.slice(3)),overlap=x=>x.date===e.date&&min(x.time)<min(e.endTime)&&(x.endTime?min(x.endTime):min(x.time)+observationDuration_(x))>min(e.time);if(e.status==='Cancelled')return [];const ids=e.participants.map(p=>p.teacherId);return s.sessions.filter(x=>!x.deleted&&x.id!==e.id&&x.status!=='Cancelled'&&overlap(x)&&(x.facilitator.toLowerCase()===e.facilitator.toLowerCase()||x.participants.some(p=>ids.includes(p.teacherId)))).map(x=>'PD: '+x.title+' ('+x.date+' '+x.time+')').concat(scheduleStore_().entries.filter(x=>!x.deleted&&x.status!=='Cancelled'&&overlap(x)&&(ids.includes(x.teacherId)||x.observer.toLowerCase()===e.facilitator.toLowerCase())).map(x=>'Observation: '+x.teacher+' ('+x.time+')'))}
function pdevClean_(v,old){
 if(!v||typeof v!=='object')throw Error('Enter PD details.');const str=(key,max=2000)=>{const t=String(v[key]||'').trim();if(t.length>max)throw Error(key+' is too long.');return t};
 const e={id:old?.id||Utilities.getUuid(),title:str('title',250),domain:str('domain',30),outcome:str('outcome'),deliverable:str('deliverable'),facilitator:str('facilitator',250),location:str('location',500),resources:str('resources'),date:str('date',10),time:str('time',5),endTime:str('endTime',5),reviewDate:str('reviewDate',10),status:str('status',30)};
 if(!e.title||!e.outcome||!e.deliverable||!e.facilitator||!PROBATION_SCHEMA.domains.some(d=>d.id===e.domain))throw Error('Title, observation area, intended outcome, deliverable and facilitator are required.');
 if(!e.date||!studioDateValid_(e.date)||!e.reviewDate||!studioDateValid_(e.reviewDate)||e.reviewDate<e.date||![e.time,e.endTime].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t))||e.endTime<=e.time)throw Error('Enter a valid date, end time after start time, and follow-up date on or after the session.');
 const today=Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd');if(!['Planned','Delivered','Cancelled'].includes(e.status)||e.status==='Delivered'&&e.date>today)throw Error('A future session cannot be marked delivered.');
 if(!Array.isArray(v.participants)||!v.participants.length||v.participants.length>500)throw Error('Choose at least one participant (maximum 500).');const teachers=pdevTeachers_();const seen=new Set();e.participants=v.participants.map(p=>{const t=teachers.find(t=>t.id===p.teacherId);if(!t||seen.has(t.id)||t.archived&&!old?.participants.some(x=>x.teacherId===t.id))throw Error('Choose distinct active teacher profiles.');seen.add(t.id);if(!['Not Recorded','Attended','Partial','Absent','Excused'].includes(p.attendance)||!['Not Started','In Progress','Complete'].includes(p.deliverableStatus))throw Error('Choose valid attendance and deliverable statuses.');const minutes=Number(p.minutes||0),duration=(Number(e.endTime.slice(0,2))-Number(e.time.slice(0,2)))*60+Number(e.endTime.slice(3))-Number(e.time.slice(3));if(!Number.isInteger(minutes)||minutes<0||minutes>duration)throw Error('Attendance minutes must be within the session duration.');if(!['Attended','Partial'].includes(p.attendance)&&minutes)throw Error('Only attended or partial attendance can have minutes.');if(e.date>today&&(p.attendance!=='Not Recorded'||p.deliverableStatus!=='Not Started'))throw Error('Do not record attendance or completion for a future session.');const notes=String(p.notes||'');if(notes.length>3000)throw Error('Participant notes are too long.');return {teacherId:t.id,teacher:t.name,attendance:p.attendance,minutes,deliverableStatus:p.deliverableStatus,notes}});
 // Preserve cleanup identity even when a demonstration session is edited.
 const demoIds=pdevDemoTeacherIds_();if(e.participants.some(p=>demoIds.includes(p.teacherId))&&e.participants.some(p=>!demoIds.includes(p.teacherId)))throw Error('Keep test and real participants in separate PD sessions.');if(old?.demoRemovedParticipants)e.demoRemovedParticipants=old.demoRemovedParticipants;if(old?.demoBatch)e.demoBatch=old.demoBatch;else if(e.participants.every(p=>demoIds.includes(p.teacherId)))e.demoBatch=DEMO_BATCH;
 return e;
}
function pdevRpc_(body,user){const lock=LockService.getScriptLock();if(body&&!lock.tryLock(10000))throw Error('Another PD update is saving. Your draft is kept; retry.');try{const s=pdevStore_();if(!body)return {ok:true,data:pdevView_(s)};if(body.baseRevision!==s.revision)return {ok:false,conflict:true,error:'PD records changed. Close and reopen this session before retrying; your current inputs have not been saved.'};if(body.action==='seedDemo')return pdevSeed_(s,user);const old=s.sessions.find(e=>e.id===body.id&&(!e.deleted||body.action==='restore'));if(body.action==='restore'){if(!old||!old.deleted||old.demoRemoved)throw Error('Restore the test dataset through Admin if this session belongs to a removed batch.');delete old.deleted;old.updatedAt=Date.now();old.updatedBy=user;}else if(body.action==='remove'){if(!old)throw Error('PD session not found.');old.deleted=true;old.updatedBy=user;old.updatedAt=Date.now();}else if(body.action==='save'||body.action==='preview'){if(body.id&&!old)throw Error('PD session not found.');const e=pdevClean_(body.value,old),warnings=pdevConflicts_(e,s);if(body.action==='preview')return {ok:true,data:{warnings}};if(warnings.length&&!body.acknowledgeConflicts)return {ok:false,error:'Scheduling overlap: '+warnings.join('; ')+'. Acknowledge the overlap to save. Concurrent sessions are permitted.'};e.updatedBy=user;e.updatedAt=Date.now();e.history=(old?.history||[]).concat([{at:e.updatedAt,by:user,action:'save',overlaps:warnings}]).slice(-100);if(old)s.sessions[s.sessions.indexOf(old)]=e;else s.sessions.push(e);}else throw Error('Unknown PD action.');pdevSave_(s);return {ok:true,data:pdevView_(s)}}finally{if(body)lock.releaseLock()}}
function pdevDemoLifecycle_(action){const s=pdevStore_();let changed=false;for(const e of s.sessions){if(e.demoBatch!==DEMO_BATCH)continue;if(action==='remove'&&!e.deleted){e.deleted=true;e.demoRemoved=true;changed=true}if(action==='restore'&&e.demoRemoved){delete e.deleted;delete e.demoRemoved;changed=true}}if(changed)pdevSave_(s)}
function pdevSeed_(s,user){if(!studioAccess_().users.some(u=>u.email===user&&u.role==='administrator'))throw Error('Only administrators can add PD test data.');const manifestId=PropertiesService.getScriptProperties().getProperty('STUDIO_DEMO_FILE');if(!manifestId||JSON.parse(DriveApp.getFileById(manifestId).getBlob().getDataAsString('UTF-8')).status!=='ready')throw Error('Create or restore the test dataset first.');const demoIds=pdevDemoTeacherIds_(),ts=pdevTeachers_().filter(t=>demoIds.includes(t.id)&&!t.archived).sort((a,b)=>a.name.localeCompare(b.name));if(!ts.length)throw Error('Create or restore the test teacher dataset first.');const today=Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd');const plans=[['2024-10-01','domain7','Assessment And Feedback'],['2025-02-01','domain6','Questioning And Thinking'],['2025-10-01','domain7','Assessment Follow-Through'],['2026-09-01','domain7','Responsive Assessment'],['2026-09-01','domain4','Retrieval And Processing'],['2026-10-15','domain7','Assessment Coaching Follow-Up'],[scheduleISO_(new Date(+scheduleDay_(today)+7*86400000)),'domain8','Adaptive Practice Workshop']];plans.push(['2021-09-20','domain7','Early Career Assessment Coaching']);const recent=scheduleRows_().map(r=>JSON.parse(r[2])).filter(r=>r.meta?.teacher==='Test Teacher 09'&&r.meta.date<=today&&r.meta.date>='2026-09-01').map(r=>r.meta.date).sort();if(recent.length>=2){const first=recent[recent.length-2],last=recent[recent.length-1];if(last>scheduleISO_(new Date(+scheduleDay_(first)+86400000)))plans.push([scheduleISO_(new Date(+scheduleDay_(first)+86400000)),'domain7','Targeted Assessment Review']);}let added=0;plans.forEach(([date,domain,title],i)=>{const id='pd-demo-'+i;const existing=s.sessions.find(e=>e.id===id);if(existing&&(existing.deleted||existing.demoBatch!==DEMO_BATCH))return;const selected=ts.filter((t,n)=>i>=7?true:i===3||i===4?n<8:n%3===i%3);const future=date>today;if(existing){for(const t of selected){if(existing.participants.some(p=>p.teacherId===t.id))continue;existing.participants.push({teacherId:t.id,teacher:t.name,attendance:future?'Not Recorded':'Attended',minutes:future?0:60,deliverableStatus:future?'Not Started':'In Progress',notes:'TEST DATA — Included existing test profile; fictional attendance.'});added++}return;}s.sessions.push({id,title:'TEST DATA — '+title,domain,outcome:'TEST DATA — Use evidence of learning to adjust the next task and explain instructional choices.',deliverable:'TEST DATA — Annotated lesson example and a short review of student responses.',facilitator:'TEST Facilitator '+(i%2+1),location:'TEST Training Room '+(i%2+1),resources:'Fictional demonstration; attendance is not a real school record.',date,time:'14:00',endTime:'15:00',reviewDate:scheduleISO_(new Date(+scheduleDay_(date)+90*86400000)),status:future?'Planned':'Delivered',participants:selected.map((t,n)=>({teacherId:t.id,teacher:t.name,attendance:future?'Not Recorded':n%5===4?'Absent':n%4===3?'Partial':'Attended',minutes:future||n%5===4?0:n%4===3?30:60,deliverableStatus:future?'Not Started':n%3===0?'Complete':n%3===1?'In Progress':'Not Started',notes:'TEST DATA — Fictional attendance and deliverable example.'})),demoBatch:DEMO_BATCH,updatedBy:user,updatedAt:Date.now(),history:[]});added++});if(added)pdevSave_(s);return {ok:true,data:pdevView_(s)}}


// A single identity set follows test data across every creation and cleanup path.
function demoIdentity_(){
 const p=PropertiesService.getScriptProperties(),mid=p.getProperty('STUDIO_DEMO_FILE'),rid=p.getProperty('STUDIO_TEACHERS_FILE'),m=mid?JSON.parse(DriveApp.getFileById(mid).getBlob().getDataAsString('UTF-8')):null;
 const teachers=rid?JSON.parse(DriveApp.getFileById(rid).getBlob().getDataAsString('UTF-8')).teachers:[];
 const ids=new Set((m?.teachers||[]).map(t=>t.id));for(const t of teachers)if(t.demoBatch===DEMO_BATCH)ids.add(t.id);
 return {m,ids,teachers};
}
function demoIsObservation_(s,identity){return s.demoBatch===DEMO_BATCH||(identity.ids.has(s.meta?.teacherId)&&/^Test Teacher\s+\d+$/i.test(String(s.meta?.teacher||'').trim()))}
function demoTagTeacher_(state,teacher){if(teacher.demoBatch===DEMO_BATCH||demoIdentity_().ids.has(teacher.id)){state.demoBatch=DEMO_BATCH;}}
function demoLifecycleScan_(action,m,file,user){
 const identity=demoIdentity_(),rows=scheduleRows_(),working=action==='remove'?'removing':'restoring';
 if(m.status!==working||!m.cleanup){m.status=working;m.processed=0;m.cleanup={action,cursor:0,total:rows.length,changed:0,protected:0,startedAt:Date.now()};file.setContent(JSON.stringify(m))}
 const scan=m.cleanup;
 for(let n=0;scan.cursor<rows.length&&n<20;n++,scan.cursor++){
  const row=rows[scan.cursor],f=DriveApp.getFileById(row[1]),raw=f.getBlob().getDataAsString('UTF-8'),r=JSON.parse(raw),s=r.state;
  if(!demoIsObservation_(s,identity)){scan.protected++;continue}
  const before=JSON.stringify(r);s.demoBatch=DEMO_BATCH;
  if(action==='remove'&&!s.demoRemoved){s.demoWasDeleted=!!s.deletedVisit;s.demoRemoved=true;s.deletedVisit=true;s.visitDeletedAt=Date.now();s.visitDeletedBy=user;}
  if(action==='restore'&&s.demoRemoved){s.deletedVisit=!!s.demoWasDeleted;delete s.demoRemoved;delete s.demoWasDeleted;}
  if(before!==JSON.stringify(r)){r.revision++;r.updatedAt=Date.now();f.setContent(JSON.stringify(r));indexSheet_().getRange(scan.cursor+2,3,1,2).setValues([[JSON.stringify(summary_(r)),studioIndexCache_(r)]]);scan.changed++}
 }
 m.processed=scan.cursor;
 if(scan.cursor>=rows.length){
  const rid=PropertiesService.getScriptProperties().getProperty('STUDIO_TEACHERS_FILE');if(rid){const f=DriveApp.getFileById(rid),registry=JSON.parse(f.getBlob().getDataAsString('UTF-8'));let changed=false;for(const t of registry.teachers){if(!identity.ids.has(t.id))continue;const before=JSON.stringify(t);t.demoBatch=DEMO_BATCH;if(action==='remove'&&!t.demoArchived){t.demoWasArchived=!!t.archived;t.archived=true;t.demoArchived=true}if(action==='restore'&&t.demoArchived){t.archived=!!t.demoWasArchived;delete t.demoArchived;delete t.demoWasArchived}if(before!==JSON.stringify(t))changed=true}if(changed){registry.revision++;f.setContent(JSON.stringify(registry))}}
  const schedules=scheduleStore_();let sch=false;for(const e of schedules.entries){if(e.demoBatch!==DEMO_BATCH&&!identity.ids.has(e.teacherId))continue;const before=JSON.stringify(e);e.demoBatch=DEMO_BATCH;demoToggleItem_(e,action);if(before!==JSON.stringify(e))sch=true}if(sch)scheduleSave_(schedules);
  const pd=pdevStore_();let pc=false;for(const e of pd.sessions){const before=JSON.stringify(e),test=(e.participants||[]).filter(p=>identity.ids.has(p.teacherId)),real=(e.participants||[]).filter(p=>!identity.ids.has(p.teacherId));if(e.demoBatch===DEMO_BATCH&&!real.length||test.length&&!real.length){e.demoBatch=DEMO_BATCH;demoToggleItem_(e,action)}else if(action==='remove'&&test.length){e.demoRemovedParticipants=(e.demoRemovedParticipants||[]).concat(test);e.participants=real;}if(action==='restore'&&e.demoRemovedParticipants){e.participants=e.participants.concat(e.demoRemovedParticipants.filter(p=>!e.participants.some(x=>x.teacherId===p.teacherId)));delete e.demoRemovedParticipants}if(before!==JSON.stringify(e))pc=true}if(pc)pdevSave_(pd);
  m.status=action==='remove'?'removed':'ready';scan.completedAt=Date.now();
 }
 file.setContent(JSON.stringify(m));return {ok:true,data:{exists:true,status:m.status,total:scan.total,created:m.created,processed:scan.cursor,teacherCount:identity.ids.size,cleanup:scan}};
}
function demoToggleItem_(e,action){if(action==='remove'&&!e.demoRemoved){e.demoWasDeleted=!!e.deleted;e.deleted=true;e.demoRemoved=true}if(action==='restore'&&e.demoRemoved){e.deleted=!!e.demoWasDeleted;delete e.demoRemoved;delete e.demoWasDeleted}}

// Use only for exports/backups. Never apply to live form records or save requests.
function signatureFreeCopy_(value) {
 return JSON.parse(JSON.stringify(value, function(key, item) {
  if (/^signatureImage$/i.test(key)) return undefined;
  // History may contain previous image values or JSON-encoded snapshots.
  if (typeof item === 'string') return item.replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\r\n]+/gi, '[Image omitted from export]');
  return item;
 }));
}
function signatureFreeJson_(value) { return JSON.stringify(signatureFreeCopy_(value)); }

function shareSchoolUser_(){
 const email=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase();
 if(!email||email.split('@')[1]!==PropertiesService.getScriptProperties().getProperty('TBO_DOMAIN'))throw Error('Sign in with your school Google account.');
 return email;
}
function shareRecord_(id){
 if(!/^[a-zA-Z0-9_-]{1,150}$/.test(String(id||'')))throw Error('Invalid observation.');
 const match=studioFindVisit_(indexSheet_(),id);
 if(!match)throw Error('Observation unavailable.');
 const r=studioReadRecord_(match.fileId);if(r.state.deletedVisit||r.state.demoRemoved)throw Error('Observation unavailable.');return r;
}
function shareTeacher_(s){
 const id=PropertiesService.getScriptProperties().getProperty('STUDIO_TEACHERS_FILE');
 const reg=id?JSON.parse(DriveApp.getFileById(id).getBlob().getDataAsString()):{teachers:[]};
 return reg.teachers.find(t=>t.id===s.meta.teacherId&&!t.demoArchived)||null;
}
function shareUrl_(id,teacher){const url=STUDIO_PORTAL_URL;if(!url)throw Error('Deploy the Studio first.');return url+(id?'?'+(teacher?'shared':'visit')+'='+encodeURIComponent(id):'');}
function sharedObservation_(body){
 const user=shareSchoolUser_(),r=shareRecord_(body?.id),s=r.state,p=PropertiesService.getScriptProperties();
 const grants=JSON.parse(p.getProperty('STUDIO_SHARE:'+s.id)||'{}'),teacher=shareTeacher_(s);
 const designated=studioAccess_().users.some(u=>u.email===user);
 if(!designated&&!(grants[user]&&teacher&&String(teacher.email||'').trim().toLowerCase()===user))throw Error('This observation has not been shared with your account.');
 // Return only current form content, never audit history, source payloads or Studio data.
 const view={};for(const key of ['id','protocol','meta','probation','template','notes','formRecords','reflections','participants','teacherAcknowledgement','teacherSigning'])if(s[key]!==undefined)view[key]=s[key];
 return {ok:true,data:{observation:view,readOnly:true,revision:r.revision,canSign:!!(grants[user]?.sign&&teacher&&String(teacher.email||'').trim().toLowerCase()===user),today:Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd')}};
}
function studioSendInvite_(email,url,requestId,user,signing=false){
 if(!/^[a-zA-Z0-9_-]{12,100}$/.test(String(requestId||'')))throw Error('Refresh the invitation and try again.');
 const props=PropertiesService.getScriptProperties(),key='STUDIO_INVITE:'+email,prior=JSON.parse(props.getProperty(key)||'{}');
 if(prior.requestId===requestId){if(prior.status==='sent')return {sent:true,alreadySent:true};throw Error('This invitation may already have been sent. Check the recipient before sending another.');}
 if(prior.at&&Date.now()-prior.at<60000)throw Error('Wait one minute before sending another invitation to this user.');
 if(MailApp.getRemainingDailyQuota()<1)throw Error('Google’s daily email limit has been reached. Copy the link instead.');
 props.setProperty(key,JSON.stringify({requestId,status:'sending',at:Date.now()}));
 try{MailApp.sendEmail({to:email,subject:'Observation Studio invitation',body:(signing?'Please review this observation, then sign and date your teacher acknowledgement. Your observer will be notified when it is saved.\n\n':'')+'You have been invited to Observation Studio by '+user+'.\n\nOpen this link while signed in with '+email+':\n'+url+'\n\nAccess is restricted to your authorised account. Please keep this link private.',name:'Observation Studio'});}
 catch(e){throw Error('Email delivery could not be confirmed. Access is saved; check the recipient or copy the link.');}
 props.setProperty(key,JSON.stringify({requestId,status:'sent',at:Date.now()}));return {sent:true};
}
function studioSharing_(body,user){
 const lock=LockService.getScriptLock();if(!lock.tryLock(10000))throw Error('Another sharing update is saving. Try again.');
 try{
 const access=studioAccess_(),admin=access.users.some(u=>u.email===user&&u.role==='administrator');
 if(!access.users.some(u=>u.email===user))throw Error('Designated observer access required.');
 const action=body?.action;
 if(action==='inviteUser'){
  if(!admin)throw Error('Only administrators can invite Studio users.');
  const email=String(body.email||'').trim().toLowerCase();if(!access.users.some(u=>u.email===email))throw Error('Save the designated user first.');
  return {ok:true,data:studioSendInvite_(email,shareUrl_(),body.requestId,user)};
 }
 const r=shareRecord_(body?.id),s=r.state,t=shareTeacher_(s);
 studioAssertScope_(studioScope_(user,access),s.meta.teacherId);
 const observerRecipients=studioObserversFor_(access,t);
 const email=String(t?.email||'').trim().toLowerCase(),props=PropertiesService.getScriptProperties(),key='STUDIO_SHARE:'+s.id,grants=JSON.parse(props.getProperty(key)||'{}');
 if(action==='info')return {ok:true,data:{observerUrl:shareUrl_(s.id,false),teacherUrl:shareUrl_(s.id,true),teacherEmail:email,teacherShared:!!grants[email],signingRequested:!!grants[email]?.sign,recipients:observerRecipients}};
 if(action==='revokeTeacher'){props.deleteProperty(key);return {ok:true,data:{revoked:true}};}
 if(action==='inviteTeacher'||action==='inviteTeacherSign'){
  if(!/^[^\s@]+@[^\s@]+$/.test(email)||email.split('@')[1]!==props.getProperty('TBO_DOMAIN'))throw Error('An administrator must add the teacher’s school email to their Teacher Profile first.');
  if(body.email!==email)throw Error('The teacher email changed. Reopen Share and check it.');
  props.setProperty(key,JSON.stringify({[email]:{by:user,at:Date.now(),sign:action==='inviteTeacherSign'||!!grants[email]?.sign}}));
  return {ok:true,data:studioSendInvite_(email,shareUrl_(s.id,true),body.requestId,user,action==='inviteTeacherSign')};
 }
 if(action==='inviteObserver'){
  if(!observerRecipients.includes(body.email))throw Error('Choose an observer in this school section or an administrator.');
  return {ok:true,data:studioSendInvite_(body.email,shareUrl_(s.id,false),body.requestId,user)};
 }
 throw Error('Unknown sharing action.');
 }finally{lock.releaseLock();}
}

function checkStudioEmailSetup(){currentUser_();const quota=MailApp.getRemainingDailyQuota();console.log('Studio email permission is available. Remaining daily recipient quota: '+quota);return {ready:true,remaining:quota};}


function teacherSigningAccess_(id){
 const user=shareSchoolUser_(),r=shareRecord_(id),t=shareTeacher_(r.state),grants=JSON.parse(PropertiesService.getScriptProperties().getProperty('STUDIO_SHARE:'+id)||'{}');
 if(!t||String(t.email||'').trim().toLowerCase()!==user||!grants[user]?.sign)throw Error('A signing invitation for this observation is required for your school account.');
 return {user,r,t,grant:grants[user]};
}
function teacherSigningPersist_(r){
 const sh=indexSheet_(),rows=sh.getRange(2,1,sh.getLastRow()-1,3).getValues(),i=rows.findIndex(row=>row[0]===r.state.id);
 if(i<0)throw Error('Observation unavailable.');
 DriveApp.getFileById(rows[i][1]).setContent(JSON.stringify(r));
 sh.getRange(i+2,3,1,2).setValues([[JSON.stringify(summary_(r)),studioIndexCache_(r)]]);
}
function teacherSigningNotify_(r){
 const receipt=r.state.teacherSigning,n=receipt.notification;
 if(n.status==='created')return 'created';
 const store=studioNotificationStore_(),id=r.state.id+':'+receipt.requestId;
 if(!store.data.items.some(item=>item.id===id)){
  store.data.items.push({id,to:n.to,observationId:r.state.id,teacher:r.state.meta.teacher,protocol:r.state.protocol||'tbo',signedAt:receipt.at,date:receipt.date,read:false});
  studioNotificationSave_(store);
 }
 n.status='created';r.revision++;r.updatedAt=Date.now();teacherSigningPersist_(r);return 'created';
}
function studioNotificationStore_(){
 const props=PropertiesService.getScriptProperties(),id=props.getProperty('STUDIO_NOTIFICATIONS_FILE'),file=id?DriveApp.getFileById(id):null;
 return {file,data:file?JSON.parse(file.getBlob().getDataAsString()):{items:[]}};
}
function studioNotificationSave_(store){
 const text=JSON.stringify(store.data);
 if(store.file)store.file.setContent(text);else{const props=PropertiesService.getScriptProperties(),file=DriveApp.getFolderById(props.getProperty('TBO_FOLDER')).createFile('studio-notifications.json',text,MimeType.PLAIN_TEXT);props.setProperty('STUDIO_NOTIFICATIONS_FILE',file.getId());}
}
function studioNotifications_(body,user){
 const lock=LockService.getScriptLock();if(!lock.tryLock(10000))throw Error('Notifications are updating. Try again.');
 try{const store=studioNotificationStore_(),scope=studioScope_(user);
 if(body){if(body.action==='readAll'){if(!Array.isArray(body.ids)||body.ids.length>100||body.ids.some(id=>typeof id!=='string'))throw Error('Invalid notification selection.');const ids=new Set(body.ids);store.data.items.filter(n=>n.to===user&&ids.has(n.id)).forEach(n=>n.read=true);}else{if(body.action!=='read'||typeof body.id!=='string')throw Error('Invalid notification action.');const item=store.data.items.find(n=>n.id===body.id&&n.to===user);if(!item)throw Error('Notification unavailable.');item.read=true;}studioNotificationSave_(store);}
 const sh=indexSheet_(),rows=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,3).getValues():[],active=new Set(rows.filter(row=>{try{const summary=JSON.parse(row[2]);return !summary.deleted&&!summary.demoRemoved&&studioScopeAllows_(scope,summary.meta?.teacherId)}catch(e){return false}}).map(row=>row[0]));
 return {ok:true,data:{items:store.data.items.filter(n=>n.to===user&&active.has(n.observationId)).sort((a,b)=>Number(a.read)-Number(b.read)||b.signedAt-a.signedAt).slice(0,100)}};
 }finally{lock.releaseLock();}
}
function teacherSign_(body){
 if(!body||JSON.stringify(body).length>95000||Object.keys(body).some(k=>!['id','baseRevision','signature','date','signatureImage','confirmed','requestId','action'].includes(k)))throw Error('Invalid signing request.');
 const lock=LockService.getScriptLock();if(!lock.tryLock(10000))throw Error('Another update is saving. Please try again.');
 try{
 const {user,r,t,grant}=teacherSigningAccess_(body.id),s=r.state;
 if(body.action==='retryNotification'){
  if(!s.teacherSigning||s.teacherSigning.by!==user)throw Error('No saved acknowledgement to notify.');
  const notification=teacherSigningNotify_(r);return {ok:true,data:{saved:true,notification,revision:r.revision}};
 }
 if(!/^[a-zA-Z0-9_-]{12,100}$/.test(String(body.requestId||'')))throw Error('Refresh the signing form and try again.');
 if(s.teacherSigning?.requestId===body.requestId&&s.teacherSigning.by===user)return {ok:true,data:{saved:true,notification:teacherSigningNotify_(r),revision:r.revision}};
 if(body.baseRevision!==r.revision)return {ok:false,conflict:true,error:'The review has changed since you opened it. Refresh and review the latest version before signing. Your entered signature has not been submitted.'};
 const signature=String(body.signature||'').trim(),date=String(body.date||'');
 if(!signature||signature.length>500||body.confirmed!==true)throw Error('Enter your signature and confirm that you have reviewed this observation.');
 const parsed=new Date(date+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)throw Error('Enter a valid signing date.');
 if(date>Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd'))throw Error('The signing date cannot be in the future.');
 if(body.signatureImage!==undefined&&!validSignatureImage_(body.signatureImage))throw Error('Use a valid signature image within the size limit.');
 const existing=s.protocol==='probation'?s.probation?.acknowledgements?.[2]:s.teacherAcknowledgement;
 if(s.protocol==='probation'&&!existing)throw Error('Teacher acknowledgement field is unavailable.');
 const ack={...(existing||{}),name:t.name,signature,date};if(body.signatureImage!==undefined)ack.signatureImage=body.signatureImage;
 if(s.protocol==='probation')s.probation.acknowledgements[2]=ack;else s.teacherAcknowledgement=ack;
 const access=studioAccess_(),to=access.users.some(u=>u.email===grant.by)?grant.by:PropertiesService.getScriptProperties().getProperty('TBO_OWNER');
 s.teacherSigning={by:user,at:Date.now(),date,requestId:body.requestId,reviewRevision:r.revision,notification:{to,status:'pending'}};
 s.history=s.history||[];s.history.push({at:Date.now(),by:user,op:'teacherSigned',detail:'Teacher submitted their own signature and date using their school account. Observation evidence and workflow unchanged.'});
 r.revision++;r.updatedAt=Date.now();teacherSigningPersist_(r);
 let notification='pending';try{notification=teacherSigningNotify_(r)}catch(e){notification=r.state.teacherSigning.notification.status;}
 return {ok:true,data:{saved:true,notification,revision:r.revision}};
 }finally{lock.releaseLock();}
}


// Person links keep the Periodic Table staff ID and the existing Studio history ID.
function observationPersonLink(personId, teacherId) {
  const user = currentUser_();
  const admin = studioAccess_().users.some(item => item.email === user && item.role === 'administrator');
  if (typeof personId !== 'string' || !/^[a-zA-Z0-9:_-]{1,150}$/.test(personId))
    throw new Error('Open Observations from a People profile.');
  const props = PropertiesService.getScriptProperties();
  const key = 'STUDIO-PEOPLE-LINK|' + personId;
  if (teacherId === undefined || teacherId === null)
    return {teacherId:studioScopeAllows_(studioScope_(user),props.getProperty(key))?props.getProperty(key)||'':'',canLink:admin};
  if (!admin) throw new Error('Only Studio administrators can link staff records.');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const teacher = studioTeacher_(teacherId);
    const links = props.getProperties();
    if (links[key] && links[key] !== teacher.id)
      throw new Error('This staff record is already linked. Refresh to open its observations.');
    if (Object.entries(links).some(([other,id]) => other !== key && other.startsWith('STUDIO-PEOPLE-LINK|') && id === teacher.id))
      throw new Error('That Studio record is already linked to another staff member.');
    props.setProperty(key,teacher.id);
    return {teacherId:teacher.id,canLink:true};
  } finally {
    lock.releaseLock();
  }
}


function studioLinkedPerson(teacherId) {
  const user=currentUser_();
  if(!studioScopeAllows_(studioScope_(user),teacherId))return '';
  if (typeof teacherId !== 'string' || !teacherId || teacherId.length > 150) return '';
  const prefix = 'STUDIO-PEOPLE-LINK|';
  const match = Object.entries(PropertiesService.getScriptProperties().getProperties())
    .find(([key,id]) => key.startsWith(prefix) && id === teacherId);
  return match ? match[0].slice(prefix.length) : '';
}


/** Staff profile adapter. Studio remains the source of access, templates and records. */
function profileObservations(personId, draft) {
  const settings=PropertiesService.getScriptProperties().getProperties();
  const props={getProperty:key=>settings[key]??null};
  const access=studioAccess_(props),user=currentUser_(props,access);
  if(typeof personId!=='string'||!/^[a-zA-Z0-9:_-]{1,150}$/.test(personId))
    throw new Error('Open Observations from a People profile.');
  const link={
    teacherId:props.getProperty('STUDIO-PEOPLE-LINK|'+personId),
    canLink:access.users.some(item=>item.email===user&&item.role==='administrator')
  };
  if(!link.teacherId||!studioScopeAllows_(studioScope_(user,access),link.teacherId))return {linked:false,canLink:link.canLink};
  const registryId=props.getProperty('STUDIO_TEACHERS_FILE');
  const teacher=registryId?studioReadTeacherRegistry_(registryId).teachers.find(item=>item.id===link.teacherId&&!item.demoArchived):null;
  if(!teacher)throw new Error('The linked Studio record is unavailable.');
  if(draft){
    if(teacher.archived)throw new Error('This Studio record is archived.');
    if(!['tbo','probation'].includes(draft.type)||typeof draft.key!=='string'||
      typeof draft.subject!=='string'||draft.subject.length>500||!studioDateValid_(draft.date))
      throw new Error('Check the observation type, date and subject.');
    const body={teacherId:teacher.id,teacher:teacher.name,requireTeacher:true,protocol:draft.type,
      creationKey:draft.key,date:draft.date,subject:draft.subject.trim()||teacher.subject||''};
    if(draft.type==='probation'){
      const {schema,revision}=studioTemplates_().probation;
      body.templateRevision=revision;
      body.probation={startDate:'',observer:'',reviewPurpose:'',strengths:'',growth:'',actionPlan:'',recommendation:'',
        extensionDuration:'',newReviewDate:'',summaryComments:'',status:'Draft',
        domains:Object.fromEntries(schema.domains.map(domain=>[domain.id,{rating:'',evidence:'',followUp:''}])),
        acknowledgements:schema.acknowledgements.map(()=>({name:'',signature:'',date:''}))};
    }
    const result=rpc({path:'visits',body});
    if(!result.ok)throw new Error(result.error||'Could not start the observation.');
    return {id:result.data.id};
  }
  const sheet=SpreadsheetApp.openById(props.getProperty('TBO_INDEX')).getSheetByName('Visits');
  const count=Math.min(sheet.getLastRow()-1,2000);
  const rows=count>0?sheet.getRange(2,1,count,3).getValues():[];
  const matches=[];
  for(const [offset,row] of rows.entries()){
    try{
      const summary=JSON.parse(row[2]);
      if(summary.indexVersion===2&&summary.meta?.teacherId!==teacher.id)continue;
      const item=studioIndexItem_(row,summary);
      if(item.meta.teacherId!==teacher.id||item.deleted||item.demoRemoved)continue;
      matches.push({fileId:row[1],summary,record:{
        id:item.id,indexRow:offset+2,date:item.meta.date,subject:item.meta.subject,
        type:item.protocol==='probation'?'Probation review':'Trust Based Observation',
        status:item.workflow?.stage||'In Progress'
      }});
    }catch(_){}
  }
  matches.sort((a,b)=>b.record.date.localeCompare(a.record.date));
  const records=matches.map(match=>match.record);
  let prepared=null;
  if(records[0]?.status==='Closed'){
    try{
      prepared={visit:studioReadProfileMatch_(matches[0],teacher.id,user),
        access:{email:user,isAdmin:link.canLink}};
      if(prepared.visit.workflow?.stage!=='Closed')prepared=null;
    }catch(_){}
  }
  return {linked:true,archived:!!teacher.archived,subject:teacher.subject||'',records,
    prepared,today:Utilities.formatDate(new Date(),'Asia/Riyadh','yyyy-MM-dd')};
}


function scopedProfileObservationEditor(personId, visitId, request) {
  if(request?.path==='profile-bootstrap'&&request.body===undefined){
    const timings={};
    let phaseStart=Date.now();
    const mark=label=>{
      if(!request.measure)return;
      const now=Date.now();
      timings[label]=now-phaseStart;
      phaseStart=now;
    };
    const settings=PropertiesService.getScriptProperties().getProperties();
    const props={getProperty:key=>settings[key]??null};
    const access=studioAccess_(props),user=currentUser_(props,access);
    const teacherId=props.getProperty('STUDIO-PEOPLE-LINK|'+personId);
    if(!teacherId||typeof visitId!=='string'||!/^[a-f0-9-]{36}$/i.test(visitId))
      throw new Error('Choose an observation from this staff profile.');
    mark('Read access settings and staff link');
    const sheet=SpreadsheetApp.openById(props.getProperty('TBO_INDEX')).getSheetByName('Visits');
    mark('Open observation index');
    const visit=studioProfileVisit_(sheet,visitId,teacherId,user,request.indexRow,mark);
    const accessView={email:user,isAdmin:access.users.some(item=>item.email===user&&item.role==='administrator')};
    if(request.recordOnly===true)return {visit,access:accessView,...(request.measure?{timings}:{})};
    const html=HtmlService.createHtmlOutputFromFile('StudioIndex').getContent();
    const form=request.compressHtml===true
      ?{gzip:Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(html,'text/html','StudioIndex.html')).getBytes())}
      :{html};
    return {...form,visit,access:accessView};
  }
  const user=currentUser_();
  const teacherId=observationPersonLink(personId).teacherId;
  if(!teacherId||typeof visitId!=='string'||!/^[a-f0-9-]{36}$/i.test(visitId))
    throw new Error('Choose an observation from this staff profile.');
  const {path,body}=request||{};
  const sameVisit='visits/'+visitId;
  if(path!==('visits/'+visitId)&&path!=='join'&&path!=='export-visit'){
    const match=studioFindVisit_(indexSheet_(),visitId);
    if(!match||match.summary.meta?.teacherId!==teacherId||match.summary.deleted||match.summary.demoRemoved)
      throw new Error('This observation is unavailable for this staff member.');
  }
  if(!request)return HtmlService.createHtmlOutputFromFile('StudioIndex').getContent();
  if(body===undefined){
    if(path==='studio')return {ok:true,data:{records:[],warnings:[],total:0,truncated:false}};
    if(path==='administration')return {ok:true,data:{email:user,isAdmin:studioAccess_().users.some(item=>item.email===user&&item.role==='administrator')}};
    if(path==='teachers'){
      const data=studioManage_('teachers',undefined,user).data;
      return {ok:true,data:{teachers:data.teachers.filter(item=>item.id===teacherId),revision:data.revision,canManage:false}};
    }
    if(path==='templates')return rpc({path});
  }
  if(path===sameVisit){
    if(body&&['teacherLink','visitRestore','visitDelete','visitPurge'].includes(body.op))
      throw new Error('Manage the observation record in Observation Studio.');
    return rpc({path,body,knownRevision:request.knownRevision},teacherId);
  }
  if((path==='join'||path==='export-visit')&&body?.id===visitId)return rpc({path,body:{id:visitId}},teacherId);
  if(path==='guide-defaults')return rpc({path,body});
  if(path==='bootstrap'&&body===undefined){
    const result=rpc({path});
    if(result.ok)result.data.canImport=false;
    return result;
  }
  throw new Error('This action is available in the standalone Observation Studio.');
}


function periodicTableStudio(request) {
  const user=currentUser_();
  if(!request)return HtmlService.createHtmlOutputFromFile('StudioIndex').getContent();
  if(request.method==='studioLinkedPerson')return studioLinkedPerson(request.argument);
  if(request.method==='observationPersonLink')return observationPersonLink(request.argument?.personId,request.argument?.teacherId);
  if(request.method!=='rpc'||!request.argument||typeof request.argument.path!=='string')
    throw new Error('This Studio action is unavailable from the workspace.');
  const call=request.argument;
  if(['shared-observation','teacher-sign'].includes(call.path))
    throw new Error('Use the teacher’s private invitation link for that action.');
  if(call.path==='bootstrap'&&call.body===undefined){
    return {ok:true,data:{email:user,webAppUrl:'https://script.google.com/a/macros/bayanschool.edu.bh/s/AKfycby6A2JE_rovzL2Kv2UNuQQNuJpauX9dCdqcFyHO2fI_g2k5o_w74AU0okIBmL22jhrR/exec',
      domain:user.split('@')[1],canImport:user===PropertiesService.getScriptProperties().getProperty('TBO_OWNER')}};
  }
  return rpc(call);
}

function periodicTableStudioPermissions(change) {
  const user=currentUser_();
  const data=studioManage_('administration',undefined,user).data;
  if(!data.isAdmin)throw new Error('Only Studio administrators can manage observation access.');
  if(change){
    const result=studioManage_('administration',change,user);
    if(!result.ok)throw new Error(result.error);
    return {revision:result.data.revision,users:result.data.users};
  }
  const props=PropertiesService.getScriptProperties().getProperties();
  const prefix='STUDIO-PEOPLE-LINK|';
  const people=new Map(Object.entries(props).filter(([key])=>key.startsWith(prefix))
    .map(([key,id])=>[id,key.slice(prefix.length)]));
  const teachers=studioManage_('teachers',undefined,user).data.teachers;
  const matches=new Map();
  for(const teacher of teachers){
    const email=String(teacher.email||'').toLowerCase();
    if(!email||teacher.archived||!people.has(teacher.id))continue;
    if(matches.has(email))matches.set(email,'');
    else matches.set(email,people.get(teacher.id));
  }
  return {revision:data.revision,users:data.users.map(item=>({...item,personId:matches.get(item.email)||''}))};
}

/** General evidence files only. Signature images must never use this service. */
var STUDIO_UPLOAD_FOLDER_ID_='1X2VgCTc8ASLjGj17QuIwEdEGX_Xg4mdJ';
var STUDIO_UPLOAD_LIMIT_=5*1024*1024;
function uploadValidate_(f){
 const types={pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp'};
 if(!f||typeof f.name!=='string'||f.name.length>180||/[\\/\x00-\x1f]/.test(f.name))throw Error('Choose a file with a simple name of up to 180 characters.');
 const ext=f.name.split('.').pop().toLowerCase(),mime=types[ext];
 if(!mime||!f.name.includes('.'))throw Error('Supported formats: PDF, DOCX, JPEG, PNG and WebP. Maximum 5 MB per file.');
 if(typeof f.bytes!=='string'||!f.bytes.length||f.bytes.length>4*Math.ceil(STUDIO_UPLOAD_LIMIT_/3)||f.bytes.length%4||!/^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(f.bytes))throw Error('Choose a valid file up to 5 MB.');
 const bytes=Utilities.base64Decode(f.bytes),b=bytes.map(x=>(x+256)%256),at=(s,n=0)=>Array.from(s).every((c,i)=>b[n+i]===c.charCodeAt(0));
 if(!b.length||b.length>STUDIO_UPLOAD_LIMIT_)throw Error('Choose a file up to 5 MB.');
 const valid=ext==='pdf'?at('%PDF-'):ext==='png'?b.slice(0,8).join(',')==='137,80,78,71,13,10,26,10':ext==='jpg'||ext==='jpeg'?b[0]===255&&b[1]===216&&b[2]===255:ext==='webp'?at('RIFF')&&at('WEBP',8):at('PK\x03\x04');
 if(!valid)throw Error('The file contents do not match its extension. Choose a supported document or photo.');
 if(ext==='docx'){
  let parts;try{parts=Utilities.unzip(Utilities.newBlob(bytes,'application/zip','document.zip'));}catch(e){throw Error('Choose a valid DOCX document.');}
  if(!parts.some(p=>p.getName()==='word/document.xml')||!parts.some(p=>p.getName()==='[Content_Types].xml')||parts.some(p=>/vbaProject/i.test(p.getName())))throw Error('Choose a DOCX document without macros.');
 }
 const digest=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes).map(x=>('0'+((x+256)%256).toString(16)).slice(-2)).join('');
 return {name:f.name,mime,bytes,digest,size:bytes.length};
}
function uploadRecord_(id,user){
 const props=PropertiesService.getScriptProperties();
 if(id==='upload-harness'){
  if(user!==props.getProperty('TBO_OWNER')||!props.getProperty('STUDIO_UPLOAD_HARNESS_FILE'))throw Error('The administrator upload harness is not enabled.');
  const file=DriveApp.getFileById(props.getProperty('STUDIO_UPLOAD_HARNESS_FILE'));return {file,record:JSON.parse(file.getBlob().getDataAsString()),row:0};
 }
 if(!/^[a-f0-9-]{36}$/i.test(id||''))throw Error('Choose a saved observation.');
 const sheet=indexSheet_(),match=studioFindVisit_(sheet,id);
 if(!match)throw Error('Observation unavailable.');
 const file=DriveApp.getFileById(match.fileId);
 return {file,record:studioReadRecord_(match.fileId,file),sheet,row:match.row};
}
/** Browser endpoint. Same designated-observer authorisation as rpc; no teacher uploads. */
function studioUpload(request){
 let lock;try{
  const user=currentUser_();
  if(!request||!Number.isInteger(request.baseRevision)||!/^[-a-zA-Z0-9_]{16,80}$/.test(request.requestId||'')||request.purpose!=='observation-evidence')throw Error('Invalid evidence upload request. Signature images must use the existing signature control.');
  const f=uploadValidate_(request.file);
  lock=LockService.getScriptLock();if(!lock.tryLock(10000))throw Error('Another save is in progress. Your entries are kept; retry shortly.');
  const target=uploadRecord_(request.observationId,user),record=target.record,s=record.state;
  studioAssertScope_(studioScope_(user),s.meta.teacherId);
  if(s.deletedVisit||s.demoRemoved||workflowStage_(s)==='Closed')throw Error('This observation cannot be edited. Restore or reopen it first.');
  const folder=periodicUploadFolder_(STUDIO_UPLOAD_FOLDER_ID_);
  const hash=Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,user+'|'+request.observationId+'|'+request.requestId)).replace(/=+$/,'');
  const props=PropertiesService.getScriptProperties(),key='STUDIO_UPLOAD:'+hash;
  let journal=JSON.parse(props.getProperty(key)||'null');
  if(journal&&(journal.digest!==f.digest||journal.name!==f.name))throw Error('This request ID belongs to another file. Select a new file with a new request ID.');
  const prior=(s.attachments||[]).find(a=>a.requestKey===hash);
  if(!prior&&record.revision!==request.baseRevision)return {ok:false,conflict:true,error:'This observation changed. Keep your selected file, reload the latest record and retry with its revision.'};
  if (!journal) {
    journal={id:reservePortalUploadId_(),digest:f.digest,name:f.name};
    props.setProperty(key,JSON.stringify(journal));
  }
  const uploaded=writeVerifiedPortalUpload_(folder,journal.id,{...f,mimeType:f.mime},
    {studioRequest:hash,sha256:f.digest},()=>{
      props.setProperty(key,JSON.stringify({...journal,id:reservePortalUploadId_()}));
    });
  const attachment=prior||{...uploaded,requestKey:hash,uploadedBy:user,uploadedAt:Date.now()};
  if(!prior){s.attachments=(s.attachments||[]).concat([attachment]);record.revision++;record.updatedAt=Date.now();const serialised=JSON.stringify(record);if(serialised.length>2000000)throw Error('The observation is too large to add another file.');target.file.setContent(serialised);}
  // Repair index/cache on a retry after a successful record write and failed index write.
  if(target.row)target.sheet.getRange(target.row,3,1,2).setValues([[JSON.stringify(summary_(record)),studioIndexCache_(record)]]);
  return {ok:true,data:{attachment,revision:record.revision,alreadySaved:!!prior}};
 }catch(e){return {ok:false,error:String(e.message||e)};}finally{if(lock)lock.releaseLock();}
}

  return Object.freeze({periodicTableStudio,periodicTableStudioPermissions,scopedProfileObservationEditor,profileObservations,studioRebuildVisitIndex_,rpc,studioUpload,studioLinkedPerson,observationPersonLink});
})(portalStudioProperties_(PropertiesService.getScriptProperties()));

function portalObservationRuntime_(){
  return PortalObservation;
}

function rpc(request){
  return portalObservationRuntime_().rpc(request);
}

function observationPersonLink(personId,teacherId){
  return portalObservationRuntime_().observationPersonLink(personId,teacherId);
}

function studioLinkedPerson(teacherId){
  return portalObservationRuntime_().studioLinkedPerson(teacherId);
}

function studioUpload(request){
  return portalObservationRuntime_().studioUpload(request);
}

function rebuildObservationIndex(){
  const count=PortalObservation.studioRebuildVisitIndex_();
  console.log('Rebuilt '+count+' observation index rows. Original records were not changed.');
  return count;
}
