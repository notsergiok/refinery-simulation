"""Solve the three successive objectives for one offline calibration pass."""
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
    if not result.success:
        print(json.dumps({'status': 'infeasible' if result.status == 2 else 'numerical'}))
        sys.exit()
    return result


for terms, sign in [(problem['volume'], -1), (problem['deviations'], 1)]:
    if not terms:
        continue
    objective = np.zeros(len(prices))
    for column, q in terms:
        objective[column] += sign*q
    optimum = optimize(objective)
    constraints.append({'terms': terms, 'op': '<=' if sign == 1 else '>=',
                        'rhs': sign*(optimum.fun + 1e-8)})
answer = optimize(-prices)
print(json.dumps({'solution': answer.x.tolist(), 'iterations': answer.nit, 'status': 'optimal'}))
