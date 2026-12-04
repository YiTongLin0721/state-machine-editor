import { cpus } from 'node:os';
import { mergeMissingLayout } from '../src/layout/contracts';
import {
  runInitialLayout,
  type HierarchicalLayoutOptions,
  type LayoutEngineResult,
} from '../src/layout/hierarchical-layout';
import type { LayoutInput } from '../src/layout/contracts';
import type {
  DiagramGraph,
  Edge,
  LayoutData,
  NodeGeometry,
  NodeId,
  Region,
  Size,
} from '../src/model/types';
import {
  evaluateLayoutQuality,
  type LayoutQualityMetrics,
} from './layout-quality';

export const DEFAULT_BENCHMARK_SEED = 0x5eed1234;

export interface BenchmarkCase {
  readonly name: string;
  readonly description: string;
  readonly input: LayoutInput;
  readonly performanceCase: boolean;
}

export interface BenchmarkStrategy {
  readonly name: string;
  readonly options: HierarchicalLayoutOptions;
}

export interface BenchmarkRow extends LayoutQualityMetrics {
  readonly caseName: string;
  readonly strategy: string;
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly timingMethod: 'single-sample' | 'median';
}

export interface BenchmarkReport {
  readonly environment: {
    readonly node: string;
    readonly platform: string;
    readonly architecture: string;
    readonly cpu: string;
    readonly seed: number;
    readonly warmupRuns: number;
    readonly measuredRepeats: number;
  };
  readonly cases: readonly BenchmarkCase[];
  readonly rows: readonly BenchmarkRow[];
}

export const BENCHMARK_STRATEGIES: readonly BenchmarkStrategy[] = [
  { name: 'default-baseline', options: {} },
  {
    name: 'no-crossing-reduction',
    options: {
      crossingStrategy: 'barycenter',
      crossingOptions: { maxIterations: 0 },
    },
  },
  { name: 'barycenter', options: { crossingStrategy: 'barycenter' } },
  { name: 'median', options: { crossingStrategy: 'median' } },
  {
    name: 'barycenter-transposition',
    options: { crossingStrategy: 'barycenter-transposition' },
  },
  {
    name: 'median-transposition',
    options: { crossingStrategy: 'median-transposition' },
  },
];

export function createLayoutBenchmarkCases(
  seed = DEFAULT_BENCHMARK_SEED,
): BenchmarkCase[] {
  const cases: BenchmarkCase[] = [
    makeCase(
      'linear-chain',
      'Ten nodes in one directed chain.',
      ids(10),
      chainEdges(10),
    ),
    makeCase(
      'diamond',
      'A two-branch diamond merge.',
      ['A', 'B', 'C', 'D'],
      [
        edge('ab', 'A', 'B'),
        edge('ac', 'A', 'C'),
        edge('bd', 'B', 'D'),
        edge('cd', 'C', 'D'),
      ],
    ),
    makeCase(
      'reverse-matching',
      'Three disjoint long edges with reversed target ordering.',
      ['A', 'B', 'C', 'X', 'Y', 'Z'],
      [
        edge('az', 'A', 'Z'),
        edge('by', 'B', 'Y'),
        edge('cx', 'C', 'X'),
      ],
    ),
    makeCase(
      'long-edge-branching',
      'Long edge plus local branches and merges.',
      ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
      [
        edge('ab', 'A', 'B'),
        edge('ac', 'A', 'C'),
        edge('bd', 'B', 'D'),
        edge('ce', 'C', 'E'),
        edge('df', 'D', 'F'),
        edge('ef', 'E', 'F'),
        edge('ah', 'A', 'H'),
        edge('fh', 'F', 'H'),
        edge('gh', 'G', 'H'),
      ],
    ),
    makeCase(
      'complete-two-by-two',
      'Complete directed bipartite graph K2,2.',
      ['A', 'B', 'X', 'Y'],
      [
        edge('ax', 'A', 'X'),
        edge('ay', 'A', 'Y'),
        edge('bx', 'B', 'X'),
        edge('by', 'B', 'Y'),
      ],
    ),
    makeCase(
      'dense-layered',
      'Four fully connected adjacent layers of four nodes each.',
      ids(16),
      completeLayerEdges(4, 4),
    ),
    makeCase(
      'directed-cycle',
      'One directed cycle of eight nodes.',
      ids(8),
      cycleEdges(8, 'cycle'),
    ),
    makeCase(
      'multiple-cycles',
      'Two directed cycles sharing one articulation node.',
      ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
      [
        edge('ab', 'A', 'B'),
        edge('bc', 'B', 'C'),
        edge('ca', 'C', 'A'),
        edge('ad', 'A', 'D'),
        edge('de', 'D', 'E'),
        edge('ef', 'E', 'F'),
        edge('fa', 'F', 'A'),
        edge('fg', 'F', 'G'),
      ],
    ),
    makeCase(
      'self-loops',
      'Four self-loops alongside a directed chain.',
      ids(6),
      [
        edge('loop0', 'n0', 'n0'),
        edge('loop1', 'n1', 'n1'),
        edge('loop2', 'n2', 'n2'),
        edge('loop3', 'n4', 'n4'),
        edge('e01', 'n0', 'n1'),
        edge('e12', 'n1', 'n2'),
        edge('e23', 'n2', 'n3'),
        edge('e34', 'n3', 'n4'),
        edge('e45', 'n4', 'n5'),
      ],
    ),
    makeCase(
      'parallel-edges',
      'Four parallel edges between one node pair.',
      ['A', 'B', 'C'],
      [
        edge('ab1', 'A', 'B'),
        edge('ab2', 'A', 'B'),
        edge('ab3', 'A', 'B'),
        edge('ab4', 'A', 'B'),
        edge('bc', 'B', 'C'),
      ],
    ),
    makeCase(
      'bidirectional-edges',
      'Opposite-direction edges plus a downstream branch.',
      ['A', 'B', 'C', 'D'],
      [
        edge('ab', 'A', 'B'),
        edge('ba', 'B', 'A'),
        edge('bc', 'B', 'C'),
        edge('cd', 'C', 'D'),
      ],
    ),
    makeCase(
      'disconnected-components',
      'Two chains, one isolated node, and one independent edge.',
      ids(9),
      [
        edge('e01', 'n0', 'n1'),
        edge('e12', 'n1', 'n2'),
        edge('e34', 'n3', 'n4'),
        edge('e45', 'n4', 'n5'),
        edge('e67', 'n6', 'n7'),
      ],
    ),
    makeCase(
      'nested-regions',
      'Nested child Regions, direct members, and internal/cross-scope edges.',
      ['A', 'B', 'C', 'D', 'E', 'F'],
      [
        edge('ab', 'A', 'B'),
        edge('bc', 'B', 'C'),
        edge('cd', 'C', 'D'),
        edge('de', 'D', 'E'),
        edge('ef', 'E', 'F'),
        edge('ac', 'A', 'C'),
        edge('df', 'D', 'F'),
      ],
      [
        { id: 'outer', label: 'Outer', nodeIds: ['A', 'F'] },
        { id: 'inner', label: 'Inner', parentId: 'outer', nodeIds: ['B', 'C'] },
        { id: 'sibling', label: 'Sibling', parentId: 'outer', nodeIds: ['D'] },
        { id: 'peer', label: 'Peer', nodeIds: ['E'] },
      ],
    ),
    makeCase(
      'cross-region-transitions',
      'Transitions crossing between two sibling Regions and a root node.',
      ['A', 'B', 'C', 'D', 'E'],
      [
        edge('ab', 'A', 'B'),
        edge('cd', 'C', 'D'),
        edge('ac', 'A', 'C'),
        edge('bd', 'B', 'D'),
        edge('ce', 'C', 'E'),
        edge('ea', 'E', 'A'),
      ],
      [
        { id: 'left', label: 'Left', nodeIds: ['A', 'B'] },
        { id: 'right', label: 'Right', nodeIds: ['C', 'D'] },
      ],
    ),
    makeCase(
      'mixed-node-sizes',
      'A branching graph with deterministic varied node sizes.',
      ids(8),
      [
        edge('e01', 'n0', 'n1'),
        edge('e02', 'n0', 'n2'),
        edge('e13', 'n1', 'n3'),
        edge('e24', 'n2', 'n4'),
        edge('e35', 'n3', 'n5'),
        edge('e45', 'n4', 'n5'),
        edge('e56', 'n5', 'n6'),
        edge('e67', 'n6', 'n7'),
      ],
      [],
      { variedSizes: true },
    ),
    makeFixedGeometryCase(),
  ];

  for (const nodeCount of [10, 25, 50, 100]) {
    cases.push(makeSeededSizeCase(nodeCount, seed));
  }
  return cases;
}

export function runLayoutQualityBenchmark(
  options: { readonly performanceRepeats?: number; readonly seed?: number } = {},
): BenchmarkReport {
  const performanceRepeats = options.performanceRepeats ?? 3;
  if (!Number.isInteger(performanceRepeats) || performanceRepeats < 1) {
    throw new RangeError('performanceRepeats must be a positive integer.');
  }

  const seed = options.seed ?? DEFAULT_BENCHMARK_SEED;
  const cases = createLayoutBenchmarkCases(seed);
  const rows: BenchmarkRow[] = [];

  for (const benchmarkCase of cases) {
    for (const strategy of BENCHMARK_STRATEGIES) {
      if (benchmarkCase.performanceCase) {
        rows.push(
          measureRepeated(
            benchmarkCase,
            strategy,
            performanceRepeats,
          ),
        );
      } else {
        rows.push(measureOnce(benchmarkCase, strategy));
      }
    }
  }

  return {
    environment: {
      node: process.version,
      platform: process.platform,
      architecture: process.arch,
      cpu: process.env.LAYOUT_BENCHMARK_CPU ?? cpus()[0]?.model ?? 'unknown',
      seed,
      warmupRuns: 1,
      measuredRepeats: performanceRepeats,
    },
    cases,
    rows,
  };
}

export function renderBenchmarkMarkdown(report: BenchmarkReport): string {
  const lines = [
    '# Layout Quality Benchmark Results',
    '',
    `Environment: Node ${report.environment.node}; ${report.environment.platform}/${report.environment.architecture}; CPU ${report.environment.cpu}.`,
    `Seed: ${report.environment.seed}; performance warm-up: ${report.environment.warmupRuns}; measured repeats: ${report.environment.measuredRepeats}.`,
    '',
    'Structural fixtures are timed once for diagnostic context. The 10, 25, 50, and 100 node seeded cases use one warm-up and report the median of the measured runs. Runtime covers layout generation; quality evaluation is excluded.',
    '',
    `Combinatorial crossings sum each hierarchical scope's final adjacent-layer crossing count. Geometric crossings count unique strict interior intersection points for each edge pair. Shared canonical endpoints themselves, other endpoint contacts, and T-junctions are excluded; edges sharing a canonical endpoint can still count proper crossings elsewhere. Collinear overlap sums positive overlaps for segment pairs from distinct edges. Collinearity requires endpoints of both segments to be within 1e-8 diagram units of the other segment's supporting line, independently of segment length. Repeated overlaps are counted per segment pair. Edge-node hits count an edge/node pair when the route enters the interior of a non-endpoint node. Missing, stale, and degenerate routes and layout routing diagnostics count as failures, once per affected edge. A route is degenerate when its reconstructed path has no segment longer than 1e-8 diagram units. Repeated points within an otherwise valid path do not cause a failure. Failures and missing geometry lead the quality rank so incomplete layouts cannot score better by omitting paths.`,
    '',
    'Route endpoints are reconstructed from final node geometry and node shapes. Node overlap requires positive-area overlap. Bends are counted after adjacent collinear segments are merged. Bounding area covers node and region rectangles and route points. Region containment checks direct member nodes and child regions.',
    '',
    '| Graph | Nodes | Edges | Strategy | Comb. crossings | Geometric crossings | Node overlaps | Edge-node hits | Edge length | Bends | Collinear overlap | Bounding area | Region violations | Missing geometry | Routing failures | Runtime ms |',
    '| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];
  for (const row of report.rows) {
    lines.push(
      `| ${row.caseName} | ${row.nodeCount} | ${row.edgeCount} | ${row.strategy} | ${formatMetric(row.combinatorialCrossingCount)} | ${row.geometricEdgeCrossingCount} | ${row.nodeOverlapCount} | ${row.edgeNodeIntersectionCount} | ${row.totalEdgeLength.toFixed(2)} | ${row.edgeBendCount} | ${row.collinearEdgeOverlapLength.toFixed(2)} | ${row.diagramBoundingArea.toFixed(2)} | ${row.regionContainmentViolationCount} | ${row.missingGeometryCount} | ${row.routingFailureCount} | ${row.runtimeMs?.toFixed(2) ?? 'n/a'}${row.timingMethod === 'single-sample' ? ' (single)' : ''} |`,
    );
  }
  lines.push(
    '',
    '## Seeded strategy comparison',
    '',
    'Crossing deltas are percentage reductions relative to the default baseline; positive values mean fewer crossings and negative values mean more. Runtime delta is the percentage change relative to the baseline; positive values mean slower.',
    '',
    '| Graph | Strategy | Combinatorial reduction | Geometric reduction | Runtime change |',
    '| --- | --- | ---: | ---: | ---: |',
  );
  for (const benchmarkCase of report.cases.filter((item) => item.performanceCase)) {
    const baseline = report.rows.find(
      (row) =>
        row.caseName === benchmarkCase.name &&
        row.strategy === 'default-baseline',
    );
    if (!baseline) {
      throw new Error(`Missing default baseline for ${benchmarkCase.name}.`);
    }
    for (const row of report.rows.filter(
      (item) =>
        item.caseName === benchmarkCase.name &&
        item.strategy !== 'default-baseline',
    )) {
      lines.push(
        `| ${row.caseName} | ${row.strategy} | ${formatReduction(baseline.combinatorialCrossingCount, row.combinatorialCrossingCount)} | ${formatReduction(baseline.geometricEdgeCrossingCount, row.geometricEdgeCrossingCount)} | ${formatChange(baseline.runtimeMs!, row.runtimeMs!)} |`,
      );
    }
  }
  lines.push(
    '',
    '## Interpretation and limitations',
    '',
    'The default strategy is retained as the production baseline; the no-reduction strategy is a control. Compare both crossing metrics and the secondary quality columns: fewer crossings do not necessarily imply shorter routes or better bounds. These seeded measurements show fixture-specific trade-offs and do not establish a universally best strategy or global optimality.',
    '',
    'The benchmark does not model label collisions, visual salience, animation, or perceptual route quality. Seeded graphs are sparse layered graphs, so additional seeds, denser large graphs, and controlled direction/spacing comparisons would improve coverage. Runtime is environment- and load-dependent and is not a test threshold.',
    '',
    '## Reproduce',
    '',
    'Run `npm ci`, then `node scripts/run-layout-quality-benchmark.mjs`. The opt-in benchmark test performs one warm-up and three timed runs for each seeded graph/strategy, verifies repeat determinism, and writes this report. `npm test` runs the fast metric and fixture tests without the long-duration benchmark. Production layout defaults and public APIs are unchanged.',
  );
  return lines.join('\n');
}

function measureOnce(
  benchmarkCase: BenchmarkCase,
  strategy: BenchmarkStrategy,
): BenchmarkRow {
  const result = runLayout(benchmarkCase.input, strategy.options);
  return toRow(
    benchmarkCase,
    strategy,
    result,
    result.runtimeMs,
    'single-sample',
  );
}

function measureRepeated(
  benchmarkCase: BenchmarkCase,
  strategy: BenchmarkStrategy,
  repeats: number,
): BenchmarkRow {
  runLayout(benchmarkCase.input, strategy.options);
  const samples = Array.from({ length: repeats }, () =>
    runLayout(benchmarkCase.input, strategy.options),
  );
  const firstSignature = qualitySignature(samples[0]!);
  if (samples.some((sample) => qualitySignature(sample) !== firstSignature)) {
    throw new Error(
      `Non-deterministic quality metrics for ${benchmarkCase.name}/${strategy.name}.`,
    );
  }
  const sortedTimes = samples
    .map((sample) => sample.runtimeMs)
    .sort((left, right) => left - right);
  const medianRuntime = median(sortedTimes);
  return toRow(
    benchmarkCase,
    strategy,
    samples[0]!,
    medianRuntime,
    'median',
  );
}

interface MeasuredLayout {
  readonly result: LayoutEngineResult;
  readonly metrics: LayoutQualityMetrics;
  readonly runtimeMs: number;
}

function runLayout(
  input: LayoutInput,
  options: HierarchicalLayoutOptions,
): MeasuredLayout {
  const start = performance.now();
  const result = runInitialLayout(input, options);
  const runtimeMs = performance.now() - start;
  const completeLayout = mergeMissingLayout(input.existingLayout, result);
  const routeFailureEdgeIds = result.diagnostics
    .filter((diagnostic) => diagnostic.code === 'route-failed')
    .flatMap((diagnostic) => diagnostic.entityIds);
  const combinatorialCrossingCount = result.scopes.reduce(
    (total, scope) => total + scope.crossingReduction.finalCrossings,
    0,
  );
  const metrics = evaluateLayoutQuality(input.graph, completeLayout, {
    combinatorialCrossingCount,
    routingFailureEdgeIds: routeFailureEdgeIds,
    runtimeMs,
  });
  return { result, metrics, runtimeMs };
}

function toRow(
  benchmarkCase: BenchmarkCase,
  strategy: BenchmarkStrategy,
  measured: MeasuredLayout,
  runtimeMs: number,
  timingMethod: BenchmarkRow['timingMethod'],
): BenchmarkRow {
  return {
    ...measured.metrics,
    runtimeMs,
    timingMethod,
    caseName: benchmarkCase.name,
    strategy: strategy.name,
    nodeCount: benchmarkCase.input.graph.nodes.length,
    edgeCount: benchmarkCase.input.graph.edges.length,
  };
}

function qualitySignature(measured: MeasuredLayout): string {
  return JSON.stringify({
    nodeGeometry: measured.result.nodeGeometry,
    regionGeometry: measured.result.regionGeometry,
    edgeRoutes: measured.result.edgeRoutes,
    scopes: measured.result.scopes.map((scope) => ({
      scopeRegionId: scope.scopeRegionId,
      layers: scope.layerAssignment.layers,
      ordering: scope.crossingReduction.bestOrdering,
      crossings: scope.crossingReduction.finalCrossings,
    })),
    diagnostics: measured.result.diagnostics,
  });
}

function median(values: readonly number[]): number {
  const middle = Math.floor(values.length / 2);
  if (values.length % 2 === 1) {
    return values[middle]!;
  }
  return (values[middle - 1]! + values[middle]!) / 2;
}

function makeCase(
  name: string,
  description: string,
  nodeIds: readonly NodeId[],
  edges: readonly Edge[],
  regions: readonly Region[] = [],
  options: { readonly variedSizes?: boolean } = {},
): BenchmarkCase {
  const graph: DiagramGraph = {
    nodes: nodeIds.map((id) => ({
      id,
      label: id,
      kind: 'state',
    })),
    edges: edges.map((item) => ({ ...item })),
    regions: regions.map((region) => ({
      ...region,
      nodeIds: [...region.nodeIds],
    })),
  };
  const nodeSizes = Object.fromEntries(
    nodeIds.map((id, index) => [
      id,
      options.variedSizes
        ? { width: 48 + (index % 4) * 18, height: 32 + (index % 3) * 14 }
        : { width: 56, height: 36 },
    ]),
  ) as Record<NodeId, Size>;
  return {
    name,
    description,
    input: {
      graph,
      existingLayout: emptyLayout(),
      nodeSizes,
    },
    performanceCase: false,
  };
}

function makeFixedGeometryCase(): BenchmarkCase {
  const input = makeCase(
    'fixed-geometry',
    'Fixed node positions and one preserved manual route.',
    ['A', 'B', 'C', 'D'],
    [
      edge('ab', 'A', 'B'),
      edge('bc', 'B', 'C'),
      edge('cd', 'C', 'D'),
    ],
  ).input;
  input.existingLayout.nodeGeometry = {
    A: geometry(80, 30),
    B: geometry(80, 170),
    C: geometry(80, 310),
    D: geometry(80, 450),
  };
  input.existingLayout.edgeRoutes = {
    ab: { mode: 'manual', waypoints: [{ x: 80, y: 100 }] },
  };
  return {
    name: 'fixed-geometry',
    description:
      'Fixed node positions and one preserved manual route.',
    input,
    performanceCase: false,
  };
}

function makeSeededSizeCase(
  nodeCount: number,
  seed: number,
): BenchmarkCase {
  const nodeIds = ids(nodeCount);
  const random = createRandom(seed ^ nodeCount);
  const layerWidth = Math.max(2, Math.ceil(Math.sqrt(nodeCount)));
  const edges: Edge[] = [];
  let edgeIndex = 0;
  for (let sourceIndex = 0; sourceIndex < nodeCount; sourceIndex += 1) {
    const sourceLayer = Math.floor(sourceIndex / layerWidth);
    const nextLayerStart = (sourceLayer + 1) * layerWidth;
    if (nextLayerStart >= nodeCount) {
      continue;
    }
    const nextLayerEnd = Math.min(nextLayerStart + layerWidth, nodeCount);
    const targetCount = Math.min(
      nextLayerEnd - nextLayerStart,
      random() < 0.3 ? 2 : 1,
    );
    const selected = new Set<number>();
    while (selected.size < targetCount) {
      selected.add(
        nextLayerStart +
          Math.floor(random() * (nextLayerEnd - nextLayerStart)),
      );
    }
    for (const targetIndex of selected) {
      edges.push(
        edge(`e${edgeIndex}`, nodeIds[sourceIndex]!, nodeIds[targetIndex]!),
      );
      edgeIndex += 1;
    }
  }
  const benchmarkCase = makeCase(
    `seeded-${nodeCount}`,
    `Seeded sparse layered graph with ${nodeCount} nodes (seed ${seed}).`,
    nodeIds,
    edges,
    [],
    { variedSizes: true },
  );
  return { ...benchmarkCase, performanceCase: true };
}

function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
}

function completeLayerEdges(layerCount: number, width: number): Edge[] {
  const edges: Edge[] = [];
  for (let layer = 0; layer < layerCount - 1; layer += 1) {
    for (let sourceIndex = 0; sourceIndex < width; sourceIndex += 1) {
      for (let targetIndex = 0; targetIndex < width; targetIndex += 1) {
        edges.push(
          edge(
            `e${edges.length}`,
            `n${layer * width + sourceIndex}`,
            `n${(layer + 1) * width + targetIndex}`,
          ),
        );
      }
    }
  }
  return edges;
}

function chainEdges(length: number): Edge[] {
  return Array.from({ length: length - 1 }, (_, index) =>
    edge(`e${index}`, `n${index}`, `n${index + 1}`),
  );
}

function cycleEdges(length: number, prefix: string): Edge[] {
  return Array.from({ length }, (_, index) =>
    edge(
      `${prefix}-${index}`,
      `n${index}`,
      `n${(index + 1) % length}`,
    ),
  );
}

function ids(count: number): NodeId[] {
  return Array.from({ length: count }, (_, index) => `n${index}`);
}

function edge(id: string, source: NodeId, target: NodeId): Edge {
  return { id, source, target };
}

function geometry(x: number, y: number): NodeGeometry {
  return { center: { x, y }, size: { width: 56, height: 36 } };
}

function emptyLayout(): LayoutData {
  return { nodeGeometry: {}, regionGeometry: {}, edgeRoutes: {} };
}

function formatMetric(value: number | null): string {
  return value === null ? 'n/a' : String(value);
}

function formatReduction(
  baseline: number | null,
  candidate: number | null,
): string {
  if (baseline === null || candidate === null) {
    return 'n/a';
  }
  if (baseline === 0) {
    return candidate === 0 ? '0.0%' : 'n/a';
  }
  return formatSignedPercent(((baseline - candidate) / baseline) * 100);
}

function formatChange(baseline: number, candidate: number): string {
  if (baseline === 0) {
    return candidate === 0 ? '0.0%' : 'n/a';
  }
  return formatSignedPercent(((candidate - baseline) / baseline) * 100);
}

function formatSignedPercent(value: number): string {
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
}