import { describe, expect, it } from 'vitest';
import { insertWaypoint, transitionPath } from '../src/editor/edgePath';
import { adaptDiagramToFlow } from '../src/editor/flowAdapter';
import { applyDiagramTransaction } from '../src/editor/transactions';
import { mergeRoutedEdges } from '../src/layout/contracts';
import { projectDiagram } from '../src/region/contracts';
import { createDiagram } from './helpers/diagram';

describe('editable transition paths', () => {
  it.each([
    ['touching', 120],
    ['nearly touching', 120.1],
    ['overlapping', 30],
    ['coincident', 0],
  ])('gives %s nodes distinct, finite fallback tracks in both directions', (_, distance) => {
    const model = createDiagram();
    const result = projectDiagram({ diagramId: model.id, revision: 0, model });
    if (!result.ok) throw new Error(result.errors.join(' '));
    const [one, two] = result.projection.nodes;
    const target = {
      ...two,
      geometry: { ...two.geometry, center: { x: one.geometry.center.x + distance, y: one.geometry.center.y } },
    };
    const route = { mode: 'auto' as const, stale: true, waypoints: [] };
    const paths = [
      transitionPath(one, target, route, 0),
      transitionPath(one, target, route, 1),
      transitionPath(target, one, route, 0),
    ];

    const tracks = paths.map(({ path, points }) => {
      expect(path).not.toMatch(/NaN|Infinity/);
      expect(points.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
      const [first, last] = points.slice(1, -1);
      expect(Math.abs(first.x - last.x)).toBeGreaterThanOrEqual(24);
      expect(Math.abs(first.y - one.geometry.center.y)).toBeGreaterThan(one.geometry.size.height / 2);
      expect(first.y).toBe(last.y);
      return first.y;
    });
    expect(new Set(tracks).size).toBe(3);
    expect(route.waypoints).toEqual([]);
  });

  it('shows an automatic route hidden inside a touching endpoint without changing saved data', () => {
    const model = createDiagram();
    model.layout.nodeGeometry.n1 = { center: { x: 100, y: 150 }, size: { width: 100, height: 56 } };
    model.layout.nodeGeometry.n2 = { center: { x: 200, y: 150 }, size: { width: 100, height: 56 } };
    model.graph.edges.push({ id: 'reverse', source: 'n2', target: 'n1' });
    const waypoints = [{ x: 150, y: 160 }, { x: 163, y: 160 }, { x: 163, y: 150 }];
    model.layout.edgeRoutes.reverse = { mode: 'auto', stale: false, waypoints };
    model.layout.edgeRoutes.e1 = { mode: 'auto', stale: false, waypoints: [{ x: 150, y: 150 }] };
    const original = structuredClone(model);
    const snapshot = { diagramId: model.id, revision: 0, model };
    const projected = projectDiagram(snapshot);
    if (!projected.ok) throw new Error(projected.errors.join(' '));
    const displayed = adaptDiagramToFlow(snapshot, projected.projection);
    if (!displayed.ok) throw new Error(displayed.errors.join(' '));
    const source = displayed.nodes.find(({ id }) => id === 'node:n1')!.handles!.find(({ type }) => type === 'source')!;
    const target = displayed.nodes.find(({ id }) => id === 'node:n2')!.handles!.find(({ type }) => type === 'target')!;
    expect(source.x).toBe(100);
    expect(target.x).toBe(0);
    expect(source.y).toBeGreaterThan(target.y);
    const unrelated = displayed.nodes.find(({ id }) => id === 'node:n3')!;
    expect(unrelated.handles!.map(({ y }) => y)).toEqual([20, 20]);
    const reverse = displayed.edges.find(({ id }) => id === 'edge:reverse')!.data!;
    expect(reverse.points.some(({ y }) => y > 178)).toBe(true);
    expect(reverse.route).toEqual(original.layout.edgeRoutes.reverse);
    const saved = displayed.edges.find(({ id }) => id === 'edge:e1')!.data!;
    expect(saved.path).toBe('M 100 122 L 100 94 L 200 94 L 200 122');
    expect(saved.route).toEqual(original.layout.edgeRoutes.e1);
    const [one, two] = projected.projection.nodes;
    expect(transitionPath(two, one, { mode: 'manual', waypoints }, 0).points.slice(1, -1)).toEqual(waypoints);
    expect(model).toEqual(original);
  });

  it('preserves the normal straight fallback and authored waypoints', () => {
    const model = createDiagram();
    const result = projectDiagram({ diagramId: model.id, revision: 0, model });
    if (!result.ok) throw new Error(result.errors.join(' '));
    const [one, two, three] = result.projection.nodes;
    const auto = { mode: 'auto' as const, stale: true, waypoints: [] };
    expect(transitionPath(two, three, auto, 0).path).toBe('M 230 60 L 340 60');
    const manual = { mode: 'manual' as const, waypoints: [{ x: 112, y: 120 }] };
    const original = structuredClone(manual);
    expect(transitionPath(one, two, manual, 0).points.slice(1, -1)).toEqual(original.waypoints);
    expect(manual).toEqual(original);
  });

  it('keeps a touching proxy route read-only and separate from the canonical route', () => {
    const model = createDiagram();
    model.view.collapsedRegionIds = ['r1'];
    // The proxy center is (120, 70), with radius 28. The final state's radius is 20.
    model.layout.nodeGeometry.n3!.center = { x: 168, y: 70 };
    const original = structuredClone(model);
    const snapshot = { diagramId: model.id, revision: 0, model };
    const projected = projectDiagram(snapshot);
    if (!projected.ok) throw new Error(projected.errors.join(' '));
    const flow = adaptDiagramToFlow(snapshot, projected.projection);
    if (!flow.ok) throw new Error(flow.errors.join(' '));
    const edge = flow.edges.find(({ id }) => id === 'edge:e3');
    expect(edge).toMatchObject({
      source: 'node:n3', target: 'region:r1', deletable: false,
      data: { route: { mode: 'auto', stale: true, waypoints: [] } },
    });
    expect(edge?.data?.points).toHaveLength(4);
    expect(model).toEqual(original);
  });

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
