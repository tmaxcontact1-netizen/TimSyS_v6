"""TimSyS worker-process transport for the shared CP-SAT engine."""
import json
import sys
import ortools
from cp_sat_service import solve_blank

try:
    if ortools.__version__ != '9.15.6755':
        raise ValueError('TimSyS requires OR-Tools 9.15.6755')
    request = json.load(sys.stdin)
    if len(request.get("jobs", [])) > 10000 or len(request.get("slots", [])) > 1000:
        raise ValueError("Timetable model exceeds service limits")
    print(json.dumps(solve_blank(request)))
except (ValueError, KeyError, TypeError, IndexError) as error:
    print(json.dumps({"error": str(error)}))
    sys.exit(1)
