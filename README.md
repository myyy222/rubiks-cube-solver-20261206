# Rubik's Cube Solver — make.fun entry

Kociemba two-phase solver (cubejs structure, reimplemented from scratch in plain
JavaScript, no dependencies). Solves any 54-letter facelet cube (Kociemba order
U R F D L B) in ~20 moves, deterministic, ~20 s wall for 10 cubes on 1 CPU.

## Run

```
node main.ts
```

Reads `/input/<id>/cube.txt` for `i001`–`i010`, writes `/output/<id>/solution.txt`
(moves separated by whitespace; `U`, `U2`, `U'` each count as one move).
`MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` override the paths.

## Method

- Coordinates: twist 3^7, flip 2^11, slice 11880 (comb*24+perm), corner perm
  8!, UD-edge perm; partial perms cp6/ep6 (6 cubies over 8 positions, 20160)
  plus parity.
- Move tables built by the canonical-cube trick; pruning tables by BFS:
  twist/flip/slice, combined twistFlip, sliceFlip, sliceTwist, and phase-2
  pair+parity tables.
- Phase 1 enumerates G1 prefixes (exact depth, IDA* on the heuristic); phase 2
  completes inside G1. Move order: no same face twice; opposite faces only
  U→D, R→L, F→B (commuting symmetry-break).
- Node-count budget only (80M total, 7M per improvement step) — no clock reads,
  no randomness, so repeated runs are byte-identical.

## Results (local, Node 24)

- Practice set: 10/10 solved, lengths 20,20,20,20,19,20,21,18,19,20;
  official kit scorer 654,699 on the earlier run (projected ~667k at the
  final step cap); guarantee-only baseline ~585.
- 10 fresh random 16–18-move scrambles: 10/10 solved, mean length 18.2,
  projected score 752,025.
- Determinism: two full runs byte-identical.
- Two-model review (Gemini + DeepSeek): no real bugs found.
