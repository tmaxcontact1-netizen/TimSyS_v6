"""Single-purpose OR-Tools endpoint. The hosting platform must terminate TLS."""

from hmac import compare_digest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from threading import BoundedSemaphore

from ortools.sat.python import cp_model
from cp_sat_model import build, compress, option_key


def solve_blank(original):
    data, mapping = compress(original)
    model, options, _ = build(data)
    engine = cp_model.CpSolver()
    engine.parameters.max_time_in_seconds = 240
    engine.parameters.num_search_workers = int(os.environ.get("SOLVER_WORKERS", "8"))
    engine.parameters.random_seed = 3
    status = engine.solve(model)
    if status not in (cp_model.FEASIBLE, cp_model.OPTIMAL):
        return {"status": engine.status_name(status)}
    assignment = [-1] * len(original["jobs"])
    for job, members, choices in zip(data["jobs"], mapping, options):
        selected = [choice for choice, literal in choices.items() if engine.boolean_value(literal)]
        if len(selected) != len(members):
            raise ValueError("The solver returned the wrong number of grouped placements")
        for (index, available), choice in zip(members, selected):
            assignment[index] = available[option_key(job, choice)]
    return {"status": engine.status_name(status), "assignment": assignment}


class SolverHandler(BaseHTTPRequestHandler):
    slots = BoundedSemaphore(1)

    def reply(self, status, payload):
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.path != "/solve":
            self.reply(404, {"error": "Endpoint not found"})
            return
        expected = "Bearer " + os.environ["TIMETABLE_SOLVER_TOKEN"]
        if not compare_digest(self.headers.get("Authorization", "").encode(), expected.encode()):
            self.reply(401, {"error": "Unauthorised"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.reply(400, {"error": "Invalid content length"})
            return
        if not 0 < length <= 12_000_000:
            self.reply(413, {"error": "Invalid model size"})
            return
        if not self.slots.acquire(blocking=False):
            self.reply(503, {"error": "The solver is busy"})
            return
        try:
            model = json.loads(self.rfile.read(length))
            self.reply(200, solve_blank(model))
        except (KeyError, IndexError, TypeError, ValueError):
            self.reply(400, {"error": "Invalid timetable model"})
        finally:
            self.slots.release()


if __name__ == "__main__":
    if len(os.environ.get("TIMETABLE_SOLVER_TOKEN", "")) < 32:
        raise SystemExit("Set TIMETABLE_SOLVER_TOKEN with at least 32 characters.")
    ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "8080"))), SolverHandler).serve_forever()

