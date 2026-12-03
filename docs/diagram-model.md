# Shared Diagram Model and Contracts

This is the P01 architecture decision for the shared foundation after the P02
and P03 reviews. It defines integration contracts; it does not implement the
Sugiyama layout algorithm, the React Flow editor, a persistence backend, or the
region-management UI. Existing modules may choose their internal
implementations as long as they preserve these contracts.

## Ownership and model shape

`src/model/types.ts` is the shared source of types. A `DiagramModel` has three
separate concerns:

- `graph` is canonical state-machine meaning: nodes, transitions, and direct
  region membership/parent relationships.
- `layout` is geometry and edge routing keyed by canonical IDs. Layout can be
  partial while a new diagram is being initialized.
- `view` stores persisted region collapse choices. It does not replace graph
  membership or geometry.

The application/controller owns the only mutable current model. Modules receive
snapshots or read-only input and return layout results, projections, or edit
transactions; none keeps an independent authoritative graph.

## Geometry and coordinates

All coordinates are global diagram-canvas CSS pixels: `(0, 0)` is the top-left
origin, positive X points right, and positive Y points down. Pan and zoom are
view transforms and are never persisted into model geometry.

- A node position is its **center**. `NodeGeometry` stores center and positive
  width/height in `layout.nodeGeometry`.
- A region uses a top-left `Rect` with positive width/height in
  `layout.regionGeometry`. `Region.parentId` defines nesting; `nodeIds` names
  direct members only.
- Node shapes are derived from kind: `state` is rectangular; `initial` and
  `final` are elliptical. Edge endpoints are calculated on the corresponding
  boundary toward the next route point. No endpoint is stored as an interior
  waypoint.
- Default sizes are a starting geometry for newly created nodes, not a
  substitute for saved geometry: state 120x64, initial 28x28, final 40x40.
  Collapsed region proxies are 56x56 ellipses centered on the persisted region
  bounds. These are P01 defaults and can be revised as a coordinated schema/API
  change.

`getNodeBoundaryPoint` implements the shared rectangle/ellipse perimeter rule.
No separate persisted port/handle model is introduced in this foundation.

## Edge route ownership

`layout.edgeRoutes` stores one route per edge in a complete saved model.
Parallel transitions always retain distinct `EdgeId`s and routes.

- `AutoEdgeRoute` contains algorithm-owned interior waypoints and a `stale`
  flag. A layout/routing pass produces a current route. If a transaction
  changes node geometry or Region routing conditions, all canonical automatic
  routes are marked stale and their generated waypoints are cleared for an
  explicit routing pass. This conservative policy includes node move, resize,
  add/delete, Region geometry, and direct membership changes; unchanged values
  do not invalidate routes.
- `ManualEdgeRoute` contains user-owned interior waypoints. Moving/resizing an
  endpoint preserves those waypoints; endpoint boundary points are recalculated
  from the current node geometry.
- A self-edge remains a normal edge with identical source/target IDs. Its
  renderer may choose a loop shape from the route; loop rendering is not
  implemented here.

The route mode is part of persisted layout. Region-collapse rerouting exists
only in the display projection and cannot overwrite a canonical route.

## Layout contract

`InitialLayout` reads the whole `DiagramGraph`, existing `LayoutData`, and a
`nodeSizes` entry for every graph node. `createLayoutInput` derives each size
from saved geometry when available and otherwise from the kind-specific
default, so a new, unlaid-out graph still gives P01 all node dimensions. The
input can account for region hierarchy, dimensions, and fixed geometry. It
returns partial `LayoutResult` maps containing only generated/missing entries.
`mergeMissingLayout` is the controller helper: existing node geometry, region
bounds, and routes always win over generated values. This initial-layout
contract does not expose a reflow operation; a future explicit reflow contract
must identify which user geometry is fixed.

`AutomaticEdgeRouter` is the explicit reroute contract for stale Auto routes.
`mergeRoutedEdges` accepts results only for missing or stale Auto routes; it
never replaces Manual or current Auto routes.
Route requests and results carry diagram/revision identity. The controller
discards late results for an older revision; applying a current result creates
a new revision. The router and merge helper define this flow but do not
implement edge-routing optimization.

The actual layout algorithm and route optimization remain P01 implementation
work, not part of this shared architecture change.

## Editor transactions

An editor receives a `DiagramSnapshot` containing `diagramId`, monotonically
increasing `revision`, and model, plus a `RegionProjection` for that same
revision. It emits `DiagramTransaction`s with the diagram ID and base
revision, not a replacement model snapshot.

The controller applies each transaction atomically to the latest model,
validates the result, and increments the revision. A stale revision is rejected
as a conflict; invalid operations return validation errors and apply nothing.
Transactions do not run routing. Region collapse/expand changes only
`view.collapsedRegionIds` and does not invalidate canonical routes; projected
routes remain a display-layer concern. Restore preserves stored layout and
route state without automatically laying out or rerouting.
The controller's revision is runtime state and must remain monotonic while a
diagram is replaced or restored in the same controller, so outstanding edits
cannot accidentally match a reset revision.
Deleting a node removes its incident edges, route entries, geometry, and direct
region memberships in the same transaction. Geometry and Region changes
preserve manual route waypoints.

Collapsed proxies are read-only display objects: they are not canonical Nodes,
cannot be dragged/resized to move their hidden members, and cannot edit a
projected route's canonical waypoints. The transaction helper rejects edits to
hidden members, collapsed bounds, and routes that currently terminate at a
proxy. Expand the region before editing those canonical objects. Deleting a
visible crossing Edge remains a canonical edge deletion.

The `applyDiagramTransaction` helper is a baseline pure reducer, not the editor
UI, undo/redo system, or collaboration merge engine.

## Region projection and collapse rules

`projectDiagram(snapshot)` is a pure projection for one exact model revision.
It requires complete node and region geometry and a route for every edge;
incomplete geometry returns explicit validation errors rather than silently
running layout during rendering.

- Display IDs prefix the entity kind (`node:<id>`, `region:<id>`,
  `edge:<id>`), so arbitrary source IDs cannot
  collide across kinds.
- An expanded region is emitted with its stored bounds. A visible collapsed
  region is represented by a 56x56 ellipse at the bounds center. A collapsed
  ancestor hides nested region proxies and member nodes from the display.
- Edges whose endpoints are both hidden by the same collapsed region are
  omitted from the projection. Every crossing edge remains a separate display
  edge, including parallel edges. Its endpoint is mapped to the region proxy
  and it receives a projection-only stale Auto route for boundary rerouting.
- The projection never changes `graph`, `layout`, or `view`. Unrelated node
  positions and all expanded-member positions remain exactly as saved; expand
  derives the ordinary nodes and original edge routes again.

The projection does not aggregate multiple source edges or create a separate
canonical proxy model.

## Validation and integrity

`validateDiagramModel` performs runtime shape and integrity validation:

- Diagram, node, edge, and region IDs are non-empty and unique within each
  entity type. IDs may coincide across entity types because display IDs are
  kind-prefixed.
- Edge endpoints, region parent IDs, direct member IDs, collapse IDs, and
  layout-map keys refer to existing entities.
- A node can occur in at most one region's direct `nodeIds`; nested membership
  is represented by region `parentId`. Parent links must be acyclic.
- Coordinates and route waypoints must be finite; geometry dimensions must be
  positive; route modes and Auto stale flags must be valid.
- `requireCompleteLayout: true` additionally requires geometry for every node
  and region and a route for every edge. Partial layout is allowed only during
  initialization/editing, not for persistence or projection.

This version permits empty regions and does not require region bounds to
contain every descendant's geometry. Those constraints can be added if product
behavior requires them; they are not needed to preserve region geometry and
member positions through collapse/expand.

## JSON persistence and restore precedence

`DiagramPersistence` is a backend adapter that loads/saves JSON by Diagram ID.
`parseDiagramJson` accepts only supported schema version 1 and validates a
complete model. `serializeDiagram` refuses incomplete/invalid models. Adapter
errors are allowed to propagate; malformed JSON, unsupported versions,
invalid references, or a requested-ID mismatch are explicit errors.

- A missing saved record returns `kind: 'new'`; the controller creates a model
  and invokes initial layout to fill missing geometry/routes.
- A valid saved record returns `kind: 'restored'`; its graph, geometry, routes,
  and collapse state are used as stored. Restore never invokes initial layout.
- A stale Auto route is serialized with its `stale` flag and current waypoint
  data intact. Restore preserves it and does not automatically invoke either
  initial layout or the edge router. The controller may request a revision-bound
  reroute explicitly; until then the editor can render a direct fallback from
  current endpoints.
- A saved record with incomplete geometry/routes is rejected instead of being
  silently repaired by automatic layout. Schema migrations are not implemented
  in this foundation.

The JSON adapter, version parser, and restore/save orchestration helpers define
contracts and pure conversion rules; no browser storage or filesystem backend
is included.

## Responsibilities

- **P01 / layout:** implement initial layout against `LayoutInput`, returning
  missing geometry/routes only. Do not manipulate React UI or mutate graph.
- **P02 / editor:** render the snapshot and same-revision projection; translate
  user actions to typed transactions. Keep React Flow client coordinates out
  of persistence by converting through viewport APIs.
- **P03 / regions and persistence:** implement region display behavior using
  `RegionProjection`; implement a persistence backend for the JSON adapter.
  Collapse/expand must not rewrite source graph or unrelated geometry.
- **Application/controller:** own model and revision; initialize only new
  diagrams; apply and validate transactions; merge initial layout only into
  missing entries; derive projections from the current revision; coordinate
  save/restore.

No member should maintain a second authoritative Diagram Model.

## Tests

The shared tests cover model shape/reference integrity, duplicate IDs and
region cycles, finite geometry, center/perimeter geometry, default sizes for
unlaid-out nodes, merge-only-missing layout results, revision-bound stale-route
results, atomic/stale editor transactions, automatic/manual route behavior,
collapsed-proxy edit restrictions, collapse projection and parallel edges,
preservation of unrelated geometry, JSON round-trip, unsupported schemas, and
strict restore validation.
They do not claim to verify the Sugiyama algorithm, React Flow interactions,
region UI, or a concrete storage backend.

## Decision record

P01 selected these defaults to unblock parallel implementation:

1. Keep node and region geometry in `layout`, not semantic graph records, so
   graph meaning remains independent of rendering and layout changes.
2. Use global center-based node positions and top-left region rectangles. This
   avoids parent-relative conversion rules and gives P01/P02/P03 one coordinate
   system.
3. Use per-edge discriminated Auto/Manual routes with interior-only
   waypoints. Dynamic endpoints keep node/region boundary geometry authoritative
   and let region projections reroute without mutating saved routes.
4. Use revision-checked atomic transactions rather than whole-model callbacks
   to prevent stale editor snapshots from overwriting controller state.
5. Make projection pure and revision-bound, retain one display edge per
   canonical edge, hide collapse-internal edges, and leave the canonical model
   untouched.
6. Permit partial geometry only during initialization; strict persistence and
   projection reject incomplete layouts. A restored model is never
   auto-relayouted.
7. Start with state rectangles, initial/final ellipses, and the documented
   default sizes. These values are implementation defaults, not styling
   requirements.

These are P01 decisions for the next shared Change; they do not amend the
original immutable Change or claim that the current code already implements
the editor, layout engine, region UI, or storage backend.
