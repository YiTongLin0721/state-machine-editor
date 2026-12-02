import { describe, expect, it } from 'vitest';
import { insertWaypoint } from '../src/editor/edgePath';
import { adaptDiagramToFlow } from '../src/editor/flowAdapter';
import { applyDiagramTransaction } from '../src/editor/transactions';
import { mergeRoutedEdges } from '../src/layout/contracts';
import { projectDiagram } from '../src/region/contracts';
import { createDiagram } from './helpers/diagram';

describe('editable transition paths', () => {
  it('finds the closest segment, preserves order, and omits boundary points and duplicates', () => {
    const points = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 30 }, { x: 50, y: 30 }];
    expect(insertWaypoint(points, { x: 22, y: 12 })).toEqual([
      points[1], { x: 20, y: 12 }, points[2],
    ]);
    expect(insertWaypoint(points, points[0])).toBeUndefined();
    expect(insertWaypoint(points, points[2])).toBeUndefined();
    expect(insertWaypoint(points, points[3])).toBeUndefined();
  });

  it('materializes displayed fallback bends and loop shape without storing their boundary points', () => {
    const model = createDiagram();
    model.layout.edgeRoutes.e4 = { mode: 'auto', stale: true, waypoints: [{ x: 1, y: 1 }] };
    model.layout.edgeRoutes.e5 = { mode: 'manual', waypoints: [] };
    const snapshot = { diagramId: model.id, revision: 1, model };
    const projected = projectDiagram(snapshot);
    if (!projected.ok) throw new Error(projected.errors.join(' '));
    const flow = adaptDiagramToFlow(snapshot, projected.projection);
    if (!flow.ok) throw new Error(flow.errors.join(' '));
    const parallel = flow.edges.find(({ id }) => id === 'edge:e4')!.data!;
    const loop = flow.edges.find(({ id }) => id === 'edge:e5')!.data!;
    expect(parallel.path).not.toEqual(flow.edges.find(({ id }) => id === 'edge:e2')!.data!.path);
    const [from, bend] = parallel.points;
    expect(insertWaypoint(parallel.points, { x: (from.x + bend.x) / 2, y: (from.y + bend.y) / 2 })).toEqual([
      { x: (from.x + bend.x) / 2, y: (from.y + bend.y) / 2 }, bend,
    ]);
    expect(loop.path).toContain(' C ');
    expect(loop.points[0]).not.toEqual(loop.points.at(-1));
    expect(loop.points.length).toBeGreaterThan(3);
  });

  it('keeps manual and empty manual routes when merging automatic results', () => {
    const model = createDiagram();
    model.layout.edgeRoutes.e5 = { mode: 'manual', waypoints: [] };
    const route = { mode: 'auto', stale: false, waypoints: [{ x: 1, y: 1 }] } as const;
    const routes = mergeRoutedEdges(model.layout.edgeRoutes, {
      e3: { ...route, waypoints: [...route.waypoints] },
      e5: { ...route, waypoints: [...route.waypoints] },
    });
    expect(routes.e3).toEqual(model.layout.edgeRoutes.e3);
    expect(routes.e5).toEqual({ mode: 'manual', waypoints: [] });
  });

  it('restores the edited original route after collapsing and re-expanding a region', () => {
    const model = createDiagram();
    const snapshot = { diagramId: model.id, revision: 1, model };
    const route = { mode: 'manual' as const, waypoints: [{ x: 265, y: 90 }] };
    const edited = applyDiagramTransaction(snapshot, {
      diagramId: model.id, baseRevision: 1,
      operations: [{ type: 'set-edge-route', edgeId: 'e3', route }],
    });
    if (edited.status !== 'applied') throw new Error('Route edit failed');
    const setCollapsed = (revision: number, collapsed: boolean) => ({
      diagramId: model.id, baseRevision: revision,
      operations: [{ type: 'set-region-collapsed' as const, regionId: 'r1', collapsed }],
    });
    const collapsed = applyDiagramTransaction(edited.snapshot, setCollapsed(2, true));
    if (collapsed.status !== 'applied') throw new Error('Collapse failed');
    const proxy = projectDiagram(collapsed.snapshot);
    if (!proxy.ok) throw new Error(proxy.errors.join(' '));
    expect(proxy.projection.edges.find(({ edgeId }) => edgeId === 'e3')?.route).toEqual({
      mode: 'auto', stale: true, waypoints: [],
    });
    expect(collapsed.snapshot.model.layout.edgeRoutes.e3).toEqual(route);

    const expanded = applyDiagramTransaction(collapsed.snapshot, setCollapsed(3, false));
    if (expanded.status !== 'applied') throw new Error('Expand failed');
    const original = projectDiagram(expanded.snapshot);
    if (!original.ok) throw new Error(original.errors.join(' '));
    expect(original.projection.edges.find(({ edgeId }) => edgeId === 'e3')?.route).toEqual(route);
  });
});
