
const showUnlinkedStudioProfile=showProfiles;
let studioProfileRequest=0;
showProfiles=function(teacherId){
  const request=++studioProfileRequest;
  if(!teacherId)return showUnlinkedStudioProfile();
  google.script.run.withSuccessHandler(person=>{
    if(request!==studioProfileRequest)return;
    if(person)openPeopleObservations({person}).catch(error=>toast(error.message));
    else studioLoad({analysis:true,teacher:teacherId}).then(()=>{
      if(request===studioProfileRequest)showUnlinkedStudioProfile(teacherId);
    }).catch(error=>toast(error.message));
  }).withFailureHandler(error=>toast(error.message)).studioLinkedPerson(teacherId);
};
