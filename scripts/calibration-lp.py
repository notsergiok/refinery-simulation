"""Solve successive objectives for one offline calibration pass."""
import json
import sys
import numpy as np
from scipy.optimize import linprog
from scipy.sparse import coo_matrix

problem = json.load(sys.stdin)
docs = problem['model']
prices = np.array(docs['objective'])
bounds = [(0, x) for x in docs['upper']]
constraints = docs['constraints']


def matrix(equality):
    i, j, values, rhs = [], [], [], []
    for row in constraints:
        if (row['op'] == '=') != equality:
            continue
        sign = -1 if row['op'] == '>=' else 1
        for col, v in row['terms']:
            i.append(len(rhs))
            j.append(col)
            values.append(sign * v)
        rhs.append(sign * row['rhs'])
    return coo_matrix((values, (i, j)), shape=(len(rhs), len(prices))).tocsr(), rhs


def optimize(c):
    result = linprog(c, *matrix(False), *matrix(True), bounds=bounds, method='highs-ds',
                     options={'primal_feasibility_tolerance': 1e-9, 'dual_feasibility_tolerance': 1e-9})
    if not result.success and result.status == 4:
        # A degenerate co-product loop can fail in postsolve. Retry the
        # original equalities at the same tolerance, without presolve.
        result = linprog(c, *matrix(False), *matrix(True), bounds=bounds, method='highs-ds',
                         options={'presolve': False, 'primal_feasibility_tolerance': 1e-9,
                                  'dual_feasibility_tolerance': 1e-9})
    if not result.success and result.status == 4:
        result = linprog(c, *matrix(False), *matrix(True), bounds=bounds, method='highs-ipm',
                         options={'presolve': False, 'primal_feasibility_tolerance': 1e-9,
                                  'dual_feasibility_tolerance': 1e-9, 'ipm_optimality_tolerance': 1e-10})
    if not result.success:
        raise ArithmeticError(result.status, result.message)
    return result


def solve(slack):
    for terms, sign in [(problem['volume'], -1), (problem['deviations'], 1), (problem.get('duties'), 1)]:
        if not terms:
            continue
        objective = np.zeros(len(prices))
        for column, q in terms:
            objective[column] += sign*q
        optimum = optimize(objective)
        constraints.append({'terms': terms, 'op': '<=' if sign == 1 else '>=',
                            'rhs': sign*(optimum.fun + slack)})
    return optimize(-prices)


# Leave all physical equalities and limits untouched. If tightly spaced
# successive objectives are numerically indistinguishable, allow up to
# 8.64 kg/year on each earlier objective at 8640 operating hours.
original = len(constraints)
for tolerance in (1e-8, 1e-7, 1e-6):
    del constraints[original:]
    try:
        answer = solve(tolerance)
    except ArithmeticError as error:
        if tolerance == 1e-6:
            print(json.dumps({'status': 'infeasible' if error.args[0] == 2 else 'numerical',
                              'message': error.args[1]}))
    else:
        print(json.dumps({'solution': answer.x.tolist(), 'iterations': answer.nit, 'status': 'optimal'}))
        break
