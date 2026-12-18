
function initializePeriodicTboTiles(){
  if(!document.documentElement.hasAttribute('data-periodic-frame'))return;
  const shell=document.querySelector('body > .shell');
  const editor=document.getElementById('editor');
  const nav=document.createElement('nav');
  nav.className='tbo-tiles';
  nav.setAttribute('aria-label','Observation views');
  for(const button of document.querySelectorAll('#pageNavigationPanel [data-tab]')){
    button.textContent=button.querySelector('span')?.textContent||button.textContent;
    nav.append(button);
  }
  shell.querySelector('main').prepend(nav);
  guideVisible=localStorage.getItem('tbo-guide-visible')==='true';

  for(const link of document.querySelectorAll('.section-navigation-panel [data-capture-section]')){
    link.addEventListener('click',event=>event.stopPropagation());
  }

  let sequence=0;
  const currentTiles=new Map();
  function useSection(details){
    const panel=document.createElement('section');
    panel.className=details.className;
    if(details.id)panel.id=details.id;
    for(const attribute of details.attributes){
      if(attribute.name.startsWith('data-'))panel.setAttribute(attribute.name,attribute.value);
    }
    details.replaceWith(panel);
    panel.append(...details.childNodes);
    return panel;
  }
  function displaySection(details){
    const summary=details.querySelector(':scope > summary');
    if(!summary)return;
    const heading=document.createElement('div');
    heading.className='tbo-display-heading';
    heading.setAttribute('role','heading');
    heading.setAttribute('aria-level','3');
    heading.append(...summary.childNodes);
    summary.replaceWith(heading);
    useSection(details);
  }
  function tileGroup(root,selector,name){
    const details=[...root.querySelectorAll(selector)];
    if(!details.length)return;
    const key=visitId+'|'+name;
    const tiles=document.createElement('nav');
    tiles.className='tbo-tiles';
    tiles.setAttribute('aria-label',name);
    details[0].before(tiles);
    const entries=details.map(detail=>{
      const summary=detail.querySelector(':scope > summary');
      const button=document.createElement('button');
      button.type='button';
      button.textContent=summary.textContent.trim();
      summary.remove();
      const panel=useSection(detail);
      panel.classList.add('tbo-tile-content');
      if(!panel.id)panel.id='tbo-tile-content-'+(++sequence);
      button.setAttribute('aria-controls',panel.id);
      tiles.append(button);
      return {button,panel};
    });
    function select(index){
      currentTiles.set(key,index);
      entries.forEach(({button,panel},i)=>{
        const active=index===i;
        button.setAttribute('aria-pressed',String(active));
        panel.hidden=!active;
      });
    }
    entries.forEach(({button},i)=>button.addEventListener('click',()=>select(i)));
    select(Math.min(currentTiles.get(key)||0,entries.length-1));
  }
  function applyTiles(){
    for(const details of shell.querySelectorAll('details.section-toolbox')){
      const content=details.querySelector('.section-toolbox-content');
      if(content){
        content.classList.add('section-toolbox');
        details.replaceWith(content);
      }
    }
    for(const details of shell.querySelectorAll('details.review-source-excerpt')){
      const content=details.querySelector('.original-source-document');
      if(!content)continue;
      const tiles=document.createElement('div');
      tiles.className='tbo-tiles';
      const button=document.createElement('button');
      button.type='button';
      button.textContent='Original form wording';
      button.addEventListener('click',()=>general('Original form wording',content.outerHTML));
      tiles.append(button);
      details.replaceWith(tiles);
    }
    for(const details of shell.querySelectorAll('details.differentiation-strategy-picker, details.observer-guide, #historyList details')){
      displaySection(details);
    }
    editor.querySelectorAll('details.optional-details').forEach(displaySection);
    for(const [id,selector,name] of [
      ['toolboxTabResources',':scope > details.toolbox-resource-group','Observation toolbox'],
      ['review-section-toolbox',':scope > details.toolbox-resource-group','Reflection toolbox'],
      ['teacherReviewHistory',':scope > section > details','Retained observation history'],
      ['teacherSourceReference',':scope > section > details','Original form reference']
    ]){
      const root=document.getElementById(id);
      if(root)tileGroup(root,selector,name);
    }
  }
  shell.addEventListener('click',event=>{
    if(event.target.closest('a[href="#teacherSourceReference"]')){
      document.querySelector('[aria-controls="originalSourceDetails"]')?.click();
    }
  });
  const observer=new MutationObserver(records=>{
    if(records.some(record=>[...record.addedNodes].some(node=>node.nodeType===1&&
      (node.matches('details')||node.querySelector('details')))))applyTiles();
  });
  for(const root of [shell,editor])observer.observe(root,{childList:true,subtree:true});
  applyTiles();
}
initializePeriodicTboTiles();
