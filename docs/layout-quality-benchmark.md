# Layout Quality Benchmark Results

Environment: Node v26.13.1; win32/x64; CPU Intel(R) Core(TM) i5-8265U CPU @ 1.60GHz.
Seed: 1592594996; performance warm-up: 1; measured repeats: 3.

Structural fixtures are timed once for diagnostic context. The 10, 25, 50, and 100 node seeded cases use one warm-up and report the median of the measured runs. Runtime covers layout generation; quality evaluation is excluded.

Combinatorial crossings sum each hierarchical scope's final adjacent-layer crossing count. Geometric crossings count unique strict interior intersection points for each edge pair. Shared canonical endpoints themselves, other endpoint contacts, and T-junctions are excluded; edges sharing a canonical endpoint can still count proper crossings elsewhere. Collinear overlap is the summed length of positive overlaps for every segment pair belonging to distinct edges; repeated path overlaps are counted per segment pair. Edge-node hits count an edge/node pair when the route enters the interior of a non-endpoint node. Missing/stale routes and layout routing diagnostics count as failures; failures and missing geometry lead the quality rank so an incomplete layout cannot score better by omitting paths.

Route endpoints are reconstructed from final node geometry and node shapes. Node overlap requires positive-area overlap. Bends are counted after adjacent collinear segments are merged. Bounding area covers node and region rectangles and route points. Region containment checks direct member nodes and child regions.

| Graph | Nodes | Edges | Strategy | Comb. crossings | Geometric crossings | Node overlaps | Edge-node hits | Edge length | Bends | Collinear overlap | Bounding area | Region violations | Missing geometry | Routing failures | Runtime ms |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| linear-chain | 10 | 9 | default-baseline | 0 | 0 | 0 | 0 | 720.00 | 0 | 0.00 | 60480.00 | 0 | 0 | 0 | 77.13 (single) |
| linear-chain | 10 | 9 | no-crossing-reduction | 0 | 0 | 0 | 0 | 720.00 | 0 | 0.00 | 60480.00 | 0 | 0 | 0 | 7.99 (single) |
| linear-chain | 10 | 9 | barycenter | 0 | 0 | 0 | 0 | 720.00 | 0 | 0.00 | 60480.00 | 0 | 0 | 0 | 5.68 (single) |
| linear-chain | 10 | 9 | median | 0 | 0 | 0 | 0 | 720.00 | 0 | 0.00 | 60480.00 | 0 | 0 | 0 | 54.58 (single) |
| linear-chain | 10 | 9 | barycenter-transposition | 0 | 0 | 0 | 0 | 720.00 | 0 | 0.00 | 60480.00 | 0 | 0 | 0 | 5.38 (single) |
| linear-chain | 10 | 9 | median-transposition | 0 | 0 | 0 | 0 | 720.00 | 0 | 0.00 | 60480.00 | 0 | 0 | 0 | 8.51 (single) |
| diamond | 4 | 4 | default-baseline | 0 | 0 | 0 | 0 | 528.00 | 4 | 80.00 | 42880.00 | 0 | 0 | 0 | 4.17 (single) |
| diamond | 4 | 4 | no-crossing-reduction | 0 | 0 | 0 | 0 | 528.00 | 4 | 80.00 | 42880.00 | 0 | 0 | 0 | 2.55 (single) |
| diamond | 4 | 4 | barycenter | 0 | 0 | 0 | 0 | 528.00 | 4 | 80.00 | 42880.00 | 0 | 0 | 0 | 2.57 (single) |
| diamond | 4 | 4 | median | 0 | 0 | 0 | 0 | 528.00 | 4 | 80.00 | 42880.00 | 0 | 0 | 0 | 2.54 (single) |
| diamond | 4 | 4 | barycenter-transposition | 0 | 0 | 0 | 0 | 528.00 | 4 | 80.00 | 42880.00 | 0 | 0 | 0 | 2.95 (single) |
| diamond | 4 | 4 | median-transposition | 0 | 0 | 0 | 0 | 528.00 | 4 | 80.00 | 42880.00 | 0 | 0 | 0 | 4.52 (single) |
| reverse-matching | 6 | 3 | default-baseline | 0 | 0 | 0 | 0 | 240.00 | 0 | 0.00 | 40128.00 | 0 | 0 | 0 | 4.55 (single) |
| reverse-matching | 6 | 3 | no-crossing-reduction | 3 | 3 | 0 | 0 | 677.44 | 8 | 0.00 | 46426.50 | 0 | 0 | 0 | 4.05 (single) |
| reverse-matching | 6 | 3 | barycenter | 0 | 0 | 0 | 0 | 240.00 | 0 | 0.00 | 40128.00 | 0 | 0 | 0 | 3.01 (single) |
| reverse-matching | 6 | 3 | median | 0 | 0 | 0 | 0 | 240.00 | 0 | 0.00 | 40128.00 | 0 | 0 | 0 | 2.67 (single) |
| reverse-matching | 6 | 3 | barycenter-transposition | 0 | 0 | 0 | 0 | 240.00 | 0 | 0.00 | 40128.00 | 0 | 0 | 0 | 2.27 (single) |
| reverse-matching | 6 | 3 | median-transposition | 0 | 0 | 0 | 0 | 240.00 | 0 | 0.00 | 40128.00 | 0 | 0 | 0 | 2.12 (single) |
| long-edge-branching | 8 | 9 | default-baseline | 0 | 0 | 0 | 0 | 2235.50 | 30 | 346.32 | 136027.98 | 0 | 0 | 0 | 64.91 (single) |
| long-edge-branching | 8 | 9 | no-crossing-reduction | 0 | 0 | 0 | 0 | 2235.50 | 30 | 346.32 | 136027.98 | 0 | 0 | 0 | 25.49 (single) |
| long-edge-branching | 8 | 9 | barycenter | 0 | 0 | 0 | 0 | 2235.50 | 30 | 346.32 | 136027.98 | 0 | 0 | 0 | 27.48 (single) |
| long-edge-branching | 8 | 9 | median | 0 | 0 | 0 | 0 | 2235.50 | 30 | 346.32 | 136027.98 | 0 | 0 | 0 | 36.88 (single) |
| long-edge-branching | 8 | 9 | barycenter-transposition | 0 | 0 | 0 | 0 | 2235.50 | 30 | 346.32 | 136027.98 | 0 | 0 | 0 | 14.32 (single) |
| long-edge-branching | 8 | 9 | median-transposition | 0 | 0 | 0 | 0 | 2235.50 | 30 | 346.32 | 136027.98 | 0 | 0 | 0 | 20.32 (single) |
| complete-two-by-two | 4 | 4 | default-baseline | 1 | 1 | 0 | 0 | 548.72 | 8 | 145.64 | 25894.63 | 0 | 0 | 0 | 7.61 (single) |
| complete-two-by-two | 4 | 4 | no-crossing-reduction | 1 | 1 | 0 | 0 | 548.72 | 8 | 145.64 | 25894.63 | 0 | 0 | 0 | 2.39 (single) |
| complete-two-by-two | 4 | 4 | barycenter | 1 | 1 | 0 | 0 | 548.72 | 8 | 145.64 | 25894.63 | 0 | 0 | 0 | 2.01 (single) |
| complete-two-by-two | 4 | 4 | median | 1 | 1 | 0 | 0 | 548.72 | 8 | 145.64 | 25894.63 | 0 | 0 | 0 | 2.28 (single) |
| complete-two-by-two | 4 | 4 | barycenter-transposition | 1 | 1 | 0 | 0 | 548.72 | 8 | 145.64 | 25894.63 | 0 | 0 | 0 | 2.17 (single) |
| complete-two-by-two | 4 | 4 | median-transposition | 1 | 1 | 0 | 0 | 548.72 | 8 | 145.64 | 25894.63 | 0 | 0 | 0 | 6.00 (single) |
| dense-layered | 16 | 48 | default-baseline | 108 | 114 | 0 | 0 | 9853.94 | 132 | 7871.64 | 151795.95 | 0 | 0 | 0 | 121.63 (single) |
| dense-layered | 16 | 48 | no-crossing-reduction | 108 | 114 | 0 | 0 | 9853.94 | 132 | 7871.64 | 151795.95 | 0 | 0 | 0 | 72.36 (single) |
| dense-layered | 16 | 48 | barycenter | 108 | 114 | 0 | 0 | 9853.94 | 132 | 7871.64 | 151795.95 | 0 | 0 | 0 | 132.29 (single) |
| dense-layered | 16 | 48 | median | 108 | 114 | 0 | 0 | 9853.94 | 132 | 7871.64 | 151795.95 | 0 | 0 | 0 | 72.22 (single) |
| dense-layered | 16 | 48 | barycenter-transposition | 108 | 114 | 0 | 0 | 9853.94 | 132 | 7871.64 | 151795.95 | 0 | 0 | 0 | 139.17 (single) |
| dense-layered | 16 | 48 | median-transposition | 108 | 114 | 0 | 0 | 9853.94 | 132 | 7871.64 | 151795.95 | 0 | 0 | 0 | 190.12 (single) |
| directed-cycle | 8 | 8 | default-baseline | 0 | 0 | 0 | 0 | 1440.00 | 4 | 26.00 | 67840.00 | 0 | 0 | 0 | 7.46 (single) |
| directed-cycle | 8 | 8 | no-crossing-reduction | 0 | 0 | 0 | 0 | 1440.00 | 4 | 26.00 | 67840.00 | 0 | 0 | 0 | 4.47 (single) |
| directed-cycle | 8 | 8 | barycenter | 0 | 0 | 0 | 0 | 1440.00 | 4 | 26.00 | 67840.00 | 0 | 0 | 0 | 3.56 (single) |
| directed-cycle | 8 | 8 | median | 0 | 0 | 0 | 0 | 1440.00 | 4 | 26.00 | 67840.00 | 0 | 0 | 0 | 3.77 (single) |
| directed-cycle | 8 | 8 | barycenter-transposition | 0 | 0 | 0 | 0 | 1440.00 | 4 | 26.00 | 67840.00 | 0 | 0 | 0 | 10.52 (single) |
| directed-cycle | 8 | 8 | median-transposition | 0 | 0 | 0 | 0 | 1440.00 | 4 | 26.00 | 67840.00 | 0 | 0 | 0 | 7.43 (single) |
| multiple-cycles | 7 | 8 | default-baseline | 0 | 0 | 0 | 0 | 1743.68 | 19 | 365.73 | 106929.69 | 0 | 0 | 0 | 11.48 (single) |
| multiple-cycles | 7 | 8 | no-crossing-reduction | 1 | 1 | 0 | 0 | 2195.04 | 17 | 345.30 | 136789.06 | 0 | 0 | 0 | 9.42 (single) |
| multiple-cycles | 7 | 8 | barycenter | 0 | 0 | 0 | 0 | 1743.68 | 19 | 365.73 | 106929.69 | 0 | 0 | 0 | 11.21 (single) |
| multiple-cycles | 7 | 8 | median | 0 | 0 | 0 | 0 | 1743.68 | 19 | 365.73 | 106929.69 | 0 | 0 | 0 | 14.71 (single) |
| multiple-cycles | 7 | 8 | barycenter-transposition | 0 | 0 | 0 | 0 | 1743.68 | 19 | 365.73 | 106929.69 | 0 | 0 | 0 | 4.55 (single) |
| multiple-cycles | 7 | 8 | median-transposition | 0 | 0 | 0 | 0 | 1743.68 | 19 | 365.73 | 106929.69 | 0 | 0 | 0 | 19.17 (single) |
| self-loops | 6 | 9 | default-baseline | 0 | 0 | 0 | 0 | 1448.00 | 32 | 91.00 | 57868.00 | 0 | 0 | 0 | 4.42 (single) |
| self-loops | 6 | 9 | no-crossing-reduction | 0 | 0 | 0 | 0 | 1448.00 | 32 | 91.00 | 57868.00 | 0 | 0 | 0 | 7.19 (single) |
| self-loops | 6 | 9 | barycenter | 0 | 0 | 0 | 0 | 1448.00 | 32 | 91.00 | 57868.00 | 0 | 0 | 0 | 6.81 (single) |
| self-loops | 6 | 9 | median | 0 | 0 | 0 | 0 | 1448.00 | 32 | 91.00 | 57868.00 | 0 | 0 | 0 | 4.78 (single) |
| self-loops | 6 | 9 | barycenter-transposition | 0 | 0 | 0 | 0 | 1448.00 | 32 | 91.00 | 57868.00 | 0 | 0 | 0 | 7.11 (single) |
| self-loops | 6 | 9 | median-transposition | 0 | 0 | 0 | 0 | 1448.00 | 32 | 91.00 | 57868.00 | 0 | 0 | 0 | 3.61 (single) |
| parallel-edges | 3 | 5 | default-baseline | 0 | 0 | 0 | 0 | 480.00 | 8 | 230.00 | 15544.00 | 0 | 0 | 0 | 2.35 (single) |
| parallel-edges | 3 | 5 | no-crossing-reduction | 0 | 0 | 0 | 0 | 480.00 | 8 | 230.00 | 15544.00 | 0 | 0 | 0 | 3.26 (single) |
| parallel-edges | 3 | 5 | barycenter | 0 | 0 | 0 | 0 | 480.00 | 8 | 230.00 | 15544.00 | 0 | 0 | 0 | 2.13 (single) |
| parallel-edges | 3 | 5 | median | 0 | 0 | 0 | 0 | 480.00 | 8 | 230.00 | 15544.00 | 0 | 0 | 0 | 3.21 (single) |
| parallel-edges | 3 | 5 | barycenter-transposition | 0 | 0 | 0 | 0 | 480.00 | 8 | 230.00 | 15544.00 | 0 | 0 | 0 | 2.09 (single) |
| parallel-edges | 3 | 5 | median-transposition | 0 | 0 | 0 | 0 | 480.00 | 8 | 230.00 | 15544.00 | 0 | 0 | 0 | 1.49 (single) |
| bidirectional-edges | 4 | 4 | default-baseline | 0 | 0 | 0 | 0 | 360.00 | 8 | 26.00 | 21504.00 | 0 | 0 | 0 | 1.38 (single) |
| bidirectional-edges | 4 | 4 | no-crossing-reduction | 0 | 0 | 0 | 0 | 360.00 | 8 | 26.00 | 21504.00 | 0 | 0 | 0 | 1.29 (single) |
| bidirectional-edges | 4 | 4 | barycenter | 0 | 0 | 0 | 0 | 360.00 | 8 | 26.00 | 21504.00 | 0 | 0 | 0 | 4.84 (single) |
| bidirectional-edges | 4 | 4 | median | 0 | 0 | 0 | 0 | 360.00 | 8 | 26.00 | 21504.00 | 0 | 0 | 0 | 1.39 (single) |
| bidirectional-edges | 4 | 4 | barycenter-transposition | 0 | 0 | 0 | 0 | 360.00 | 8 | 26.00 | 21504.00 | 0 | 0 | 0 | 1.29 (single) |
| bidirectional-edges | 4 | 4 | median-transposition | 0 | 0 | 0 | 0 | 360.00 | 8 | 26.00 | 21504.00 | 0 | 0 | 0 | 2.04 (single) |
| disconnected-components | 9 | 5 | default-baseline | 0 | 0 | 0 | 0 | 400.00 | 0 | 0.00 | 98624.00 | 0 | 0 | 0 | 2.83 (single) |
| disconnected-components | 9 | 5 | no-crossing-reduction | 0 | 0 | 0 | 0 | 400.00 | 0 | 0.00 | 98624.00 | 0 | 0 | 0 | 2.85 (single) |
| disconnected-components | 9 | 5 | barycenter | 0 | 0 | 0 | 0 | 400.00 | 0 | 0.00 | 98624.00 | 0 | 0 | 0 | 2.70 (single) |
| disconnected-components | 9 | 5 | median | 0 | 0 | 0 | 0 | 400.00 | 0 | 0.00 | 98624.00 | 0 | 0 | 0 | 2.69 (single) |
| disconnected-components | 9 | 5 | barycenter-transposition | 0 | 0 | 0 | 0 | 400.00 | 0 | 0.00 | 98624.00 | 0 | 0 | 0 | 2.49 (single) |
| disconnected-components | 9 | 5 | median-transposition | 0 | 0 | 0 | 0 | 400.00 | 0 | 0.00 | 98624.00 | 0 | 0 | 0 | 1.66 (single) |
| nested-regions | 6 | 7 | default-baseline | 0 | 0 | 0 | 0 | 1330.00 | 10 | 52.00 | 183040.00 | 0 | 0 | 0 | 29.36 (single) |
| nested-regions | 6 | 7 | no-crossing-reduction | 0 | 0 | 0 | 0 | 1330.00 | 10 | 52.00 | 183040.00 | 0 | 0 | 0 | 14.54 (single) |
| nested-regions | 6 | 7 | barycenter | 0 | 0 | 0 | 0 | 1330.00 | 10 | 52.00 | 183040.00 | 0 | 0 | 0 | 12.03 (single) |
| nested-regions | 6 | 7 | median | 0 | 0 | 0 | 0 | 1330.00 | 10 | 52.00 | 183040.00 | 0 | 0 | 0 | 9.71 (single) |
| nested-regions | 6 | 7 | barycenter-transposition | 0 | 0 | 0 | 0 | 1330.00 | 10 | 52.00 | 183040.00 | 0 | 0 | 0 | 6.03 (single) |
| nested-regions | 6 | 7 | median-transposition | 0 | 0 | 0 | 0 | 1330.00 | 10 | 52.00 | 183040.00 | 0 | 0 | 0 | 4.07 (single) |
| cross-region-transitions | 5 | 6 | default-baseline | 0 | 1 | 0 | 0 | 1439.75 | 14 | 52.00 | 105045.00 | 0 | 0 | 0 | 5.84 (single) |
| cross-region-transitions | 5 | 6 | no-crossing-reduction | 0 | 1 | 0 | 0 | 1439.75 | 14 | 52.00 | 105045.00 | 0 | 0 | 0 | 5.74 (single) |
| cross-region-transitions | 5 | 6 | barycenter | 0 | 1 | 0 | 0 | 1439.75 | 14 | 52.00 | 105045.00 | 0 | 0 | 0 | 4.48 (single) |
| cross-region-transitions | 5 | 6 | median | 0 | 1 | 0 | 0 | 1439.75 | 14 | 52.00 | 105045.00 | 0 | 0 | 0 | 4.74 (single) |
| cross-region-transitions | 5 | 6 | barycenter-transposition | 0 | 1 | 0 | 0 | 1439.75 | 14 | 52.00 | 105045.00 | 0 | 0 | 0 | 6.19 (single) |
| cross-region-transitions | 5 | 6 | median-transposition | 0 | 1 | 0 | 0 | 1439.75 | 14 | 52.00 | 105045.00 | 0 | 0 | 0 | 8.01 (single) |
| mixed-node-sizes | 8 | 8 | default-baseline | 0 | 1 | 0 | 0 | 954.13 | 16 | 26.00 | 143698.11 | 0 | 0 | 0 | 15.68 (single) |
| mixed-node-sizes | 8 | 8 | no-crossing-reduction | 0 | 1 | 0 | 0 | 954.13 | 16 | 26.00 | 143698.11 | 0 | 0 | 0 | 11.85 (single) |
| mixed-node-sizes | 8 | 8 | barycenter | 0 | 1 | 0 | 0 | 954.13 | 16 | 26.00 | 143698.11 | 0 | 0 | 0 | 7.37 (single) |
| mixed-node-sizes | 8 | 8 | median | 0 | 1 | 0 | 0 | 954.13 | 16 | 26.00 | 143698.11 | 0 | 0 | 0 | 7.10 (single) |
| mixed-node-sizes | 8 | 8 | barycenter-transposition | 0 | 1 | 0 | 0 | 954.13 | 16 | 26.00 | 143698.11 | 0 | 0 | 0 | 6.48 (single) |
| mixed-node-sizes | 8 | 8 | median-transposition | 0 | 1 | 0 | 0 | 954.13 | 16 | 26.00 | 143698.11 | 0 | 0 | 0 | 10.93 (single) |
| fixed-geometry | 4 | 3 | default-baseline | 0 | 0 | 0 | 0 | 312.00 | 0 | 0.00 | 25536.00 | 0 | 0 | 0 | 2.29 (single) |
| fixed-geometry | 4 | 3 | no-crossing-reduction | 0 | 0 | 0 | 0 | 312.00 | 0 | 0.00 | 25536.00 | 0 | 0 | 0 | 1.13 (single) |
| fixed-geometry | 4 | 3 | barycenter | 0 | 0 | 0 | 0 | 312.00 | 0 | 0.00 | 25536.00 | 0 | 0 | 0 | 1.08 (single) |
| fixed-geometry | 4 | 3 | median | 0 | 0 | 0 | 0 | 312.00 | 0 | 0.00 | 25536.00 | 0 | 0 | 0 | 0.95 (single) |
| fixed-geometry | 4 | 3 | barycenter-transposition | 0 | 0 | 0 | 0 | 312.00 | 0 | 0.00 | 25536.00 | 0 | 0 | 0 | 0.83 (single) |
| fixed-geometry | 4 | 3 | median-transposition | 0 | 0 | 0 | 0 | 312.00 | 0 | 0.00 | 25536.00 | 0 | 0 | 0 | 0.88 (single) |
| seeded-10 | 10 | 10 | default-baseline | 1 | 3 | 0 | 0 | 2783.59 | 29 | 618.49 | 230808.00 | 0 | 0 | 0 | 25.81 |
| seeded-10 | 10 | 10 | no-crossing-reduction | 5 | 11 | 0 | 0 | 3567.10 | 35 | 1188.45 | 234899.55 | 0 | 0 | 0 | 19.28 |
| seeded-10 | 10 | 10 | barycenter | 1 | 3 | 0 | 0 | 2843.14 | 29 | 704.68 | 230808.00 | 0 | 0 | 0 | 16.82 |
| seeded-10 | 10 | 10 | median | 1 | 7 | 0 | 0 | 2930.44 | 30 | 116.44 | 230808.00 | 0 | 0 | 0 | 16.70 |
| seeded-10 | 10 | 10 | barycenter-transposition | 1 | 3 | 0 | 0 | 2783.59 | 29 | 618.49 | 230808.00 | 0 | 0 | 0 | 21.78 |
| seeded-10 | 10 | 10 | median-transposition | 1 | 5 | 0 | 0 | 2870.89 | 30 | 98.34 | 230808.00 | 0 | 0 | 0 | 26.60 |
| seeded-25 | 25 | 25 | default-baseline | 3 | 9 | 0 | 0 | 6083.04 | 66 | 614.36 | 687887.98 | 0 | 0 | 0 | 94.72 |
| seeded-25 | 25 | 25 | no-crossing-reduction | 39 | 37 | 0 | 0 | 11051.19 | 80 | 4225.10 | 692086.40 | 0 | 0 | 0 | 76.73 |
| seeded-25 | 25 | 25 | barycenter | 3 | 9 | 0 | 0 | 6083.04 | 66 | 614.36 | 687887.98 | 0 | 0 | 0 | 84.29 |
| seeded-25 | 25 | 25 | median | 8 | 14 | 0 | 0 | 7869.50 | 75 | 1306.45 | 765061.44 | 0 | 0 | 0 | 80.96 |
| seeded-25 | 25 | 25 | barycenter-transposition | 3 | 9 | 0 | 0 | 6083.04 | 66 | 614.36 | 687887.98 | 0 | 0 | 0 | 98.00 |
| seeded-25 | 25 | 25 | median-transposition | 5 | 9 | 0 | 0 | 7000.88 | 68 | 689.17 | 651966.03 | 0 | 0 | 0 | 96.99 |
| seeded-50 | 50 | 62 | default-baseline | 58 | 98 | 0 | 0 | 28519.47 | 226 | 7297.84 | 1841058.89 | 0 | 0 | 0 | 1050.11 |
| seeded-50 | 50 | 62 | no-crossing-reduction | 207 | 127 | 0 | 0 | 74494.36 | 282 | 147418.67 | 3622143.29 | 0 | 0 | 0 | 742.09 |
| seeded-50 | 50 | 62 | barycenter | 58 | 98 | 0 | 0 | 28519.47 | 226 | 7297.84 | 1841058.89 | 0 | 0 | 0 | 750.34 |
| seeded-50 | 50 | 62 | median | 57 | 85 | 0 | 0 | 29348.48 | 231 | 8899.98 | 1840422.18 | 0 | 0 | 0 | 749.87 |
| seeded-50 | 50 | 62 | barycenter-transposition | 58 | 98 | 0 | 0 | 28519.47 | 226 | 7297.84 | 1841058.89 | 0 | 0 | 0 | 1290.30 |
| seeded-50 | 50 | 62 | median-transposition | 57 | 85 | 0 | 0 | 29348.48 | 231 | 8899.98 | 1840422.18 | 0 | 0 | 0 | 1104.29 |
| seeded-100 | 100 | 123 | default-baseline | 134 | 242 | 0 | 0 | 75715.26 | 538 | 44956.04 | 5260288.00 | 0 | 0 | 0 | 13576.48 |
| seeded-100 | 100 | 123 | no-crossing-reduction | 861 | 483 | 0 | 0 | 196969.44 | 620 | 817837.38 | 8703560.71 | 0 | 0 | 0 | 5797.06 |
| seeded-100 | 100 | 123 | barycenter | 134 | 242 | 0 | 0 | 75715.26 | 538 | 44956.04 | 5260288.00 | 0 | 0 | 0 | 2478.54 |
| seeded-100 | 100 | 123 | median | 154 | 276 | 0 | 0 | 87841.01 | 554 | 92465.46 | 5349075.28 | 0 | 0 | 0 | 4048.64 |
| seeded-100 | 100 | 123 | barycenter-transposition | 134 | 242 | 0 | 0 | 75715.26 | 538 | 44956.04 | 5260288.00 | 0 | 0 | 0 | 6916.45 |
| seeded-100 | 100 | 123 | median-transposition | 156 | 198 | 0 | 0 | 89986.86 | 557 | 114682.97 | 5435807.18 | 0 | 0 | 0 | 7870.26 |

## Seeded strategy comparison

Crossing deltas are percentage reductions relative to the default baseline; positive values mean fewer crossings and negative values mean more. Runtime delta is the percentage change relative to the baseline; positive values mean slower.

| Graph | Strategy | Combinatorial reduction | Geometric reduction | Runtime change |
| --- | --- | ---: | ---: | ---: |
| seeded-10 | no-crossing-reduction | -400.0% | -266.7% | -25.3% |
| seeded-10 | barycenter | 0.0% | 0.0% | -34.8% |
| seeded-10 | median | 0.0% | -133.3% | -35.3% |
| seeded-10 | barycenter-transposition | 0.0% | 0.0% | -15.6% |
| seeded-10 | median-transposition | 0.0% | -66.7% | +3.0% |
| seeded-25 | no-crossing-reduction | -1200.0% | -311.1% | -19.0% |
| seeded-25 | barycenter | 0.0% | 0.0% | -11.0% |
| seeded-25 | median | -166.7% | -55.6% | -14.5% |
| seeded-25 | barycenter-transposition | 0.0% | 0.0% | +3.5% |
| seeded-25 | median-transposition | -66.7% | 0.0% | +2.4% |
| seeded-50 | no-crossing-reduction | -256.9% | -29.6% | -29.3% |
| seeded-50 | barycenter | 0.0% | 0.0% | -28.5% |
| seeded-50 | median | +1.7% | +13.3% | -28.6% |
| seeded-50 | barycenter-transposition | 0.0% | 0.0% | +22.9% |
| seeded-50 | median-transposition | +1.7% | +13.3% | +5.2% |
| seeded-100 | no-crossing-reduction | -542.5% | -99.6% | -57.3% |
| seeded-100 | barycenter | 0.0% | 0.0% | -81.7% |
| seeded-100 | median | -14.9% | -14.0% | -70.2% |
| seeded-100 | barycenter-transposition | 0.0% | 0.0% | -49.1% |
| seeded-100 | median-transposition | -16.4% | +18.2% | -42.0% |

## Interpretation and limitations

The default strategy is retained as the production baseline; the no-reduction strategy is a control. Compare both crossing metrics and the secondary quality columns: fewer crossings do not necessarily imply shorter routes or better bounds. These seeded measurements show fixture-specific trade-offs and do not establish a universally best strategy or global optimality.

The benchmark does not model label collisions, visual salience, animation, or perceptual route quality. Seeded graphs are sparse layered graphs, so additional seeds, denser large graphs, and controlled direction/spacing comparisons would improve coverage. Runtime is environment- and load-dependent and is not a test threshold.

## Reproduce

Run `npm ci`, then `node scripts/run-layout-quality-benchmark.mjs`. The opt-in benchmark test performs one warm-up and three timed runs for each seeded graph/strategy, verifies repeat determinism, and writes this report. `npm test` runs the fast metric and fixture tests without the long-duration benchmark. Production layout defaults and public APIs are unchanged.
