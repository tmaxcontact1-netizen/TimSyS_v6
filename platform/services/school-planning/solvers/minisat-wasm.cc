#include "minisat/core/Solver.h"
#include <emscripten/emscripten.h>

extern "C" {
EMSCRIPTEN_KEEPALIVE Minisat::Solver* timetable_solver_create() {
    return new Minisat::Solver();
}

EMSCRIPTEN_KEEPALIVE void timetable_solver_destroy(Minisat::Solver* solver) {
    delete solver;
}

EMSCRIPTEN_KEEPALIVE int timetable_solver_add(
    Minisat::Solver* solver, const int* literals, int count
) {
    Minisat::vec<Minisat::Lit> clause;
    for (int index = 0; index < count; ++index) {
        const int literal = literals[index];
        const int variable = (literal < 0 ? -literal : literal) - 1;
        while (solver->nVars() <= variable) solver->newVar();
        clause.push(Minisat::mkLit(variable, literal < 0));
    }
    return solver->addClause(clause);
}

EMSCRIPTEN_KEEPALIVE int timetable_solver_step(Minisat::Solver* solver, int conflicts) {
    Minisat::vec<Minisat::Lit> assumptions;
    solver->setConfBudget(conflicts);
    const auto result = solver->solveLimited(assumptions);
    if (Minisat::toInt(result) == 0) return 1;
    if (Minisat::toInt(result) == 1) return -1;
    return 0;
}

EMSCRIPTEN_KEEPALIVE int timetable_solver_value(const Minisat::Solver* solver, int variable) {
    return Minisat::toInt(solver->modelValue(variable - 1)) == 0;
}
}
