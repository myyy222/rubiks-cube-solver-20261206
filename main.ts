// Rubik's cube solver entry (Kociemba two-phase), written from scratch for
// make.fun competition rubiks-cube-solver-01-run-20261206.
// Plain JavaScript only (valid as main.ts: no TS-only syntax). No clock reads,
// no randomness, no file reads outside /input and /output: the whole run is a
// deterministic function of the node budget, so two runs are byte-identical.
//
// Usage: MAKEFUN_INPUT_DIR=<dir> MAKEFUN_OUTPUT_DIR=<dir> node main.ts
// Input:  <input>/<id>/cube.txt for each id (54-letter Kociemba facelet string).
// Output: <output>/<id>/solution.txt, moves separated by single spaces.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------- cube model ----------
// Faces U R F D L B. Corners URF UFL ULB UBR DFR DLF DBL DRB (0..7).
// Edges UR UF UL UB DR DF DL DB FR FL BL BR (0..11). The six face turns as
// cubie permutations / orientation deltas (the competition kit's published
// cube.mjs spec; newCp[to] = oldCp[cp[to]], newEp[to] = oldEp[ep[to]]).
const FACES = 'URFDLB';
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
// Facelet indices (face offset 9*i + n - 1) of each cubie's stickers.
const CORNER_FACELET = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EDGE_FACELET = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
// Move m = face*3 + power (0 quarter, 1 half, 2 counter-quarter), half-turn metric.
const MOVE_NAMES = ['U', 'U2', "U'", 'R', 'R2', "R'", 'F', 'F2', "F'", 'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'"];
// Phase-2 generators <U, D, R2, L2, F2, B2> as move numbers.
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const INV_MOVE = [2, 1, 0, 5, 4, 3, 8, 7, 6, 11, 10, 9, 14, 13, 12, 17, 16, 15];

// ---------- small combinatorics ----------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600];
const POW3 = [1, 3, 9, 27, 81, 243, 729];
// C[n][k], n <= 12, 0 when k < 0 or k > n.
const C = [];
for (let n = 0; n <= 12; n++) {
  C.push([]);
  for (let k = 0; k <= 12; k++) C[n].push(k < 0 || k > n ? 0 : FACT[n] / (FACT[k] * FACT[n - k]));
}
// Lehmer rank of a permutation of 0..n-1.
function permRank(p) {
  let r = 0;
  for (let i = 0; i < p.length; i++) {
    let c = 0;
    for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) c++;
    r += c * FACT[p.length - 1 - i];
  }
  return r;
}
function permUnrank(r, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = (r / f) | 0;
    r -= idx * f;
    out[i] = avail.splice(idx, 1)[0];
  }
  return out;
}

// ---------- facelets <-> cubies ----------
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j;
    co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j;
    eo[i] = o;
  }
  const c = { cp, co, ep, eo };
  if (toFacelets(c) !== s) return null;
  return c;
}
function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}
// Apply one quarter turn of face f to cubie arrays (returns fresh arrays).
function turnFace(c, f) {
  const b = BASIC[f];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let to = 0; to < 8; to++) {
    const from = b.cp[to];
    cp[to] = c.cp[from];
    co[to] = (c.co[from] + b.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = b.ep[to];
    ep[to] = c.ep[from];
    eo[to] = (c.eo[from] + b.eo[to]) % 2;
  }
  return { cp, co, ep, eo };
}
function solvedCubie() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

// ---------- coordinates ----------
// twist: base-3 of co[0..6] (co[7] is determined). flip: bits of eo[0..10].
// slice: comb*24 + perm, comb ranks the 4 positions holding slice edges
// (FR,FL,BL,BR = edges 8..11) so that comb 0 means slice edges sit exactly
// in the slice positions 8..11; perm is the Lehmer rank of their order.
// cp: Lehmer rank of the corner permutation (8!). epUD: Lehmer rank of the
// 8 UD edges (0..7) over the 8 UD positions (valid only in phase 2, where
// slice edges stay in slice positions).
function twistOf(co) {
  let t = 0;
  for (let i = 0; i < 7; i++) t += co[i] * POW3[i];
  return t;
}
function flipOf(eo) {
  let f = 0;
  for (let i = 0; i < 11; i++) f += eo[i] * (1 << i);
  return f;
}
function sliceOf(ep) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  let comb = 0;
  for (let k = 0; k < 4; k++) comb += C[11 - pos[3 - k]][k + 1];
  const vals = [ep[pos[0]] - 8, ep[pos[1]] - 8, ep[pos[2]] - 8, ep[pos[3]] - 8];
  return comb * 24 + permRank(vals);
}
function cpOf(cp) {
  return permRank(cp);
}
function epUDOf(ep) {
  // ep[0..7] must be a permutation of 0..7 (phase-2 states only).
  return permRank([ep[0], ep[1], ep[2], ep[3], ep[4], ep[5], ep[6], ep[7]]);
}
function coordsOf(c) {
  return { twist: twistOf(c.co), flip: flipOf(c.eo), slice: sliceOf(c.ep), cp: cpOf(c.cp) };
}
// Canonical cubies for one coordinate value (everything else identity).
function cubeFromTwist(t) {
  const c = solvedCubie();
  let s = 0;
  for (let i = 0; i < 7; i++) {
    c.co[i] = t % 3;
    s += c.co[i];
    t = (t / 3) | 0;
  }
  c.co[7] = (3 - (s % 3)) % 3;
  return c;
}
function cubeFromFlip(f) {
  const c = solvedCubie();
  let s = 0;
  for (let i = 0; i < 11; i++) {
    c.eo[i] = f & 1;
    s += c.eo[i];
    f >>= 1;
  }
  c.eo[11] = s % 2;
  return c;
}
function unrankSliceComb(comb) {
  // Invert comb = C(t0,1)+C(t1,2)+C(t2,3)+C(t3,4), t0<t1<t2<t3.
  let rem = comb;
  const t = new Array(4);
  let hi = 11;
  for (let k = 4; k >= 1; k--) {
    let tt = k - 1;
    while (tt + 1 <= hi && C[tt + 1][k] <= rem) tt++;
    t[k - 1] = tt;
    rem -= C[tt][k];
    hi = tt - 1;
  }
  return [11 - t[3], 11 - t[2], 11 - t[1], 11 - t[0]];
}
function cubeFromSlice(s) {
  const comb = (s / 24) | 0;
  const perm = s % 24;
  const pos = unrankSliceComb(comb);
  const order = permUnrank(perm, 4);
  const c = solvedCubie();
  const used = new Array(12).fill(false);
  for (let i = 0; i < 4; i++) {
    c.ep[pos[i]] = 8 + order[i];
    used[pos[i]] = true;
  }
  let u = 0;
  for (let i = 0; i < 12; i++) if (!used[i]) c.ep[i] = u++;
  return c;
}
function cubeFromCp(r) {
  const c = solvedCubie();
  c.cp = permUnrank(r, 8);
  return c;
}
function cubeFromEpUD(r) {
  // UD edges permuted over UD positions, slice edges identity in place.
  const c = solvedCubie();
  const p = permUnrank(r, 8);
  for (let i = 0; i < 8; i++) c.ep[i] = p[i];
  return c;
}

// ---------- partial-permutation coordinates (phase 2) ----------
// cp6: the 6 corners URF..DLF (0..5) over the 8 corner positions:
//   comb = which 6 positions hold them (28 combos), perm = their order (720).
//   index = comb*720 + perm, 20160 states. ep6: the 6 edges UR..DF (0..5)
//   over the 8 UD positions, same scheme. parity: inversion parity (0/1).
function unrankCombK(comb, k, n) {
  // Positions p0<...<p_{k-1} from 0..n-1 with comb = sum C(p_i, i+1).
  let rem = comb;
  const p = new Array(k);
  let hi = n - 1;
  for (let i = k - 1; i >= 0; i--) {
    let t = i;
    while (t + 1 <= hi && C[t + 1][i + 1] <= rem) t++;
    p[i] = t;
    rem -= C[t][i + 1];
    hi = t - 1;
  }
  return p;
}
function partial6Of(arr) {
  // arr: 8 cubies; the 6 with value < 6 over their positions.
  const pos = [];
  for (let i = 0; i < 8; i++) if (arr[i] < 6) pos.push(i);
  let comb = 0;
  for (let i = 0; i < 6; i++) comb += C[pos[i]][i + 1];
  return comb * 720 + permRank(pos.map((p) => arr[p]));
}
function cp6Of(cp) {
  return partial6Of(cp);
}
function ep6Of(ep) {
  return partial6Of(ep);
}
function parityOfPerm(a) {
  let s = 0;
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) if (a[i] > a[j]) s ^= 1;
  return s;
}
function cubeFromCp6(v) {
  const comb = (v / 720) | 0, perm = v % 720;
  const pos = unrankCombK(comb, 6, 8);
  const order = permUnrank(perm, 6);
  const c = solvedCubie();
  const used = new Array(8).fill(false);
  for (let i = 0; i < 6; i++) {
    c.cp[pos[i]] = order[i];
    used[pos[i]] = true;
  }
  let u = 6;
  for (let i = 0; i < 8; i++) if (!used[i]) c.cp[i] = u++;
  return c;
}
function cubeFromEp6(v) {
  const comb = (v / 720) | 0, perm = v % 720;
  const pos = unrankCombK(comb, 6, 8);
  const order = permUnrank(perm, 6);
  const c = solvedCubie();
  const used = new Array(8).fill(false);
  for (let i = 0; i < 6; i++) {
    c.ep[pos[i]] = order[i];
    used[pos[i]] = true;
  }
  let u = 6;
  for (let i = 0; i < 8; i++) if (!used[i]) c.ep[i] = u++;
  return c;
}

// ---------- move tables ----------
// Indexed [move * size + coord]. Built by the canonical-cube trick: a cube
// with only that coordinate set, turn the face 1/2/3 times, read the
// coordinate back. All 18 moves; phase-2 tables reuse these rows.
let twistMove, flipMove, sliceMove, cpMove; // Uint16Array
let epPos; // Uint8Array[18*12]: newEp[i] = oldEp[epPos[m*12+i]]
let sliceCombMove; // Uint16Array[18*495]: slice combination under 18 moves
let cp6Move2, ep6Move2; // Uint16Array[10*20160]: partial perms under phase-2 moves
let spMove2; // Uint8Array[10*24]: slice perm under phase-2 moves
let parityDelta; // Uint8Array[10]: corner-parity flip per phase-2 move
let cp6OfCp; // Uint16Array[40320]: partial corner perm by full corner perm
let parityOfCp; // Uint8Array[40320]: corner parity by full corner perm
// Pruning tables (BFS distances, -1 = unreachable from solved).
let twistPrun, flipPrun, slicePrun; // Int16Array
let twistFlipPrun; // Int16Array[2187*2048]
let sliceFlipPrun; // Int16Array[2048*495]: (flip, slice-comb) phase-1 distance
let sliceTwistPrun; // Int16Array[2187*495]: (twist, slice-comb) phase-1 distance
let cp6SpParityPrun, ep6SpParityPrun; // Int16Array[20160*24*2]: phase-2 pair+parity

function buildMoveTables() {
  twistMove = new Uint16Array(18 * 2187);
  flipMove = new Uint16Array(18 * 2048);
  sliceMove = new Uint16Array(18 * 11880);
  cpMove = new Uint16Array(18 * 40320);
  epPos = new Uint8Array(18 * 12);
  // Edge position maps: compose the face's ep table (power+1) times.
  for (let f = 0; f < 6; f++) {
    let p = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    for (let pw = 0; pw < 3; pw++) {
      const np = new Array(12);
      for (let i = 0; i < 12; i++) np[i] = p[BASIC[f].ep[i]];
      p = np;
      const m = f * 3 + pw;
      for (let i = 0; i < 12; i++) epPos[m * 12 + i] = p[i];
    }
  }
  const build = (size, fromCoord, toCoord, table) => {
    for (let v = 0; v < size; v++) {
      for (let f = 0; f < 6; f++) {
        let c = fromCoord(v);
        for (let pw = 0; pw < 3; pw++) {
          c = turnFace(c, f);
          table[(f * 3 + pw) * size + v] = toCoord(c);
        }
      }
    }
  };
  build(2187, cubeFromTwist, (c) => twistOf(c.co), twistMove);
  build(2048, cubeFromFlip, (c) => flipOf(c.eo), flipMove);
  build(11880, cubeFromSlice, (c) => sliceOf(c.ep), sliceMove);
  build(40320, cubeFromCp, (c) => cpOf(c.cp), cpMove);
  // Slice-combination move table (the combination after a move depends only
  // on the combination, so read it off the full slice table at perm 0).
  sliceCombMove = new Uint16Array(18 * 495);
  for (let m = 0; m < 18; m++) {
    for (let comb = 0; comb < 495; comb++) sliceCombMove[m * 495 + comb] = (sliceMove[m * 11880 + comb * 24] / 24) | 0;
  }
  // Phase-2 partial-permutation move tables.
  cp6Move2 = new Uint16Array(10 * 20160);
  ep6Move2 = new Uint16Array(10 * 20160);
  for (let v = 0; v < 20160; v++) {
    for (let j = 0; j < 10; j++) {
      const m = P2MOVES[j];
      const f = (m / 3) | 0;
      const pw = m % 3;
      let c = cubeFromCp6(v);
      for (let k = 0; k <= pw; k++) c = turnFace(c, f);
      cp6Move2[j * 20160 + v] = cp6Of(c.cp);
      let e = cubeFromEp6(v);
      for (let k = 0; k <= pw; k++) e = turnFace(e, f);
      ep6Move2[j * 20160 + v] = ep6Of(e.ep);
    }
  }
  // Corner-parity flip per phase-2 move (edge parity flips identically).
  parityDelta = new Uint8Array(10);
  for (let j = 0; j < 10; j++) {
    const m = P2MOVES[j];
    const f = (m / 3) | 0;
    const pw = m % 3;
    let c = solvedCubie();
    for (let k = 0; k <= pw; k++) c = turnFace(c, f);
    parityDelta[j] = parityOfPerm(c.cp);
  }
  // Partial corner perm and parity by full corner perm (for G1 nodes).
  cp6OfCp = new Uint16Array(40320);
  parityOfCp = new Uint8Array(40320);
  for (let r = 0; r < 40320; r++) {
    const arr = permUnrank(r, 8);
    cp6OfCp[r] = cp6Of(arr);
    parityOfCp[r] = parityOfPerm(arr);
  }
  spMove2 = new Uint8Array(10 * 24);
  for (let j = 0; j < 10; j++) {
    const m = P2MOVES[j];
    for (let s = 0; s < 24; s++) spMove2[j * 24 + s] = sliceMove[m * 11880 + s];
  }
}

// Generic BFS over a flat move table: dist[start] = 0.
function bfsFlat(size, nMoves, table, start) {
  const dist = new Int16Array(size).fill(-1);
  const q = new Int32Array(size);
  dist[start] = 0;
  q[0] = start;
  let qh = 0, qt = 1;
  while (qh < qt) {
    const s = q[qh++];
    const d = dist[s] + 1;
    for (let m = 0; m < nMoves; m++) {
      const ns = table[m * size + s];
      if (dist[ns] < 0) {
        dist[ns] = d;
        q[qt++] = ns;
      }
    }
  }
  return dist;
}
function buildPruningTables() {
  twistPrun = bfsFlat(2187, 18, twistMove, 0);
  flipPrun = bfsFlat(2048, 18, flipMove, 0);
  slicePrun = bfsFlat(11880, 18, sliceMove, 0);
  // Combined (twist, flip) table: state = twist*2048 + flip.
  const size = 2187 * 2048;
  twistFlipPrun = new Int16Array(size).fill(-1);
  {
    const q = new Int32Array(size);
    twistFlipPrun[0] = 0;
    q[0] = 0;
    let qh = 0, qt = 1;
    while (qh < qt) {
      const s = q[qh++];
      const tw = (s / 2048) | 0;
      const fl = s % 2048;
      const d = twistFlipPrun[s] + 1;
      for (let m = 0; m < 18; m++) {
        const ns = twistMove[m * 2187 + tw] * 2048 + flipMove[m * 2048 + fl];
        if (twistFlipPrun[ns] < 0) {
          twistFlipPrun[ns] = d;
          q[qt++] = ns;
        }
      }
    }
  }
  // Combined phase-1 tables: (flip, slice-comb) and (twist, slice-comb).
  // A joint distance is a much tighter lower bound than the max of the
  // separate distances, because fixing orientation and slice together
  // costs more than fixing each alone.
  const bfsTwo = (sizeA, sizeB, transA, transB) => {
    const size = sizeA * sizeB;
    const dist = new Int16Array(size).fill(-1);
    const q = new Int32Array(size);
    dist[0] = 0;
    q[0] = 0;
    let qh = 0, qt = 1;
    while (qh < qt) {
      const s = q[qh++];
      const a = (s / sizeB) | 0;
      const b = s % sizeB;
      const d = dist[s] + 1;
      for (let m = 0; m < 18; m++) {
        const ns = transA[m * sizeA + a] * sizeB + transB[m * sizeB + b];
        if (dist[ns] < 0) {
          dist[ns] = d;
          q[qt++] = ns;
        }
      }
    }
    return dist;
  };
  sliceFlipPrun = bfsTwo(2048, 495, flipMove, sliceCombMove);
  sliceTwistPrun = bfsTwo(2187, 495, twistMove, sliceCombMove);
  // Phase-2 pair+parity tables: state = (perm6*24 + slicePerm)*2 + parity.
  const bfsP2Pair = (permMove) => {
    const size = 20160 * 24 * 2;
    const dist = new Int16Array(size).fill(-1);
    const q = new Int32Array(size);
    dist[0] = 0;
    q[0] = 0;
    let qh = 0, qt = 1;
    while (qh < qt) {
      const s = q[qh++];
      const parity = s & 1;
      const sp = ((s >> 1) % 24) | 0;
      const pm = (s / 48) | 0;
      const d = dist[s] + 1;
      for (let j = 0; j < 10; j++) {
        const ns = (permMove[j * 20160 + pm] * 24 + spMove2[j * 24 + sp]) * 2 + (parity ^ parityDelta[j]);
        if (dist[ns] < 0) {
          dist[ns] = d;
          q[qt++] = ns;
        }
      }
    }
    return dist;
  };
  cp6SpParityPrun = bfsP2Pair(cp6Move2);
  ep6SpParityPrun = bfsP2Pair(ep6Move2);
}

// ---------- search (Kociemba two-phase, cubejs structure) ----------
// Phase 1 enumerates prefixes of length exactly d1 (d1 climbing from the
// lower bound); phase 2 is tried only at a G1 prefix, and only when the
// prefix does not end in a phase-2 move (such a prefix is a duplicate: the
// same G1 state is reached with that move counted in phase 2). Phase 2
// climbs its own depth from the heuristic minimum, so the first completion
// for a prefix is its shortest. The search keeps the best total found and
// stops a phase once it can no longer beat it. Nodes are the only budget.
const IS_P2 = new Uint8Array(18);
for (const m of P2MOVES) IS_P2[m] = 1;
let nodeLimit = 0;
let nodes = 0;
let dbgP1 = 0, dbgP2 = 0, dbgG1 = 0, dbgP2Calls = 0;
const PATH = new Int16Array(64); // moves along the current DFS path
const EP = new Uint8Array(12); // edge array along the phase-1 path
const EP_TMP = new Uint8Array(12);
let best = null, bestLen = 0, stopSearch = false, firstOnly = false;

// Phase-1 distance: the max of the joint (orientation, slice-comb) tables
// and the joint (twist, flip) table; each is an exact distance of a
// projection, hence a lower bound on the moves still needed to reach G1.
function dist1(twist, flip, slice) {
  const comb = (slice / 24) | 0;
  const a = sliceFlipPrun[flip * 495 + comb];
  const b = sliceTwistPrun[twist * 495 + comb];
  const c = twistFlipPrun[twist * 2048 + flip];
  return a > b ? (a > c ? a : c) : (b > c ? b : c);
}
// Phase-2 distance: the max of the (partial perm, slice perm, parity)
// tables for corners and edges.
function dist2(cp6, ep6, sp, parity) {
  const a = cp6SpParityPrun[(cp6 * 24 + sp) * 2 + parity];
  const b = ep6SpParityPrun[(ep6 * 24 + sp) * 2 + parity];
  return a > b ? a : b;
}

// Apply move m to the in-place edge array EP.
function epApply(m) {
  for (let i = 0; i < 12; i++) EP_TMP[i] = EP[i];
  const base = m * 12;
  for (let i = 0; i < 12; i++) EP[i] = EP_TMP[epPos[base + i]];
}
// Allowed next face after lastFace (-1 at root): not the same face, and the
// opposite face only in the order U->D, R->L, F->B (never D->U, L->R, B->F).
function faceAllowed(face, lastFace) {
  if (lastFace < 0) return true;
  if (face === lastFace) return false;
  if (lastFace >= 3 && face === lastFace - 3) return false;
  return true;
}

// Phase-2 depth-limited search from a G1 state. togo counts down; the
// heuristic prunes whatever cannot finish in time. Fixed move order.
function phase2(depth, togo, cp6, ep6, sp, parity, lastFace) {
  if (++nodes > nodeLimit) {
    stopSearch = true;
    return false;
  }
  dbgP2++;
  if (togo === 0) return dist2(cp6, ep6, sp, parity) === 0;
  if (dist2(cp6, ep6, sp, parity) > togo) return false;
  for (let j = 0; j < 10; j++) {
    const m = P2MOVES[j];
    const face = (m / 3) | 0;
    if (!faceAllowed(face, lastFace)) continue;
    PATH[depth] = m;
    if (phase2(depth + 1, togo - 1, cp6Move2[j * 20160 + cp6], ep6Move2[j * 20160 + ep6], spMove2[j * 24 + sp], parity ^ parityDelta[j], face)) return true;
    if (stopSearch) return false;
  }
  return false;
}

// Try to complete the G1 prefix path[0..d1] (cp/slice are that node's
// coordinates, EP its edge array). d2 climbs from the heuristic minimum, so
// the first completion for this prefix is its shortest; it is kept only
// when it beats the best total so far.
function startPhase2(d1, cp, slice) {
  const cp6 = cp6OfCp[cp];
  const ep6 = ep6Of(EP);
  const sp = slice % 24;
  const parity = parityOfCp[cp];
  const last = d1 === 0 ? -1 : (PATH[d1 - 1] / 3) | 0;
  const d2min = dist2(cp6, ep6, sp, parity);
  dbgG1++;
  for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
    dbgP2Calls++;
    if (phase2(d1, d2, cp6, ep6, sp, parity, last)) {
      best = Array.from(PATH.slice(0, d1 + d2));
      bestLen = d1 + d2;
      if (firstOnly) stopSearch = true;
      return;
    }
    if (stopSearch) return;
  }
}

// Phase-1 depth-limited search: prefixes of length exactly `togo` more
// moves. At togo 0 the prefix is complete: when it is a G1 state (and does
// not end in a phase-2 move) its phase-2 completion is tried. Fixed move
// order; the joint heuristic does the pruning.
function phase1(depth, togo, twist, flip, slice, cp, lastFace) {
  if (++nodes > nodeLimit) {
    stopSearch = true;
    return;
  }
  dbgP1++;
  if (togo === 0) {
    if (dist1(twist, flip, slice) === 0 && (depth === 0 || !IS_P2[PATH[depth - 1]])) startPhase2(depth, cp, slice);
    return;
  }
  if (dist1(twist, flip, slice) > togo) return;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (!faceAllowed(face, lastFace)) continue;
    PATH[depth] = m;
    epApply(m);
    phase1(depth + 1, togo - 1, twistMove[m * 2187 + twist], flipMove[m * 2048 + flip], sliceMove[m * 11880 + slice], cpMove[m * 40320 + cp], face);
    epApply(INV_MOVE[m]);
    if (stopSearch) return;
  }
}

// Solve one cube. maxLength: longest solution accepted. first: stop at the
// first solution found (guarantee pass); otherwise keep searching for
// shorter ones until the node cap is spent or no shorter total is possible.
// Returns the best move list found, or null when none fits maxLength.
function solveCubeSearch(cube, maxLength, cap, first) {
  const { twist, flip, slice, cp } = coordsOf(cube);
  for (let i = 0; i < 12; i++) EP[i] = cube.ep[i];
  nodeLimit = nodes + cap;
  best = null;
  bestLen = maxLength + 1;
  stopSearch = false;
  firstOnly = first;
  const lb1 = dist1(twist, flip, slice);
  for (let d1 = lb1; d1 < bestLen && !stopSearch; d1++) {
    phase1(0, d1, twist, flip, slice, cp, -1);
  }
  return best;
}
function rootLowerBound(cube) {
  const { twist, flip, slice } = coordsOf(cube);
  return dist1(twist, flip, slice);
}

// ---------- driver ----------
// Total node budget for the whole run (the only budget: no clock is read).
// Calibrated after measuring nodes/sec on this machine; the grader's
// container is assumed similar or slower, so this stays conservative.
const TOTAL_NODE_BUDGET = 80000000;
// One improvement step may spend at most this many nodes: a step that needs
// more is abandoned (its budget rolls to later cubes), so a single hard
// cube cannot eat the whole run proving it cannot improve.
const STEP_NODE_CAP = 7000000;
const GUARANTEE_LENGTH = 22;

function solveCube(cube, allowance) {
  // Returns { moves, spent, failed }.
  const startNodes = nodes;
  const lb = rootLowerBound(cube);
  // Guarantee pass: the first solution up to 22 moves (a solution of
  // length <= 18 always exists: the scramble inverse).
  let best = solveCubeSearch(cube, GUARANTEE_LENGTH, allowance, true);
  if (best === null) {
    const left = allowance - (nodes - startNodes);
    if (left > 0) best = solveCubeSearch(cube, 24, left, true);
    if (best === null) return { moves: [], spent: nodes - startNodes, failed: true };
  }
  // Improvement pass: keep searching for shorter solutions with the
  // remaining allowance, one move shorter at a time. Each step stops at the
  // first solution found (first=true), so a step is cheap; the loop repeats
  // until no shorter solution is found within the allowance.
  for (;;) {
    const left = allowance - (nodes - startNodes);
    if (left <= 0) break;
    if (best.length <= lb) break;
    const stepCap = Math.min(STEP_NODE_CAP, left);
    const r = solveCubeSearch(cube, best.length - 1, stepCap, true);
    if (r === null) break;
    best = r;
  }
  return { moves: best, spent: nodes - startNodes, failed: false };
}

function main() {
  const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  buildMoveTables();
  buildPruningTables();
  const ids = readdirSync(INPUT).sort();
  let budget = TOTAL_NODE_BUDGET;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const text = readFileSync(join(INPUT, id, 'cube.txt'), 'utf8').trim();
    const cube = fromFacelets(text);
    let moves = [];
    if (cube === null) {
      moves = [];
    } else if (cube.cp.every((v, k) => v === k) && cube.co.every((v) => v === 0) && cube.ep.every((v, k) => v === k) && cube.eo.every((v) => v === 0)) {
      moves = [];
    } else {
      const left = ids.length - i;
      const share = Math.floor(budget / left);
      const res = solveCube(cube, share);
      budget -= res.spent;
      moves = res.moves;
      if (process.env.RUBIKS_DEBUG) {
        console.error(`${id}: ${moves.length} moves, spent ${res.spent} nodes, budget left ${budget}${res.failed ? ' (FAILED)' : ''}`);
      }
    }
    mkdirSync(join(OUTPUT, id), { recursive: true });
    writeFileSync(join(OUTPUT, id, 'solution.txt'), moves.map((m) => MOVE_NAMES[m]).join(' ') + '\n');
  }
  if (process.env.RUBIKS_DEBUG) console.error(`total nodes: ${nodes}`);
}

function dbgStats() {
  return { nodes, p1: dbgP1, p2: dbgP2, g1: dbgG1, p2calls: dbgP2Calls };
}
function dbgReset() {
  nodes = 0; dbgP1 = 0; dbgP2 = 0; dbgG1 = 0; dbgP2Calls = 0;
}
export { buildMoveTables, buildPruningTables, fromFacelets, toFacelets, turnFace, solvedCubie, coordsOf, twistOf, flipOf, sliceOf, cpOf, epUDOf, cubeFromTwist, cubeFromFlip, cubeFromSlice, cubeFromCp, cubeFromEpUD, cp6Of, ep6Of, parityOfPerm, cubeFromCp6, cubeFromEp6, unrankCombK, solveCubeSearch, rootLowerBound, MOVE_NAMES, P2MOVES, BASIC, twistMove, flipMove, sliceMove, cpMove, epPos, sliceCombMove, cp6Move2, ep6Move2, spMove2, parityDelta, cp6OfCp, parityOfCp, twistPrun, flipPrun, slicePrun, twistFlipPrun, sliceFlipPrun, sliceTwistPrun, cp6SpParityPrun, ep6SpParityPrun };
export { dbgStats, dbgReset };

if (!process.env.RUBIKS_NO_MAIN) main();
