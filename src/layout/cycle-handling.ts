import type {
  AcyclicLayoutGraph,
  LayoutAlgorithmEdge,
  PreprocessedLayoutGraph,
  ReversedEdgeRecord,
} from './algorithm-types';
import { reindexLayoutGraph } from './graph-preprocessing';

type VisitState = 'unvisited' | 'visiting' | 'visited';

interface DfsFrame {
  nodeId: string;
  nextEdgeIndex: number;
}

export function reverseDfsBackEdges(
  graph: PreprocessedLayoutGraph,
): AcyclicLayoutGraph {
  const visitState = new Map(
    graph.nodes.map((node) => [node.id, 'unvisited' as VisitState]),
  );
  const backEdgeIds = new Set<string>();

  for (const node of graph.nodes) {
    if (visitState.get(node.id) !== 'unvisited') {
      continue;
    }

    visitState.set(node.id, 'visiting');
    const stack: DfsFrame[] = [{ nodeId: node.id, nextEdgeIndex: 0 }];

    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!;
      const outgoingEdges = graph.outgoingEdges.get(frame.nodeId)!;

      if (frame.nextEdgeIndex >= outgoingEdges.length) {
        visitState.set(frame.nodeId, 'visited');
        stack.pop();
        continue;
      }

      const edge = outgoingEdges[frame.nextEdgeIndex]!;
      frame.nextEdgeIndex += 1;
      const targetState = visitState.get(edge.target);

      if (targetState === 'unvisited') {
        visitState.set(edge.target, 'visiting');
        stack.push({ nodeId: edge.target, nextEdgeIndex: 0 });
      } else if (targetState === 'visiting') {
        backEdgeIds.add(edge.id);
      }
    }
  }

  const edges = graph.edges.map((edge) =>
    backEdgeIds.has(edge.id) ? reverseEdge(edge) : edge,
  );
  const indexedGraph = reindexLayoutGraph(graph, edges);
  const reversedEdges = edges
    .filter((edge) => backEdgeIds.has(edge.id))
    .map(
      (edge): ReversedEdgeRecord => ({
        edgeId: edge.id,
        originalSource: edge.originalSource,
        originalTarget: edge.originalTarget,
        layoutSource: edge.source,
        layoutTarget: edge.target,
      }),
    );

  return {
    ...indexedGraph,
    stage: 'acyclic',
    reversedEdges,
  };
}

function reverseEdge(edge: LayoutAlgorithmEdge): LayoutAlgorithmEdge {
  return {
    ...edge,
    source: edge.target,
    target: edge.source,
    reversed: true,
  };
}
