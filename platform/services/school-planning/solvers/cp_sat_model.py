from collections import Counter, defaultdict
from ortools.sat.python import cp_model

def option_key(job, choice):
    variant = job["variants"][choice]
    return variant["start"], tuple(variant["rooms"]), tuple(sorted(variant["resources"]))


def compress(data):
    """Represent repeated identical blocks as an unordered set of placements."""
    groups = {}
    for index, job in enumerate(data["jobs"]):
        keys = {option_key(job, choice): choice for choice, cells in enumerate(job["options"]) if cells}
        semantics = tuple((row["type"], row["title"], row["rotationTerm"], tuple(row["groups"]),
                           tuple(row["teachers"])) for row in job["rows"])
        key = (semantics, job["length"], tuple(sorted(job["teachers"])), job["side"], job["rotationKey"],
               tuple(sorted(map(tuple, job["cappedLoads"]))), tuple(sorted(keys)), index if job["locked"] else None)
        groups.setdefault(key, []).append((index, keys))
    compressed, mapping = [], []
    for group in groups.values():
        representative = data["jobs"][group[0][0]]
        compressed.append({**representative, "requiredCount": len(group)})
        mapping.append(group)
    return {**data, "jobs": compressed}, mapping


def build(data, exemptions=(), minimize_gaps=False):
    model = cp_model.CpModel()
    jobs, slots = data["jobs"], data["slots"]
    limits = {name: dict(days) for name, days in data["limits"]}
    occupancy, daily, caps, rotations = (defaultdict(list) for _ in range(4))
    coverage, core_counts = Counter(), Counter()
    assignments, symmetry, missing = [], {}, []
    symmetric_jobs = defaultdict(list)
    for index, job in enumerate(jobs):
        options, starts = {}, defaultdict(list)
        required = job.get("requiredCount", 1)
        coverage.update({resource: job["length"] * required for resource in job["resources"]})
        for choice, cells in enumerate(job["options"]):
            if not cells:
                continue
            variant = job["variants"][choice]
            start = variant["start"]
            literal = model.new_bool_var(f"b{index}_{choice}")
            options[choice] = literal
            starts[start].append(literal)
            for cell in cells:
                for resource in variant["resources"]:
                    occupancy[cell, resource].append(literal)
        if minimize_gaps and not job["locked"]:
            unplaced = model.new_int_var(0, required, f"unplaced_{index}")
            model.add(sum(options.values()) + unplaced == required)
            missing.append(unplaced * job["weight"])
        elif required == 1:
            model.add_exactly_one(options.values())
        else:
            model.add(sum(options.values()) == required)
        assignments.append(options)
        day_choices = defaultdict(list)
        for start, literals in starts.items():
            active = literals[0]
            if len(literals) > 1:
                active = model.new_bool_var(f"b{index}_start{start}")
                model.add(sum(literals) == active)
            day_choices[slots[start]["day"]].append(active)
            if job["side"] is not None:
                rotations[start, job["rotationKey"], job["side"]].append(active)
            cells = next(job["options"][choice] for choice in options if job["variants"][choice]["start"] == start)
            if any(slots[cell]["start"] == "p8" for cell in cells):
                for key, weight in job["cappedLoads"]:
                    caps[key].append(active * weight)
        for teacher in job["teachers"]:
            weight = 1 if teacher.startswith("core-day|") else job["length"]
            if weight == 1 and teacher.startswith("core-day|"):
                core_counts[teacher] += required
            for day, choices in day_choices.items():
                if limits[teacher][day] is not None:
                    daily[teacher, day].extend(choice * weight for choice in choices)
        semantics = tuple((row["type"], row["title"], row["rotationTerm"], tuple(row["groups"]),
                           tuple(row["teachers"])) for row in job["rows"])
        signature = (semantics, job["rotationKey"], job["side"], tuple(job["resources"]), job["length"],
                     tuple(job["teachers"]), tuple(map(tuple, job["cappedLoads"])),
                     tuple(sorted((job["variants"][choice]["start"], tuple(job["variants"][choice]["resources"]))
                                  for choice in options)))
        if not job["locked"]:
            symmetric_jobs[signature].append(index)
            position = sum(job["variants"][choice]["start"] * literal for choice, literal in options.items())
            if signature in symmetry and "symmetry" not in exemptions:
                model.add(symmetry[signature] < position)
            symmetry[signature] = position
    available = Counter(resource for _, resource in occupancy)
    for (_, resource), choices in occupancy.items():
        if not minimize_gaps and coverage[resource] == available[resource] and "coverage" not in exemptions:
            model.add_exactly_one(choices)
        elif len(choices) > 1:
            model.add_at_most_one(choices)
    days = {slot["day"] for slot in slots}
    for (teacher, day), choices in daily.items():
        if not minimize_gaps and core_counts[teacher] == len(days) and "core-day-equality" not in exemptions:
            model.add_exactly_one(choices)
        else:
            model.add(sum(choices) <= limits[teacher][day])
    for key, choices in caps.items():
        model.add(sum(choices) <= data["caps"][key.split("|")[1]] * 2)
    for (start, family) in sorted({(start, family) for start, family, _ in rotations}):
        model.add(sum(rotations[start, family, 0]) == sum(rotations[start, family, 1]))
    if "global-rotation" not in exemptions:
        for start in sorted({start for start, _, _ in rotations}):
            model.add_at_most_one([value for (pos, _, side), values in rotations.items()
                                   if pos == start and side == 0 for value in values])
    if minimize_gaps:
        model.minimize(sum(missing))
    return model, assignments, symmetric_jobs




