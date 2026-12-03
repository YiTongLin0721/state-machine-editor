# Layout Quality Benchmark Results

Environment: Node v26.13.1; win32/x64; CPU Intel(R) Core(TM) i5-8265U CPU @ 1.60GHz.
Seed: 1592594996; performance warm-up: 1; measured repeats: 3.

Structural fixtures are timed once for diagnostic context. The 10, 25, 50, and 100 node seeded cases use one warm-up and report the median of the measured runs. Runtime covers layout generation; quality evaluation is excluded.

Combinatorial crossings sum each hierarchical scope's final adjacent-layer crossing count. Geometric crossings count unique strict interior intersection points for each edge pair. Shared canonical endpoints themselves, other endpoint contacts, and T-junctions are excluded; edges sharing a canonical endpoint can still count proper crossings elsewhere. Collinear overlap sums positive overlaps for segment pairs from distinct edges. Collinearity requires endpoints of both segments to be within 1e-8 diagram units of the other segment's supporting line, independently of segment length. Repeated overlaps are counted per segment pair. Edge-node hits count an edge/node pair when the route enters the interior of a non-endpoint node. Missing, stale, and degenerate routes and layout routing diagnostics count as failures, once per affected edge. A route is degenerate when its reconstructed path has no segment longer than 1e-8 diagram units. Repeated points within an otherwise valid path do not cause a failure. Failures and missing geometry lead the quality rank so incomplete layouts cannot score better by omitting paths.

Route endpoints are reconstructed from final node geometry and node shapes. Node overlap requires positive-area overlap. Bends are counted after adjacent collinear segments are merged. Bounding area covers node and region rectangles and route points. Region containment checks direct member nodes and child regions.

| Graph | Nodes | Edges | Strategy | Comb. crossings | Geometric crossings | Node overlaps | Edge-node hits | Edge length | Bends | Collinear overlap | Bounding area | Region violations | Missing geometry | Routing failures | Runtime ms |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| linear-chain | 10 | 9 | default-baseline | 0 | 0 | 0 | 0 | 720.00 | 0 | 0.00 | 60480.00 | 0 | 0 | 0 | 25.44 (single) |
| linear-chain | 10 | 9 | no-crossing-reduction | 0 | 0 | 0 | 0 | 720.00 | 0 | 0.00 | 60480.00 | 0 | 0 | 0 | 8.21 (single) |
| linear-chain | 10 | 9 | barycenter | 0 | 0 | 0 | 0 | 720.00 | 0 | 0.00 | 60480.00 | 0 | 0 | 0 | 6.21 (single) |
| linear-chain | 10 | 9 | median | 0 | 0 | 0 | 0 | 720.00 | 0 | 0.00 | 60480.00 | 0 | 0 | 0 | 6.82 (single) |
| linear-chain | 10 | 9 | barycenter-transposition | 0 | 0 | 0 | 0 | 720.00 | 0 | 0.00 | 60480.00 | 0 | 0 | 0 | 8.72 (single) |
| linear-chain | 10 | 9 | median-transposition | 0 | 0 | 0 | 0 | 720.00 | 0 | 0.00 | 60480.00 | 0 | 0 | 0 | 8.56 (single) |
| diamond | 4 | 4 | default-baseline | 0 | 0 | 0 | 0 | 528.00 | 4 | 80.00 | 42880.00 | 0 | 0 | 0 | 5.08 (single) |
| diamond | 4 | 4 | no-crossing-reduction | 0 | 0 | 0 | 0 | 528.00 | 4 | 80.00 | 42880.00 | 0 | 0 | 0 | 3.22 (single) |
| diamond | 4 | 4 | barycenter | 0 | 0 | 0 | 0 | 528.00 | 4 | 80.00 | 42880.00 | 0 | 0 | 0 | 3.08 (single) |
| diamond | 4 | 4 | median | 0 | 0 | 0 | 0 | 528.00 | 4 | 80.00 | 42880.00 | 0 | 0 | 0 | 2.14 (single) |
| diamond | 4 | 4 | barycenter-transposition | 0 | 0 | 0 | 0 | 528.00 | 4 | 80.00 | 42880.00 | 0 | 0 | 0 | 2.86 (single) |
| diamond | 4 | 4 | median-transposition | 0 | 0 | 0 | 0 | 528.00 | 4 | 80.00 | 42880.00 | 0 | 0 | 0 | 2.32 (single) |
| reverse-matching | 6 | 3 | default-baseline | 0 | 0 | 0 | 0 | 240.00 | 0 | 0.00 | 40128.00 | 0 | 0 | 0 | 2.95 (single) |
| reverse-matching | 6 | 3 | no-crossing-reduction | 3 | 3 | 0 | 0 | 677.44 | 8 | 0.00 | 46426.50 | 0 | 0 | 0 | 3.49 (single) |
| reverse-matching | 6 | 3 | barycenter | 0 | 0 | 0 | 0 | 240.00 | 0 | 0.00 | 40128.00 | 0 | 0 | 0 | 2.14 (single) |
| reverse-matching | 6 | 3 | median | 0 | 0 | 0 | 0 | 240.00 | 0 | 0.00 | 40128.00 | 0 | 0 | 0 | 2.57 (single) |
| reverse-matching | 6 | 3 | barycenter-transposition | 0 | 0 | 0 | 0 | 240.00 | 0 | 0.00 | 40128.00 | 0 | 0 | 0 | 2.73 (single) |
| reverse-matching | 6 | 3 | median-transposition | 0 | 0 | 0 | 0 | 240.00 | 0 | 0.00 | 40128.00 | 0 | 0 | 0 | 2.69 (single) |
| long-edge-branching | 8 | 9 | default-baseline | 0 | 0 | 0 | 0 | 2235.50 | 30 | 346.32 | 136027.98 | 0 | 0 | 0 | 20.90 (single) |
| long-edge-branching | 8 | 9 | no-crossing-reduction | 0 | 0 | 0 | 0 | 2235.50 | 30 | 346.32 | 136027.98 | 0 | 0 | 0 | 10.60 (single) |
| long-edge-branching | 8 | 9 | barycenter | 0 | 0 | 0 | 0 | 2235.50 | 30 | 346.32 | 136027.98 | 0 | 0 | 0 | 15.19 (single) |
| long-edge-branching | 8 | 9 | median | 0 | 0 | 0 | 0 | 2235.50 | 30 | 346.32 | 136027.98 | 0 | 0 | 0 | 9.82 (single) |
| long-edge-branching | 8 | 9 | barycenter-transposition | 0 | 0 | 0 | 0 | 2235.50 | 30 | 346.32 | 136027.98 | 0 | 0 | 0 | 7.35 (single) |
| long-edge-branching | 8 | 9 | median-transposition | 0 | 0 | 0 | 0 | 2235.50 | 30 | 346.32 | 136027.98 | 0 | 0 | 0 | 6.44 (single) |
| complete-two-by-two | 4 | 4 | default-baseline | 1 | 1 | 0 | 0 | 548.72 | 8 | 145.64 | 25894.63 | 0 | 0 | 0 | 3.52 (single) |
| complete-two-by-two | 4 | 4 | no-crossing-reduction | 1 | 1 | 0 | 0 | 548.72 | 8 | 145.64 | 25894.63 | 0 | 0 | 0 | 1.66 (single) |
| complete-two-by-two | 4 | 4 | barycenter | 1 | 1 | 0 | 0 | 548.72 | 8 | 145.64 | 25894.63 | 0 | 0 | 0 | 1.85 (single) |
| complete-two-by-two | 4 | 4 | median | 1 | 1 | 0 | 0 | 548.72 | 8 | 145.64 | 25894.63 | 0 | 0 | 0 | 1.55 (single) |
| complete-two-by-two | 4 | 4 | barycenter-transposition | 1 | 1 | 0 | 0 | 548.72 | 8 | 145.64 | 25894.63 | 0 | 0 | 0 | 2.00 (single) |
| complete-two-by-two | 4 | 4 | median-transposition | 1 | 1 | 0 | 0 | 548.72 | 8 | 145.64 | 25894.63 | 0 | 0 | 0 | 1.74 (single) |
| dense-layered | 16 | 48 | default-baseline | 108 | 114 | 0 | 0 | 9853.94 | 132 | 7871.64 | 151795.95 | 0 | 0 | 0 | 77.01 (single) |
| dense-layered | 16 | 48 | no-crossing-reduction | 108 | 114 | 0 | 0 | 9853.94 | 132 | 7871.64 | 151795.95 | 0 | 0 | 0 | 50.51 (single) |
| dense-layered | 16 | 48 | barycenter | 108 | 114 | 0 | 0 | 9853.94 | 132 | 7871.64 | 151795.95 | 0 | 0 | 0 | 67.60 (single) |
| dense-layered | 16 | 48 | median | 108 | 114 | 0 | 0 | 9853.94 | 132 | 7871.64 | 151795.95 | 0 | 0 | 0 | 58.73 (single) |
| dense-layered | 16 | 48 | barycenter-transposition | 108 | 114 | 0 | 0 | 9853.94 | 132 | 7871.64 | 151795.95 | 0 | 0 | 0 | 35.84 (single) |
| dense-layered | 16 | 48 | median-transposition | 108 | 114 | 0 | 0 | 9853.94 | 132 | 7871.64 | 151795.95 | 0 | 0 | 0 | 25.77 (single) |
| directed-cycle | 8 | 8 | default-baseline | 0 | 0 | 0 | 0 | 1440.00 | 4 | 26.00 | 67840.00 | 0 | 0 | 0 | 3.39 (single) |
| directed-cycle | 8 | 8 | no-crossing-reduction | 0 | 0 | 0 | 0 | 1440.00 | 4 | 26.00 | 67840.00 | 0 | 0 | 0 | 2.69 (single) |
| directed-cycle | 8 | 8 | barycenter | 0 | 0 | 0 | 0 | 1440.00 | 4 | 26.00 | 67840.00 | 0 | 0 | 0 | 2.48 (single) |
| directed-cycle | 8 | 8 | median | 0 | 0 | 0 | 0 | 1440.00 | 4 | 26.00 | 67840.00 | 0 | 0 | 0 | 2.45 (single) |
| directed-cycle | 8 | 8 | barycenter-transposition | 0 | 0 | 0 | 0 | 1440.00 | 4 | 26.00 | 67840.00 | 0 | 0 | 0 | 2.58 (single) |
| directed-cycle | 8 | 8 | median-transposition | 0 | 0 | 0 | 0 | 1440.00 | 4 | 26.00 | 67840.00 | 0 | 0 | 0 | 1.69 (single) |
| multiple-cycles | 7 | 8 | default-baseline | 0 | 0 | 0 | 0 | 1743.68 | 19 | 365.73 | 106929.69 | 0 | 0 | 0 | 4.63 (single) |
| multiple-cycles | 7 | 8 | no-crossing-reduction | 1 | 1 | 0 | 0 | 2195.04 | 17 | 345.30 | 136789.06 | 0 | 0 | 0 | 3.45 (single) |
| multiple-cycles | 7 | 8 | barycenter | 0 | 0 | 0 | 0 | 1743.68 | 19 | 365.73 | 106929.69 | 0 | 0 | 0 | 3.31 (single) |
| multiple-cycles | 7 | 8 | median | 0 | 0 | 0 | 0 | 1743.68 | 19 | 365.73 | 106929.69 | 0 | 0 | 0 | 2.03 (single) |
| multiple-cycles | 7 | 8 | barycenter-transposition | 0 | 0 | 0 | 0 | 1743.68 | 19 | 365.73 | 106929.69 | 0 | 0 | 0 | 2.06 (single) |
| multiple-cycles | 7 | 8 | median-transposition | 0 | 0 | 0 | 0 | 1743.68 | 19 | 365.73 | 106929.69 | 0 | 0 | 0 | 2.65 (single) |
| self-loops | 6 | 9 | default-baseline | 0 | 0 | 0 | 0 | 1448.00 | 32 | 91.00 | 57868.00 | 0 | 0 | 0 | 2.02 (single) |
| self-loops | 6 | 9 | no-crossing-reduction | 0 | 0 | 0 | 0 | 1448.00 | 32 | 91.00 | 57868.00 | 0 | 0 | 0 | 1.71 (single) |
| self-loops | 6 | 9 | barycenter | 0 | 0 | 0 | 0 | 1448.00 | 32 | 91.00 | 57868.00 | 0 | 0 | 0 | 2.26 (single) |
| self-loops | 6 | 9 | median | 0 | 0 | 0 | 0 | 1448.00 | 32 | 91.00 | 57868.00 | 0 | 0 | 0 | 2.76 (single) |
| self-loops | 6 | 9 | barycenter-transposition | 0 | 0 | 0 | 0 | 1448.00 | 32 | 91.00 | 57868.00 | 0 | 0 | 0 | 2.62 (single) |
| self-loops | 6 | 9 | median-transposition | 0 | 0 | 0 | 0 | 1448.00 | 32 | 91.00 | 57868.00 | 0 | 0 | 0 | 2.32 (single) |
| parallel-edges | 3 | 5 | default-baseline | 0 | 0 | 0 | 0 | 480.00 | 8 | 230.00 | 15544.00 | 0 | 0 | 0 | 1.75 (single) |
| parallel-edges | 3 | 5 | no-crossing-reduction | 0 | 0 | 0 | 0 | 480.00 | 8 | 230.00 | 15544.00 | 0 | 0 | 0 | 1.10 (single) |
| parallel-edges | 3 | 5 | barycenter | 0 | 0 | 0 | 0 | 480.00 | 8 | 230.00 | 15544.00 | 0 | 0 | 0 | 1.03 (single) |
| parallel-edges | 3 | 5 | median | 0 | 0 | 0 | 0 | 480.00 | 8 | 230.00 | 15544.00 | 0 | 0 | 0 | 1.14 (single) |
| parallel-edges | 3 | 5 | barycenter-transposition | 0 | 0 | 0 | 0 | 480.00 | 8 | 230.00 | 15544.00 | 0 | 0 | 0 | 0.85 (single) |
| parallel-edges | 3 | 5 | median-transposition | 0 | 0 | 0 | 0 | 480.00 | 8 | 230.00 | 15544.00 | 0 | 0 | 0 | 1.05 (single) |
| bidirectional-edges | 4 | 4 | default-baseline | 0 | 0 | 0 | 0 | 360.00 | 8 | 26.00 | 21504.00 | 0 | 0 | 0 | 0.69 (single) |
| bidirectional-edges | 4 | 4 | no-crossing-reduction | 0 | 0 | 0 | 0 | 360.00 | 8 | 26.00 | 21504.00 | 0 | 0 | 0 | 0.78 (single) |
| bidirectional-edges | 4 | 4 | barycenter | 0 | 0 | 0 | 0 | 360.00 | 8 | 26.00 | 21504.00 | 0 | 0 | 0 | 1.72 (single) |
| bidirectional-edges | 4 | 4 | median | 0 | 0 | 0 | 0 | 360.00 | 8 | 26.00 | 21504.00 | 0 | 0 | 0 | 1.11 (single) |
| bidirectional-edges | 4 | 4 | barycenter-transposition | 0 | 0 | 0 | 0 | 360.00 | 8 | 26.00 | 21504.00 | 0 | 0 | 0 | 0.70 (single) |
| bidirectional-edges | 4 | 4 | median-transposition | 0 | 0 | 0 | 0 | 360.00 | 8 | 26.00 | 21504.00 | 0 | 0 | 0 | 0.55 (single) |
| disconnected-components | 9 | 5 | default-baseline | 0 | 0 | 0 | 0 | 400.00 | 0 | 0.00 | 98624.00 | 0 | 0 | 0 | 1.30 (single) |
| disconnected-components | 9 | 5 | no-crossing-reduction | 0 | 0 | 0 | 0 | 400.00 | 0 | 0.00 | 98624.00 | 0 | 0 | 0 | 1.78 (single) |
| disconnected-components | 9 | 5 | barycenter | 0 | 0 | 0 | 0 | 400.00 | 0 | 0.00 | 98624.00 | 0 | 0 | 0 | 2.00 (single) |
| disconnected-components | 9 | 5 | median | 0 | 0 | 0 | 0 | 400.00 | 0 | 0.00 | 98624.00 | 0 | 0 | 0 | 1.19 (single) |
| disconnected-components | 9 | 5 | barycenter-transposition | 0 | 0 | 0 | 0 | 400.00 | 0 | 0.00 | 98624.00 | 0 | 0 | 0 | 1.06 (single) |
| disconnected-components | 9 | 5 | median-transposition | 0 | 0 | 0 | 0 | 400.00 | 0 | 0.00 | 98624.00 | 0 | 0 | 0 | 1.52 (single) |
| nested-regions | 6 | 7 | default-baseline | 0 | 0 | 0 | 0 | 1330.00 | 10 | 52.00 | 183040.00 | 0 | 0 | 0 | 19.68 (single) |
| nested-regions | 6 | 7 | no-crossing-reduction | 0 | 0 | 0 | 0 | 1330.00 | 10 | 52.00 | 183040.00 | 0 | 0 | 0 | 9.15 (single) |
| nested-regions | 6 | 7 | barycenter | 0 | 0 | 0 | 0 | 1330.00 | 10 | 52.00 | 183040.00 | 0 | 0 | 0 | 7.60 (single) |
| nested-regions | 6 | 7 | median | 0 | 0 | 0 | 0 | 1330.00 | 10 | 52.00 | 183040.00 | 0 | 0 | 0 | 6.48 (single) |
| nested-regions | 6 | 7 | barycenter-transposition | 0 | 0 | 0 | 0 | 1330.00 | 10 | 52.00 | 183040.00 | 0 | 0 | 0 | 5.27 (single) |
| nested-regions | 6 | 7 | median-transposition | 0 | 0 | 0 | 0 | 1330.00 | 10 | 52.00 | 183040.00 | 0 | 0 | 0 | 4.57 (single) |
| cross-region-transitions | 5 | 6 | default-baseline | 0 | 1 | 0 | 0 | 1439.75 | 14 | 52.00 | 105045.00 | 0 | 0 | 0 | 5.92 (single) |
| cross-region-transitions | 5 | 6 | no-crossing-reduction | 0 | 1 | 0 | 0 | 1439.75 | 14 | 52.00 | 105045.00 | 0 | 0 | 0 | 4.06 (single) |
| cross-region-transitions | 5 | 6 | barycenter | 0 | 1 | 0 | 0 | 1439.75 | 14 | 52.00 | 105045.00 | 0 | 0 | 0 | 5.49 (single) |
| cross-region-transitions | 5 | 6 | median | 0 | 1 | 0 | 0 | 1439.75 | 14 | 52.00 | 105045.00 | 0 | 0 | 0 | 5.66 (single) |
| cross-region-transitions | 5 | 6 | barycenter-transposition | 0 | 1 | 0 | 0 | 1439.75 | 14 | 52.00 | 105045.00 | 0 | 0 | 0 | 4.62 (single) |
| cross-region-transitions | 5 | 6 | median-transposition | 0 | 1 | 0 | 0 | 1439.75 | 14 | 52.00 | 105045.00 | 0 | 0 | 0 | 5.38 (single) |
| mixed-node-sizes | 8 | 8 | default-baseline | 0 | 1 | 0 | 0 | 954.13 | 16 | 26.00 | 143698.11 | 0 | 0 | 0 | 5.40 (single) |
| mixed-node-sizes | 8 | 8 | no-crossing-reduction | 0 | 1 | 0 | 0 | 954.13 | 16 | 26.00 | 143698.11 | 0 | 0 | 0 | 6.83 (single) |
| mixed-node-sizes | 8 | 8 | barycenter | 0 | 1 | 0 | 0 | 954.13 | 16 | 26.00 | 143698.11 | 0 | 0 | 0 | 4.74 (single) |
| mixed-node-sizes | 8 | 8 | median | 0 | 1 | 0 | 0 | 954.13 | 16 | 26.00 | 143698.11 | 0 | 0 | 0 | 3.41 (single) |
| mixed-node-sizes | 8 | 8 | barycenter-transposition | 0 | 1 | 0 | 0 | 954.13 | 16 | 26.00 | 143698.11 | 0 | 0 | 0 | 3.40 (single) |
| mixed-node-sizes | 8 | 8 | median-transposition | 0 | 1 | 0 | 0 | 954.13 | 16 | 26.00 | 143698.11 | 0 | 0 | 0 | 3.79 (single) |
| fixed-geometry | 4 | 3 | default-baseline | 0 | 0 | 0 | 0 | 312.00 | 0 | 0.00 | 25536.00 | 0 | 0 | 0 | 1.13 (single) |
| fixed-geometry | 4 | 3 | no-crossing-reduction | 0 | 0 | 0 | 0 | 312.00 | 0 | 0.00 | 25536.00 | 0 | 0 | 0 | 0.67 (single) |
| fixed-geometry | 4 | 3 | barycenter | 0 | 0 | 0 | 0 | 312.00 | 0 | 0.00 | 25536.00 | 0 | 0 | 0 | 0.69 (single) |
| fixed-geometry | 4 | 3 | median | 0 | 0 | 0 | 0 | 312.00 | 0 | 0.00 | 25536.00 | 0 | 0 | 0 | 0.76 (single) |
| fixed-geometry | 4 | 3 | barycenter-transposition | 0 | 0 | 0 | 0 | 312.00 | 0 | 0.00 | 25536.00 | 0 | 0 | 0 | 0.62 (single) |
| fixed-geometry | 4 | 3 | median-transposition | 0 | 0 | 0 | 0 | 312.00 | 0 | 0.00 | 25536.00 | 0 | 0 | 0 | 0.61 (single) |
| seeded-10 | 10 | 10 | default-baseline | 1 | 3 | 0 | 0 | 2783.59 | 29 | 618.49 | 230808.00 | 0 | 0 | 0 | 9.10 |
| seeded-10 | 10 | 10 | no-crossing-reduction | 5 | 11 | 0 | 0 | 3567.10 | 35 | 1188.45 | 234899.55 | 0 | 0 | 0 | 6.48 |
| seeded-10 | 10 | 10 | barycenter | 1 | 3 | 0 | 0 | 2843.14 | 29 | 704.68 | 230808.00 | 0 | 0 | 0 | 7.56 |
| seeded-10 | 10 | 10 | median | 1 | 7 | 0 | 0 | 2930.44 | 30 | 116.44 | 230808.00 | 0 | 0 | 0 | 7.59 |
| seeded-10 | 10 | 10 | barycenter-transposition | 1 | 3 | 0 | 0 | 2783.59 | 29 | 618.49 | 230808.00 | 0 | 0 | 0 | 12.03 |
| seeded-10 | 10 | 10 | median-transposition | 1 | 5 | 0 | 0 | 2870.89 | 30 | 98.34 | 230808.00 | 0 | 0 | 0 | 10.79 |
| seeded-25 | 25 | 25 | default-baseline | 3 | 9 | 0 | 0 | 6083.04 | 66 | 614.36 | 687887.98 | 0 | 0 | 0 | 39.31 |
| seeded-25 | 25 | 25 | no-crossing-reduction | 39 | 37 | 0 | 0 | 11051.19 | 80 | 4225.10 | 692086.40 | 0 | 0 | 0 | 34.65 |
| seeded-25 | 25 | 25 | barycenter | 3 | 9 | 0 | 0 | 6083.04 | 66 | 614.36 | 687887.98 | 0 | 0 | 0 | 37.51 |
| seeded-25 | 25 | 25 | median | 8 | 14 | 0 | 0 | 7869.50 | 75 | 1306.45 | 765061.44 | 0 | 0 | 0 | 31.20 |
| seeded-25 | 25 | 25 | barycenter-transposition | 3 | 9 | 0 | 0 | 6083.04 | 66 | 614.36 | 687887.98 | 0 | 0 | 0 | 46.42 |
| seeded-25 | 25 | 25 | median-transposition | 5 | 9 | 0 | 0 | 7000.88 | 68 | 689.17 | 651966.03 | 0 | 0 | 0 | 46.16 |
| seeded-50 | 50 | 62 | default-baseline | 58 | 98 | 0 | 0 | 28519.47 | 226 | 7297.84 | 1841058.89 | 0 | 0 | 0 | 451.57 |
| seeded-50 | 50 | 62 | no-crossing-reduction | 207 | 127 | 0 | 0 | 74494.36 | 282 | 147418.67 | 3622143.29 | 0 | 0 | 0 | 294.93 |
| seeded-50 | 50 | 62 | barycenter | 58 | 98 | 0 | 0 | 28519.47 | 226 | 7297.84 | 1841058.89 | 0 | 0 | 0 | 352.00 |
| seeded-50 | 50 | 62 | median | 57 | 85 | 0 | 0 | 29348.48 | 231 | 8899.98 | 1840422.18 | 0 | 0 | 0 | 387.65 |
| seeded-50 | 50 | 62 | barycenter-transposition | 58 | 98 | 0 | 0 | 28519.47 | 226 | 7297.84 | 1841058.89 | 0 | 0 | 0 | 866.68 |
| seeded-50 | 50 | 62 | median-transposition | 57 | 85 | 0 | 0 | 29348.48 | 231 | 8899.98 | 1840422.18 | 0 | 0 | 0 | 1556.78 |
| seeded-100 | 100 | 123 | default-baseline | 134 | 242 | 0 | 0 | 75715.26 | 538 | 44956.04 | 5260288.00 | 0 | 0 | 0 | 4855.08 |
| seeded-100 | 100 | 123 | no-crossing-reduction | 861 | 483 | 0 | 0 | 196969.44 | 620 | 817837.38 | 8703560.71 | 0 | 0 | 0 | 3213.89 |
| seeded-100 | 100 | 123 | barycenter | 134 | 242 | 0 | 0 | 75715.26 | 538 | 44956.04 | 5260288.00 | 0 | 0 | 0 | 2571.38 |
| seeded-100 | 100 | 123 | median | 154 | 276 | 0 | 0 | 87841.01 | 554 | 92465.46 | 5349075.28 | 0 | 0 | 0 | 2802.25 |
| seeded-100 | 100 | 123 | barycenter-transposition | 134 | 242 | 0 | 0 | 75715.26 | 538 | 44956.04 | 5260288.00 | 0 | 0 | 0 | 4469.82 |
| seeded-100 | 100 | 123 | median-transposition | 156 | 198 | 0 | 0 | 89986.86 | 557 | 114682.97 | 5435807.18 | 0 | 0 | 0 | 6182.11 |

## Seeded strategy comparison

Crossing deltas are percentage reductions relative to the default baseline; positive values mean fewer crossings and negative values mean more. Runtime delta is the percentage change relative to the baseline; positive values mean slower.

| Graph | Strategy | Combinatorial reduction | Geometric reduction | Runtime change |
| --- | --- | ---: | ---: | ---: |
| seeded-10 | no-crossing-reduction | -400.0% | -266.7% | -28.8% |
| seeded-10 | barycenter | 0.0% | 0.0% | -16.9% |
| seeded-10 | median | 0.0% | -133.3% | -16.6% |
| seeded-10 | barycenter-transposition | 0.0% | 0.0% | +32.2% |
| seeded-10 | median-transposition | 0.0% | -66.7% | +18.6% |
| seeded-25 | no-crossing-reduction | -1200.0% | -311.1% | -11.9% |
| seeded-25 | barycenter | 0.0% | 0.0% | -4.6% |
| seeded-25 | median | -166.7% | -55.6% | -20.6% |
| seeded-25 | barycenter-transposition | 0.0% | 0.0% | +18.1% |
| seeded-25 | median-transposition | -66.7% | 0.0% | +17.4% |
| seeded-50 | no-crossing-reduction | -256.9% | -29.6% | -34.7% |
| seeded-50 | barycenter | 0.0% | 0.0% | -22.1% |
| seeded-50 | median | +1.7% | +13.3% | -14.2% |
| seeded-50 | barycenter-transposition | 0.0% | 0.0% | +91.9% |
| seeded-50 | median-transposition | +1.7% | +13.3% | +244.7% |
| seeded-100 | no-crossing-reduction | -542.5% | -99.6% | -33.8% |
| seeded-100 | barycenter | 0.0% | 0.0% | -47.0% |
| seeded-100 | median | -14.9% | -14.0% | -42.3% |
| seeded-100 | barycenter-transposition | 0.0% | 0.0% | -7.9% |
| seeded-100 | median-transposition | -16.4% | +18.2% | +27.3% |

## Interpretation and limitations

The default strategy is retained as the production baseline; the no-reduction strategy is a control. Compare both crossing metrics and the secondary quality columns: fewer crossings do not necessarily imply shorter routes or better bounds. These seeded measurements show fixture-specific trade-offs and do not establish a universally best strategy or global optimality.

The benchmark does not model label collisions, visual salience, animation, or perceptual route quality. Seeded graphs are sparse layered graphs, so additional seeds, denser large graphs, and controlled direction/spacing comparisons would improve coverage. Runtime is environment- and load-dependent and is not a test threshold.

## Reproduce

Run `npm ci`, then `node scripts/run-layout-quality-benchmark.mjs`. The opt-in benchmark test performs one warm-up and three timed runs for each seeded graph/strategy, verifies repeat determinism, and writes this report. `npm test` runs the fast metric and fixture tests without the long-duration benchmark. Production layout defaults and public APIs are unchanged.
