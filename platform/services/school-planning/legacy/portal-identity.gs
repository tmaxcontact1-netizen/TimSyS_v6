function getProfileObservations(year, personId, draft) {
  profileObservationStaff_(year,personId);
  return portalObservationRuntime_().profileObservations(personId,draft||null);
}

function openProfileObservation(year,personId,visitId,request) {
  profileObservationStaff_(year,personId);
  return portalObservationRuntime_().scopedProfileObservationEditor(personId,visitId,request||null);
}

function runObservationWorkspace(request) {
  const email=String(Session.getActiveUser().getEmail()||'').toLowerCase();
  if(!email.endsWith('@bayanschool.edu.bh'))throw new Error('Sign in with your school account.');
  return portalObservationRuntime_().periodicTableStudio(request||null);
}

function getPortalPermissionDirectory(year) {
  const {store,config,admin}=reviewWorkflowAccess_();
  if(!admin)throw new Error('Only administrators can open Permissions.');
  const selected=allocationYear_(Number(year));
  const saved=store.getProperties();
  const state=schoolYearState_(selected,saved);
  const staff=state.teachers||[];
  const names=new Map(staff.map(person=>[person.id,person.name]));
  const leaders=new Set(Object.values(state.semesters||{}).flatMap(sections=>sections
    .filter(section=>section.id==='Subject Leader')
    .flatMap(section=>section.groups.flatMap(group=>group.assigned))));
  const principal=config.principal||'tim.maxwell@bayanschool.edu.bh';
  const administrators=new Set([principal,...(config.admins||[])]);
  let studio;
  try {studio=portalObservationRuntime_().periodicTableStudioPermissions(null);}
  catch(error){studio={users:[],error:error.message};}
  const studioUsers=new Map(studio.users.map(item=>[item.email,item]));
  const profileLinks=config.portalProfiles||{};
  const accounts=new Set([...administrators,...Object.keys(config.staff||{}),...Object.keys(profileLinks),...studioUsers.keys()]);
  const users=[...accounts].sort().map(email=>{
    const coverId=config.staff?.[email];
    const number=coverId?PUBLISHED_COVER_STAFF_IDS.indexOf(String(coverId)):-1;
    const mapped=number>=0?'staff:'+number:coverId;
    const paired=studioUsers.get(email);
    const personId=paired?.personId || (names.has(profileLinks[email])?profileLinks[email]:names.has(mapped)?mapped:'');
    return {email,personId,name:names.get(personId)||'',studioRole:paired?.role||'',
      portalRole:administrators.has(email)?'Administrator':leaders.has(personId)?'Subject Leader':'School account'};
  });
  return {users,staff:staff.map(({id,name})=>({id,name})),studioRevision:studio.revision,studioError:studio.error||'',canLink:principal===Session.getActiveUser().getEmail().toLowerCase()};
}

function updatePortalObservationPermission(change) {
  const {admin}=reviewWorkflowAccess_();
  if(!admin)throw new Error('Only administrators can manage permissions.');
  if(!change||!['save','remove'].includes(change.action))throw new Error('Choose a permission change.');
  portalObservationRuntime_().periodicTableStudioPermissions(change);
  return true;
}

function linkPortalPermissionProfile(year,account,personId) {
  const {store,principal}=reviewWorkflowAccess_();
  if(!principal)throw new Error('Only the principal can link school accounts to People profiles.');
  const email=String(account||'').trim().toLowerCase();
  if(!/^[a-z0-9._-]+@bayanschool\.edu\.bh$/.test(email))throw new Error('Enter a school email address.');
  return withCoverLock_(()=>{
    const config=JSON.parse(store.getProperty(REVIEW_WORKFLOW_CONFIG)||'{}');
    const staff=schoolYearState_(allocationYear_(Number(year)),store.getProperties()).teachers||[];
    if(!staff.some(person=>person.id===personId))throw new Error('Choose an existing staff profile.');
    const links=config.portalProfiles||{};
    if(Object.entries(links).some(([key,id])=>key!==email&&id===personId))
      throw new Error('This staff profile already has a school account.');
    links[email]=personId;
    store.setProperty(REVIEW_WORKFLOW_CONFIG,JSON.stringify({...config,portalProfiles:links}));
    return true;
  });
}
