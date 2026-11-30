# Shared Diagram Model (Draft)

This document proposes the shared model and module boundaries for P01, P02, and
P03. It is a review draft, not an agreed or frozen API. The team should review
the node kinds, region membership rules, and edge behavior before feature work
depends on them.

## Data model

The TypeScript draft is in `src/model/types.ts`.

- `Node` is a state-machine vertex (`state`, `initial`, or `final`) with a
  stable `id` and display `label`.
- `Edge` is a transition with stable `id`, `source`, `target`, and optional
  transition label, guard, and action.
- `Region` is structural grouping data. `nodeIds` lists direct members;
  `parentId` identifies a parent region. Collapse state is deliberately not a
  property of `Region`.
- `DiagramGraph` is the original semantic graph: nodes, edges, and region
  hierarchy/membership.
- `LayoutData` stores geometry separately from graph meaning. Positions and
  routes are keyed by stable model IDs and may be partial while a new diagram
  is being edited.
- `DiagramViewState.collapsedRegionIds` stores the user's persistent collapse
  choices without changing graph membership.
- `DiagramModel` composes `schemaVersion`, `graph`, `layout`, and `view`.

IDs should be non-empty and unique within their respective entity type.
Transition endpoints and region members must refer to existing IDs. These
validation rules and whether IDs must be unique across entity types remain
subject to team agreement.

## Coordinate rules

`Point` uses diagram-canvas coordinates in CSS pixels: `(0, 0)` is the canvas
origin, positive `x` points right, and positive `y` points down. The editor's
pan/zoom transform is presentation state and must not be baked into persisted
positions or route points. Node positions denote the node center; route points
are ordered from source to target. Center anchoring and edge-route ownership
remain draft choices for review.

## Semantic, layout, and collapsed display data

Keep three concerns distinct:

1. **Original graph data** (`graph`) is the source of truth for state and
   transition meaning. Collapsing a region must not delete or rewrite its
   member nodes or edges.
2. **Layout data** (`layout`) is geometry associated with original IDs. Initial
   layout computes missing geometry; it must not replace saved positions or
   routes when restoring an existing diagram.
3. **Collapsed display data** (`RegionProjection`) is derived for rendering.
   A collapsed-region display node and redirected display edge are projection
   objects, not `Node`/`Edge` records and not independently persisted. The
   `view` section persists only which regions are collapsed. P03 owns projection
   and rerouting behavior; rules for internal edges and nested collapses need
   team review.

## Proposed module interfaces and ownership

These are contracts, not implementations:

- **P01 — `src/layout/contracts.ts`:** implement
  `InitialLayout(input: LayoutInput): LayoutResult`. The input reads graph
  nodes/edges and may include fixed positions. The layout module returns
  geometry keyed by model IDs; it does not mutate the graph or editor UI.
- **P02 — `src/editor/contracts.ts`:** implement the editor using
  `DiagramEditorProps`. The editor renders the supplied model/projection and
  reports user edits through `onModelChange`; it must preserve the shared
  `DiagramModel` format.
- **P03 — `src/region/contracts.ts` and
  `src/persistence/contracts.ts`:** derive `RegionProjection` from the shared
  model/view state and provide a `DiagramPersistence` adapter. Persistence
  stores/restores the model, including layout and collapse choices, without
  regenerating layout on load.
- **Application/controller:** owns the current `DiagramModel` as the single
  source of truth and coordinates editor changes, region projection, layout,
  and persistence. Modules must not keep independent authoritative copies.

## JSON persistence proposal

Persist `DiagramModel` as versioned JSON. Loading should validate the
`schemaVersion` and references before the editor consumes the model. A future
schema change should add an explicit migration rather than silently discarding
unknown data. Storage location, migration policy, and error UX remain open
decisions; this repository currently defines only the adapter contract.

## Three-person integration

1. Review and agree on this draft and `src/model/types.ts` before depending on
   these contracts in independent feature work.
2. Keep changes in each member's responsibility area and use the shared IDs and
   model shape at module boundaries.
3. Integrate through the application/controller, not by copying the model into
   each subsystem. Preserve unrelated work and verify the exact integrated
   commit before accepting it.
4. Resolve semantic disagreements (including region edge projection and saved
   layout behavior) with the team; textual compatibility or a passing build is
   not sufficient evidence of compatible behavior.

## Validation in groupctl worktrees

`.group/group.json` runs `scripts/run-validation.mjs` for dependency
installation, build, and tests. The wrapper invokes `npm.cmd` through the
Windows command shell when needed and `npm` directly on other platforms. Since
groupctl runs these commands in its isolated commit worktree, the install step
creates dependencies there from `package-lock.json` before the build and test
steps. Node.js and npm must be installed and Node.js must be available on
`PATH`; no absolute machine-specific paths are stored in the group config.
