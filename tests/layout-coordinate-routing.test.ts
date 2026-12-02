import { describe, expect, it } from 'vitest';
import { getNodeBoundaryPoint } from '../src/model/geometry';
import type {
  DiagramGraph,
  Edge,
  LayoutData,
  NodeGeometry,
  NodeId,
  Point,
  Region,
  Size,
} from '../src/model/types';
import type { LayoutInput } from '../src/layout/contracts';
import { applyRouteResult, createLayoutInput } from '../src/layout/contracts';
import {
  initialLayout,
  runAutomaticEdgeRouter,
} from '../src/layout';
import { layoutFlatGraph, routeAutomaticEdges } from '../src/layout/flat-layout';

interface InputOptions {
  readonly sizes?: Partial<Record<NodeId, Size>>;
  readonly nodeGeometry?: LayoutData['nodeGeometry'];
  readonly edgeRoutes?: LayoutData['edgeRoutes'];
  readonly regions?: Region[];
}

function createInput(
  nodeIds: NodeId[],
  edges: Edge[],
  options: InputOptions = {},
): LayoutInput {
  const graph: DiagramGraph = {
    nodes: nodeIds.map((id) => ({ id, label: id, kind: 'state' })),
    edges: edges.map((edge) => ({ ...edge })),
    regions: (options.regions ?? []).map((region) => ({
      ...region,
      nodeIds: [...region.nodeIds],
    })),
  };
  return {
    graph,
    existingLayout: {
      nodeGeometry: Object.fromEntries(
        Object.entries(options.nodeGeometry ?? {}).map(([id, geometry]) => [
          id,
          geometry
            ? {
                center: { ...geometry.center },
                size: { ...geometry.size },
              }
            : geometry,
        ]),
      ),
      regionGeometry: {},
      edgeRoutes: Object.fromEntries(
        Object.entries(options.edgeRoutes ?? {}).map(([id, route]) => [
          id,
          route
            ? {
                ...route,
                waypoints: route.waypoints.map((point) => ({ ...point })),
              }
            : route,
        ]),
      ),
    },
    nodeSizes: Object.fromEntries(
      nodeIds.map((id) => [
        id,
        options.sizes?.[id] ?? { width: 40, height: 24 },
      ]),
    ),
  };
}

function expectNoNodeOverlap(geometries: ReadonlyMap<NodeId, NodeGeometry>): void {
  const entries = [...geometries.entries()];
  for (let firstIndex = 0; firstIndex < entries.length; firstIndex += 1) {
    const [, first] = entries[firstIndex]!;
    for (let secondIndex = firstIndex + 1; secondIndex < entries.length; secondIndex += 1) {
      const [, second] = entries[secondIndex]!;
      expect(
        Math.abs(first.center.x - second.center.x) <
          (first.size.width + second.size.width) / 2 &&
          Math.abs(first.center.y - second.center.y) <
            (first.size.height + second.size.height) / 2,
      ).toBe(false);
    }
  }
}

function routePath(
  edge: Edge,
  route: { waypoints: Point[] },
  geometries: ReadonlyMap<NodeId, NodeGeometry>,
): Point[] {
  const source = geometries.get(edge.source)!;
  const target = geometries.get(edge.target)!;
  const startToward = route.waypoints[0] ?? target.center;
  const endToward =
    route.waypoints[route.waypoints.length - 1] ?? source.center;
  return [
    getNodeBoundaryPoint('state', source, startToward),
    ...route.waypoints,
    getNodeBoundaryPoint('state', target, endToward),
  ];
}

function pointLiesOnSegment(point: Point, first: Point, second: Point): boolean {
  const horizontal =
    first.y === second.y &&
    point.y === first.y &&
    point.x >= Math.min(first.x, second.x) &&
    point.x <= Math.max(first.x, second.x);
  const vertical =
    first.x === second.x &&
    point.x === first.x &&
    point.y >= Math.min(first.y, second.y) &&
    point.y <= Math.max(first.y, second.y);
  return horizontal || vertical;
}

function segmentCrossesRectInterior(
  first: Point,
  second: Point,
  rect: { x: number; y: number; width: number; height: number },
): boolean {
  if (Math.abs(first.y - second.y) < 1e-8) {
    return (
      first.y > rect.y &&
      first.y < rect.y + rect.height &&
      Math.max(Math.min(first.x, second.x), rect.x) <
        Math.min(Math.max(first.x, second.x), rect.x + rect.width)
    );
  }
  if (Math.abs(first.x - second.x) < 1e-8) {
    return (
      first.x > rect.x &&
      first.x < rect.x + rect.width &&
      Math.max(Math.min(first.y, second.y), rect.y) <
        Math.min(Math.max(first.y, second.y), rect.y + rect.height)
    );
  }
  return true;
}

describe('flat coordinate assignment', () => {
  it('returns a valid empty layout and places an isolated node', () => {
    const empty = layoutFlatGraph(createInput([], []));
    const single = layoutFlatGraph(createInput(['only'], []));

    expect(empty.nodeGeometry).toEqual({});
    expect(empty.edgeRoutes).toEqual({});
    expect(single.nodeGeometry.only).toEqual({
      center: { x: 20, y: 12 },
      size: { width: 40, height: 24 },
    });
    expect(single.diagnostics.routing).toEqual([]);
  });

  it('uses node sizes and configured gaps for layer spacing', () => {
    const input = createInput(
      ['A', 'B'],
      [{ id: 'ab', source: 'A', target: 'B' }],
      {
        sizes: {
          A: { width: 100, height: 40 },
          B: { width: 40, height: 80 },
        },
      },
    );
    const result = layoutFlatGraph(input, {
      nodeGap: 30,
      layerGap: 60,
      dummyGap: 15,
    });
    const a = result.coordinates.allNodeGeometry.get('A')!;
    const b = result.coordinates.allNodeGeometry.get('B')!;

    expect(a.size).toEqual({ width: 100, height: 40 });
    expect(b.size).toEqual({ width: 40, height: 80 });
    expect(b.center.y - a.center.y).toBeGreaterThanOrEqual(
      a.size.height / 2 + b.size.height / 2 + 60,
    );
  });

  it('returns concrete center geometry and interior-only route waypoints', () => {
    const result = layoutFlatGraph(
      createInput(['A', 'B'], [{ id: 'ab', source: 'A', target: 'B' }]),
    );

    expect(result.nodeGeometry.A).toEqual({
      center: { x: 20, y: 12 },
      size: { width: 40, height: 24 },
    });
    expect(result.nodeGeometry.B).toEqual({
      center: { x: 20, y: 116 },
      size: { width: 40, height: 24 },
    });
    expect(result.edgeRoutes.ab?.waypoints).toEqual([
      { x: 20, y: 37 },
      { x: 20, y: 91 },
    ]);
  });

  it('respects widths when placing nodes within the same layer', () => {
    const result = layoutFlatGraph(
      createInput(['A', 'B'], [], {
        sizes: {
          A: { width: 120, height: 40 },
          B: { width: 40, height: 20 },
        },
      }),
    );
    const a = result.coordinates.allNodeGeometry.get('A')!;
    const b = result.coordinates.allNodeGeometry.get('B')!;

    expect(b.center.x - a.center.x).toBeGreaterThanOrEqual(
      a.size.width / 2 + b.size.width / 2 + 48,
    );
  });

  it('supports all four layout directions', () => {
    const input = createInput(
      ['A', 'B'],
      [{ id: 'ab', source: 'A', target: 'B' }],
    );
    const topDown = layoutFlatGraph(input).nodeGeometry;
    const bottomUp = layoutFlatGraph(input, { direction: 'bottom-to-top' })
      .nodeGeometry;
    const leftRight = layoutFlatGraph(input, { direction: 'left-to-right' })
      .nodeGeometry;
    const rightLeft = layoutFlatGraph(input, { direction: 'right-to-left' })
      .nodeGeometry;

    expect(topDown.B!.center.y).toBeGreaterThan(topDown.A!.center.y);
    expect(bottomUp.B!.center.y).toBeLessThan(bottomUp.A!.center.y);
    expect(leftRight.B!.center.x).toBeGreaterThan(leftRight.A!.center.x);
    expect(rightLeft.B!.center.x).toBeLessThan(rightLeft.A!.center.x);
  });

  it('keeps the best crossing-reduced ordering and avoids node overlap', () => {
    const input = createInput(
      ['A', 'B', 'C', 'X', 'Y', 'Z'],
      [
        { id: 'e1', source: 'A', target: 'Z' },
        { id: 'e2', source: 'B', target: 'Y' },
        { id: 'e3', source: 'C', target: 'X' },
      ],
    );
    const result = layoutFlatGraph(input);
    const targetX = result.crossingReduction.bestOrdering[1]!.map(
      (id) => result.coordinates.vertexCenters.get(id)!.x,
    );

    expect(result.crossingReduction.strategy).toBe('barycenter-transposition');
    expect(targetX).toEqual([...targetX].sort((left, right) => left - right));
    expect(result.coordinates.vertexCenters.get('Z')!.x).toBeLessThan(
      result.coordinates.vertexCenters.get('Y')!.x,
    );
    expect(result.coordinates.vertexCenters.get('Y')!.x).toBeLessThan(
      result.coordinates.vertexCenters.get('X')!.x,
    );
    expectNoNodeOverlap(result.coordinates.allNodeGeometry);
  });

  it('keeps disconnected components and isolated nodes separate', () => {
    const result = layoutFlatGraph(
      createInput(
        ['A', 'B', 'C', 'D', 'E'],
        [
          { id: 'ab', source: 'A', target: 'B' },
          { id: 'cd', source: 'C', target: 'D' },
        ],
      ),
    );

    expect(result.layerAssignment.layers).toEqual([
      ['A', 'C', 'E'],
      ['B', 'D'],
    ]);
    expectNoNodeOverlap(result.coordinates.allNodeGeometry);
  });

  it('preserves fixed geometry and reports conflicting fixed positions', () => {
    const fixedA: NodeGeometry = {
      center: { x: 0, y: 0 },
      size: { width: 80, height: 50 },
    };
    const fixedB: NodeGeometry = {
      center: { x: 10, y: 0 },
      size: { width: 60, height: 40 },
    };
    const input = createInput(
      ['A', 'B', 'C'],
      [
        { id: 'ab', source: 'A', target: 'B' },
        { id: 'bc', source: 'B', target: 'C' },
      ],
      { nodeGeometry: { A: fixedA, B: fixedB } },
    );
    const before = JSON.stringify(input);
    const result = layoutFlatGraph(input);

    expect(result.coordinates.allNodeGeometry.get('A')).toEqual(fixedA);
    expect(result.coordinates.allNodeGeometry.get('B')).toEqual(fixedB);
    expect(result.nodeGeometry).not.toHaveProperty('A');
    expect(result.nodeGeometry).not.toHaveProperty('B');
    expect(result.diagnostics.coordinates.map((item) => item.code)).toContain(
      'fixed-node-overlap',
    );
    expect(result.diagnostics.coordinates.map((item) => item.code)).toContain(
      'fixed-layer-order-conflict',
    );
    expect(JSON.stringify(input)).toBe(before);
  });

  it('does not overlap new nodes with fixed nodes', () => {
    const input = createInput(
      ['A', 'B', 'C'],
      [{ id: 'ab', source: 'A', target: 'B' }],
      {
        nodeGeometry: {
          C: {
            center: { x: 20, y: 12 },
            size: { width: 100, height: 100 },
          },
        },
      },
    );
    const result = layoutFlatGraph(input);

    expectNoNodeOverlap(result.coordinates.allNodeGeometry);
    expect(result.coordinates.allNodeGeometry.get('A')?.center).not.toEqual(
      input.existingLayout.nodeGeometry.C!.center,
    );
  });

  it('retains region data and explicitly reports that bounds are not laid out', () => {
    const result = layoutFlatGraph(
      createInput(['A'], [], {
        regions: [{ id: 'r1', label: 'Region', nodeIds: ['A'] }],
      }),
    );

    expect(result.layeredGraph.sourceGraph.regions.map((region) => region.id))
      .toEqual(['r1']);
    expect(result.regionGeometry).toEqual({});
    expect(result.diagnostics.regionsNotLaidOut).toEqual(['r1']);
    expect(result.diagnostics.coordinates).toContainEqual(
      expect.objectContaining({ code: 'region-layout-unsupported' }),
    );
  });

  it('produces deterministic results without mutating graph, layout or ordering', () => {
    const input = createInput(
      ['A', 'B', 'C', 'D'],
      [
        { id: 'ab', source: 'A', target: 'B' },
        { id: 'bc', source: 'B', target: 'C' },
        { id: 'cd', source: 'C', target: 'D' },
        { id: 'long', source: 'A', target: 'D' },
      ],
    );
    const inputBefore = JSON.stringify(input);
    const first = layoutFlatGraph(input);
    const orderingBefore = JSON.stringify(first.crossingReduction.bestOrdering);
    const second = layoutFlatGraph(input);

    expect(first.nodeGeometry).toEqual(second.nodeGeometry);
    expect(first.edgeRoutes).toEqual(second.edgeRoutes);
    expect(first.diagnostics).toEqual(second.diagnostics);
    expect(JSON.stringify(input)).toBe(inputBefore);
    expect(JSON.stringify(first.crossingReduction.bestOrdering)).toBe(
      orderingBefore,
    );
    expect(first.layeredGraph.vertices.every((vertex) => vertex.kind !== 'dummy'))
      .toBe(false);
    expect(
      input.graph.nodes.some((node) => node.id.startsWith('__layout_dummy__')),
    ).toBe(false);
    expect(Object.keys(first.nodeGeometry).some((id) => id.startsWith('__layout_dummy__')))
      .toBe(false);
  });

  it('handles valid string IDs that overlap object prototype properties', () => {
    const input = createInput(
      ['__proto__', 'target'],
      [{ id: '__proto__', source: '__proto__', target: 'target' }],
    );
    const helperInput = createLayoutInput(
      input.graph,
      input.existingLayout,
    );
    const result = layoutFlatGraph(input);

    expect(Object.hasOwn(helperInput.nodeSizes, '__proto__')).toBe(true);
    expect(Object.hasOwn(result.nodeGeometry, '__proto__')).toBe(true);
    expect(Object.hasOwn(result.edgeRoutes, '__proto__')).toBe(true);
    const model = {
      schemaVersion: 1 as const,
      id: 'special-id-diagram',
      graph: input.graph,
      layout: {
        ...input.existingLayout,
        nodeGeometry: result.nodeGeometry,
        edgeRoutes: {},
      },
      view: { collapsedRegionIds: [] },
    };
    const applied = applyRouteResult(
      { diagramId: model.id, revision: 3, model },
      {
        diagramId: model.id,
        baseRevision: 3,
        routes: result.edgeRoutes,
      },
    );
    expect(applied.status).toBe('applied');
    if (applied.status === 'applied') {
      expect(
        Object.hasOwn(
          applied.snapshot.model.layout.edgeRoutes,
          '__proto__',
        ),
      ).toBe(true);
    }
  });
});

describe('edge routing', () => {
  it('routes parallel edges around obstacles in the reported layout and router cases', () => {
    const nodeGeometry = {
      A: { center: { x: 0, y: 0 }, size: { width: 40, height: 40 } },
      B: { center: { x: 400, y: 0 }, size: { width: 40, height: 40 } },
      obstacle: {
        center: { x: 200, y: 0 },
        size: { width: 60, height: 60 },
      },
    };
    const singleInput = createInput(
      ['A', 'B', 'obstacle'],
      [{ id: 'ab-1', source: 'A', target: 'B' }],
      { nodeGeometry },
    );
    const parallelInput = createInput(
      ['A', 'B', 'obstacle'],
      [
        { id: 'ab-1', source: 'A', target: 'B' },
        { id: 'ab-2', source: 'A', target: 'B' },
      ],
      { nodeGeometry },
    );
    const single = runAutomaticEdgeRouter({
      diagramId: 'diagram',
      revision: 7,
      graph: singleInput.graph,
      layout: singleInput.existingLayout,
      edgeIds: ['ab-1'],
    });
    const parallel = runAutomaticEdgeRouter({
      diagramId: 'diagram',
      revision: 7,
      graph: parallelInput.graph,
      layout: parallelInput.existingLayout,
      edgeIds: ['ab-1', 'ab-2'],
    });
    const savedInput = JSON.stringify(parallelInput);
    const geometry = new Map<NodeId, NodeGeometry>(
      Object.entries(nodeGeometry) as [NodeId, NodeGeometry][],
    );

    expect(Object.keys(single.routes)).toEqual(['ab-1']);
    expect(single.diagnostics).toEqual([]);
    expect(single.routes['ab-1']?.waypoints).toEqual([
      { x: 33, y: 0 },
      { x: 33, y: 42 },
      { x: 367, y: 42 },
      { x: 367, y: 0 },
    ]);
    expect(Object.keys(parallel.routes).sort()).toEqual(['ab-1', 'ab-2']);
    expect(parallel.diagnostics).toEqual([]);
    expect(parallel.diagramId).toBe('diagram');
    expect(parallel.baseRevision).toBe(7);
    for (const edgeId of ['ab-1', 'ab-2']) {
      const edge = parallelInput.graph.edges.find((candidate) => candidate.id === edgeId)!;
      const path = routePath(edge, parallel.routes[edgeId]!, geometry);
      for (let index = 0; index < path.length - 1; index += 1) {
        expect(
          segmentCrossesRectInterior(
            path[index]!,
            path[index + 1]!,
            { x: 158, y: -42, width: 84, height: 84 },
          ),
        ).toBe(false);
      }
    }
    expect(parallel.routes['ab-1']?.waypoints).not.toEqual(
      parallel.routes['ab-2']?.waypoints,
    );
    expect(() => initialLayout(parallelInput)).not.toThrow();
    expect(
      Object.keys(initialLayout(parallelInput).edgeRoutes).sort(),
    ).toEqual(['ab-1', 'ab-2']);
    expect(JSON.stringify(parallelInput)).toBe(savedInput);
  });

  it('keeps three or more parallel and opposite-direction routes distinct around obstacles', () => {
    const nodeGeometry = {
      A: { center: { x: 0, y: 0 }, size: { width: 40, height: 40 } },
      B: { center: { x: 400, y: 0 }, size: { width: 40, height: 40 } },
      obstacle: {
        center: { x: 200, y: 0 },
        size: { width: 60, height: 60 },
      },
    };

    for (const count of [3, 4]) {
      const edges = Array.from({ length: count }, (_, index) => ({
        id: `ab-${index + 1}`,
        source: 'A',
        target: 'B',
      }));
      const input = createInput(
        ['A', 'B', 'obstacle'],
        edges,
        { nodeGeometry },
      );
      const result = runAutomaticEdgeRouter({
        diagramId: 'diagram',
        revision: 8,
        graph: input.graph,
        layout: input.existingLayout,
        edgeIds: edges.map((edge) => edge.id),
      });
      const repeated = runAutomaticEdgeRouter({
        diagramId: 'diagram',
        revision: 8,
        graph: input.graph,
        layout: input.existingLayout,
        edgeIds: edges.map((edge) => edge.id),
      });
      const geometries = new Map<NodeId, NodeGeometry>(
        Object.entries(nodeGeometry) as [NodeId, NodeGeometry][],
      );
      const signatures = edges.map((edge) => {
        const route = result.routes[edge.id]!;
        const path = routePath(edge, route, geometries);
        for (let index = 0; index < path.length - 1; index += 1) {
          expect(
            segmentCrossesRectInterior(
              path[index]!,
              path[index + 1]!,
              { x: 158, y: -42, width: 84, height: 84 },
            ),
          ).toBe(false);
        }
        return JSON.stringify(route.waypoints);
      });

      expect(Object.keys(result.routes).sort()).toEqual(
        edges.map((edge) => edge.id).sort(),
      );
      expect(result.diagnostics).toEqual([]);
      expect(new Set(signatures).size).toBe(count);
      expect(repeated).toEqual(result);
    }

    const bidirectional = createInput(
      ['A', 'B', 'obstacle'],
      [
        { id: 'a-to-b', source: 'A', target: 'B' },
        { id: 'b-to-a', source: 'B', target: 'A' },
      ],
      { nodeGeometry },
    );
    const result = runAutomaticEdgeRouter({
      diagramId: 'diagram',
      revision: 9,
      graph: bidirectional.graph,
      layout: bidirectional.existingLayout,
      edgeIds: ['a-to-b', 'b-to-a'],
    });

    expect(Object.keys(result.routes).sort()).toEqual(['a-to-b', 'b-to-a']);
    expect(result.diagnostics).toEqual([]);
    expect(result.routes['a-to-b']?.waypoints).not.toEqual(
      result.routes['b-to-a']?.waypoints,
    );
    const bidirectionalGeometry = new Map<NodeId, NodeGeometry>(
      Object.entries(nodeGeometry) as [NodeId, NodeGeometry][],
    );
    for (const edge of bidirectional.graph.edges) {
      const path = routePath(edge, result.routes[edge.id]!, bidirectionalGeometry);
      for (let index = 0; index < path.length - 1; index += 1) {
        expect(
          segmentCrossesRectInterior(
            path[index]!,
            path[index + 1]!,
            { x: 158, y: -42, width: 84, height: 84 },
          ),
        ).toBe(false);
      }
    }
  });

  it('keeps explicit route failure when endpoint clearance is blocked', () => {
    const input = createInput(
      ['A', 'B', 'nearby-obstacle'],
      [{ id: 'ab', source: 'A', target: 'B' }],
      {
        nodeGeometry: {
          A: { center: { x: 0, y: 0 }, size: { width: 40, height: 40 } },
          B: { center: { x: 240, y: 0 }, size: { width: 40, height: 40 } },
          'nearby-obstacle': {
            center: { x: 55, y: 0 },
            size: { width: 40, height: 40 },
          },
        },
      },
    );
    const result = runAutomaticEdgeRouter({
      diagramId: 'diagram',
      revision: 10,
      graph: input.graph,
      layout: input.existingLayout,
      edgeIds: ['ab'],
    });

    expect(result.routes.ab).toBeUndefined();
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'route-failed',
        entityIds: ['ab'],
        message: expect.stringContaining('No obstacle-free polyline'),
      }),
    );
  });

  it('uses dummy coordinates for long-edge routing and restores reversed direction', () => {
    const long = layoutFlatGraph(
      createInput(
        ['A', 'B', 'C'],
        [
          { id: 'ab', source: 'A', target: 'B' },
          { id: 'bc', source: 'B', target: 'C' },
          { id: 'long', source: 'A', target: 'C' },
        ],
      ),
    );
    const longChain = long.layeredGraph.edgeChains.get('long')!;
    const longRoute = long.edgeRoutes.long!;
    const longPath = routePath(
      { id: 'long', source: 'A', target: 'C' },
      longRoute,
      long.coordinates.allNodeGeometry,
    );
    expect(longChain.vertices).toHaveLength(3);
    const dummyCenter = long.coordinates.vertexCenters.get(
      longChain.vertices[1]!,
    )!;
    expect(
      longPath.some((point, index) =>
        index < longPath.length - 1 &&
        pointLiesOnSegment(
          dummyCenter,
          point,
          longPath[index + 1]!,
        ),
      ),
    ).toBe(true);

    const cycleInput = createInput(
      ['A', 'B', 'C'],
      [
        { id: 'ab', source: 'A', target: 'B' },
        { id: 'bc', source: 'B', target: 'C' },
        { id: 'ca', source: 'C', target: 'A' },
      ],
    );
    const cycle = layoutFlatGraph(cycleInput);
    const chain = cycle.layeredGraph.edgeChains.get('ca')!;
    const path = routePath(
      cycleInput.graph.edges[2]!,
      cycle.edgeRoutes.ca!,
      cycle.coordinates.allNodeGeometry,
    );

    expect(chain.reversed).toBe(true);
    expect(path[0]!.y).toBeGreaterThan(path[path.length - 1]!.y);
    expect(cycleInput.graph.edges[2]).toMatchObject({
      source: 'C',
      target: 'A',
    });
  });

  it('routes self-loops, parallel edges and opposite directions distinctly', () => {
    const result = layoutFlatGraph(
      createInput(
        ['A', 'B'],
        [
          { id: 'loop1', source: 'A', target: 'A' },
          { id: 'loop2', source: 'A', target: 'A' },
          { id: 'ab1', source: 'A', target: 'B' },
          { id: 'ab2', source: 'A', target: 'B' },
          { id: 'ba', source: 'B', target: 'A' },
        ],
      ),
    );
    const routes = result.edgeRoutes;

    expect(routes.loop1?.waypoints.length).toBeGreaterThan(1);
    expect(routes.loop2?.waypoints.length).toBeGreaterThan(1);
    expect(routes.loop1?.waypoints).not.toEqual(routes.loop2?.waypoints);
    expect(routes.ab1?.waypoints).not.toEqual(routes.ab2?.waypoints);
    expect(routes.ab1?.waypoints).not.toEqual(routes.ba?.waypoints);
    expect(new Set(Object.keys(routes)).size).toBe(5);
  });

  it('routes around non-endpoint node obstacles with clearance', () => {
    const input = createInput(
      ['A', 'B', 'obstacle'],
      [{ id: 'ab', source: 'A', target: 'B' }],
      {
        nodeGeometry: {
          A: { center: { x: 0, y: 0 }, size: { width: 40, height: 40 } },
          B: { center: { x: 300, y: 0 }, size: { width: 40, height: 40 } },
          obstacle: {
            center: { x: 150, y: 0 },
            size: { width: 60, height: 60 },
          },
        },
      },
    );
    const result = layoutFlatGraph(input);
    const route = result.edgeRoutes.ab!;
    const path = routePath(input.graph.edges[0]!, route, result.coordinates.allNodeGeometry);

    expect(route.waypoints.length).toBeGreaterThan(0);
    for (let index = 0; index < path.length - 1; index += 1) {
      const first = path[index]!;
      const second = path[index + 1]!;
      const obstacle = { left: 108, right: 192, top: -42, bottom: 42 };
      if (first.y === second.y) {
        const crosses =
          first.y > obstacle.top &&
          first.y < obstacle.bottom &&
          Math.max(Math.min(first.x, second.x), obstacle.left) <
            Math.min(Math.max(first.x, second.x), obstacle.right);
        expect(crosses).toBe(false);
      } else {
        const crosses =
          first.x > obstacle.left &&
          first.x < obstacle.right &&
          Math.max(Math.min(first.y, second.y), obstacle.top) <
            Math.min(Math.max(first.y, second.y), obstacle.bottom);
        expect(crosses).toBe(false);
      }
    }
  });

  it('reports a bounded obstacle search failure instead of returning a route', () => {
    const result = layoutFlatGraph(
      createInput(
        ['A', 'B', 'C'],
        [{ id: 'ab', source: 'A', target: 'B' }],
        {
          nodeGeometry: {
            A: { center: { x: 0, y: 0 }, size: { width: 40, height: 40 } },
            B: { center: { x: 300, y: 0 }, size: { width: 40, height: 40 } },
            C: { center: { x: 150, y: 0 }, size: { width: 60, height: 60 } },
          },
        },
      ),
      { maxSearchNodes: 1 },
    );

    expect(result.edgeRoutes.ab).toBeUndefined();
    expect(result.diagnostics.routing).toContainEqual(
      expect.objectContaining({
        edgeId: 'ab',
        code: 'search-limit',
      }),
    );
  });

  it('fills only missing routes and keeps manual, current auto and stale auto separate', () => {
    const input = createInput(
      ['A', 'B'],
      [
        { id: 'manual', source: 'A', target: 'B' },
        { id: 'current', source: 'A', target: 'B' },
        { id: 'stale', source: 'A', target: 'B' },
        { id: 'missing', source: 'A', target: 'B' },
      ],
      {
        nodeGeometry: {
          A: { center: { x: 0, y: 0 }, size: { width: 40, height: 40 } },
          B: { center: { x: 200, y: 100 }, size: { width: 40, height: 40 } },
        },
        edgeRoutes: {
          manual: { mode: 'manual', waypoints: [{ x: 10, y: 20 }] },
          current: { mode: 'auto', stale: false, waypoints: [{ x: 30, y: 40 }] },
          stale: { mode: 'auto', stale: true, waypoints: [{ x: 50, y: 60 }] },
        },
      },
    );
    const initial = layoutFlatGraph(input);
    const routed = routeAutomaticEdges({
      diagramId: 'diagram',
      revision: 17,
      graph: input.graph,
      layout: input.existingLayout,
      edgeIds: ['manual', 'current', 'stale', 'missing'],
    });

    expect(initial.edgeRoutes).toHaveProperty('missing');
    expect(initial.edgeRoutes).not.toHaveProperty('manual');
    expect(initial.edgeRoutes).not.toHaveProperty('current');
    expect(initial.edgeRoutes).not.toHaveProperty('stale');
    expect(Object.keys(routed.routes).sort()).toEqual(['missing', 'stale']);
    expect(routed.routes.stale?.stale).toBe(false);
    expect(routed.routes.manual).toBeUndefined();
    expect(routed.routes.current).toBeUndefined();
    expect(routed.baseRevision).toBe(17);

    const model = {
      schemaVersion: 1 as const,
      id: 'diagram',
      graph: input.graph,
      layout: input.existingLayout,
      view: { collapsedRegionIds: [] },
    };
    const applied = applyRouteResult(
      { diagramId: 'diagram', revision: 17, model },
      routed,
    );
    expect(applied.status).toBe('applied');
    if (applied.status === 'applied') {
      expect(applied.snapshot.revision).toBe(18);
      expect(applied.snapshot.model.layout.edgeRoutes.manual).toEqual(
        input.existingLayout.edgeRoutes.manual,
      );
      expect(applied.snapshot.model.layout.edgeRoutes.current).toEqual(
        input.existingLayout.edgeRoutes.current,
      );
      expect(applied.snapshot.model.layout.edgeRoutes.stale).toMatchObject({
        mode: 'auto',
        stale: false,
      });
      expect(applied.snapshot.model.layout.edgeRoutes.missing).toEqual(
        routed.routes.missing,
      );
    }
  });
});
