/* This evaluator works on bell-slot intervals rather than on solver jobs. */
function auditDraftSetupRules(plan){
  const setup=plan.setup||{}, entries=plan.entries||[], active=(setup.rules||[]).filter(r=>r.mode!=='flexible');
  const lower=s=>String(s??'').trim().toLowerCase().replace(/\s+/g,' ');
  const person=s=>lower(String(s).replace(/\s*\(iqra\)$/i,'').split(',').reverse().join(' '));
  const group=s=>lower(s).replace(/^grade 0*([0-9]+) 0*([0-9]+)/,'grade $1 $2');
  const label=s=>lower(s).replace(/^visual arts$/,'visual art').replace(/^english social studies$/,'social studies english')
    .replace(/^tech$/,'design/digital technology');
  const core=new Set((setup.coreSubjects||['English','Arabic','Maths','Maths Essential','Maths Enriched','Science']).map(label));
  const leaders=new Set((setup.contactLeaders||[]).map(person));
  const contact=new Set((setup.contactResponsibilities||[]).map(lower)), excluded=new Set((setup.excludedResponsibilities||[]).map(lower));
  const days=new Map((setup.days||[]).map(d=>{
    const raw=(d.mode==='custom'?d.blocks:setup.blocks)||[];
    const stop=d.mode==='short'?raw.findIndex(x=>x.id===d.cutoff)+1:raw.length;
    let segment=0;
    const slots=raw.slice(0,stop).filter(x=>x.type==='break'||x.type==='period').flatMap(x=>
      x.type==='break'?(segment++,[]):[{id:x.id,segment}]);
    return [d.weekday,{slots,short:d.mode==='short'}];
  }));
  const placed=entries.flatMap(row=>{
    const day=days.get(row.day), start=day?.slots.findIndex(s=>s.id===row.start)??-1;
    if(start<0||!Number.isInteger(row.length)||row.length<1||start+row.length>day.slots.length)return [];
    return [{row,day,start,span:day.slots.slice(start,start+row.length),groups:(row.groups||[]).map(group),people:(row.teachers||[]).map(person)}];
  });
  const work=row=>row.type==='class'||!excluded.has(lower(row.title));
  const taught=row=>row.type==='class';
  const isContact=row=>work(row)&&(taught(row)||(/^subject leader(?:\s*·|$)/i.test(row.title)?
    setup.subjectLeaderContact!==false:[row.title,row.title.split(' · ')[0]].some(name=>contact.has(lower(name)))));
  const report=[];
  const add=(rule,n,reference,detail,status=n?'miss':'pass')=>report.push({
    mode:rule.mode,kind:rule.kind,weight:Number(rule.weight)||1,reference,detail,status,penalty:n
  });
  const classScope=new Set(['pattern','spread','daily-subject','late-balance','weekly-final-core']);
  const loadRules=new Set(['daily-teaching','daily-contact','daily-work','weekly-contact','weekly-work','consecutive-contact']);
  for(const rule of active){
    const applies=x=>(!rule.subject||label(rule.subject)===label(x.row.title))&&
      (!rule.teacher||x.people.includes(person(rule.teacher)))&&
      (!rule.group||x.groups.includes(group(rule.group)))&&
      (!rule.grade||x.groups.some(g=>g.startsWith('grade '+Number(rule.grade)+' ')))&&
      (!classScope.has(rule.kind)||taught(x.row))&&
      (rule.kind!=='weekly-final-core'||core.has(label(x.row.title)));
    const amount=Number(rule.amount??1);
    const matched=placed.filter(applies);
    const name=[rule.subject,rule.group,rule.teacher,rule.kind.replaceAll('-',' ')].filter(Boolean).join(' · ');
    const onDay=x=>rule.day==null||Number(rule.day)===x.row.day;
    const byClass=new Map();
    if(['pattern','spread','daily-subject','late-balance'].includes(rule.kind)){
      for(const x of matched)for(const g of x.groups){
        const k=JSON.stringify([label(x.row.title),g]), values=byClass.get(k)||[];
        values.push(x);byClass.set(k,values);
      }
    }
    if(rule.kind==='pattern'){
      for(const [k,rows] of byClass){
        const singles=rows.filter(x=>x.span.length===1).length;
        const doubles=rows.filter(x=>x.span.length===2&&(!rule.across||x.span[0].segment!==x.span[1].segment)).length;
        const penalty=Math.abs(singles-Number(rule.singles||0))+Math.abs(doubles-Number(rule.doubles||0))+
          rows.filter(x=>x.span.length>2).length;
        add(rule,penalty,JSON.parse(k).join(' · '),singles+' singles and '+doubles+' qualifying doubles; expected '+(rule.singles||0)+' and '+(rule.doubles||0)+'.');
      }
      if(!byClass.size)add(rule,0,name,'No placed group matches the rule.','unverified');
      continue;
    }
    if(['spread','daily-subject','late-balance'].includes(rule.kind)){
      for(const [k,rows] of byClass){
        const byDay=new Map();
        for(const r of rows.filter(onDay))byDay.set(r.row.day,(byDay.get(r.row.day)||0)+r.span.length);
        const extra=[...byDay.values()].reduce((n,value)=>n+Math.max(0,value-(rule.kind==='spread'?1:amount)),0);
        const late=rows.reduce((n,x)=>n+x.span.filter(s=>s.segment>=amount).length,0);
        const penalty=rule.kind==='late-balance'?late*Math.max(0,late-1)/2:extra;
        add(rule,penalty,JSON.parse(k).join(' · '),rule.kind==='late-balance'?late+' late periods.':extra+' periods above the daily target.');
      }
      if(!byClass.size)add(rule,0,name,'No placed group matches the rule.','unverified');
      continue;
    }
    if(loadRules.has(rule.kind)){
      const byPerson=new Map(), weekly=rule.kind.startsWith('weekly-');
      const counts=rule.kind==='daily-teaching'?taught:rule.kind.endsWith('-work')?work:isContact;
      for(const x of placed.filter(x=>counts(x.row)&&onDay(x)))for(const p of x.people){
        if(rule.teacher&&person(rule.teacher)!==p||rule.role&&(rule.role==='leader')!==leaders.has(p))continue;
        const k=JSON.stringify([p,weekly?null:x.row.day]), rows=byPerson.get(k)||[];
        rows.push(x);byPerson.set(k,rows);
      }
      const scoped=new Set(matched.flatMap(x=>x.people.map(p=>JSON.stringify([p,weekly?null:x.row.day]))));
      for(const [k,rows] of byPerson){
        if(!scoped.has(k))continue;
        const [p,day]=JSON.parse(k);
        const taken=new Set(rows.flatMap(x=>x.span.map(period=>period.id)));
        let n=rows.reduce((total,x)=>total+x.span.length,0);
        if(rule.kind==='consecutive-contact'){
          let run=0,prior;
          n=0;
          for(const slot of days.get(day).slots){
            run=taken.has(slot.id)?(slot.segment===prior?run+1:1):0;
            n=Math.max(n,run);prior=slot.segment;
          }
        }
        add(rule,Math.max(0,n-amount),p+(day==null?'':' · day '+(day+1)),n+' periods; limit '+amount+'.');
      }
      if(!matched.length)add(rule,0,name,'No scheduled staff match the rule.','unverified');
      continue;
    }
    if(rule.kind==='weekly-final-core'){
      const count=matched.filter(x=>onDay(x)&&(!rule.regularOnly||!x.day.short)&&x.start+x.span.length===x.day.slots.length).length;
      add(rule,Math.max(0,count-amount),name,count+' final-period core blocks; limit '+amount+'.');
      continue;
    }
    const direct=new Set(['slot','avoid-slot','before-break','through-after-break','after-break','avoid-final',
      'early-day','midday','late-day','room','straddle-break']);
    if(!direct.has(rule.kind)){add(rule,0,name,'This rule has no independent implementation.','unverified');continue;}
    const checks=matched.filter(x=>(rule.kind==='slot'||onDay(x))&&(rule.kind!=='straddle-break'||x.span.length===2));
    if(!checks.length){add(rule,0,name,'No placed block matches the rule.','unverified');continue;}
    for(const x of checks){
      const {row,span,day}=x, last=span.at(-1), first=span[0], cut=day.slots.find(s=>s.segment>=amount);
      let n=0;
      switch(rule.kind){
        case 'slot': n=Number(!onDay(x)||first.id!==rule.slot);break;
        case 'avoid-slot': n=Number(span.some(p=>p.id===rule.slot));break;
        case 'before-break': n=cut?span.filter(p=>p.segment>=amount).length:0;break;
        case 'through-after-break': n=cut?span.filter(p=>p.segment>=amount&&p.id!==cut.id).length:0;break;
        case 'after-break': n=cut?span.filter(p=>p.segment<amount).length:1;break;
        case 'avoid-final': n=Number(last===day.slots.at(-1));break;
        case 'early-day': case 'midday': case 'late-day':
          n=span.filter(p=>p.segment!==['early-day','midday','late-day'].indexOf(rule.kind)).length;break;
        case 'room': n=Number(row.roomId!==rule.room);break;
        case 'straddle-break': n=Number(amount===0?first.segment===last.segment:first.segment!==amount-1||last.segment!==amount);break;
      }
      add(rule,n,[row.title,(row.groups||[]).join(', '),row.start?.toUpperCase()].filter(Boolean).join(' · '),name);
    }
  }
  const hard=report.filter(x=>x.mode==='locked'||x.mode==='required');
  const preferences=report.filter(x=>x.mode==='preferred');
  return {hard,preferences,penalty:preferences.reduce((n,row)=>n+row.penalty*row.weight,0)};
}
