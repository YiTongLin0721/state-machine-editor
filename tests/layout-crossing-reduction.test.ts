import { describe, expect, it } from 'vitest';
import type {
  LayerOrdering,
  CrossingReductionStrategy,
} from '../src/layout/algorithm-types';
import type { LayoutInput } from '../src/layout/contracts';
import { refineByAdjacentTransposition } from '../src/layout/adjacent-transposition';
import {
  countCrossingsBetweenLayers,
  countTotalCrossings,
} from '../src/layout/crossing-count';
import {
  orderLayerByBarycenter,
  orderLayerByMedian,
  sweepLayers,
} from '../src/layout/crossing-ordering';
import { reduceCrossings } from '../src/layout/crossing-reduction';
import { reverseDfsBackEdges } from '../src/layout/cycle-handling';
import { insertDummyNodes } from '../src/layout/dummy-node-insertion';
import { assignLongestPathLayers } from '../src/layout/layer-assignment';
import { preprocessLayoutInput } from '../src/layout/graph-preprocessing';
import type { NodeId } from '../src/model/types';

interface TestEdge {
  id: string;
  source: NodeId;
  target: NodeId;
}

function createInput(nodeIds: NodeId[], edges: TestEdge[]): LayoutInput {
  return {
    graph: {
      nodes: nodeIds.map((id) => ({ id, label: id, kind: 'state' })),
      edges: edges.map((edge) => ({ ...edge })),
      regions: [],
    },
    existingLayout: {
      nodeGeometry: {},
      regionGeometry: {},
      edgeRoutes: {},
    },
    nodeSizes: Object.fromEntries(
      nodeIds.map((id) => [id, { width: 40, height: 24 }]),
    ),
  };
}

function createLayeredGraph(input: LayoutInput) {
  const graph = reverseDfsBackEdges(preprocessLayoutInput(input));
  const assignment = assignLongestPathLayers(graph);
  return {
    graph,
    assignment,
    layered: insertDummyNodes(graph, assignment),
  };
}

function crossedMatchingInput(): LayoutInput {
  return createInput(
    ['A', 'B', 'C', 'X', 'Y', 'Z'],
    [
      { id: 'e1', source: 'A', target: 'Z' },
      { id: 'e2', source: 'B', target: 'Y' },
      { id: 'e3', source: 'C', target: 'X' },
    ],
  );
}

describe('dummy node insertion', () => {
  it('handles empty and single-node graphs without adding dummy data', () => {
    const empty = createLayeredGraph(createInput([], []));
    const single = createLayeredGraph(createInput(['A'], []));

    expect(empty.layered.layers).toEqual([]);
    expect(empty.layered.dummyNodes).toEqual([]);
    expect(empty.layered.segments).toEqual([]);
    expect(single.layered.layers).toEqual([['A']]);
    expect(single.layered.dummyNodes).toEqual([]);
  });

  it('creates one segment and no dummy for an adjacent-layer edge', () => {
    const { layered } = createLayeredGraph(
      createInput(['A', 'B'], [{ id: 'e1', source: 'A', target: 'B' }]),
    );

    expect(layered.dummyNodes).toEqual([]);
    expect(layered.edgeChains.get('e1')?.vertices).toEqual(['A', 'B']);
    expect(layered.edgeChains.get('e1')?.segments).toHaveLength(1);
    expect(layered.edgeChains.get('e1')?.segments[0]).toMatchObject({
      source: 'A',
      target: 'B',
      sourceLayer: 0,
      targetLayer: 1,
    });
  });

  it('splits a long edge into adjacent-layer segments with an ordered chain', () => {
    const { layered } = createLayeredGraph(
      createInput(
        ['A', 'B', 'C', 'D'],
        [
          { id: 'ab', source: 'A', target: 'B' },
          { id: 'bc', source: 'B', target: 'C' },
          { id: 'cd', source: 'C', target: 'D' },
          { id: 'long', source: 'A', target: 'D' },
        ],
      ),
    );
    const chain = layered.edgeChains.get('long')!;

    expect(layered.layerAssignment.layers.map((layer) => layer.length)).toEqual([
      1, 1, 1, 1,
    ]);
    expect(chain.vertices).toHaveLength(4);
    expect(chain.segments).toHaveLength(3);
    expect(chain.segments.map((segment) => [
      segment.sourceLayer,
      segment.targetLayer,
    ])).toEqual([[0, 1], [1, 2], [2, 3]]);
    expect(chain.vertices[0]).toBe('A');
    expect(chain.vertices[3]).toBe('D');
    expect(layered.dummyNodes).toHaveLength(2);
  });

  it('allocates collision-free IDs for dummies and segments', () => {
    const dummyCollision = `__layout_dummy__${JSON.stringify(['long', 1])}`;
    const segmentCollision = `__layout_segment__${JSON.stringify(['long', 0])}`;
    const input = createInput(
      ['A', 'B', 'C', 'D', dummyCollision],
      [
        { id: 'ab', source: 'A', target: 'B' },
        { id: 'bc', source: 'B', target: 'C' },
        { id: 'cd', source: 'C', target: 'D' },
        { id: 'long', source: 'A', target: 'D' },
        { id: segmentCollision, source: 'A', target: 'B' },
      ],
    );
    const { layered } = createLayeredGraph(input);
    const originalIds = new Set([
      ...input.graph.nodes.map((node) => node.id),
      ...input.graph.edges.map((edge) => edge.id),
    ]);
    const generatedIds = [
      ...layered.dummyNodes.map((node) => node.id),
      ...layered.segments.map((segment) => segment.id),
    ];

    expect(layered.dummyNodes.some((node) => node.id === dummyCollision)).toBe(
      false,
    );
    expect(layered.segments.some((segment) => segment.id === segmentCollision))
      .toBe(false);
    expect(new Set(generatedIds).size).toBe(generatedIds.length);
    expect(generatedIds.some((id) => originalIds.has(id))).toBe(false);
  });

  it('keeps parallel long edges in independent chains', () => {
    const { layered } = createLayeredGraph(
      createInput(
        ['A', 'B', 'C', 'D'],
        [
          { id: 'ab', source: 'A', target: 'B' },
          { id: 'bc', source: 'B', target: 'C' },
          { id: 'cd', source: 'C', target: 'D' },
          { id: 'long-1', source: 'A', target: 'D' },
          { id: 'long-2', source: 'A', target: 'D' },
        ],
      ),
    );
    const first = layered.edgeChains.get('long-1')!;
    const second = layered.edgeChains.get('long-2')!;

    expect(first.vertices).toHaveLength(4);
    expect(second.vertices).toHaveLength(4);
    expect(first.vertices.slice(1, -1)).not.toEqual(second.vertices.slice(1, -1));
    expect(first.segments.map((segment) => segment.id)).not.toEqual(
      second.segments.map((segment) => segment.id),
    );
  });

  it('retains the original direction and reversed-edge metadata for routing', () => {
    const input = createInput(
      ['A', 'B', 'C'],
      [
        { id: 'e1', source: 'A', target: 'B' },
        { id: 'e2', source: 'B', target: 'C' },
        { id: 'e3', source: 'C', target: 'A' },
      ],
    );
    const { layered } = createLayeredGraph(input);
    const chain = layered.edgeChains.get('e3')!;

    expect(chain).toMatchObject({
      originalSource: 'C',
      originalTarget: 'A',
      layoutSource: 'A',
      layoutTarget: 'C',
      reversed: true,
    });
    expect(chain.vertices[0]).toBe('A');
    expect(chain.vertices.at(-1)).toBe('C');
    expect(chain.segments.every((segment) => segment.reversed)).toBe(true);
    expect(input.graph.edges[2]).toMatchObject({
      source: 'C',
      target: 'A',
    });
  });

  it('retains self-loops but creates no chain or segment for them', () => {
    const { layered } = createLayeredGraph(
      createInput(
        ['A', 'B'],
        [
          { id: 'loop', source: 'A', target: 'A' },
          { id: 'e1', source: 'A', target: 'B' },
        ],
      ),
    );

    expect(layered.selfLoops.map((edge) => edge.id)).toEqual(['loop']);
    expect(layered.edgeChains.has('loop')).toBe(false);
    expect(layered.segments.some((segment) => segment.edgeId === 'loop')).toBe(
      false,
    );
  });
});

describe('crossing counting', () => {
  it('counts zero, one, and three crossings on known two-layer diagrams', () => {
    const zero = createLayeredGraph(
      createInput(
        ['A', 'B', 'C', 'X', 'Y', 'Z'],
        [
          { id: 'e1', source: 'A', target: 'X' },
          { id: 'e2', source: 'B', target: 'Y' },
          { id: 'e3', source: 'C', target: 'Z' },
        ],
      ),
    ).layered;
    const one = createLayeredGraph(
      createInput(
        ['A', 'B', 'C', 'X', 'Y', 'Z'],
        [
          { id: 'e1', source: 'A', target: 'Y' },
          { id: 'e2', source: 'B', target: 'X' },
          { id: 'e3', source: 'C', target: 'Z' },
        ],
      ),
    ).layered;
    const three = createLayeredGraph(
      createInput(
        ['A', 'B', 'C', 'X', 'Y', 'Z'],
        [
          { id: 'e1', source: 'A', target: 'Z' },
          { id: 'e2', source: 'B', target: 'Y' },
          { id: 'e3', source: 'C', target: 'X' },
        ],
      ),
    ).layered;

    expect(countCrossingsBetweenLayers(zero, 0)).toBe(0);
    expect(countCrossingsBetweenLayers(one, 0)).toBe(1);
    expect(countCrossingsBetweenLayers(three, 0)).toBe(3);
    expect(countTotalCrossings(three)).toBe(3);
  });

  it('does not count edges sharing a source or target as crossings', () => {
    const layered = createLayeredGraph(
      createInput(
        ['A', 'B', 'X', 'Y'],
        [
          { id: 'e1', source: 'A', target: 'X' },
          { id: 'e2', source: 'A', target: 'Y' },
          { id: 'e3', source: 'B', target: 'X' },
        ],
      ),
    ).layered;

    expect(countTotalCrossings(layered)).toBe(1);
  });

  it('counts each parallel-edge crossing with another edge but not parallel pairs', () => {
    const layered = createLayeredGraph(
      createInput(
        ['A', 'B', 'X', 'Y'],
        [
          { id: 'parallel-1', source: 'A', target: 'Y' },
          { id: 'parallel-2', source: 'A', target: 'Y' },
          { id: 'other', source: 'B', target: 'X' },
        ],
      ),
    ).layered;

    expect(countTotalCrossings(layered)).toBe(2);
  });

  it('ignores apparent crossings between parallel long-edge segments', () => {
    const layered = createLayeredGraph(
      createInput(
        ['A', 'B', 'C', 'D'],
        [
          { id: 'ab', source: 'A', target: 'B' },
          { id: 'bc', source: 'B', target: 'C' },
          { id: 'cd', source: 'C', target: 'D' },
          { id: 'long-1', source: 'A', target: 'D' },
          { id: 'long-2', source: 'A', target: 'D' },
        ],
      ),
    ).layered;
    const ordering = layered.layers.map((layer) => [...layer]);
    const layerOneDummies = layered.dummyNodes.filter((node) => node.layer === 1);
    const layerTwoDummies = layered.dummyNodes.filter((node) => node.layer === 2);
    ordering[1] = [
      layerOneDummies[0]!.id,
      layerOneDummies[1]!.id,
      'B',
    ];
    ordering[2] = [
      layerTwoDummies[1]!.id,
      layerTwoDummies[0]!.id,
      'C',
    ];

    expect(countCrossingsBetweenLayers(layered, 1, ordering)).toBe(0);
  });

  it('sums crossings across all adjacent layer pairs', () => {
    const layered = createLayeredGraph(
      createInput(
        ['A', 'B', 'C', 'D', 'E', 'F'],
        [
          { id: 'ac', source: 'A', target: 'D' },
          { id: 'bd', source: 'B', target: 'C' },
          { id: 'ce', source: 'C', target: 'F' },
          { id: 'df', source: 'D', target: 'E' },
        ],
      ),
    ).layered;

    expect(countCrossingsBetweenLayers(layered, 0)).toBe(1);
    expect(countCrossingsBetweenLayers(layered, 1)).toBe(1);
    expect(countTotalCrossings(layered)).toBe(2);
  });
});

describe('barycenter and median ordering', () => {
  it('orders a layer by neighbor barycenter and keeps ties stable', () => {
    const layered = createLayeredGraph(
      createInput(
        ['A', 'B', 'C', 'D', 'X', 'Y', 'Z'],
        [
          { id: 'ay', source: 'A', target: 'Y' },
          { id: 'bx', source: 'B', target: 'X' },
          { id: 'cz', source: 'C', target: 'Z' },
        ],
      ),
    ).layered;

    const ordered = orderLayerByBarycenter(
      layered,
      layered.layers,
      1,
      'downward',
    );
    expect(ordered[1]).toEqual(['Y', 'X', 'Z']);
    expect(layered.layers[1]).toEqual(['X', 'Y', 'Z']);
  });

  it('uses the arithmetic median for an even neighbor count', () => {
    const layered = createLayeredGraph(
      createInput(
        ['A', 'B', 'C', 'D', 'X', 'Y'],
        [
          { id: 'ax', source: 'A', target: 'X' },
          { id: 'dx', source: 'D', target: 'X' },
          { id: 'by', source: 'B', target: 'Y' },
        ],
      ),
    ).layered;

    const ordered = orderLayerByMedian(
      layered,
      layered.layers,
      1,
      'downward',
    );
    expect(ordered[1]).toEqual(['Y', 'X']);
  });

  it('uses the middle position for odd neighbor counts', () => {
    const layered = createLayeredGraph(
      createInput(
        ['A', 'B', 'C', 'D', 'X', 'Y'],
        [
          { id: 'ax1', source: 'A', target: 'X' },
          { id: 'ax2', source: 'A', target: 'X' },
          { id: 'dx', source: 'D', target: 'X' },
          { id: 'ay', source: 'A', target: 'Y' },
          { id: 'by', source: 'B', target: 'Y' },
        ],
      ),
    ).layered;

    const barycenter = orderLayerByBarycenter(
      layered,
      layered.layers,
      1,
      'downward',
    );
    const median = orderLayerByMedian(
      layered,
      layered.layers,
      1,
      'downward',
    );
    expect(barycenter[1]).toEqual(['Y', 'X']);
    expect(median[1]).toEqual(['X', 'Y']);
  });

  it('supports upward sweeps and preserves positions of vertices without neighbors', () => {
    const layered = createLayeredGraph(
      createInput(
        ['A', 'B', 'C', 'X', 'Y'],
        [
          { id: 'ax', source: 'A', target: 'X' },
          { id: 'cy', source: 'C', target: 'Y' },
        ],
      ),
    ).layered;
    const initialOrdering: LayerOrdering = [
      ['A', 'B', 'C'],
      ['Y', 'X'],
    ];

    const ordered = sweepLayers(
      layered,
      initialOrdering,
      'upward',
      'barycenter',
    );

    expect(ordered[0]).toEqual(['C', 'B', 'A']);
    expect(initialOrdering[0]).toEqual(['A', 'B', 'C']);
  });
});

describe('adjacent transposition and crossing reduction pipeline', () => {
  it('accepts only an adjacent swap that strictly reduces affected crossings', () => {
    const layered = createLayeredGraph(
      createInput(
        ['A', 'B', 'X', 'Y'],
        [
          { id: 'ay', source: 'A', target: 'Y' },
          { id: 'bx', source: 'B', target: 'X' },
        ],
      ),
    ).layered;
    const result = refineByAdjacentTransposition(layered);

    expect(result.initialCrossings).toBe(1);
    expect(result.finalCrossings).toBe(0);
    expect(result.acceptedSwaps).toBeGreaterThan(0);
    expect(countTotalCrossings(layered, result.ordering)).toBe(0);
  });

  it('compares all four strategies on representative diagrams', () => {
    const strategies: CrossingReductionStrategy[] = [
      'barycenter',
      'median',
      'barycenter-transposition',
      'median-transposition',
    ];
    const longEdgeInput = createInput(
      ['A', 'B', 'C', 'D', 'E', 'F'],
      [
        { id: 'ac', source: 'A', target: 'C' },
        { id: 'bd', source: 'B', target: 'D' },
        { id: 'cf', source: 'C', target: 'F' },
        { id: 'de', source: 'D', target: 'E' },
        { id: 'long', source: 'A', target: 'E' },
      ],
    );
    const cases = [
      { name: 'reverse matching', input: crossedMatchingInput(), initial: 3 },
      { name: 'long edge branching', input: longEdgeInput, initial: 3 },
      {
        name: 'complete two-by-two',
        input: createInput(
          ['A', 'B', 'X', 'Y'],
          [
            { id: 'ax', source: 'A', target: 'X' },
            { id: 'ay', source: 'A', target: 'Y' },
            { id: 'bx', source: 'B', target: 'X' },
            { id: 'by', source: 'B', target: 'Y' },
          ],
        ),
        initial: 1,
      },
    ];

    const comparisons = cases.map(({ input, initial }) => {
      const { layered } = createLayeredGraph(input);
      return strategies.map((strategy) => {
        const result = reduceCrossings(layered, strategy);
        expect(result.initialCrossings).toBe(initial);
        expect(result.finalCrossings).toBeLessThanOrEqual(initial);
        expect(countTotalCrossings(layered, result.bestOrdering)).toBe(
          result.finalCrossings,
        );
        return [result.initialCrossings, result.finalCrossings];
      });
    });

    expect(comparisons).toEqual([
      [[3, 0], [3, 0], [3, 0], [3, 0]],
      [[3, 0], [3, 0], [3, 0], [3, 0]],
      [[1, 1], [1, 1], [1, 1], [1, 1]],
    ]);
  });

  it('keeps the best ordering, is deterministic, and handles zero safely', () => {
    const layered = createLayeredGraph(crossedMatchingInput()).layered;
    const first = reduceCrossings(layered, 'barycenter');
    const second = reduceCrossings(layered, 'barycenter');
    const zeroCrossings = createLayeredGraph(
      createInput(
        ['A', 'B', 'X', 'Y'],
        [
          { id: 'ax', source: 'A', target: 'X' },
          { id: 'by', source: 'B', target: 'Y' },
        ],
      ),
    ).layered;
    const zeroResult = reduceCrossings(zeroCrossings, 'median-transposition');

    expect(first).toEqual(second);
    expect(first.finalCrossings).toBeLessThanOrEqual(
      first.initialCrossings,
    );
    expect(first.bestOrdering).toEqual([['A', 'B', 'C'], ['Z', 'Y', 'X']]);
    expect(zeroResult.initialCrossings).toBe(0);
    expect(zeroResult.finalCrossings).toBe(0);
    expect(zeroResult.improvementRatio).toBeNull();
    expect(zeroResult.iterations).toBe(0);
    expect(zeroResult.diagnostics.stopReason).toBe('zero-crossings');
  });

  it('respects the maximum iteration setting without mutating its input', () => {
    const input = crossedMatchingInput();
    const { graph, assignment, layered } = createLayeredGraph(input);
    const inputBefore = JSON.stringify(input);
    const assignmentBefore = JSON.stringify({
      layers: assignment.layers,
      nodeToLayer: [...assignment.nodeToLayer],
    });
    const result = reduceCrossings(layered, 'median', {
      maxIterations: 0,
    });

    expect(result.iterations).toBe(0);
    expect(result.diagnostics.stopReason).toBe('max-iterations');
    expect(result.bestOrdering).toEqual(result.initialOrdering);
    expect(JSON.stringify(input)).toBe(inputBefore);
    expect(
      JSON.stringify({
        layers: assignment.layers,
        nodeToLayer: [...assignment.nodeToLayer],
      }),
    ).toBe(assignmentBefore);
    expect(graph.edges.every((edge) => !edge.reversed || edge.edge.source === edge.originalSource)).toBe(true);
  });
});
