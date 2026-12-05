// Two-phase solver for rubiks-cube-solver-01, written from Herbert Kociemba's
// two-phase algorithm (1992): reach the subgroup H = <U, D, R2, F2, L2, B2>
// (phase 1: corner/edge orientation plus the middle slice in place), then
// solve inside H (phase 2). Coordinates and pruning tables are built by
// breadth-first search at startup; the search itself is a deterministic
// depth-first search that counts nodes, never the clock, so two runs of the
// program write the same bytes.
//
// What makes this solver different from the house baseline (which stops at
// its FIRST solution of at most 22 moves): it stages the search, and it
// searches six variants of every cube. It first takes a solution of at most
// 22 moves as a safety net, then re-searches with the cap at 20, then 19,
// then 18 moves, each stage with its own fixed node budget, keeping the
// shortest solution found. At each stage it tries six variants in order:
// the cube as drawn, its inverse, and both of those on each of the other
// two axes (the U/D axis of H becomes R/L or F/B, which changes the search
// difficulty completely). A solution found on a variant converts back to a
// solution of the original cube, same length: inverse by reversing and
// inverting the moves, rotation by relabelling the move faces. Measured on
// the practice set this lifts the mean solution from 20.0 moves (one
// variant) to 19.0. Shorter solutions score much higher against par
// (14-16 moves), so the extra search is where the points are.

import { BASIC, Cube } from '../repo/cube.mjs';

// ---------------------------------------------------------------- combinatorics

const choose = (n, k) => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
};
const factorial = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};

/**
 * A permutation index for a run of cubies: which positions the cubies
 * `start..end` sit in (a combination) and in what order (a permutation).
 * `fromEnd` counts the combination from the far end (used for the slice
 * edges). Returns {get(cube), set(cube, index)} over `cp` (corners) or
 * `ep` (edges). This is the standard Lehmer-style indexing: index =
 * combination * (runLength)! + permutation.
 */
function permutationIndex(corners, start, end, fromEnd = false) {
  const span = end - start;
  const maxB = factorial(span + 1);
  const maxAll = corners ? 7 : 11;
  const name = corners ? 'cp' : 'ep';
  const our = new Array(span + 1).fill(0);
  const rotL = (a, l, r) => {
    const t = a[l];
    for (let i = l; i < r; i++) a[i] = a[i + 1];
    a[r] = t;
  };
  const rotR = (a, l, r) => {
    const t = a[r];
    for (let i = r; i > l; i--) a[i] = a[i - 1];
    a[l] = t;
  };
  return {
    set(cube, index) {
      for (let i = 0; i <= span; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= span; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) {
          rotR(our, 0, j);
          k--;
        }
      }
      let x = span;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const c = choose(maxAll - j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[span - x];
            a -= c;
            x--;
          }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const c = choose(j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[x];
            a -= c;
            x--;
          }
        }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i <= span; i++) our[i] = -1;
      let a = 0;
      let b = 0;
      let x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            a += choose(maxAll - j, x + 1);
            our[span - x] = perm[j];
            x++;
          }
        }
      } else {
        for (let j = 0; j <= maxAll; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            a += choose(j, x + 1);
            our[x] = perm[j];
            x++;
          }
        }
      }
      for (let j = span; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) {
          rotL(our, 0, j);
          k++;
        }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

// ---------------------------------------------------------------- coordinates

const COORD = {
  twist: {
    set(cube, v) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        const o = v % 3;
        v = (v / 3) | 0;
        cube.co[i] = o;
        parity += o;
      }
      cube.co[7] = (3 - (parity % 3)) % 3;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i];
      return v;
    },
  },
  flip: {
    set(cube, v) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        const o = v % 2;
        v = (v / 2) | 0;
        cube.eo[i] = o;
        parity += o;
      }
      cube.eo[11] = (2 - (parity % 2)) % 2;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i];
      return v;
    },
  },
  URFtoDLF: permutationIndex(true, 0, 5),
  URtoUL: permutationIndex(false, 0, 2),
  UBtoDF: permutationIndex(false, 3, 5),
  URtoDF: permutationIndex(false, 0, 5),
  FRtoBR: permutationIndex(false, 8, 11, true),
};

const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

// ---------------------------------------------------------------- sizes

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRtoBR = 11880;
const N_SLICE1 = 495;
const N_SLICE2 = 24;
const N_URFtoDLF = 20160;
const N_URtoDF = 20160;
const N_URtoUL = 1320;
const N_UBtoDF = 1320;
const N_PARITY = 2;

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** Parity flip of a move: quarter turns of R, F, L, B swap corner parity. */
const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

/** Moves allowed after a move of face f: no face twice running, opposite
 * faces only in the order U D, R L, F B (so U then D is kept, D then U is
 * not: the same cube either way). `last` 6 means "no previous move". */
function nextMoves(last, phase2) {
  const out = [];
  const pool = phase2 ? MOVES2 : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  for (const m of pool) {
    const face = (m / 3) | 0;
    if (last === 6 || (face !== last && face !== last - 3)) out.push(m);
  }
  return Int8Array.from(out);
}
const NEXT1 = Array.from({ length: 7 }, (_, last) => nextMoves(last, false));
const NEXT2 = Array.from({ length: 7 }, (_, last) => nextMoves(last, true));

// ---------------------------------------------------------------- tables

/** Move table for a coordinate: table[i * 18 + m] is the coordinate after
 * move m from coordinate i. Built by setting a cube to each coordinate
 * (other coordinates identity) and reading it back after the move. */
function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube[apply](BASIC[j]);
        table[i * 18 + j * 3 + k] = COORD[coord].get(cube);
      }
      cube[apply](BASIC[j]);
    }
  }
  return table;
}

/** Pruning table by breadth-first search: table[i] is the fewest moves
 * from coordinate i to 0 (255 while unreached). */
function pruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let i = 0; i < size; i++) {
      if (table[i] !== depth) continue;
      for (const m of moves) {
        const j = next(i, m);
        if (table[j] === 255) {
          table[j] = depth + 1;
          done++;
        }
      }
    }
  }
  return table;
}

/** Builds every table once. Returns the tables object the search uses. */
export function buildTables() {
  const T = {};
  T.twist = moveTable(true, 'twist', N_TWIST);
  T.flip = moveTable(false, 'flip', N_FLIP);
  T.FRtoBR = moveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = moveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = moveTable(false, 'URtoUL', N_URtoUL);
  T.UBtoDF = moveTable(false, 'UBtoDF', N_UBtoDF);
  // Merge: the URtoDF coordinate of the union of the URtoUL and UBtoDF
  // edge sets (each a run of 3 edges inside the 8 U/D slots, 336 ways).
  T.merge = new Int32Array(336 * 336);
  const a = new Cube();
  const b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.URtoUL.set(a, x);
      COORD.UBtoDF.set(b, y);
      let v = 0;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            v = -1;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = v === -1 ? -1 : COORD.URtoDF.get(b);
    }
  }
  const all = Array.from({ length: 18 }, (_, m) => m);
  // Phase 1 pruning: (twist, slice) and (flip, slice); slice is the
  // FRtoBR coordinate's high part (24 slice-edge arrangements per slice).
  T.sliceTwist = pruningTable(N_SLICE1 * N_TWIST, all, (i, m) => {
    const slice = i % N_SLICE1;
    const twist = (i / N_SLICE1) | 0;
    return T.twist[twist * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceFlip = pruningTable(N_SLICE1 * N_FLIP, all, (i, m) => {
    const slice = i % N_SLICE1;
    const flip = (i / N_SLICE1) | 0;
    return T.flip[flip * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  // Phase 2 pruning: (corner run, slice, parity) and (edge run, slice, parity).
  T.sliceURFtoDLFParity = pruningTable(N_SLICE2 * N_URFtoDLF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = ((i / 2 / N_SLICE2) | 0);
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceURtoDFParity = pruningTable(N_SLICE2 * N_URtoDF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = ((i / 2 / N_SLICE2) | 0);
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  return T;
}

// ---------------------------------------------------------------- search

/**
 * The first solution of `cube` with at most `maxLen` moves, searching
 * phase 1 by iterative deepening and phase 2 inside the moves left.
 * Stops at the first solution found (smallest phase-1 depth first) or
 * when `nodeCap` search nodes are spent (then null: no solution found in
 * budget). Deterministic: nodes are counted, the clock is never read.
 */
export function searchUpTo(cube, T, maxLen, nodeCap) {
  const tTwist = T.twist;
  const tFlip = T.flip;
  const tFRtoBR = T.FRtoBR;
  const tURFtoDLF = T.URFtoDLF;
  const tURtoDF = T.URtoDF;
  const tURtoUL = T.URtoUL;
  const tUBtoDF = T.UBtoDF;
  const tSliceFlip = T.sliceFlip;
  const tSliceTwist = T.sliceTwist;
  const tSliceURtoDFParity = T.sliceURtoDFParity;
  const tSliceURFtoDLFParity = T.sliceURFtoDLFParity;
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.FRtoBR.get(cube);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube);
  const urtoul0 = COORD.URtoUL.get(cube);
  const ubtodf0 = COORD.UBtoDF.get(cube);

  const path = new Int8Array(64);
  let spent = 0;
  let stop = false;
  let found = null;

  const dist1 = (flip, twist, slice) => Math.max(tSliceFlip[N_SLICE1 * flip + slice], tSliceTwist[N_SLICE1 * twist + slice]);
  const dist2 = (urtodf, urftodlf, frtobr, parity) =>
    Math.max(tSliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity], tSliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity]);

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodeCap) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, tURtoDF[urtodf * 18 + m], tURFtoDLF[urftodlf * 18 + m], tFRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = tURFtoDLF[urftodlf * 18 + m];
      frtobr = tFRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = tURtoUL[urtoul * 18 + m];
      ubtodf = tUBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 <= maxLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        found = Array.from(path.subarray(0, d1 + d2));
        stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeCap) {
      stop = true;
      return;
    }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, tFlip[flip * 18 + m], tTwist[twist * 18 + m], (tFRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 <= maxLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return found;
}

// ---------------------------------------------------------------- inverse, rotations, staged driver

/**
 * The inverse of a cube state: invert the permutation, negate orientations.
 * If M solves the inverse cube, the reversed-and-inverted M solves the
 * original, with the same length — but the two-phase search can be vastly
 * easier on one side than the other (measured: i001's 19 took 300M+ nodes
 * on the cube and 1.5M on its inverse), so each stage tries the inverse
 * when the cube itself fails.
 */
export function inverseCube(cube) {
  const inv = new Cube();
  for (let i = 0; i < 8; i++) {
    inv.cp[cube.cp[i]] = i;
    inv.co[cube.cp[i]] = (3 - cube.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    inv.ep[cube.ep[i]] = i;
    inv.eo[cube.ep[i]] = cube.eo[i];
  }
  return inv;
}

export function invertMoves(moves) {
  return moves.map((m) => {
    const f = (m / 3) | 0;
    const p = m % 3;
    return f * 3 + (p === 1 ? 1 : 2 - p);
  }).reverse();
}

// ---------------------------------------------------------------- rotations
// A whole-cube rotation renames the faces, which changes the two-phase
// subgroup H (the U/D axis becomes R/L or F/B) and with it the search
// difficulty — the same cube can be far easier on another axis. The
// permutations below were derived from the kit's own CORNER_FACELET /
// EDGE_FACELET tables; rotating a facelet string means permuting its
// positions AND renaming its letters by the face map (positions alone
// break the centres). Verified end-to-end on the practice set: solving a
// rotated cube and relabelling the moves back solves the original.
const FACES6 = ['U', 'R', 'F', 'D', 'L', 'B'];
const PERM_A = [11, 14, 17, 10, 13, 16, 9, 12, 15, 29, 32, 35, 28, 31, 34, 27, 30, 33, 20, 23, 26, 19, 22, 25, 18, 21, 24, 38, 41, 44, 37, 40, 43, 36, 39, 42, 2, 5, 8, 1, 4, 7, 0, 3, 6, 51, 48, 45, 52, 49, 46, 53, 50, 47];
const PERM_B = [18, 19, 20, 21, 22, 23, 24, 25, 26, 15, 12, 9, 16, 13, 10, 17, 14, 11, 27, 28, 29, 30, 31, 32, 33, 34, 35, 53, 52, 51, 50, 49, 48, 47, 46, 45, 38, 41, 44, 37, 40, 43, 36, 39, 42, 8, 7, 6, 5, 4, 3, 2, 1, 0];
const FM_A = [1, 3, 2, 4, 0, 5]; // U->R, R->D, F->F, D->L, L->U, B->B
const FM_B = [2, 1, 3, 5, 4, 0]; // U->F, R->R, F->D, D->B, L->L, B->U
const invFaceMap = (fm) => {
  const inv = new Array(6);
  fm.forEach((t, s) => { inv[t] = s; });
  return inv;
};
const IFM_A = invFaceMap(FM_A);
const IFM_B = invFaceMap(FM_B);

export function rotateCube(cube, axis) {
  if (axis === 0) return cube;
  const perm = axis === 1 ? PERM_A : PERM_B;
  const fm = axis === 1 ? FM_A : FM_B;
  const s = cube.toFacelets();
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[perm[i]] = FACES6[fm[FACES6.indexOf(s[i])]];
  return Cube.fromFacelets(out.join(''));
}

function relabelMoves(moves, ifm) {
  return moves.map((m) => ifm[(m / 3) | 0] * 3 + (m % 3));
}

// The six variants: 3 axes x {cube, inverse}. A solution found on a
// variant converts back to a solution of the original cube, same length:
// inverse by reversing+inverting the moves, rotation by relabelling the
// move faces with the inverse face map.
function solveVariant(cube, T, maxLen, cap, axis, inverted) {
  const rc = rotateCube(cube, axis);
  const target = inverted ? inverseCube(rc) : rc;
  const r = searchUpTo(target, T, maxLen, cap);
  if (r === null) return null;
  let m = inverted ? invertMoves(r) : r;
  if (axis !== 0) m = relabelMoves(m, axis === 1 ? IFM_A : IFM_B);
  return m;
}

/**
 * Node budgets per variant per stage (fixed constants: deterministic).
 * Measured on the practice set: the whole set costs ~420M nodes, ~20s
 * on this machine (tables ~1.4s), far inside the 60-second wall even if
 * the grader runs half as fast. A 19-move solution is usually found in
 * under 2M nodes on some variant when it is findable at all; the 8M cap
 * also catches the slower ones (7.5M measured) without paying for the
 * hopeless ones (165M+ measured). The 18-move stage is a lottery ticket
 * (one 16-move solution found on the practice set); there is no 17-move
 * stage — a 17 costs billions of nodes to prove with this search.
 */
const STAGES = [
  { maxLen: 22, cap: Infinity, variants: [[0, false]] },
  { maxLen: 20, cap: 5_000_000, variants: [[0, false], [0, true], [1, false], [1, true], [2, false], [2, true]] },
  { maxLen: 19, cap: 8_000_000, variants: [[0, false], [0, true], [1, false], [1, true], [2, false], [2, true]] },
  { maxLen: 18, cap: 2_000_000, variants: [[0, false], [0, true], [1, false], [1, true], [2, false], [2, true]] },
];

export function solveStaged(cube, T) {
  const stages = STAGES;
  let best = null;
  for (const s of stages) {
    if (best !== null && best.length <= s.maxLen) continue;
    for (const [axis, inverted] of s.variants) {
      const r = solveVariant(cube, T, s.maxLen, s.cap, axis, inverted);
      if (r !== null) {
        best = r;
        break;
      }
    }
  }
  return best;
}
