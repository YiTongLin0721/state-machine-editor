# Layout Engine

This document describes the flat and bottom-up hierarchical Sugiyama
pipelines, plus the formal `InitialLayout` and `AutomaticEdgeRouter` entry
points. The implementation is an internal layout engine; editor UI and
collapsed-region projection are out of scope.

## Internal graph representation

`preprocessLayoutInput` converts the shared `LayoutInput` into an independent
layout graph:

- Nodes retain their canonical IDs and copied node data, with the supplied
  width and height in `LayoutAlgorithmNode.size`.
- Edges retain their IDs and canonical endpoints in `originalSource` and
  `originalTarget`. `source` and `target` are the internal layout direction;
  initially they match the canonical endpoints.
- Regions retain their IDs, parent and direct-member data, plus a copy of
  available region geometry. Region membership is not flattened or rewritten.
- Incoming and outgoing indexes retain each edge. Parallel edges therefore
  appear separately, including repeated neighbors in `adjacencyLists`.
- Self-loops are retained in `selfLoops` but omitted from adjacency indexes and
  the graph used for cycle detection and layer assignment.

Nodes, regions, and edges are indexed in ID order for deterministic traversal.
The preprocessing function only reads its input and creates copied internal
records. Missing or invalid node sizes, duplicate IDs, and missing edge
endpoints fail explicitly.

## Cycle handling

`reverseDfsBackEdges` runs deterministic, iterative depth-first search across
every component. A directed edge to a currently visiting vertex is a back
edge. Each such edge is reversed in the internal graph, while its canonical
direction remains recorded unchanged. The result lists every reversed edge ID
and both its original and layout directions.

For DFS finishing order, all retained forward/cross edges point from a later
finishing vertex to an earlier one; reversing back edges gives them that same
ordering. Consequently the oriented non-self-loop graph is acyclic.

This is a deterministic feasible cycle-breaking strategy, not an optimization
for the globally minimum number or weight of reversed edges. The selected
edges depend on the deterministic ID ordering and DFS traversal order.

## Topological sort and longest-path layers

`assignLongestPathLayers` uses Kahn's topological sort. The initially ready
vertices are considered in ID order; outgoing edges are visited in edge-ID
order. During that traversal each target receives
`max(currentLayer, sourceLayer + 1)`, which assigns its longest-path layer.
Every isolated vertex and every source begins at layer zero. Parallel edges
participate independently in indegree accounting but do not change the
longest-path result.

The result contains a `nodeToLayer` map, node ID arrays for each layer, and the
topological ordering. A runtime invariant check ensures each non-self-loop
layout edge points to a strictly higher layer. Cyclic input is rejected rather
than partially assigned.

## Dummy nodes and edge segments

`insertDummyNodes` expands each non-self-loop edge across `k` layers into
`k - 1` internal dummy vertices and `k` segments, each joining adjacent
layers. Adjacent-layer edges become one segment with no dummy vertices.

Each `EdgeChain` retains the canonical edge ID and direction, the oriented
layout direction, the cycle-reversal flag, the ordered vertex chain, and its
ordered segment records. Parallel edges receive independent chains. Self-loops
remain in the layered result for later routing but receive no chain or segment.
Dummy vertices are internal `LayoutVertex` values and are never added to
`DiagramGraph`.

IDs use deterministic edge-and-position-derived names. Allocation reserves all
existing node, edge, and region IDs, plus prior generated IDs; collisions
receive a deterministic numeric suffix. The input graph, layout and layer
assignment are read-only.

## Crossing count

`countCrossingsBetweenLayers` counts one selected adjacent-layer pair;
`countTotalCrossings` sums across all adjacent pairs. For each pair of edge
segments, the count increases when their source order and target order are
opposite. Pairs sharing any endpoint are ignored. Segments from parallel
canonical layout edges are ignored as a pair, but each parallel edge is still
compared independently with other edges.

This is a **combinatorial crossing count of the layer ordering**, not a count
of geometric path intersections after coordinate assignment or routing.
Pairwise counting takes `O(S_i^2)` time for a layer pair with `S_i` segments,
and `O(V' + D)` temporary position space, where `V'` includes dummy vertices.

## Barycenter, median, and sweeps

`orderLayerByBarycenter` and `orderLayerByMedian` reorder one layer using
segment neighbors in the adjacent reference layer. Parallel segments
contribute separate neighbor positions. A downward sweep visits layers from
top to bottom using the preceding layer; an upward sweep visits bottom to top
using the following layer. The sweep updates each layer before processing the
next one, so it uses the newly ordered neighboring layer.

- Barycenter is the arithmetic mean of adjacent vertex indices.
- Median sorts the adjacent indices; for an odd count it uses the middle
  index, and for an even count it uses the arithmetic mean of the two middle
  indices.
- Vertices with no neighbors on the sweep side stay in their existing slots;
  only connected vertices are sorted into the remaining slots.
- Equal scores retain prior relative order, with vertex ID as a deterministic
  final tie-breaker.

Real and dummy vertices participate identically. Sweeps change ordering only;
they never alter a vertex's assigned layer.

## Adjacent transposition and reduction pipeline

`refineByAdjacentTransposition` tries adjacent swaps within each layer. A swap
can affect crossings only in the layer pairs immediately above and below that
layer, so those pair counts are compared before and after the swap. A swap is
kept only when the affected count strictly decreases. Passes stop when a full
pass accepts no swaps or the configurable maximum (default 16) is reached.

`reduceCrossings` supports `barycenter`, `median`,
`barycenter-transposition`, and `median-transposition`. Each iteration performs
a downward then upward sweep; the transposition variants then refine the
ordering. It snapshots the best ordering after each sweep and refinement, and
returns the best seen rather than the last candidate. It stops at zero
crossings, an unchanged full iteration, or the configurable maximum of 24
iterations. The initial ordering is retained if no candidate strictly improves
it. An initial count of zero returns immediately with `improvementRatio: null`
instead of dividing by zero.

The representative fixtures in `tests/layout-crossing-reduction.test.ts`
produce these initial/final counts:

| Diagram | Barycenter | Median | Barycenter + Transposition | Median + Transposition |
| --- | ---: | ---: | ---: | ---: |
| Reverse three-edge matching | 3 / 0 | 3 / 0 | 3 / 0 | 3 / 0 |
| Long-edge branching | 3 / 0 | 3 / 0 | 3 / 0 | 3 / 0 |
| Complete two-by-two graph | 1 / 1 | 1 / 1 | 1 / 1 | 1 / 1 |

These are deterministic fixture results, not a guarantee of zero crossings or
global optimality. Adjacent transposition reaches only a local optimum, and
the sweep heuristics can stop above the best possible ordering.

## Complexity

Let `V` be the number of nodes, `E` the number of edges including parallel
edges and self-loops, `R` the number of regions, and `M` the total number of
direct region memberships. Let `D` be the number of inserted dummy vertices,
`S` the number of edge segments, `L` the number of layers, `S_i` the number of
segments between layer pair `i`, `A = sum(max(|L_i| - 1, 0))` the number of
adjacent-swap candidates in one pass, and `P` the transposition pass limit.

- Preprocessing: `O(V log V + E log E + R log R + M)` time and
  `O(V + E + R + M)` space.
- DFS cycle handling: `O(V + E + R)` time and `O(V + E + R)` additional space
  because the oriented graph indexes are rebuilt while region metadata is
  retained.
- Topological sort and layer assignment: `O(V + E)` time and `O(V)` additional
  space.
- Dummy insertion: `O(V + E + R + D + S)` time and
  `O(V + E + R + D + S)` additional space.
- Crossing count for one pair: `O(S_i^2 + V + D)` time and `O(V + D)`
  temporary space. Total counting sums this across all layer pairs.
- A sweep: `O(L(V + D) + S + (V + D) log(V + D))` time for validation,
  neighbor collection, and stable per-layer ordering.
- Adjacent transposition: at most `P * A` swap attempts. Each attempt recounts
  only affected layer pairs, so the bound is
  `O(P * A * (V + D + max_i(S_(i-1)^2 + S_i^2)))` time and
  `O(V + D + S)` additional space.
- The reduction pipeline performs at most 24 iterations of two sweeps and,
  when selected, a bounded transposition refinement. Its time bound follows
  from the sweep and transposition bounds above; retained orderings and
  crossing history use `O(V + D + 24)` additional space.

## Coordinate assignment

`assignCoordinates` uses the crossing reducer's `bestOrdering` without changing
the layer assignment or ordering. The default direction is top-to-bottom, with
`nodeGap: 48`, `layerGap: 80`, and `dummyGap: 24`. It also accepts
bottom-to-top, left-to-right, and right-to-left. Coordinates are global center
points. Real nodes use the actual width and height from `LayoutInput.nodeSizes`
(or saved geometry); a layer's main-axis size is the largest real node in that
layer. Dummy vertices have zero size and use `dummyGap` when adjacent to real or
dummy vertices.

Each layer starts in its ordered sequence with size-aware spacing. Four
alternating forward/backward alignment passes move unfixed vertices partway
toward the mean cross-axis position of their adjacent-layer segment neighbors.
The positions are then constrained to preserve the ordering and configured
cross-axis gaps when fixed positions permit. Dummy vertices take part in the
same alignment and ordering, but are only present in the internal center map.

Existing node geometry is a fixed anchor: its saved center and size are copied
unchanged and omitted from the generated `LayoutResult.nodeGeometry`. New nodes
are shifted deterministically to avoid fixed and already placed nodes where
possible. Fixed nodes are never moved. If saved positions overlap, violate
layer order/gaps, or force a generated collision, the result includes a
diagnostic rather than silently changing saved geometry. The returned
`allNodeGeometry` is an internal complete geometry map used for routing;
`nodeGeometry` contains only newly generated entries. Region metadata is
preserved, but this flat stage leaves `regionGeometry` empty and reports each
Region that has not been positioned.

## Edge routing

`routeLayeredEdges` creates auto routes from node geometry, dummy centers, and
the per-edge `EdgeChain`. It reverses a temporarily reversed chain back to the
canonical Edge source-to-target direction; it never changes the graph Edge.
Dummy centers guide long edges, and parallel/opposite-direction Edges receive
stable, ID-ordered lane offsets. Multiple self-loops are routed outside their
node with distinct deterministic extents.

For each route, the router uses the node rectangles expanded by `clearance`
(default 12) as obstacles, excluding the route's endpoint nodes. It builds an
orthogonal visibility grid from the start/end anchors and obstacle boundaries,
then searches with A* and a turn penalty. The default search bound is 50,000
grid cells or expanded states per anchor segment. A route is returned only
after a finite-coordinate and obstacle-clearance check. If the bound is
exceeded or no path is found, the edge receives an explicit diagnostic and no
success-shaped route.

Parallel edges use stable ID-ordered lane metadata. If a preferred lane or
dummy anchor lies inside a clearance-expanded obstacle, the router relocates
that anchor to a deterministic lane-specific track outside the obstacle before
searching. The A* visibility search and final clearance check still apply;
obstacles are never ignored. If no legal route can be found within the search
bound, the edge still fails with a diagnostic. In particular, two or more
parallel edges no longer fail solely because their initial lane midpoints are
inside the same obstacle.

The regression fixture uses A=(0,0), B=(400,0), both 40x40, and an unrelated
60x60 node centered at (200,0), with the default clearance of 12. A single
edge routes over the obstacle at y=42. Before the anchor correction, two
parallel lanes placed mandatory midpoints at (200,-10) and (200,10), both
inside the expanded obstacle rectangle [158,242] x [-42,42]; both routes then
reported `route-not-found`, and `initialLayout` threw `LayoutExecutionError`.
After correction, the two full paths use distinct y=-62 and y=62 tracks, with
no diagnostics. Regression tests also check three and four lanes,
opposite-direction edges, fixed-geometry immutability, revision identity, and
an endpoint-clearance case that must still fail explicitly.

The route stores only interior waypoints, not the endpoints; endpoint boundary
positions remain the responsibility of the shared geometry helper/renderer.
Source and target escape points are retained as waypoints so renderer-derived
ports match the chosen exit sides. Collinear and duplicate points are removed
only after routing. This is a deterministic initial orthogonal router, not a
globally shortest path solver or a global edge-crossing optimizer.

`layoutFlatGraph` runs preprocessing, cycle handling, layering, dummy
insertion, crossing reduction, coordinate assignment, and routing in that
order. It returns partial geometry and route maps suitable for the existing
`LayoutResult` shape, plus internal diagnostics and intermediate algorithm
results. It creates routes only for edges with no saved route; it does not
replace Manual, current Auto, or stale Auto routes. `routeAutomaticEdges`
implements the revision-bound `RouteInput`/`RouteResult` path and returns new
routes only for requested missing or stale Auto routes. Applying a route result
remains the controller/editor's responsibility. Restore does not invoke either
layout function or implicitly regenerate saved routes.

## Coordinate and routing complexity

Let `V` be the number of real nodes, `E` the number of edges, `R` the number of
regions, `D` the number of dummy vertices, `S` the number of edge segments,
and `C` the configured router search bound.

- Coordinate assignment uses `O((V + D)(V log V) + V^2 + S)` worst-case time:
  deterministic overlap avoidance currently sorts candidate obstacles while
  placing generated vertices, and final overlap/order diagnostics compare
  node pairs. It uses `O(V + D + S)` additional space.
- Routing one anchor segment uses `O(C log C)` worst-case search time and
  `O(C)` space under the configured cell/expanded-state bound. Without that
  bound, the visibility grid has `O(V^2)` cells and the search can take
  `O(V^2 log V)` time. An edge with `K` anchor segments costs at most
  `O(K C log C)` time. Routes are processed sequentially, so the search
  workspace is `O(C)` beyond the retained graph, geometry, and output.
- The full pipeline adds these costs to the preprocessing, cycle handling,
  layer assignment, dummy insertion, and crossing-reduction bounds above.
  Crossing reduction remains heuristic; it does not guarantee a globally
  optimal ordering or zero crossings.

## Hierarchical graph and composite edges

`runInitialLayout` first validates graph, layout references, direct membership,
and the acyclic `Region.parentId` forest with `validateDiagramModel`. It builds
the Region forest and the direct-node-to-Region index without changing the
canonical `DiagramGraph`. Nodes not directly assigned to a Region are root
units; a Region's `nodeIds` remain direct members, while descendant membership
is derived by walking child Regions. Empty Regions are valid.

Each Region is laid out bottom-up. At a scope, its direct Nodes and already
laid-out child Regions form the units for a flat Sugiyama run. A child Region
is represented temporarily as a state-shaped composite Node sized to its
bounds. Internal edge IDs and composite Node IDs are allocated against all
canonical Node, Edge, and Region IDs, so arbitrary model IDs (including
`__proto__` and `constructor`) cannot collide. These virtual objects exist
only in temporary graphs.

Every canonical Edge is assigned to the lowest scope where its endpoints map
to distinct direct units. Edges internal to a child composite are left for
that child's scope; self-loops are retained as internal edges and do not
affect layering. `LayoutEngineResult.edgeMappings` retains the internal Edge
ID, original Edge ID, mapped endpoints, and scope. No mapping is written back
to the canonical graph. After the Region scopes, a root scope lays out
root-level Nodes and top-level Region composites. Parallel edges remain
separate at each scope.

## Bottom-up placement, bounds, and fixed geometry

All layout coordinates remain global canvas coordinates. A flat scope creates
center-anchored Node positions; when a movable child composite is placed by
its parent, the delta from the child's current bounds center to the composite
center is applied to that whole generated subtree. Fixed subtrees are never
translated. A subtree is anchored if it contains saved Node Geometry or saved
Region Geometry.

Generated Region bounds are top-left Rects calculated from direct member Node
rectangles and direct child Region bounds, then expanded by `regionPadding`
(default 24) and raised to `minRegionSize` (default 160x120). Empty Regions
start at the minimum size and are separated by their parent's flat layout.
`regionGap` defaults to 48. Since the flat coordinate contract has one
same-layer and one inter-layer gap for all vertices, scopes containing Region
composites use at least `regionGap` for both; this can also increase spacing
between a Region composite and a normal Node.

Saved Node Geometry and Region Geometry are fixed. A saved Region bound is
never expanded; if it cannot contain its direct Nodes or child Region bounds,
the detailed result reports `fixed-region-bounds-overflow`. If saved geometry
forces overlap or violates generated ordering, it is retained and reported as
a warning. Generated/generated overlaps, missing geometry, invalid computed
geometry, or an unrouteable missing Edge are errors. `initialLayout` throws a
`LayoutExecutionError` when the detailed run contains errors, rather than
returning a success-shaped partial layout. Warnings are available from
`runInitialLayout` for inspection and quality evaluation.

## Final hierarchical routing and public adapters

Routing runs only after every Node and Region has its final global geometry.
The existing A* router still treats non-endpoint Node rectangles as hard
obstacles. Region bounds are not obstacles: crossing an unrelated Region adds
a configurable soft cost (`regionCrossingPenalty`, default 600) to encourage
routes outside it. A Region containing either endpoint or one of its ancestor
Regions is excluded from that preference. Hierarchical routes omit local
dummy anchors and route directly through the global visibility search, so
temporary composite coordinates cannot leak into persisted waypoints. The
route continues to use the canonical Edge ID and direction. Missing routes are
generated; Manual, current Auto, and stale Auto routes remain untouched by
initial layout. Collapsed proxy routing remains P03's projection concern.

Import the formal adapters and shared merge helpers from `src/layout`:

```ts
import {
  applyRouteResult,
  automaticEdgeRouter,
  createLayoutInput,
  initialLayout,
  mergeMissingLayout,
} from './layout';

const generated = initialLayout(
  createLayoutInput(model.graph, model.layout),
);
const layout = mergeMissingLayout(model.layout, generated);

const routeResult = automaticEdgeRouter({
  diagramId: snapshot.diagramId,
  revision: snapshot.revision,
  graph: snapshot.model.graph,
  layout: snapshot.model.layout,
  edgeIds: ['edge-to-reroute'],
});
const applied = applyRouteResult(snapshot, routeResult);
```

`initialLayout` implements the shared `InitialLayout` type and selects flat
layout for graphs without Regions, hierarchical layout otherwise. Use
`createInitialLayout({ regionPadding, regionGap, minRegionSize, ... })` to
configure the same contract. `automaticEdgeRouter` implements the shared
`AutomaticEdgeRouter` type, preserves `diagramId` and `baseRevision`, and
returns only requested missing/stale Auto routes. Apply it through the
existing `applyRouteResult`; it does not move Node or Region Geometry.

The shared function types intentionally cannot carry diagnostics. For
diagnostic and quality work, call `runInitialLayout(input, options)` or
`runAutomaticEdgeRouter(input, options)`. These return the contract result plus
diagnostics; failed routes are omitted, never marked current. The formal
initial-layout adapter throws on fatal errors. The automatic-router adapter
returns the contract's partial result, while its diagnostic runner exposes
per-edge failures.

## Hierarchical complexity

Let `V`, `E`, and `R` be the canonical Node, Edge, and Region counts; `C` the
router's grid/expanded-state bound; and `F_s` the existing flat pipeline cost
for one hierarchy scope `s`.

- Building the forest and direct membership indexes takes
  `O(V + E + R log R)` time and `O(V + E + R)` space.
- Each scope maps canonical Edges and descendant Nodes to its direct units.
  The current straightforward implementation therefore has an upper bound of
  `O(R(V + E) + sum_s F_s)` time before global checks and routing.
- Global Node/Region collision checks take `O(V^2 + R^2 + VR)` time.
- Final routing uses a bounded A* visibility search per original Edge:
  `O(E C log C)` worst-case time with `O(C)` search workspace, in addition to
  the graph, geometry, mappings, diagnostics, and route output.
- Intermediate scope summaries retain their flat ordering results and use
  `O(sum_s(V_s + D_s) + V + E + R)` additional space. The hierarchical method
  reuses local heuristics; it is not a global optimum guarantee.

## Tests and current limits

`tests/layout-algorithm.test.ts` checks empty and singleton graphs, chains,
diamond merges, multiple starts, disconnected and isolated nodes, self-loops,
parallel edges, a simple cycle, multiple cycles, deterministic output,
input immutability, preserved region/size data, and the strict layer-direction
invariant.

`tests/layout-crossing-reduction.test.ts` checks dummy counts and identity
collisions, parallel and reversed edge chains, self-loop exclusion, known
crossing counts, shared endpoints, both ordering metrics and sweep directions,
transposition improvement, deterministic best-result retention, zero-crossing
handling, and strategy comparisons.

`tests/layout-coordinate-routing.test.ts` checks empty/singleton, linear,
layered and disconnected layouts; size and gap constraints; all four directions;
ordering preservation; fixed geometry and conflict diagnostics; Region
diagnostics; deterministic output and input immutability; prototype-like IDs;
dummy-guided long edges; restored reversed-edge direction; self-loops,
parallel/opposite edges; the reported parallel-edge obstacle repro, distinct
two-to-four-lane routes, obstacle clearance, and explicit impossible-route
failure; bounded search failure; and
missing/current/stale/Manual route behavior with revision-bound application.
The suite checks concrete geometry, waypoints, and invariants, not only
successful function calls.

`tests/layout-hierarchical.test.ts` checks flat entry selection, direct and
nested membership, empty and sibling Regions, global coordinate conversion,
member containment, virtual Edge mappings, fixed geometry/bounds preservation,
special IDs, route ownership, formal adapters, route failures, unrelated
Region routing preferences, determinism, and input immutability.
`tests/layout.test.ts` additionally verifies that prototype-like IDs preserve
the existing merge-only-missing and stale-route merge behavior.

The implementation does not guarantee global coordinate optimality. A saved
Region bound that is smaller than its fixed or newly generated contents is
preserved with a warning; the engine does not resize or translate it. The
visibility-grid router can fail at its configured bound, and the formal
`InitialLayout` adapter throws for an unrouteable missing Edge. Region-crossing
cost is heuristic, not a hard restriction. React Flow UI, Region
collapse/expand, and persistence backends remain out of scope.

## Quality evaluation and benchmark

`benchmarks/layout-quality.ts` evaluates combinatorial and geometric
crossings, node overlap, edge-node intersections, route length and bends,
collinear overlap, bounding area, Region containment, missing geometry,
routing failures, and runtime without mutating its inputs. Fixed fixtures and
seeded 10/25/50/100-node graphs compare the default baseline, no crossing
reduction, barycenter, median, and both transposition variants. The metric
definitions, measured results, and reproducible benchmark command are in
[layout-quality-benchmark.md](./layout-quality-benchmark.md).
