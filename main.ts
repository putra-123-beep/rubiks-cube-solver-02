// Rubik's Cube solver entry: answers every instance of a set in one run.
// Reads /input/<id>/cube.txt (or MAKEFUN_INPUT_DIR), writes
// /output/<id>/solution.txt (or MAKEFUN_OUTPUT_DIR). The solver is a
// two-phase search (solver.mjs) that stages its search at 22, then 20,
// then 19, then 18 moves, keeping the shortest solution it finds inside
// fixed node budgets — and at each stage it tries six variants of the cube
// (itself, its inverse, and both on each of the other two axes), because
// the search can be vastly easier on another variant. The run is
// deterministic (node budgets, never the clock) and well inside the
// 60-second wall for the set of ten. Local run on the practice set:
//   mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { buildTables, solveStaged } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const tables = buildTables();
for (const id of readdirSync(I).sort()) {
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const moves = solveStaged(cube, tables);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
}
