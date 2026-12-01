import { describe, expect, it } from 'vitest';
import type { LayoutInput } from '../src/layout/contracts';
import type { AcyclicLayoutGraph } from '../src/layout/algorithm-types';
import { reverseDfsBackEdges } from '../src/layout/cycle-handling';
import { assignLongestPathLayers } from '../src/layout/layer-assignment';
import { preprocessLayoutInput } from '../src/layout/graph-preprocessing';
import type { NodeId, Region } from '../src/model/types';

interface TestEdge {
  id: string;
  source: NodeId;
  target: NodeId;
}

function createInput(
  nodeIds: NodeId[],
  edges: TestEdge[],
  regions: Region[] = [],
): LayoutInput {
  return {
    graph: {
      nodes: nodeIds.map((id) => ({ id, label: id, kind: 'state' })),
      edges: edges.map((edge) => ({ ...edge })),
      regions: regions.map((region) => ({
        ...region,
        nodeIds: [...region.nodeIds],
      })),
    },
    existingLayout: {
      nodeGeometry: {},
      regionGeometry: Object.fromEntries(
        regions.map((region, index) => [
          region.id,
          {
            bounds: {
              x: index * 10,
              y: index * 20,
              width: 100 + index,
              height: 80 + index,
            },
          },
        ]),
      ),
      edgeRoutes: {},
    },
    nodeSizes: Object.fromEntries(
      nodeIds.map((id, index) => [
        id,
        { width: 40 + index, height: 24 + index },
      ]),
    ),
  };
}

function runPipeline(input: LayoutInput) {
  const preprocessed = preprocessLayoutInput(input);
  const acyclic = reverseDfsBackEdges(preprocessed);
  const assignment = assignLongestPathLayers(acyclic);
  return { preprocessed, acyclic, assignment };
}

function expectEveryDagEdgeToAdvanceLayer(graph: AcyclicLayoutGraph): void {
  const { nodeToLayer } = assignLongestPathLayers(graph);
  for (const edge of graph.nonSelfEdges) {
    expect(nodeToLayer.get(edge.source)).toBeLessThan(
      nodeToLayer.get(edge.target)!,
    );
  }
}

describe('Sugiyama graph preprocessing and layering', () => {
  it('handles an empty graph', () => {
    const { preprocessed, acyclic, assignment } = runPipeline(createInput([], []));

    expect(preprocessed.nodes).toEqual([]);
    expect(acyclic.nonSelfEdges).toEqual([]);
    expect(assignment.nodeToLayer.size).toBe(0);
    expect(assignment.layers).toEqual([]);
  });

  it('places a single isolated node in layer zero', () => {
    const { assignment } = runPipeline(createInput(['A'], []));

    expect([...assignment.nodeToLayer]).toEqual([['A', 0]]);
    expect(assignment.layers).toEqual([['A']]);
  });

  it('assigns increasing longest-path layers to a linear graph', () => {
    const { acyclic, assignment } = runPipeline(
      createInput(
        ['A', 'B', 'C'],
        [
          { id: 'e1', source: 'A', target: 'B' },
          { id: 'e2', source: 'B', target: 'C' },
        ],
      ),
    );

    expect(assignment.layers).toEqual([['A'], ['B'], ['C']]);
    expectEveryDagEdgeToAdvanceLayer(acyclic);
  });

  it('places a diamond merge after both branches', () => {
    const { acyclic, assignment } = runPipeline(
      createInput(
        ['A', 'B', 'C', 'D'],
        [
          { id: 'e1', source: 'A', target: 'B' },
          { id: 'e2', source: 'A', target: 'C' },
          { id: 'e3', source: 'B', target: 'D' },
          { id: 'e4', source: 'C', target: 'D' },
        ],
      ),
    );

    expect(assignment.layers).toEqual([['A'], ['B', 'C'], ['D']]);
    expectEveryDagEdgeToAdvanceLayer(acyclic);
  });

  it('supports multiple starts, disconnected components, and isolated nodes', () => {
    const { acyclic, assignment } = runPipeline(
      createInput(
        ['A', 'B', 'C', 'D', 'E'],
        [
          { id: 'e1', source: 'A', target: 'C' },
          { id: 'e2', source: 'B', target: 'C' },
          { id: 'e3', source: 'D', target: 'E' },
        ],
      ),
    );

    expect(assignment.layers).toEqual([['A', 'B', 'D'], ['C', 'E']]);
    expectEveryDagEdgeToAdvanceLayer(acyclic);
  });

  it('keeps self-loops for routing but excludes them from DAG layering', () => {
    const { acyclic, assignment } = runPipeline(
      createInput(
        ['A', 'B'],
        [
          { id: 'loop', source: 'A', target: 'A' },
          { id: 'e1', source: 'A', target: 'B' },
        ],
      ),
    );

    expect(acyclic.selfLoops.map((edge) => edge.id)).toEqual(['loop']);
    expect(acyclic.nonSelfEdges.map((edge) => edge.id)).toEqual(['e1']);
    expect(acyclic.adjacencyLists.get('A')).toEqual(['B']);
    expect(assignment.layers).toEqual([['A'], ['B']]);
  });

  it('preserves parallel edges as distinct arcs', () => {
    const { acyclic, assignment } = runPipeline(
      createInput(
        ['A', 'B'],
        [
          { id: 'e1', source: 'A', target: 'B' },
          { id: 'e2', source: 'A', target: 'B' },
        ],
      ),
    );

    expect(acyclic.nonSelfEdges.map((edge) => edge.id)).toEqual(['e1', 'e2']);
    expect(acyclic.outgoingEdges.get('A')).toHaveLength(2);
    expect(acyclic.incomingEdges.get('B')).toHaveLength(2);
    expect(acyclic.adjacencyLists.get('A')).toEqual(['B', 'B']);
    expect(assignment.layers).toEqual([['A'], ['B']]);
  });

  it('reverses a DFS back edge in a simple cycle without changing its source edge', () => {
    const input = createInput(
      ['A', 'B', 'C'],
      [
        { id: 'e1', source: 'A', target: 'B' },
        { id: 'e2', source: 'B', target: 'C' },
        { id: 'e3', source: 'C', target: 'A' },
      ],
    );
    const { acyclic, assignment } = runPipeline(input);

    expect(acyclic.reversedEdges).toEqual([
      {
        edgeId: 'e3',
        originalSource: 'C',
        originalTarget: 'A',
        layoutSource: 'A',
        layoutTarget: 'C',
      },
    ]);
    expect(input.graph.edges[2]).toMatchObject({
      id: 'e3',
      source: 'C',
      target: 'A',
    });
    expect(assignment.layers).toEqual([['A'], ['B'], ['C']]);
    expectEveryDagEdgeToAdvanceLayer(acyclic);
  });

  it('removes back edges from multiple cycles deterministically', () => {
    const input = createInput(
      ['A', 'B', 'C', 'D'],
      [
        { id: 'e1', source: 'A', target: 'B' },
        { id: 'e2', source: 'B', target: 'A' },
        { id: 'e3', source: 'B', target: 'C' },
        { id: 'e4', source: 'C', target: 'D' },
        { id: 'e5', source: 'D', target: 'B' },
      ],
    );
    const first = runPipeline(input);
    const second = runPipeline(input);

    expect(first.acyclic.reversedEdges.map((edge) => edge.edgeId)).toEqual([
      'e2',
      'e5',
    ]);
    expect(first.assignment.layers).toEqual([['A'], ['B'], ['C'], ['D']]);
    expect(second.acyclic.reversedEdges).toEqual(first.acyclic.reversedEdges);
    expect(second.assignment).toEqual(first.assignment);
    expectEveryDagEdgeToAdvanceLayer(first.acyclic);
  });

  it('retains node sizes and region data without mutating graph or layout input', () => {
    const input = createInput(
      ['A', 'B'],
      [
        { id: 'e1', source: 'A', target: 'B' },
        { id: 'e2', source: 'B', target: 'A' },
      ],
      [{ id: 'r1', label: 'Region', nodeIds: ['A'] }],
    );
    const before = JSON.stringify(input);
    const { preprocessed, acyclic } = runPipeline(input);

    expect(preprocessed.nodeById.get('A')?.size).toEqual({
      width: 40,
      height: 24,
    });
    expect(preprocessed.regions[0]?.region).toEqual(input.graph.regions[0]);
    expect(acyclic.regions[0]?.region).toEqual(input.graph.regions[0]);
    expect(preprocessed.regions[0]?.geometry).toEqual(
      input.existingLayout.regionGeometry.r1,
    );
    expect(JSON.stringify(input)).toBe(before);
  });

  it('rejects missing sizes and dangling edge endpoints explicitly', () => {
    const completeInput = createInput(['A'], []);
    const missingSize = { ...completeInput, nodeSizes: {} };
    expect(() => preprocessLayoutInput(missingSize)).toThrow(
      'Node "A" is missing a layout size.',
    );

    const danglingEdge = createInput(
      ['A'],
      [{ id: 'e1', source: 'A', target: 'missing' }],
    );
    expect(() => preprocessLayoutInput(danglingEdge)).toThrow(
      'Edge "e1" references missing target node "missing".',
    );
  });
});
