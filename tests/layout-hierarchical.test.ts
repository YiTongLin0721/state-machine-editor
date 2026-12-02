import { describe, expect, it } from 'vitest';
import { getNodeBoundaryPoint } from '../src/model/geometry';
import type {
  DiagramGraph,
  Edge,
  EdgeRoute,
  LayoutData,
  NodeGeometry,
  NodeId,
  Point,
  Region,
  RegionGeometry,
  Size,
} from '../src/model/types';
import type { LayoutInput } from '../src/layout/contracts';
import {
  automaticEdgeRouter,
  createAutomaticEdgeRouter,
  createInitialLayout,
  initialLayout,
  LayoutExecutionError,
  mergeMissingLayout,
  runAutomaticEdgeRouter,
  runInitialLayout,
} from '../src/layout';

interface InputOptions {
  readonly sizes?: Partial<Record<NodeId, Size>>;
  readonly nodeGeometry?: LayoutData['nodeGeometry'];
  readonly regionGeometry?: LayoutData['regionGeometry'];
  readonly edgeRoutes?: LayoutData['edgeRoutes'];
}

function createInput(
  nodeIds: NodeId[],
  edges: Edge[],
  regions: Region[] = [],
  options: InputOptions = {},
): LayoutInput {
  const graph: DiagramGraph = {
    nodes: nodeIds.map((id) => ({ id, label: id, kind: 'state' })),
    edges: edges.map((edge) => ({ ...edge })),
    regions: regions.map((region) => ({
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
      regionGeometry: Object.fromEntries(
        Object.entries(options.regionGeometry ?? {}).map(([id, geometry]) => [
          id,
          geometry ? { bounds: { ...geometry.bounds } } : geometry,
        ]),
      ),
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
        options.sizes?.[id] ?? { width: 72, height: 42 },
      ]),
    ),
  };
}

function allLayout(
  input: LayoutInput,
  generated: ReturnType<typeof runInitialLayout>,
): LayoutData {
  return mergeMissingLayout(input.existingLayout, generated);
}

function nodeRect(geometry: NodeGeometry): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  return {
    x: geometry.center.x - geometry.size.width / 2,
    y: geometry.center.y - geometry.size.height / 2,
    width: geometry.size.width,
    height: geometry.size.height,
  };
}

function contains(
  outer: { x: number; y: number; width: number; height: number },
  inner: { x: number; y: number; width: number; height: number },
): boolean {
  return (
    inner.x >= outer.x - 1e-8 &&
    inner.y >= outer.y - 1e-8 &&
    inner.x + inner.width <= outer.x + outer.width + 1e-8 &&
    inner.y + inner.height <= outer.y + outer.height + 1e-8
  );
}

function overlaps(
  first: { x: number; y: number; width: number; height: number },
  second: { x: number; y: number; width: number; height: number },
): boolean {
  return (
    Math.min(first.x + first.width, second.x + second.width) >
      Math.max(first.x, second.x) &&
    Math.min(first.y + first.height, second.y + second.height) >
      Math.max(first.y, second.y)
  );
}

function expectRegionContainsMembers(
  input: LayoutInput,
  layout: LayoutData,
  regionId: string,
): void {
  const region = input.graph.regions.find((item) => item.id === regionId)!;
  const bounds = layout.regionGeometry[regionId]!.bounds;
  for (const nodeId of region.nodeIds) {
    expect(contains(bounds, nodeRect(layout.nodeGeometry[nodeId]!))).toBe(true);
  }
  for (const child of input.graph.regions.filter(
    (item) => item.parentId === regionId,
  )) {
    expect(contains(bounds, layout.regionGeometry[child.id]!.bounds)).toBe(true);
  }
}

function routePath(
  edge: Edge,
  route: EdgeRoute,
  layout: LayoutData,
): Point[] {
  const source = layout.nodeGeometry[edge.source]!;
  const target = layout.nodeGeometry[edge.target]!;
  const firstToward = route.waypoints[0] ?? target.center;
  const lastToward =
    route.waypoints[route.waypoints.length - 1] ?? source.center;
  return [
    getNodeBoundaryPoint('state', source, firstToward),
    ...route.waypoints,
    getNodeBoundaryPoint('state', target, lastToward),
  ];
}

describe('hierarchical initial layout', () => {
  it('uses the flat pipeline and the formal InitialLayout contract without Regions', () => {
    const input = createInput(
      ['A', 'B'],
      [{ id: 'ab', source: 'A', target: 'B' }],
    );
    const detailed = runInitialLayout(input);
    const formal = initialLayout(input);

    expect(detailed.algorithm).toBe('flat');
    expect(formal.nodeGeometry.A).toBeDefined();
    expect(formal.nodeGeometry.B).toBeDefined();
    expect(formal.edgeRoutes.ab?.mode).toBe('auto');
    expect(formal.regionGeometry).toEqual({});
  });

  it('creates a single Region around its direct members', () => {
    const input = createInput(
      ['A', 'B'],
      [{ id: 'ab', source: 'A', target: 'B' }],
      [{ id: 'R', label: 'Region', nodeIds: ['A', 'B'] }],
    );
    const result = runInitialLayout(input);
    const layout = allLayout(input, result);

    expect(result.algorithm).toBe('hierarchical');
    expectRegionContainsMembers(input, layout, 'R');
    expect(result.edgeMappings).toHaveLength(1);
    expect(result.edgeMappings[0]).toMatchObject({
      originalEdgeId: 'ab',
      scopeRegionId: 'R',
    });
  });

  it('separates sibling Regions and maps cross-Region edges at their common scope', () => {
    const input = createInput(
      ['A', 'B', 'C'],
      [
        { id: 'ab', source: 'A', target: 'B' },
        { id: 'bc', source: 'B', target: 'C' },
      ],
      [
        { id: 'left', label: 'Left', nodeIds: ['A'] },
        { id: 'right', label: 'Right', nodeIds: ['B'] },
      ],
    );
    const result = runInitialLayout(input);
    const layout = allLayout(input, result);
    const left = layout.regionGeometry.left!.bounds;
    const right = layout.regionGeometry.right!.bounds;

    expect(overlaps(left, right)).toBe(false);
    expect(overlaps(nodeRect(layout.nodeGeometry.C!), left)).toBe(false);
    expect(overlaps(nodeRect(layout.nodeGeometry.C!), right)).toBe(false);
    expectRegionContainsMembers(input, layout, 'left');
    expectRegionContainsMembers(input, layout, 'right');
    expect(result.edgeMappings.map((mapping) => mapping.originalEdgeId)).toEqual([
      'ab',
      'bc',
    ]);
    expect(result.edgeMappings.every((mapping) => mapping.scopeRegionId === undefined))
      .toBe(true);
  });

  it('lays out three nested levels and empty Regions without moving to local coordinates', () => {
    const input = createInput(
      ['A', 'B', 'C'],
      [{ id: 'ac', source: 'A', target: 'C' }],
      [
        { id: 'outer', label: 'Outer', nodeIds: ['A'] },
        { id: 'middle', label: 'Middle', parentId: 'outer', nodeIds: ['B'] },
        { id: 'inner', label: 'Inner', parentId: 'middle', nodeIds: ['C'] },
        { id: 'empty', label: 'Empty', nodeIds: [] },
      ],
    );
    const result = runInitialLayout(input);
    const layout = allLayout(input, result);

    for (const id of ['outer', 'middle', 'inner', 'empty']) {
      expect(layout.regionGeometry[id]).toBeDefined();
    }
    expect(layout.regionGeometry.empty!.bounds.width).toBeGreaterThanOrEqual(160);
    expect(layout.regionGeometry.empty!.bounds.height).toBeGreaterThanOrEqual(120);
    expect(
      overlaps(
        layout.regionGeometry.outer!.bounds,
        layout.regionGeometry.empty!.bounds,
      ),
    ).toBe(false);
    expectRegionContainsMembers(input, layout, 'inner');
    expectRegionContainsMembers(input, layout, 'middle');
    expectRegionContainsMembers(input, layout, 'outer');
    expect(result.edgeMappings).toHaveLength(1);
    expect(result.edgeMappings[0]?.scopeRegionId).toBe('outer');
  });

  it('converts nested local layouts into global centers and top-left Region bounds', () => {
    const input = createInput(
      ['A'],
      [],
      [
        { id: 'outer', label: 'Outer', nodeIds: [] },
        { id: 'inner', label: 'Inner', parentId: 'outer', nodeIds: ['A'] },
      ],
    );
    const result = runInitialLayout(input);

    expect(result.nodeGeometry.A).toEqual({
      center: { x: 104, y: 84 },
      size: { width: 72, height: 42 },
    });
    expect(result.regionGeometry.inner).toEqual({
      bounds: { x: 24, y: 24, width: 160, height: 120 },
    });
    expect(result.regionGeometry.outer).toEqual({
      bounds: { x: 0, y: 0, width: 208, height: 168 },
    });
  });

  it('honors configurable padding, minimum Region dimensions, and sibling gap', () => {
    const input = createInput(
      ['A', 'B'],
      [],
      [
        { id: 'left', label: 'Left', nodeIds: ['A'] },
        { id: 'right', label: 'Right', nodeIds: ['B'] },
      ],
    );
    const result = runInitialLayout(input, {
      regionPadding: 10,
      regionGap: 100,
      minRegionSize: { width: 50, height: 40 },
    });
    const left = result.regionGeometry.left!.bounds;
    const right = result.regionGeometry.right!.bounds;
    const leftRight = left.x + left.width;
    const rightRight = right.x + right.width;
    const gap = Math.max(left.x - rightRight, right.x - leftRight);

    expect(left.width).toBe(92);
    expect(left.height).toBe(62);
    expect(right.width).toBe(92);
    expect(right.height).toBe(62);
    expect(gap).toBeGreaterThanOrEqual(100);
  });

  it('maps each original edge once at the lowest scope that connects distinct units', () => {
    const input = createInput(
      ['outer-node', 'middle-node', 'deep-node', 'other-node', 'root-node'],
      [
        { id: 'outer-middle', source: 'outer-node', target: 'middle-node' },
        { id: 'middle-deep', source: 'middle-node', target: 'deep-node' },
        { id: 'deep-other', source: 'deep-node', target: 'other-node' },
        { id: 'deep-root', source: 'deep-node', target: 'root-node' },
        { id: 'self', source: 'deep-node', target: 'deep-node' },
        { id: 'local-self', source: 'middle-node', target: 'middle-node' },
      ],
      [
        { id: 'outer', label: 'Outer', nodeIds: ['outer-node'] },
        {
          id: 'middle',
          label: 'Middle',
          parentId: 'outer',
          nodeIds: ['middle-node'],
        },
        {
          id: 'deep',
          label: 'Deep',
          parentId: 'middle',
          nodeIds: ['deep-node'],
        },
        { id: 'other', label: 'Other', nodeIds: ['other-node'] },
      ],
    );
    const result = runInitialLayout(input);
    const scopeByEdge = new Map(
      result.edgeMappings.map((mapping) => [
        mapping.originalEdgeId,
        mapping.scopeRegionId,
      ]),
    );

    expect(result.edgeMappings).toHaveLength(input.graph.edges.length);
    expect(scopeByEdge.get('outer-middle')).toBe('outer');
    expect(scopeByEdge.get('middle-deep')).toBe('middle');
    expect(scopeByEdge.get('deep-other')).toBeUndefined();
    expect(scopeByEdge.get('deep-root')).toBeUndefined();
    expect(scopeByEdge.get('self')).toBe('deep');
    expect(scopeByEdge.get('local-self')).toBe('middle');
    expect(Object.keys(result.edgeRoutes).sort()).toEqual(
      input.graph.edges.map((edge) => edge.id).sort(),
    );
  });

  it('preserves fixed Node Geometry and saved Region bounds with overflow diagnostics', () => {
    const fixedA: NodeGeometry = {
      center: { x: 520, y: 440 },
      size: { width: 80, height: 50 },
    };
    const fixedRegion: RegionGeometry = {
      bounds: { x: 0, y: 0, width: 100, height: 80 },
    };
    const input = createInput(
      ['A', 'B'],
      [{ id: 'ab', source: 'A', target: 'B' }],
      [{ id: 'R', label: 'Saved Region', nodeIds: ['A', 'B'] }],
      {
        nodeGeometry: { A: fixedA },
        regionGeometry: { R: fixedRegion },
      },
    );
    const before = JSON.stringify(input);
    const result = runInitialLayout(input);
    const merged = allLayout(input, result);

    expect(result.nodeGeometry).not.toHaveProperty('A');
    expect(result.regionGeometry).not.toHaveProperty('R');
    expect(merged.nodeGeometry.A).toEqual(fixedA);
    expect(merged.regionGeometry.R).toEqual(fixedRegion);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'fixed-region-bounds-overflow',
        severity: 'warning',
      }),
    );
    expect(result.nodeGeometry.A).toBeUndefined();
    expect(JSON.stringify(input)).toBe(before);
  });

  it('retains existing Manual, current Auto, and stale Auto routes', () => {
    const routes: LayoutData['edgeRoutes'] = {
      manual: { mode: 'manual', waypoints: [{ x: 3, y: 7 }] },
      current: { mode: 'auto', stale: false, waypoints: [{ x: 9, y: 11 }] },
      stale: { mode: 'auto', stale: true, waypoints: [{ x: 13, y: 17 }] },
    };
    const input = createInput(
      ['A', 'B'],
      [
        { id: 'manual', source: 'A', target: 'B' },
        { id: 'current', source: 'A', target: 'B' },
        { id: 'stale', source: 'A', target: 'B' },
        { id: 'missing', source: 'A', target: 'B' },
      ],
      [{ id: 'R', label: 'Region', nodeIds: ['A', 'B'] }],
      { edgeRoutes: routes },
    );
    const result = runInitialLayout(input);

    expect(result.edgeRoutes).toEqual({
      missing: expect.objectContaining({ mode: 'auto', stale: false }),
    });
    expect(input.existingLayout.edgeRoutes).toEqual(routes);
  });

  it('is deterministic and leaves graph, layout, and ViewState unchanged', () => {
    const input = createInput(
      ['A', 'B', 'C'],
      [
        { id: 'ab', source: 'A', target: 'B' },
        { id: 'bc', source: 'B', target: 'C' },
      ],
      [
        { id: 'R', label: 'Region', nodeIds: ['A'] },
        { id: 'S', label: 'Nested', parentId: 'R', nodeIds: ['B', 'C'] },
      ],
    );
    const model = {
      schemaVersion: 1 as const,
      id: 'diagram',
      graph: input.graph,
      layout: input.existingLayout,
      view: { collapsedRegionIds: ['S'] },
    };
    const before = JSON.stringify(model);
    const first = runInitialLayout(input);
    const second = runInitialLayout(input);

    expect(first.nodeGeometry).toEqual(second.nodeGeometry);
    expect(first.regionGeometry).toEqual(second.regionGeometry);
    expect(first.edgeRoutes).toEqual(second.edgeRoutes);
    expect(first.edgeMappings).toEqual(second.edgeMappings);
    expect(JSON.stringify(model)).toBe(before);
  });

  it('supports prototype-like Node and Region IDs without internal collisions', () => {
    const input = createInput(
      ['__proto__', 'constructor'],
      [{ id: 'toString', source: '__proto__', target: 'constructor' }],
      [
        { id: '__proto__', label: 'Outer', nodeIds: ['constructor'] },
        {
          id: 'constructor',
          label: 'Inner',
          parentId: '__proto__',
          nodeIds: ['__proto__'],
        },
      ],
    );
    const result = runInitialLayout(input);

    expect(Object.hasOwn(result.nodeGeometry, '__proto__')).toBe(true);
    expect(Object.hasOwn(result.nodeGeometry, 'constructor')).toBe(true);
    expect(Object.hasOwn(result.regionGeometry, '__proto__')).toBe(true);
    expect(Object.hasOwn(result.regionGeometry, 'constructor')).toBe(true);
    expect(result.edgeMappings[0]?.originalEdgeId).toBe('toString');
    expect(
      result.edgeMappings.some(
        (mapping) =>
          mapping.internalEdgeId === '__proto__' ||
          mapping.internalEdgeId === 'constructor',
      ),
    ).toBe(false);
  });

  it('rejects invalid Region forests through the shared model validator', () => {
    const input = createInput(
      [],
      [],
      [
        { id: 'a', label: 'A', parentId: 'b', nodeIds: [] },
        { id: 'b', label: 'B', parentId: 'a', nodeIds: [] },
      ],
    );

    expect(() => runInitialLayout(input)).toThrow(LayoutExecutionError);
  });

  it('throws from the formal InitialLayout entry when a missing route cannot be generated', () => {
    const input = createInput(
      ['A', 'B', 'obstacle'],
      [{ id: 'ab', source: 'A', target: 'B' }],
      [{ id: 'R', label: 'Region', nodeIds: ['obstacle'] }],
      {
        nodeGeometry: {
          A: { center: { x: 0, y: 0 }, size: { width: 40, height: 40 } },
          B: { center: { x: 300, y: 0 }, size: { width: 40, height: 40 } },
          obstacle: {
            center: { x: 150, y: 0 },
            size: { width: 60, height: 60 },
          },
        },
        regionGeometry: {
          R: { bounds: { x: 120, y: -80, width: 120, height: 160 } },
        },
      },
    );

    expect(() =>
      createInitialLayout({ maxSearchNodes: 1 })(input),
    ).toThrow(LayoutExecutionError);
  });
});

describe('formal AutomaticEdgeRouter entry', () => {
  it('penalizes a route segment that crosses an unrelated Region between grid boundaries', () => {
    const input = createInput(
      ['source', 'target'],
      [{ id: 'edge', source: 'source', target: 'target' }],
      [{ id: 'unrelated', label: 'Unrelated', nodeIds: [] }],
      {
        nodeGeometry: {
          source: { center: { x: 0, y: 0 }, size: { width: 40, height: 40 } },
          target: { center: { x: 400, y: 0 }, size: { width: 40, height: 40 } },
        },
        regionGeometry: {
          unrelated: { bounds: { x: 140, y: -80, width: 120, height: 160 } },
        },
      },
    );
    const result = runAutomaticEdgeRouter({
      diagramId: 'diagram',
      revision: 1,
      graph: input.graph,
      layout: input.existingLayout,
      edgeIds: ['edge'],
    });

    expect(result.diagnostics).toEqual([]);
    expect(result.routes.edge?.waypoints.some(
      (point) =>
        point.y <= -80 || point.y >= 80,
    )).toBe(true);
  });

  it('routes only requested missing/stale edges without changing global geometry or revision', () => {
    const layout: LayoutData = {
      nodeGeometry: {
        A: { center: { x: 0, y: 0 }, size: { width: 60, height: 40 } },
        B: { center: { x: 240, y: 80 }, size: { width: 60, height: 40 } },
        C: { center: { x: 120, y: 180 }, size: { width: 60, height: 40 } },
      },
      regionGeometry: {
        R: { bounds: { x: -40, y: -40, width: 160, height: 120 } },
      },
      edgeRoutes: {
        manual: { mode: 'manual', waypoints: [{ x: 2, y: 4 }] },
        current: {
          mode: 'auto',
          stale: false,
          waypoints: [{ x: 6, y: 8 }],
        },
        stale: {
          mode: 'auto',
          stale: true,
          waypoints: [{ x: 10, y: 12 }],
        },
      },
    };
    const input = createInput(
      ['A', 'B', 'C'],
      [
        { id: 'manual', source: 'A', target: 'B' },
        { id: 'current', source: 'A', target: 'B' },
        { id: 'stale', source: 'A', target: 'B' },
        { id: 'missing', source: 'B', target: 'C' },
      ],
      [{ id: 'R', label: 'Region', nodeIds: ['A', 'B'] }],
      { nodeGeometry: layout.nodeGeometry, regionGeometry: layout.regionGeometry },
    );
    input.existingLayout.edgeRoutes = layout.edgeRoutes;
    const before = JSON.stringify(input.existingLayout);
    const request = {
      diagramId: 'diagram',
      revision: 12,
      graph: input.graph,
      layout: input.existingLayout,
      edgeIds: ['manual', 'current', 'stale', 'missing'],
    };
    const detailed = runAutomaticEdgeRouter(request);
    const formal = automaticEdgeRouter(request);

    expect(detailed.baseRevision).toBe(12);
    expect(detailed.diagramId).toBe('diagram');
    expect(Object.keys(detailed.routes).sort()).toEqual(['missing', 'stale']);
    expect(detailed.routes.stale?.stale).toBe(false);
    expect(formal).toMatchObject({
      diagramId: 'diagram',
      baseRevision: 12,
      routes: detailed.routes,
    });
    expect(JSON.stringify(input.existingLayout)).toBe(before);
  });

  it('does not return a valid route when the bounded search fails', () => {
    const input = createInput(
      ['A', 'B', 'obstacle'],
      [{ id: 'ab', source: 'A', target: 'B' }],
      [{ id: 'R', label: 'Region', nodeIds: ['obstacle'] }],
      {
        nodeGeometry: {
          A: { center: { x: 0, y: 0 }, size: { width: 40, height: 40 } },
          B: { center: { x: 300, y: 0 }, size: { width: 40, height: 40 } },
          obstacle: {
            center: { x: 150, y: 0 },
            size: { width: 60, height: 60 },
          },
        },
        regionGeometry: {
          R: { bounds: { x: 120, y: -80, width: 120, height: 160 } },
        },
      },
    );
    const request = {
      diagramId: 'diagram',
      revision: 5,
      graph: input.graph,
      layout: input.existingLayout,
      edgeIds: ['ab'],
    };
    const detailed = runAutomaticEdgeRouter(request, { maxSearchNodes: 1 });
    const formal = createAutomaticEdgeRouter({ maxSearchNodes: 1 })(request);

    expect(detailed.routes).toEqual({});
    expect(detailed.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'route-failed',
        severity: 'error',
        entityIds: ['ab'],
      }),
    );
    expect(formal).toEqual({
      diagramId: 'diagram',
      baseRevision: 5,
      routes: {},
    });
  });

  it('routes around unrelated Region bounds as soft preferences, not obstacles', () => {
    const input = createInput(
      ['source', 'target', 'inside'],
      [{ id: 'edge', source: 'source', target: 'target' }],
      [{ id: 'unrelated', label: 'Unrelated', nodeIds: ['inside'] }],
      {
        nodeGeometry: {
          source: { center: { x: 0, y: 0 }, size: { width: 40, height: 40 } },
          target: { center: { x: 400, y: 0 }, size: { width: 40, height: 40 } },
          inside: { center: { x: 200, y: 0 }, size: { width: 50, height: 50 } },
        },
        regionGeometry: {
          unrelated: { bounds: { x: 140, y: -80, width: 120, height: 160 } },
        },
      },
    );
    const result = runAutomaticEdgeRouter({
      diagramId: 'diagram',
      revision: 2,
      graph: input.graph,
      layout: input.existingLayout,
      edgeIds: ['edge'],
    });
    const route = result.routes.edge!;
    const path = routePath(
      input.graph.edges[0]!,
      route,
      input.existingLayout,
    );
    const region = input.existingLayout.regionGeometry.unrelated!.bounds;

    expect(result.diagnostics).toEqual([]);
    for (let index = 0; index < path.length - 1; index += 1) {
      const first = path[index]!;
      const second = path[index + 1]!;
      const midpoint = {
        x: (first.x + second.x) / 2,
        y: (first.y + second.y) / 2,
      };
      expect(
        midpoint.x > region.x &&
          midpoint.x < region.x + region.width &&
          midpoint.y > region.y &&
          midpoint.y < region.y + region.height,
      ).toBe(false);
    }
  });
});
