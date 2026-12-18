function getDutyPlanningRules(year) {
  const {state, rules} = dutyPlanningContext_(year, PropertiesService.getScriptProperties().getProperties());
  const locations = [...new Set(Object.values(state.semesters).flatMap(sections =>
    sections.filter(section => section.breakDuty).flatMap(section =>
      section.groups.flatMap(group => group.locations.map(location => location.name)))))].sort();
  return {rules, locations};
}

function saveStaffDutyExemptions(year, id, exemptions) {
  return saveDutyPlanningRule_(year, id, exemptions, true);
}

function saveDutyPlanningRule(year, id, input) {
  return saveDutyPlanningRule_(year, id, input, false);
}

function saveDutyPlanningRule_(year, id, input, exemptionsOnly) {
  requireSchoolPlannerEditor_();
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const store = PropertiesService.getScriptProperties();
    const {people, rules} = dutyPlanningContext_(year, store.getProperties());
    if (exemptionsOnly) input = {...rules[id], insideOnly:input.insideOnly, maxDuties:input.maxDuties};
    if (!people.some(person => person.id === id)) throw new Error('Choose an active staff member.');
    const list = values => [...new Set((Array.isArray(values) ? values : [])
      .map(value => String(value).trim()).filter(value => value && value.length <= 60))].slice(0, 60);
    const blocked = list(input.blocked);
    const preferred = list(input.preferred);
    const only = list(input.only);
    if (blocked.some(name => preferred.includes(name) || only.includes(name)))
      throw new Error('A location cannot be both blocked and preferred or allowed.');
    const maxDuties = input.maxDuties == null || input.maxDuties === '' ? null : Number(input.maxDuties);
    if (maxDuties !== null && (!Number.isSafeInteger(maxDuties) || maxDuties < 0))
      throw new Error('Enter a whole number of duties, 0 or more, or leave it blank.');
    const rule = {blocked, preferred, only, excluded: input.excluded === true,
      insideOnly: input.insideOnly === true, maxDuties,
      breakPreference: ['1','2'].includes(input.breakPreference) ? input.breakPreference : '',
      timing: ['before-class','after-class','before-free','after-free'].includes(input.timing) ? input.timing : ''};
    store.setProperty('DUTY-rule|' + year + '|' + id, JSON.stringify(rule));
    return rule;
  } finally { lock.releaseLock(); }
}

function dutyExemptionError_(rule, location, count, alreadyAssigned) {
  if (rule.insideOnly && location?.setting !== 'inside')
    return 'This staff member can only be assigned to a location marked Inside.';
  if (!alreadyAssigned && rule.maxDuties != null && count >= rule.maxDuties)
    return 'This staff member has reached their weekly duty limit.';
  return '';
}

function checkManualDutyExemption_(saved, year, state, term, group, id, location) {
  const rule = JSON.parse(saved['DUTY-rule|' + year + '|' + id] || '{}');
  if (!rule.insideOnly && rule.maxDuties == null) return '';
  const count = state.semesters[term].filter(section => section.breakDuty)
    .flatMap(section => section.groups).filter(item => item.assigned.includes(id)).length;
  return dutyExemptionError_(rule,location,count,group.assigned.includes(id));
}

function buildDutyRoster_(year, saved, timetableOverride = {}, weeklyTargets = new Map()) {
  const {state, people, rules} = dutyPlanningContext_(year, saved);
  const changes = [], preview = [], warnings = [], revisions = [];
  const aliases = new Map(people.flatMap(person => [...scheduleTeacherAliases_(person.name)].map(alias => [alias, person.id])));
  for (const term of ['S1','S2']) {
    const draft = timetableOverride[term] || readScheduleDraft_(saved, scheduleDraftKey_(year, term));
    revisions.push(draft.revision);
    const occupied = new Set(), hasClasses = new Set();
    const days = new Map(draft.setup.days.filter(day => day.mode !== 'off').map(day => [
      day.weekday, scheduleDayBlocks_(draft.setup, day)
    ]));
    for (const entry of draft.entries) {
      if (entry.type !== 'class' || entry.day == null) continue;
      const day = draft.setup.days.find(item => item.weekday === entry.day);
      if (!day || !days.has(entry.day)) continue;
      for (const name of entry.teachers) {
        const id = aliases.get(scheduleTeacherKey_(name));
        if (!id) continue;
        for (const block of scheduleSpan_(schedulePeriods_(draft.setup, day), entry.start, entry.length)) {
          occupied.add(JSON.stringify([id, entry.day, block.id]));
          hasClasses.add(JSON.stringify([id, entry.day]));
        }
      }
    }
    if (!occupied.size && people.some(({id}) => rules[id].timing))
      warnings.push(term + ': no saved classes to score timing preferences.');
    const duties = state.semesters[term].filter(section => section.breakDuty);
    const loads = new Map(people.map(({id}) => [id, 0]));
    for (const section of duties) for (const group of section.groups)
      for (const id of group.assigned) loads.set(id, (loads.get(id) || 0) + 1);
    for (const {id,name} of people) {
      const rule = rules[id];
      const count = loads.get(id);
      if (rule.maxDuties != null && count > rule.maxDuties)
        warnings.push(term + ' · ' + name + ' has ' + count + ' duties. Weekly limit ' + rule.maxDuties + '.');
      if (rule.insideOnly) {
        const affected = duties.flatMap(section => section.groups).filter(group => group.assigned.includes(id) &&
          !group.locations.some(location => location.teacher === id && location.setting === 'inside'));
        if (affected.length) warnings.push(term + ' · ' + name + ' needs an Inside location for ' +
          affected.map(group => group.name).join(', ') + '.');
      }
    }
    for (const section of duties) for (const group of section.groups) {
      const day = section.dismissalDuty ? group.row - 1 : Math.floor((group.row - 1) / 2);
      const number = section.dismissalDuty ? 0 : (group.row - 1) % 2 + 1;
      const blocks = days.get(day) || [];
      const breakBlock = blocks.filter(block => block.type === 'break')[number - 1];
      const pivot = number ? blocks.indexOf(breakBlock) : blocks.length;
      const before = pivot >= 0 ? blocks.slice(0, pivot).reverse().find(block => block.type === 'period') : null;
      const after = pivot >= 0 ? blocks.slice(pivot + 1).find(block => block.type === 'period') : null;
      const placed = new Set(group.locations.map(location => location.teacher).filter(Boolean));
      const eligible = new Set(section.teachers);
      const available = people.filter(({id}) => eligible.has(id) && !placed.has(id) && !rules[id].excluded);
      const vacancies = group.locations.filter(location => !location.teacher);
      const candidates = new Map(vacancies.map(location => [location.id, available.flatMap(({id}) => {
        const rule = rules[id];
        if (dutyExemptionError_(rule, location, loads.get(id), group.assigned.includes(id)) ||
            rule.blocked?.includes(location.name) ||
            rule.only?.length && !rule.only.includes(location.name)) return [];
        const adjacent = rule.timing?.startsWith('before-') ? after : before;
        const known = adjacent && hasClasses.has(JSON.stringify([id, day]));
        const inClass = known && occupied.has(JSON.stringify([id, day, adjacent.id]));
        const timingMatch = known && rule.timing && (rule.timing.endsWith('-class') === inClass);
        const target=weeklyTargets.get(id), load=loads.get(id)||0;
        const baselineWeight=target?.baseline!=null && load<target.baseline ? 30 : 0;
        const extraWeight=target?.baseline!=null && load>=target.baseline &&
          (load-target.baseline)*0.5<target.deficit ? 15 : 0;
        const score = baselineWeight + extraWeight + (rule.preferred?.includes(location.name) ? 12 : 0) +
          (group.assigned.includes(id) ? 8 : 0) +
          (rule.breakPreference === String(number) ? 3 : 0) +
          (rule.timing && timingMatch ? 3 : 0) - (loads.get(id) || 0);
        return [{id, score}];
      }).sort((a,b) => b.score - a.score || a.id.localeCompare(b.id))]));
      const matches = new Map();
      function assign(location, seen) {
        for (const {id} of candidates.get(location.id)) {
          if (seen.has(id)) continue;
          seen.add(id);
          const displaced = matches.get(id);
          if (!displaced || assign(displaced, seen)) {
            matches.set(id, location);
            return true;
          }
        }
        return false;
      }
      for (const location of vacancies.slice().sort((a,b) => candidates.get(a.id).length - candidates.get(b.id).length))
        assign(location, new Set());
      const proposed = new Map([...matches].map(([id, location]) => [location.id, id]));
      for (const location of vacancies) {
        const teacher = proposed.get(location.id) || '';
        preview.push({term, slot:group.name, location:location.name, teacher});
        if (teacher && !group.assigned.includes(teacher)) loads.set(teacher, (loads.get(teacher) || 0) + 1);
      }
      if (proposed.size) changes.push({term, subject:section.id, row:group.row,
        assigned:[...new Set([...group.assigned,...proposed.values()])],
        locations:group.locations.map(location => proposed.has(location.id) ?
          {...location,teacher:proposed.get(location.id)} : location)});
    }
  }
  const payload = JSON.stringify({revisions, rules, changes, preview});
  const token = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, payload));
  return {changes, preview, warnings, token};
}

function previewDutyRoster(year) {
  const {preview, warnings, token} = buildDutyRoster_(year, PropertiesService.getScriptProperties().getProperties());
  return {preview, warnings, token};
}

function applyDutyRoster(year, token) {
  requireSchoolPlannerEditor_();
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const store = PropertiesService.getScriptProperties(), saved = store.getProperties();
    const proposal = buildDutyRoster_(year, saved);
    if (!token || token !== proposal.token) throw new Error('The rota or rules changed. Generate a new preview.');
    const writes = {}, rows = {};
    for (const {term, subject, row, assigned, locations} of proposal.changes) {
      const key = schoolYearSectionKey_(year, term, subject);
      if (!rows[key]) rows[key] = JSON.parse(saved[key] || '{}');
      rows[key][row] = assigned;
      writes[breakDutyLocationsKey_(year, term, subject) + '|' + row] = JSON.stringify(locations);
    }
    for (const [key, groups] of Object.entries(rows)) writes[key] = JSON.stringify(groups);
    if (Object.keys(writes).length) store.setProperties(writes);
    return schoolYearState_(year, {...saved,...writes});
  } finally { lock.releaseLock(); }
}

// Review-only workflow. The workflow store is separate from confirmed Cover and the semester rota.
