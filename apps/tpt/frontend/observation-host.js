    function observationFrameBridge(visitId, channel, portalUrl, studioParameters={}){
      const pending=new Map();
      let nextId=0;
      const send=(kind,fields={})=>parent.postMessage({channel,kind,...fields},'*');
      function sessionData(){
        const values=Object.create(null);
        Object.defineProperties(values,{
          getItem:{value:key=>Object.hasOwn(values,key)?values[key]:null},
          setItem:{value:(key,value)=>{values[key]=String(value);}},
          removeItem:{value:key=>{delete values[key];}}
        });
        return values;
      }
      Object.defineProperty(window,'localStorage',{value:sessionData()});
      Object.defineProperty(window,'sessionStorage',{value:sessionData()});
      function runner(success,failure){
        return {
          withSuccessHandler:callback=>runner(callback,failure),
          withFailureHandler:callback=>runner(success,callback),
          rpc:request=>invoke('rpc',request),
          studioLinkedPerson:teacherId=>invoke('studioLinkedPerson',teacherId),
          observationPersonLink:(personId,teacherId)=>invoke('observationPersonLink',{personId,teacherId})
        };
        function invoke(method,argument){
          const id=++nextId;
          pending.set(id,{success,failure});
          send('rpc',{id,request:argument,method});
        };
      }
      document.addEventListener('click',event=>{
        const link=event.target.closest?.('a[href^="#"]');
        const target=link&&document.getElementById(link.getAttribute('href').slice(1));
        if(target){
          event.preventDefault();
          target.scrollIntoView({block:'start'});
          return;
        }
        const external=portalUrl&&event.target.closest?.('a[href]');
        if(!external)return;
        const destination=new URL(external.href), portal=new URL(portalUrl);
        if(destination.origin!==portal.origin||destination.pathname!==portal.pathname)return;
        const person=destination.searchParams.get('person');
        if(!person)return;
        event.preventDefault();
        send('staffProfile',{person});

      });
      window.google={script:{run:runner(),url:{
        getLocation:callback=>queueMicrotask(()=>{
          const parameter={...studioParameters,...(visitId?{visit:visitId}:{})};
          callback({parameter,parameters:Object.fromEntries(Object.entries(parameter).map(([key,value])=>[key,[value]])),hash:''});
        })
      },history:{replace:()=>{}}}};
      const studioRouteNames={Home:'home',Overview:'overview',Information:'insights',Scheduler:'scheduler',
        'Teacher Profiles':'profiles',Admin:'admin',Templates:'templates'};
      const studioButtons=()=>new Map([...document.querySelectorAll('.studio-header nav button')]
        .map(button=>[studioRouteNames[button.textContent.trim()]||button.dataset.studio,button])
        .filter(([key])=>Object.values(studioRouteNames).includes(key)));
      const studioBack=()=>document.querySelector('#studioPermanentBack button:not(:disabled)');
      const studioNotificationsButton=()=>document.querySelector('.studio-notification-button:not(:disabled)');
      if(portalUrl)document.addEventListener('DOMContentLoaded',()=>{
        let previous='', queued=false;
        const headings={
          'Observation Studio':'Observations','Overview Insights':'Observation trends',
          'Information Insights':'Teaching practice','Observation And PD Scheduler':'Observation and professional development schedule',
          'Teacher Profiles':'Observation history by teacher','Administration':'Observation settings'
        };
        const publish=()=>{
          queued=false;
          const heading=document.querySelector('.studio-page-title h1');
          const title=headings[heading?.textContent];
          if(title)heading.textContent=title;
          const testActions=['pdSeed','pdScenarios'].map(id=>document.getElementById(id)).filter(Boolean);
          if(testActions.length&&!document.querySelector('.observation-test-tools')){
            const tools=document.createElement('section');
            tools.className='observation-test-tools';
            const label=document.createElement('h2');
            label.textContent='Test data';
            const row=document.createElement('div');
            row.className='studio-toolbar';
            row.append(...testActions);
            tools.append(label,row);
            heading?.closest('main')?.append(tools);
          }
          const nav=[...studioButtons()].map(([key,button])=>({key,active:button.classList.contains('active')}));
          const back=Boolean(studioBack()), notifications=Boolean(studioNotificationsButton());
          const summary=JSON.stringify({nav,back,notifications});
          if(summary===previous)return;
          previous=summary;
          send('studioNavigation',{nav,back,notifications});
        };
        const update=()=>{
          if(queued)return;
          queued=true;
          requestAnimationFrame(publish);
        };
        new MutationObserver(update).observe(document.body,{subtree:true,childList:true,attributes:true,
          attributeFilter:['class','hidden','disabled']});
        update();
      });
      window.addEventListener('message',async event=>{
        if(event.source!==parent||event.data?.channel!==channel)return;
        const {kind,id,result,error,action}=event.data;
        if(portalUrl&&kind==='workspaceActive'){window.portalObservationActive=Boolean(event.data.active);return;}
        if(portalUrl&&(kind==='studioAction'||kind==='studioWarm')){
          const paths={scheduler:['scheduler'],overview:['studio-analysis'],insights:['studio-analysis','professional-development'],templates:['templates']};
          const selected=action==='back'?studioBack():action==='notifications'?studioNotificationsButton():studioButtons().get(action);
          if(selected&&!selected.disabled){
            for(const path of paths[action]||[])studioRead(path).catch(()=>{});
          }
          if(kind==='studioWarm')return;
          if(action==='notifications'){selected?.click();return;}
          try{
            if(selected&&!selected.disabled)await selected.onclick?.call(selected,new Event('click'));
          }finally{
            send('studioActionFinished',{action});
          }
          return;
        }
        if(kind==='response'){
          const call=pending.get(id);
          pending.delete(id);
          if(error)call?.failure?.(new Error(error));
          else call?.success?.(result);
        }
        if(kind==='saveAndClose'){
          try{
            if(document.querySelector('dialog[open]')){
              send('closeFailed',{error:'Finish or close the open form panel before returning.'});
              return;
            }
            const saved=typeof probationState!=='undefined'&&probationState?
              await saveProbation():typeof state!=='undefined'&&state?await flushDrafts():true;
            if(saved)send('savedAndClosed');
            else send('closeFailed',{error:'Resolve the pending edit before returning to the profile.'});
          }catch(error){send('closeFailed',{error:error.message});}
        }
      });
    }


    const permissionPage=element('section',undefined,'site-card portal-permissions');
    permissionPage.id='portal-permissions';
    permissionPage.hidden=true;
    byId('teacher-view').after(permissionPage);
    function openPortalPermissions(){
      permissionPage.replaceChildren(element('h2','Permissions','site-heading'));
      const status=element('p','Loading access records…','muted');
      status.setAttribute('role','status');
      permissionPage.append(status);
      google.script.run.withFailureHandler(error=>status.textContent=error.message)
        .withSuccessHandler(directory=>{
          status.textContent=directory.studioError||'School account access and Observation Studio roles are shown separately.';
          const table=workforceTable('Access by account',['School email','Staff profile','Portal role','Observation Studio',''],directory.users.map(user=>[
            user.email,user.name||'Not linked',user.portalRole,
            user.studioRole==='administrator'?'Administrator':user.studioRole==='observer'?'Observer':'No Studio role',''
          ]));
          for(const [index,row] of [...table.querySelectorAll('tbody tr')].entries()){
            const user=directory.users[index];
            if(user.name)linkReportFigure(row.cells[1],'Open '+user.name+' profile',()=>{
              siteGo('teachers');chooseSiteTeacher(user.personId);
            });
            if(directory.canLink&&!user.name)row.lastElementChild.append(pill('Link profile',false,()=>linkProfile(user)));
            if(!directory.studioError)row.lastElementChild.append(pill('Edit Studio access',false,()=>openEdit(user)));
          }
          if(!directory.studioError)permissionPage.append(pill('Add Studio user',false,()=>openEdit()));
          permissionPage.append(table);
          function linkProfile(user){
            const dialog=element('dialog');
            const form=element('form');
            const choices=element('select');choices.required=true;
            const taken=new Set(directory.users.filter(item=>item.personId).map(item=>item.personId));
            scheduleOptions(choices,[['','Choose a staff member'],...directory.staff
              .filter(person=>!taken.has(person.id)).map(person=>[person.id,person.name])],'');
            const label=element('label','Staff profile ');label.append(choices);
            const note=element('p','','muted');note.setAttribute('role','status');
            const submit=element('button','Link profile','pill');submit.type='submit';
            const controls=element('div',undefined,'choice');controls.append(submit,pill('Cancel',false,()=>dialog.close()));
            form.append(element('h3','Link '+user.email),label,note,controls);
            dialog.append(form);document.body.append(dialog);
            dialog.addEventListener('close',()=>dialog.remove(),{once:true});
            form.onsubmit=event=>{
              event.preventDefault();submit.disabled=true;
              google.script.run.withSuccessHandler(()=>{dialog.close();openPortalPermissions();})
                .withFailureHandler(error=>{note.textContent=error.message;submit.disabled=false;})
                .linkPortalPermissionProfile(allocationYear,user.email,choices.value);
            };
            dialog.showModal();
          }
          function openEdit(user){
            const dialog=element('dialog');
            const form=element('form');
            const email=element('input');email.type='email';email.required=true;email.value=user?.email||'';email.readOnly=Boolean(user);
            const role=element('select');
            scheduleOptions(role,[['observer','Observer'],['administrator','Administrator'],['','Remove Studio access']],user?.studioRole||'observer');
            role.setAttribute('aria-label','Observation Studio role');
            const emailLabel=element('label','School email ');emailLabel.append(email);
            const roleLabel=element('label','Observation Studio role ');roleLabel.append(role);
            const submit=element('button','Save access','pill');submit.type='submit';
            const note=element('p','', 'muted');note.setAttribute('role','status');
            const controls=element('div',undefined,'choice');controls.append(submit,pill('Cancel',false,()=>dialog.close()));
            form.append(element('h3','Observation Studio access'),emailLabel,roleLabel,note,controls);
            dialog.append(form);document.body.append(dialog);
            dialog.addEventListener('close',()=>dialog.remove(),{once:true});
            form.onsubmit=event=>{
              event.preventDefault();
              submit.disabled=true;
              google.script.run.withSuccessHandler(()=>{dialog.close();openPortalPermissions();})
                .withFailureHandler(error=>{note.textContent=error.message;submit.disabled=false;})
                .updatePortalObservationPermission({action:role.value?'save':'remove',email:email.value,
                  role:role.value,baseRevision:directory.studioRevision});
            };
            dialog.showModal();
          }
        }).getPortalPermissionDirectory(allocationYear);
    }
    const observationWorkspace=element('section',undefined,'observation-workspace');
    observationWorkspace.id='observation-workspace';
    observationWorkspace.hidden=true;
    observationWorkspace.setAttribute('aria-label','Observation Studio');
    byId('teacher-view').after(observationWorkspace);
    let observationWorkspaceLoading=false, workspaceInitialVisit='', workspaceStartupParameters={};
    let observationWorkspaceSend, notifyObservationWorkspaceActive, observationPending='';
    let observationNavigation={nav:[],back:false,notifications:false};
    const observationSectionNames={home:'Workspace',overview:'Overview',insights:'Information',
      scheduler:'Schedule',profiles:'Teacher history',admin:'Admin',templates:'Templates'};
    function observationSectionButtons(){
      const button=(text,action,current=false,disabled=false)=>{
        const control=siteButton(text,current,()=>{
          if(observationPending||!observationWorkspaceSend||disabled)return;
          observationPending=action;
          paintObservationNavigationFeedback();
          observationWorkspaceSend(action);
        });
        control.dataset.observationAction=action;
        control.disabled=disabled;
        if(action==='back'&&disabled)control.title='No previous observation page';
        if(action===observationPending)control.setAttribute('aria-busy','true');
        if(action!=='back'&&!current){
          const warm=()=>{if(!observationPending)observationWorkspaceSend?.(action,'studioWarm');};
          let hover;
          control.addEventListener('pointerenter',()=>{hover=setTimeout(warm,180);});
          control.addEventListener('pointerleave',()=>clearTimeout(hover));
          control.addEventListener('focus',warm);
        }
        return control;
      };
      const links=observationNavigation.nav.map(({key,active})=>button(observationSectionNames[key],key,active));
      links.unshift(button('Back','back',false,!observationNavigation.back));
      return links;
    }
    function paintObservationNavigationFeedback(){
      byId('site-layout').querySelectorAll('[data-observation-action]').forEach(button=>{
        button.setAttribute('aria-busy',String(button.dataset.observationAction===observationPending));
      });
      const status=byId('observation-navigation-status');
      if(status)status.textContent=observationPending
        ?'Opening '+(observationSectionNames[observationPending]||'previous observation page')+'…':'';
    }
    function syncObservationNotifications(){
      const control=byId('site-notifications');
      control.disabled=sitePage!=='observations'||!observationNavigation.notifications;
      control.onclick=control.disabled?null:()=>observationWorkspaceSend?.('notifications');
    }

    function themeObservationFrame(html,kind,bridge){
      const tokens=getComputedStyle(document.documentElement);
      const names=['ink','paper','line','gold','surface','soft','action','focus','muted','heading-face','body-face'];
      const declarations=names.map(name=>`--site-${name}:${tokens.getPropertyValue('--site-'+name)}`).join(';');
      const overlay=byId('periodic-surface-theme').textContent;
      return html.replace(/<html\b/i,`<html data-periodic-frame="${kind}"`)
        .replace(/<head(?:\s[^>]*)?>/i,head=>head+bridge)
        .replace(/<\/body>/i,closing=>'<style>:root{'+declarations+'}'+overlay+'</style>'+closing);
    }

    function loadObservationWorkspace(){
      if(observationWorkspaceLoading||observationWorkspace.querySelector('iframe'))return;
      observationWorkspaceLoading=true;
      const status=element('p','Loading Observation Studio…','muted');
      status.setAttribute('role','status');
      observationWorkspace.replaceChildren(status);
      function failed(error){
        observationWorkspaceLoading=false;
        status.textContent=error.message+' ';
        if(!/designated Studio|school account|school organisation/i.test(error.message))
          status.append(pill('Retry',false,loadObservationWorkspace));
      }
      loadObservationShell().then(html=>{
        observationWorkspaceLoading=false;
        const frame=element('iframe');
        frame.title='Observation Studio workspace';
        frame.setAttribute('sandbox','allow-scripts allow-modals allow-downloads allow-popups');
        const channel=crypto.randomUUID();
        const script='('+observationFrameBridge.toString()+')('+JSON.stringify(workspaceInitialVisit||null)+','+JSON.stringify(channel)+','+
          JSON.stringify('https://script.google.com/a/macros/bayanschool.edu.bh/s/AKfycby6A2JE_rovzL2Kv2UNuQQNuJpauX9dCdqcFyHO2fI_g2k5o_w74AU0okIBmL22jhrR/exec')+','+JSON.stringify(workspaceStartupParameters)+');';
        const bridge='<script>'+script+'</'+'script>';
        observationWorkspaceSend=(action,kind='studioAction')=>frame.contentWindow?.postMessage({channel,kind,action},'*');
        notifyObservationWorkspaceActive=()=>frame.contentWindow?.postMessage({channel,kind:'workspaceActive',active:sitePage==='observations'},'*');
        frame.addEventListener('load',notifyObservationWorkspaceActive);
        const fitFrame=()=>{
          if(sitePage!=='observations'||!frame.isConnected)return;
          const top=Math.ceil(frame.getBoundingClientRect().top+window.scrollY);
          frame.style.setProperty('--observation-frame-top',top+'px');
        };
        const layoutObserver=new ResizeObserver(fitFrame);
        layoutObserver.observe(byId('site-header'));
        layoutObserver.observe(byId('site-context'));
        window.addEventListener('message',event=>{
          if(event.source!==frame.contentWindow||event.data?.channel!==channel)return;
          const {kind,method,id,request,person,nav,back,notifications,action}=event.data;
          if(kind==='studioActionFinished'){
            if(action===observationPending)observationPending='';
            paintObservationNavigationFeedback();
            return;
          }
          if(kind==='studioNavigation'){
            if(!Array.isArray(nav))return;
            const active=document.activeElement?.dataset.observationAction;
            observationNavigation={nav:nav.filter(item=>Object.hasOwn(observationSectionNames,item?.key)),
              back:Boolean(back),notifications:Boolean(notifications)};
            if(sitePage==='observations'){
              updateSiteNavigation();
              if(active){
                const previous=byId('site-context').querySelector('[data-observation-action="'+CSS.escape(active)+'"]');
                (previous?.disabled?byId('site-context').querySelector('[aria-current="page"]'):previous)?.focus();
              }
            }
            return;
          }
          if(kind==='staffProfile'){
            if(data?.teachers?.some(teacher=>teacher.id===person)){
              siteGo('teachers');chooseSiteTeacher(person);
            }
            return;
          }
          if(kind!=='rpc'||!Number.isSafeInteger(id)||!['rpc','studioLinkedPerson','observationPersonLink'].includes(method))return;
          const reply=fields=>frame.contentWindow?.postMessage({channel,kind:'response',id,...fields},'*');
          const payload=JSON.parse(JSON.stringify({method,argument:request}));
          google.script.run.withSuccessHandler(result=>reply({result}))
            .withFailureHandler(error=>reply({error:error.message})).runObservationWorkspace(payload);
        });
        frame.srcdoc=themeObservationFrame(html,'workspace',bridge);
        observationWorkspace.replaceChildren(frame);
        fitFrame();
      }).catch(failed);
    }
    let observationShellRequest, pendingProfileHistory, measureProfileObservation=false;
    function fetchProfileObservationHistory(year,personId){
      return new Promise((resolve,reject)=>google.script.run.withSuccessHandler(resolve)
        .withFailureHandler(reject).getProfileObservations(year,personId,null));
    }
    function prepareProfileObservationHistory(year,personId){
      if(pendingProfileHistory?.year===year&&pendingProfileHistory.personId===personId)return;
      const entry={year,personId,completedAt:null,promise:null};
      entry.promise=fetchProfileObservationHistory(year,personId).then(result=>{
        entry.completedAt=performance.now();
        // Keep the authorized preview only briefly and only in this page.
        setTimeout(()=>{if(pendingProfileHistory===entry)pendingProfileHistory=null;},2500);
        return result;
      }).catch(error=>{
        if(pendingProfileHistory===entry)pendingProfileHistory=null;
        throw error;
      });
      entry.promise.catch(()=>{});
      pendingProfileHistory=entry;
    }
    function loadObservationShell(){
      if(!observationShellRequest){
        observationShellRequest=new Promise((resolve,reject)=>google.script.run
          .withSuccessHandler(resolve).withFailureHandler(reject).runObservationWorkspace(null))
          .catch(error=>{observationShellRequest=null;throw error;});
      }
      return observationShellRequest;
    }
    function openProfileObservationEditor(year,teacher,visitId,afterClose,indexRow=null,prepared=null){
      const started=performance.now();
      let responseAt,serverTimings;
      const dialog=element('dialog',undefined,'profile-observation-dialog');
      const header=element('div',undefined,'toolbar');
      const status=element('p','Loading observation…','muted');
      status.setAttribute('role','status');
      const close=pill('Save and return to profile',false,saveAndClose);
      header.append(element('h2',teacher.name+' · Observation','section-heading'),close);
      const frame=element('iframe');
      frame.title='Observation form for '+teacher.name;
      frame.setAttribute('sandbox','allow-scripts allow-modals allow-downloads');
      frame.hidden=true;
      dialog.append(header,status,frame);
      document.body.append(dialog);
      const channel=crypto.randomUUID();
      let ready=false;
      const call=(request,success,failure)=>google.script.run.withSuccessHandler(success)
        .withFailureHandler(failure).openProfileObservation(year,teacher.id,visitId,request);
      if(prepared)responseAt=performance.now();
      const recordReady=prepared?Promise.resolve(prepared):new Promise((resolve,reject)=>call(
        {path:'profile-bootstrap',indexRow,recordOnly:true,measure:measureProfileObservation},result=>{
          responseAt=performance.now();
          serverTimings=result.timings;
          resolve(result);
        },reject));
      recordReady.catch(loadFailed);
      const initialReads=new Map([
        ['bootstrap',recordReady.then(({access})=>({email:access.email,webAppUrl:observationStudioUrl,canImport:false}))],
        ['administration',recordReady.then(({access})=>access)],
        ['visits/'+visitId,recordReady.then(({visit})=>visit)]
      ]);
      for(const read of initialReads.values())read.catch(()=>{});
      const send=(kind,fields={})=>frame.contentWindow?.postMessage({channel,kind,...fields},'*');
      function saveAndClose(){
        if(!ready){dialog.close();return;}
        close.disabled=true;
        status.textContent='Saving…';
        send('saveAndClose');
      }
      function receive(event){
        if(event.source!==frame.contentWindow||event.data?.channel!==channel)return;
        const {kind,id,request,error}=event.data;
        if(kind==='rpc'&&Number.isSafeInteger(id)&&request&&typeof request.path==='string'){
          if(request.body===undefined&&request.knownRevision===undefined&&initialReads.has(request.path)){
            const read=initialReads.get(request.path);
            initialReads.delete(request.path);
            read.then(data=>send('response',{id,result:{ok:true,data}}),
              failure=>send('response',{id,error:failure.message}));
            return;
          }
          const args=JSON.parse(JSON.stringify(request));
          call(args,result=>send('response',{id,result}),error=>{
            send('response',{id,error:error.message});
            if(['bootstrap','administration','teachers'].includes(args.path))status.textContent=error.message;
          });
        }else if(kind==='formReady'){
          ready=true;frame.hidden=false;status.textContent='';
          if(measureProfileObservation)requestAnimationFrame(()=>requestAnimationFrame(()=>{
            const painted=performance.now();
            console.info('Observation first open (ms)',JSON.stringify({
              'Click to record response':Math.round(responseAt-started),...serverTimings,
              'Response to visible form':Math.round(painted-responseAt),
              'Click to visible form':Math.round(painted-started)
            }));
          }));
        }else if(kind==='savedAndClosed')dialog.close();
        else if(kind==='closeFailed'){status.textContent=error;close.disabled=false;}
      }
      function warnOnUnload(event){
        event.preventDefault();
        event.returnValue='';
      }
      window.addEventListener('beforeunload',warnOnUnload);
      window.addEventListener('message',receive);
      dialog.addEventListener('cancel',event=>{event.preventDefault();if(!close.disabled)saveAndClose();});
      dialog.addEventListener('close',()=>{
        window.removeEventListener('message',receive);
        window.removeEventListener('beforeunload',warnOnUnload);
        dialog.remove();
        afterClose?.();
      },{once:true});
      dialog.showModal();
      function loadFailed(error){
        if(!dialog.open)return;
        close.textContent='Return to profile';status.textContent=error.message;
      }
      loadObservationShell().then(html=>{
        if(!dialog.open)return;
        const script='('+observationFrameBridge.toString()+')('+JSON.stringify(visitId)+','+JSON.stringify(channel)+');';
        const bridge='<script>'+script+'</'+'script>';
        const startup="studioLoad=async()=>{studioAccess=await api('administration');};"+
          "await studioLoad();await studioOpen(window.TBO_INITIAL_VISIT);"+
          "if(state?.id===window.TBO_INITIAL_VISIT||probationState?.id===window.TBO_INITIAL_VISIT)"+
          "parent.postMessage({channel:"+JSON.stringify(channel)+",kind:'formReady'},'*');";
        const start="await init();";
        if(!html.includes(start)){
          status.textContent='The Studio form could not start. Try reopening the observation.';
          close.textContent='Return to profile';
          return;
        }
        frame.srcdoc=themeObservationFrame(html.replace(start,startup),'profile',bridge);
      },loadFailed);
    }
    function renderProfileObservations(panel,teacher){
      const studioUrl=observationStudioUrl;
      const year=allocationYear;
      const elementLink=(label,params)=>{
        const link=element('a',label,'pill');
        const url=new URL(studioUrl);
        for(const [key,value] of Object.entries(params))url.searchParams.set(key,value);
        link.href=url.href;link.target='_blank';link.rel='noopener';
        return link;
      };
      const status=element('p','Loading observations…','muted');
      status.setAttribute('role','status');
      const history=element('div'), starter=element('div');
      panel.append(element('h3','Observations','section-heading'),status,starter,history);
      const request=(draft,success,failure)=>google.script.run.withSuccessHandler(result=>{
        if(panel.isConnected)success(result);
      }).withFailureHandler(error=>{
        if(panel.isConnected)failure(error);
      }).getProfileObservations(year,teacher.id,draft);
      function load(message=''){
        const historyStarted=performance.now();
        const pending=pendingProfileHistory;
        pendingProfileHistory=null;
        const available=pending?.year===year&&pending.personId===teacher.id&&
          (pending.completedAt===null||historyStarted-pending.completedAt<2500);
        const owned=available?pending.promise.catch(()=>fetchProfileObservationHistory(year,teacher.id)):
          fetchProfileObservationHistory(year,teacher.id);
        owned.then(result=>{
          if(!panel.isConnected)return;
          let prepared=result.prepared;
          delete result.prepared;
          const preparedAt=performance.now();
          const recordAuthorizedAt=available&&pending.completedAt!==null?pending.completedAt:preparedAt;
          if(measureProfileObservation)console.info('Observation history rows available (ms)',Math.round(preparedAt-historyStarted));
          status.textContent=message;
          if(!result.linked){
            status.textContent=result.canLink?'Link this teacher’s existing observation history once to show it here.':
              'Ask a Studio administrator to link this teacher’s observation history.';
            if(result.canLink)history.replaceChildren(elementLink('Link existing record',{observations:'1',person:teacher.id,year,name:teacher.name}));
            return;
          }
          if(!result.archived)renderStarter(result);
          if(!result.records.length){history.replaceChildren(element('p','No observations recorded.','muted'));return;}
          const table=workforceTable('Observation history',['Date','Type','Subject','Status','Record'],
            result.records.map(record=>[record.date,record.type,record.subject,record.status,'']));
          [...table.querySelectorAll('tbody tr')].forEach((row,index)=>{
            const record=result.records[index];
            row.lastElementChild.append(pill('Open observation',false,()=>{
              const opening=prepared?.visit.id===record.id&&performance.now()-recordAuthorizedAt<3000?prepared:null;
              prepared=null;
              openProfileObservationEditor(year,teacher,record.id,load,record.indexRow,opening);
            }));
          });
          history.replaceChildren(table);
        },errorIndividual=>{
          if(!panel.isConnected)return;
          const denied=/designated Studio|sign in|school organisation|school email/i.test(errorIndividual.message);
          status.textContent=denied?'Observation history is available to designated Studio observers and administrators.':
            'Could not load observations. ';
          if(!denied)status.append(pill('Retry',false,()=>load()));
        });
      }
      function renderStarter(result){
        const toggle=pill('Start an observation',false,()=>{form.hidden=!form.hidden; if(!form.hidden)type.focus();});
        const form=element('form',undefined,'planning-controls');
        form.hidden=true;
        const type=element('select'),date=element('input'),subject=element('input');
        scheduleOptions(type,[['tbo','Trust Based Observation'],['probation','Probation review']],'tbo');
        date.type='date';date.required=true;date.value=result.today;
        subject.value=result.subject;subject.maxLength=500;
        for(const [label,input] of [['Observation type',type],['Observation date',date],['Subject',subject]]){
          const field=element('label',label+' ');field.append(input);form.append(field);
        }
        const submit=element('button','Create draft','pill');submit.type='submit';
        const progress=element('span');progress.setAttribute('role','status');
        form.append(submit,progress);
        let pending;
        form.onsubmit=event=>{
          event.preventDefault();
          if(submit.disabled)return;
          pending ||= {type:type.value,date:date.value,subject:subject.value,key:crypto.randomUUID()};
          for(const field of [type,date,subject,submit,toggle])field.disabled=true;
          progress.textContent='Creating draft…';
          request(pending,result=>{
            load('Observation draft created.');
            openProfileObservationEditor(year,teacher,result.id,load);
          },error=>{
            progress.textContent=error.message;
            submit.textContent='Retry draft';
            submit.disabled=false;
          });
        };
        starter.replaceChildren(toggle,form);
      }
      load();
      loadObservationShell().catch(()=>{});
    }
