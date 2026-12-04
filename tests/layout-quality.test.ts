import { writeFileSync } from 'node:fs';
import { EOL } from 'node:os';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  DiagramGraph,
  Edge,
  EdgeRoute,
  LayoutData,
  NodeId,
  NodeGeometry,
  Region,
} from '../src/model/types';
import {
  countCombinatorialCrossings,
  evaluateLayoutQuality,
} from '../benchmarks/layout-quality';
import { reverseDfsBackEdges } from '../src/layout/cycle-handling';
import { insertDummyNodes } from '../src/layout/dummy-node-insertion';
import { assignLongestPathLayers } from '../src/layout/layer-assignment';
import { preprocessLayoutInput } from '../src/layout/graph-preprocessing';
import { mergeMissingLayout } from '../src/layout/contracts';
import { runInitialLayout } from '../src/layout/hierarchical-layout';
import {
  createLayoutBenchmarkCases,
  DEFAULT_BENCHMARK_SEED,
  renderBenchmarkMarkdown,
  runLayoutQualityBenchmark,
  BENCHMARK_STRATEGIES,
} from '../benchmarks/layout-quality-benchmark';

function qualityFixture(
  nodes: readonly string[],
  edges: readonly Edge[],
  geometries: Record<NodeId, NodeGeometry>,
  routes: LayoutData['edgeRoutes'],
  regions: Region[] = [],
  regionGeometry: LayoutData['regionGeometry'] = {},
): { graph: DiagramGraph; layout: LayoutData } {
  return {
    graph: {
      nodes: nodes.map((id) => ({ id, label: id, kind: 'state' })),
      edges: edges.map((edge) => ({ ...edge })),
      regions: regions.map((region) => ({
        ...region,
        nodeIds: [...region.nodeIds],
      })),
    },
    layout: {
      nodeGeometry: Object.fromEntries(
        Object.entries(geometries).map(([id, geometry]) => [
          id,
          {
            center: { ...geometry.center },
            size: { ...geometry.size },
          },
        ]),
      ),
      regionGeometry,
      edgeRoutes: Object.fromEntries(
        Object.entries(routes).map(([id, route]) => [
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
  };
}

function geometry(x: number, y: number, size = 10): NodeGeometry {
  return {
    center: { x, y },
    size: { width: size, height: size },
  };
}

function auto(...points: Array<{ x: number; y: number }>): EdgeRoute {
  return { mode: 'auto', stale: false, waypoints: points };
}

describe('layout quality evaluation', () => {
  it('counts unique proper crossings between edge pairs without shared endpoints', () => {
    const crossing = qualityFixture(
      ['A', 'B', 'C', 'D'],
      [
        { id: 'horizontal', source: 'A', target: 'B' },
        { id: 'vertical', source: 'C', target: 'D' },
      ],
      {
        A: geometry(-100, 0),
        B: geometry(100, 0),
        C: geometry(0, -100),
        D: geometry(0, 100),
      },
      {
        horizontal: auto({ x: -90, y: 0 }, { x: 90, y: 0 }),
        vertical: auto({ x: 0, y: -90 }, { x: 0, y: 90 }),
      },
    );
    expect(
      evaluateLayoutQuality(crossing.graph, crossing.layout)
        .geometricEdgeCrossingCount,
    ).toBe(1);
  });

  it('does not count routes that only share a canonical endpoint', () => {
    const shared = qualityFixture(
      ['A', 'B', 'C'],
      [
        { id: 'ab', source: 'A', target: 'B' },
        { id: 'ac', source: 'A', target: 'C' },
      ],
      {
        A: geometry(-100, 0),
        B: geometry(100, 0),
        C: geometry(0, 100),
      },
      {
        ab: auto({ x: -90, y: 0 }, { x: 90, y: 0 }),
        ac: auto({ x: -90, y: 0 }, { x: 0, y: 50 }, { x: 0, y: 90 }),
      },
    );
    expect(
      evaluateLayoutQuality(shared.graph, shared.layout)
        .geometricEdgeCrossingCount,
    ).toBe(0);
  });

  it('counts crossings away from a shared canonical endpoint', () => {
    const sharedAndCrossing = qualityFixture(
      ['A', 'B', 'C'],
      [
        { id: 'ab', source: 'A', target: 'B' },
        { id: 'ac', source: 'A', target: 'C' },
      ],
      {
        A: geometry(-100, 0),
        B: geometry(100, 0),
        C: geometry(0, 100),
      },
      {
        ab: auto({ x: -90, y: 0 }, { x: 90, y: 0 }),
        ac: auto(
          { x: -90, y: 0 },
          { x: 0, y: 50 },
          { x: 0, y: -50 },
        ),
      },
    );

    expect(
      evaluateLayoutQuality(sharedAndCrossing.graph, sharedAndCrossing.layout)
        .geometricEdgeCrossingCount,
    ).toBeGreaterThan(0);
  });

  it('counts multiple crossings between one pair of edges and separates collinear overlap', () => {
    const multiple = qualityFixture(
      ['A', 'B', 'C', 'D'],
      [
        { id: 'looping', source: 'A', target: 'B' },
        { id: 'vertical', source: 'C', target: 'D' },
      ],
      {
        A: geometry(-100, 0),
        B: geometry(-100, 20),
        C: geometry(0, -100),
        D: geometry(0, 100),
      },
      {
        looping: auto(
          { x: -90, y: 0 },
          { x: 90, y: 0 },
          { x: 90, y: 20 },
          { x: -90, y: 20 },
        ),
        vertical: auto({ x: 0, y: -90 }, { x: 0, y: 90 }),
      },
    );
    expect(
      evaluateLayoutQuality(multiple.graph, multiple.layout)
        .geometricEdgeCrossingCount,
    ).toBe(2);

    const overlap = qualityFixture(
      ['A', 'B', 'C', 'D'],
      [
        { id: 'first', source: 'A', target: 'B' },
        { id: 'second', source: 'C', target: 'D' },
      ],
      {
        A: geometry(0, 0),
        B: geometry(100, 0),
        C: geometry(50, 0),
        D: geometry(150, 0),
      },
      {
        first: auto({ x: 10, y: 0 }, { x: 90, y: 0 }),
        second: auto({ x: 60, y: 0 }, { x: 140, y: 0 }),
      },
    );
    const metrics = evaluateLayoutQuality(overlap.graph, overlap.layout);
    expect(metrics.geometricEdgeCrossingCount).toBe(0);
    expect(metrics.collinearEdgeOverlapLength).toBeGreaterThan(0);
  });

  it.each([
    ['distinct', 0.0001, 0],
    ['collinear', 0, 49990 * Math.SQRT2],
  ])('classifies long %s diagonal paths regardless of edge order or direction', (_, offset, overlap) => {
    const first = { id: 'first', source: 'A', target: 'B' };
    const second = { id: 'second', source: 'C', target: 'D' };
    const reverse = (edge: Edge): Edge => ({
      ...edge, source: edge.target, target: edge.source,
    });

    for (const a of [first, reverse(first)]) {
      for (const b of [second, reverse(second)]) {
        for (const edges of [[a, b], [b, a]]) {
          const fixture = qualityFixture(
            ['A', 'B', 'C', 'D'],
            edges,
            {
              A: geometry(0, 0),
              B: geometry(100000, 100000),
              C: geometry(50000, 50000 + offset),
              D: geometry(150000, 150000 + offset),
            },
            { first: auto(), second: auto() },
          );
          const metrics = evaluateLayoutQuality(fixture.graph, fixture.layout);
          expect(metrics.geometricEdgeCrossingCount).toBe(0);
          expect(metrics.collinearEdgeOverlapLength).toBeCloseTo(overlap, 8);
        }
      }
    }
  });

  it.each([
    ['touching', 10, auto({ x: 5, y: 0 }, { x: 5, y: 0 })],
    ['coincident', 0, auto()],
  ])('counts a zero-length route between %s nodes once', (_, targetX, route) => {
    const fixture = qualityFixture(
      ['A', 'B'],
      [{ id: 'ab', source: 'A', target: 'B' }],
      { A: geometry(0, 0), B: geometry(targetX, 0) },
      { ab: route },
    );

    const metrics = evaluateLayoutQuality(fixture.graph, fixture.layout);
    expect(metrics.routingFailureCount).toBe(1);
    expect(metrics.qualityRank[0]).toBe(1);
    expect(metrics.totalEdgeLength).toBe(0);
    expect(evaluateLayoutQuality(fixture.graph, fixture.layout, {
      routingFailureEdgeIds: ['ab', 'ab'],
    }).routingFailureCount).toBe(1);
  });

  it.each([
    ['straight', auto()],
    ['locally repeated', auto({ x: 10, y: 0 }, { x: 10, y: 0 })],
  ])('keeps a positive-length %s route valid', (_, route) => {
    const fixture = qualityFixture(
      ['A', 'B'],
      [{ id: 'ab', source: 'A', target: 'B' }],
      { A: geometry(0, 0), B: geometry(20, 0) },
      { ab: route },
    );

    const metrics = evaluateLayoutQuality(fixture.graph, fixture.layout);
    expect(metrics.routingFailureCount).toBe(0);
    expect(metrics.totalEdgeLength).toBe(10);
  });


  it('excludes endpoint touches and T-junctions from proper crossings', () => {
    const fixture = qualityFixture(
      ['A', 'B', 'C', 'D'],
      [
        { id: 'horizontal', source: 'A', target: 'B' },
        { id: 'vertical', source: 'C', target: 'D' },
      ],
      {
        A: geometry(-100, 0),
        B: geometry(100, 0),
        C: geometry(0, -100),
        D: geometry(0, 0),
      },
      {
        horizontal: auto({ x: -90, y: 0 }, { x: 90, y: 0 }),
        vertical: auto({ x: 0, y: -90 }, { x: 0, y: 0 }),
      },
    );
    expect(
      evaluateLayoutQuality(fixture.graph, fixture.layout)
        .geometricEdgeCrossingCount,
    ).toBe(0);
  });

  it('counts node overlap, obstacle intersections, and Region containment violations', () => {
    const fixture = qualityFixture(
      ['A', 'B', 'obstacle', 'member'],
      [{ id: 'ab', source: 'A', target: 'B' }],
      {
        A: geometry(-100, 0),
        B: geometry(100, 0),
        obstacle: geometry(0, 0, 30),
        member: geometry(0, 0, 20),
      },
      { ab: auto({ x: -90, y: 0 }, { x: 90, y: 0 }) },
      [{ id: 'R', label: 'R', nodeIds: ['member'] }],
      { R: { bounds: { x: -5, y: -5, width: 10, height: 10 } } },
    );
    const metrics = evaluateLayoutQuality(fixture.graph, fixture.layout);
    expect(metrics.nodeOverlapCount).toBe(1);
    expect(metrics.edgeNodeIntersectionCount).toBe(2);
    expect(metrics.regionContainmentViolationCount).toBe(1);
    expect(metrics.totalEdgeLength).toBeGreaterThan(0);
    expect(metrics.diagramBoundingArea).toBeGreaterThan(0);
  });

  it('ranks missing or stale routes behind valid routes and does not mutate input', () => {
    const graph = qualityFixture(
      ['A', 'B'],
      [{ id: 'ab', source: 'A', target: 'B' }],
      { A: geometry(0, 0), B: geometry(100, 0) },
      {},
    );
    const before = structuredClone(graph);
    const missing = evaluateLayoutQuality(graph.graph, graph.layout);
    expect(missing.routingFailureCount).toBe(1);
    expect(missing.qualityRank[0]).toBe(1);
    expect(graph).toEqual(before);

    graph.layout.edgeRoutes.ab = {
      mode: 'auto',
      waypoints: [],
      stale: true,
    };
    const stale = evaluateLayoutQuality(graph.graph, graph.layout);
    expect(stale.routingFailureCount).toBe(1);

    graph.layout.edgeRoutes.ab = auto({ x: 50, y: 0 });
    const valid = evaluateLayoutQuality(graph.graph, graph.layout);
    expect(valid.routingFailureCount).toBe(0);
    expect(valid.qualityRank[0]).toBe(0);
  });

  it('uses the existing combinatorial crossing counter', () => {
    const benchmarkCase = createLayoutBenchmarkCases().find(
      (item) => item.name === 'reverse-matching',
    )!;
    const graph = reverseDfsBackEdges(
      preprocessLayoutInput(benchmarkCase.input),
    );
    const layered = insertDummyNodes(graph, assignLongestPathLayers(graph));
    expect(countCombinatorialCrossings(layered, layered.layers)).toBe(3);
  });

  it('provides stable representative and seeded size fixtures', () => {
    const first = createLayoutBenchmarkCases();
    const second = createLayoutBenchmarkCases();
    expect(first.map((item) => item.name)).toEqual(second.map((item) => item.name));
    expect(first.map((item) => item.input.graph.edges)).toEqual(
      second.map((item) => item.input.graph.edges),
    );
    expect(first.filter((item) => item.performanceCase).map((item) => (
      item.input.graph.nodes.length
    ))).toEqual([10, 25, 50, 100]);
    expect(DEFAULT_BENCHMARK_SEED).toBe(0x5eed1234);

    const longEdgeCase = first.find(
      (item) => item.name === 'long-edge-branching',
    )!;
    const layers = assignLongestPathLayers(
      reverseDfsBackEdges(preprocessLayoutInput(longEdgeCase.input)),
    );
    expect(
      layers.nodeToLayer.get('H')! - layers.nodeToLayer.get('A')!,
    ).toBeGreaterThan(1);
  });

  it('preserves fixed geometry, manual routes, canonical IDs, and input data', () => {
    const benchmarkCase = createLayoutBenchmarkCases().find(
      (item) => item.name === 'fixed-geometry',
    )!;
    const before = structuredClone(benchmarkCase.input);
    const result = runInitialLayout(benchmarkCase.input);
    const completeLayout = mergeMissingLayout(
      benchmarkCase.input.existingLayout,
      result,
    );

    expect(completeLayout.nodeGeometry).toEqual(
      before.existingLayout.nodeGeometry,
    );
    expect(completeLayout.edgeRoutes.ab).toEqual(
      before.existingLayout.edgeRoutes.ab,
    );
    expect(benchmarkCase.input.graph).toEqual(before.graph);
    expect(benchmarkCase.input.existingLayout).toEqual(
      before.existingLayout,
    );
    expect(benchmarkCase.input.graph.nodes.map((node) => node.id)).toEqual([
      'A',
      'B',
      'C',
      'D',
    ]);
    expect(benchmarkCase.input.graph.edges.map((edge) => edge.id)).toEqual([
      'ab',
      'bc',
      'cd',
    ]);
  });

  it('produces deterministic geometry, routes, and scope orderings', () => {
    const benchmarkCase = createLayoutBenchmarkCases().find(
      (item) => item.name === 'diamond',
    )!;
    const first = runInitialLayout(benchmarkCase.input, {
      crossingStrategy: 'median-transposition',
    });
    const second = runInitialLayout(benchmarkCase.input, {
      crossingStrategy: 'median-transposition',
    });

    expect(first.nodeGeometry).toEqual(second.nodeGeometry);
    expect(first.regionGeometry).toEqual(second.regionGeometry);
    expect(first.edgeRoutes).toEqual(second.edgeRoutes);
    expect(first.scopes).toEqual(second.scopes);
  });

  if (process.env.RUN_LAYOUT_QUALITY_BENCHMARK === '1') {
    it('writes reproducible benchmark measurements', () => {
      const report = runLayoutQualityBenchmark();
      expect(report.rows).toHaveLength(
        report.cases.length * BENCHMARK_STRATEGIES.length,
      );
      expect(report.rows.filter((row) => row.timingMethod === 'median')).toHaveLength(
        4 * BENCHMARK_STRATEGIES.length,
      );
      expect(report.rows.every((row) => Number.isFinite(row.runtimeMs))).toBe(
        true,
      );
      writeFileSync(
        resolve('docs', 'layout-quality-benchmark.md'),
        `${renderBenchmarkMarkdown(report)}\n`.replace(/\n/g, EOL),
      );
    }, 300_000);
  }
});