    const workloadDepartment = subject => /^Maths (Enriched|Essential)$/.test(subject) ? 'Maths' : subject;
    const isWorkloadOtherContact = subject => subject === 'Life Skills';
    const dutyLoadSuffix = count => count ? ' +' + count : '';
    const workloadWithDuty = (periods, duty) => periods + dutyLoadSuffix(duty);

    function workloadKind(section) {
      if (section.dismissalDuty || section.id === 'End of Day Duty') return 'pickup';
      if (section.breakDuty || section.id === 'Break Monitor Duty') return 'breaks';
      if (isWorkloadOtherContact(section.id)) return 'life';
      return additionalResponsibilities.has(section.id) ? 'other' : 'teaching';
    }

    function isAdditionalResponsibility(section) {
      return workloadKind(section) !== 'teaching';
    }

    function isWorkforceTeaching(id) {
      return workloadKind({id}) === 'teaching';
    }

    function workloadLedger(term) {
      const loads = new Map();
      for (const section of data.semesters[term]||[]) {
        const kind = workloadKind(section);
        for (const group of overviewGroups(section, term)) {
          if ((kind !== 'pickup' && !(group.periods > 0)) || (!group.grade && ['teaching', 'life'].includes(kind))) continue;
          const periods = kind === 'pickup' ? 1 : group.periods;
          for (const id of new Set(group.assigned.map(teacherKey))) {
            if (!loads.has(id)) loads.set(id, {
              teaching:0, life:0, breaks:0, pickup:0, other:0,
              bySubject:new Map(), subjects:new Set(), groups:new Set(), grades:new Set()
            });
            const load = loads.get(id);
            load[kind] += periods;
            load.bySubject.set(section.id, (load.bySubject.get(section.id) || 0) + periods);
            if (kind === 'teaching') {
              load.subjects.add(section.id);
              load.groups.add(teachingGroupKey(section,group));
              load.grades.add(group.grade);
            }
          }
        }
      }
      return loads;
    }

    const allocationContactPeriods = load => (load?.teaching || 0) + (load?.life || 0);
    const allocationScheduledPeriods = load => allocationContactPeriods(load) +
      (load?.other || 0) + (load?.breaks || 0) + (load?.pickup || 0) * 0.5;

    function createTeachingWorkloadIndex(terms) {
      const teachersBySubject = new Map(), subjectsByTeacher = new Map();
      for (const term of terms) {
        for (const [teacher, load] of term) {
          for (const subject of load.subjects) {
            if (!teachersBySubject.has(subject)) teachersBySubject.set(subject, new Set());
            if (!subjectsByTeacher.has(teacher)) subjectsByTeacher.set(teacher, new Set());
            teachersBySubject.get(subject).add(teacher);
            subjectsByTeacher.get(teacher).add(subject);
          }
        }
      }
      return {teachersBySubject, subjectsByTeacher};
    }
