import type { LayoutInput } from './contracts';
import type {
  LayoutAlgorithmEdge,
  LayoutAlgorithmNode,
  LayoutAlgorithmRegion,
  LayoutGraphIndex,
  PreprocessedLayoutGraph,
} from './algorithm-types';
import type { Edge, Node, NodeId, Size } from '../model/types';

export function preprocessLayoutInput(
  input: LayoutInput,
): PreprocessedLayoutGraph {
  const nodes = [...input.graph.nodes]
    .sort((left, right) => compareIds(left.id, right.id))
    .map((node) => {
      assertValidId(node.id, 'Node');
      const size = Object.hasOwn(input.nodeSizes, node.id)
        ? input.nodeSizes[node.id]
        : undefined;
      if (!size) {
        throw new Error(`Node "${node.id}" is missing a layout size.`);
      }
      assertValidSize(size, node.id);
      return createLayoutNode(node, size);
    });

  assertUniqueIds(nodes, 'Node');
  const nodeIds = new Set(nodes.map((node) => node.id));

  const regions = [...input.graph.regions]
    .sort((left, right) => compareIds(left.id, right.id))
    .map((region) => {
      assertValidId(region.id, 'Region');
      const geometry = Object.hasOwn(
        input.existingLayout.regionGeometry,
        region.id,
      )
        ? input.existingLayout.regionGeometry[region.id]
        : undefined;
      return {
        id: region.id,
        region: { ...region, nodeIds: [...region.nodeIds] },
        ...(geometry
          ? {
              geometry: {
                bounds: { ...geometry.bounds },
              },
            }
          : {}),
      } satisfies LayoutAlgorithmRegion;
    });

  assertUniqueIds(regions, 'Region');

  const edges = [...input.graph.edges]
    .sort((left, right) => compareIds(left.id, right.id))
    .map((edge) => {
      assertValidId(edge.id, 'Edge');
      if (!nodeIds.has(edge.source)) {
        throw new Error(
          `Edge "${edge.id}" references missing source node "${edge.source}".`,
        );
      }
      if (!nodeIds.has(edge.target)) {
        throw new Error(
          `Edge "${edge.id}" references missing target node "${edge.target}".`,
        );
      }
      return createLayoutEdge(edge);
    });

  assertUniqueIds(edges, 'Edge');

  return {
    ...createLayoutGraphIndex(nodes, regions, edges),
    stage: 'preprocessed',
  };
}

export function reindexLayoutGraph(
  graph: LayoutGraphIndex,
  edges: readonly LayoutAlgorithmEdge[],
): LayoutGraphIndex {
  return createLayoutGraphIndex(graph.nodes, graph.regions, edges);
}

function createLayoutGraphIndex(
  nodes: readonly LayoutAlgorithmNode[],
  regions: readonly LayoutAlgorithmRegion[],
  edges: readonly LayoutAlgorithmEdge[],
): LayoutGraphIndex {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const regionById = new Map(regions.map((region) => [region.id, region]));
  const incomingEdges = new Map<NodeId, LayoutAlgorithmEdge[]>();
  const outgoingEdges = new Map<NodeId, LayoutAlgorithmEdge[]>();
  const adjacencyLists = new Map<NodeId, NodeId[]>();

  for (const node of nodes) {
    incomingEdges.set(node.id, []);
    outgoingEdges.set(node.id, []);
    adjacencyLists.set(node.id, []);
  }

  const nonSelfEdges: LayoutAlgorithmEdge[] = [];
  const selfLoops: LayoutAlgorithmEdge[] = [];

  for (const edge of edges) {
    if (edge.source === edge.target) {
      selfLoops.push(edge);
      continue;
    }

    nonSelfEdges.push(edge);
    outgoingEdges.get(edge.source)?.push(edge);
    incomingEdges.get(edge.target)?.push(edge);
    adjacencyLists.get(edge.source)?.push(edge.target);
  }

  return {
    nodes,
    nodeById,
    regions,
    regionById,
    edges,
    nonSelfEdges,
    selfLoops,
    incomingEdges,
    outgoingEdges,
    adjacencyLists,
  };
}

function createLayoutNode(node: Node, size: Size): LayoutAlgorithmNode {
  return {
    id: node.id,
    node: { ...node },
    size: { width: size.width, height: size.height },
  };
}

function createLayoutEdge(edge: Edge): LayoutAlgorithmEdge {
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    originalSource: edge.source,
    originalTarget: edge.target,
    reversed: false,
    edge: { ...edge },
  };
}

function assertUniqueIds(
  entries: readonly { id: string }[],
  kind: string,
): void {
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.id)) {
      throw new Error(`${kind} ID "${entry.id}" is duplicated.`);
    }
    seen.add(entry.id);
  }
}

function assertValidId(id: string, kind: string): void {
  if (id.trim().length === 0) {
    throw new Error(`${kind} ID must not be empty.`);
  }
}

function assertValidSize(size: Size, nodeId: NodeId): void {
  if (
    !Number.isFinite(size.width) ||
    !Number.isFinite(size.height) ||
    size.width <= 0 ||
    size.height <= 0
  ) {
    throw new Error(`Node "${nodeId}" must have a positive finite size.`);
  }
}

function compareIds(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}
