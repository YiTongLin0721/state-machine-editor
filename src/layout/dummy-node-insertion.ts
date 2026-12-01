import type {
  AcyclicLayoutGraph,
  DummyNode,
  EdgeChain,
  EdgeSegment,
  LayerAssignmentResult,
  LayeredLayoutGraph,
  LayoutVertex,
  LayoutVertexId,
  RealLayoutVertex,
} from './algorithm-types';
import type { EdgeId, NodeId } from '../model/types';

export function insertDummyNodes(
  graph: AcyclicLayoutGraph,
  assignment: LayerAssignmentResult,
): LayeredLayoutGraph {
  validateLayerAssignment(graph, assignment);

  const layers = assignment.layers.map((layer) => [...layer]);
  const usedIds = new Set<string>();
  for (const node of graph.nodes) {
    usedIds.add(node.id);
  }
  for (const edge of graph.edges) {
    usedIds.add(edge.id);
  }
  for (const region of graph.regions) {
    usedIds.add(region.id);
  }

  const realNodes: RealLayoutVertex[] = graph.nodes.map((node) => ({
    id: node.id,
    kind: 'real',
    layer: assignment.nodeToLayer.get(node.id)!,
    node,
  }));
  const dummyNodes: DummyNode[] = [];
  const segments: EdgeSegment[] = [];
  const edgeChains = new Map<EdgeId, EdgeChain>();
  const segmentsByLayerPair = new Map<number, EdgeSegment[]>();

  for (const edge of graph.nonSelfEdges) {
    const sourceLayer = assignment.nodeToLayer.get(edge.source)!;
    const targetLayer = assignment.nodeToLayer.get(edge.target)!;
    if (targetLayer <= sourceLayer) {
      throw new Error(
        `Edge "${edge.id}" must advance to a higher layer before dummy insertion.`,
      );
    }

    const chainVertices: LayoutVertexId[] = [edge.source];
    for (let layer = sourceLayer + 1; layer < targetLayer; layer += 1) {
      const dummy: DummyNode = {
        id: allocateId('dummy', edge.id, layer - sourceLayer, usedIds),
        kind: 'dummy',
        layer,
        edgeId: edge.id,
        chainIndex: layer - sourceLayer,
      };
      dummyNodes.push(dummy);
      layers[layer]!.push(dummy.id);
      chainVertices.push(dummy.id);
    }
    chainVertices.push(edge.target);

    const edgeSegments: EdgeSegment[] = [];
    for (let index = 0; index < chainVertices.length - 1; index += 1) {
      const source = chainVertices[index]!;
      const target = chainVertices[index + 1]!;
      const segment: EdgeSegment = {
        id: allocateId('segment', edge.id, index, usedIds),
        edgeId: edge.id,
        index,
        source,
        target,
        sourceLayer: sourceLayer + index,
        targetLayer: sourceLayer + index + 1,
        reversed: edge.reversed,
      };
      edgeSegments.push(segment);
      segments.push(segment);

      const pairSegments = segmentsByLayerPair.get(segment.sourceLayer) ?? [];
      pairSegments.push(segment);
      segmentsByLayerPair.set(segment.sourceLayer, pairSegments);
    }

    edgeChains.set(edge.id, {
      edgeId: edge.id,
      originalSource: edge.originalSource,
      originalTarget: edge.originalTarget,
      layoutSource: edge.source,
      layoutTarget: edge.target,
      reversed: edge.reversed,
      vertices: chainVertices,
      segments: edgeSegments,
    });
  }

  const vertices: LayoutVertex[] = [...realNodes, ...dummyNodes];
  const vertexById = new Map(vertices.map((vertex) => [vertex.id, vertex]));

  return {
    stage: 'layered',
    sourceGraph: graph,
    layerAssignment: assignment,
    layers,
    vertices,
    vertexById,
    dummyNodes,
    segments,
    segmentsByLayerPair,
    edgeChains,
    selfLoops: graph.selfLoops,
  };
}

function validateLayerAssignment(
  graph: AcyclicLayoutGraph,
  assignment: LayerAssignmentResult,
): void {
  if (assignment.nodeToLayer.size !== graph.nodes.length) {
    throw new Error('Layer assignment must contain every real node exactly once.');
  }

  const found = new Set<NodeId>();
  for (let layer = 0; layer < assignment.layers.length; layer += 1) {
    for (const nodeId of assignment.layers[layer]!) {
      if (!graph.nodeById.has(nodeId) || found.has(nodeId)) {
        throw new Error(
          `Layer assignment contains an unknown or duplicate node "${nodeId}".`,
        );
      }
      if (assignment.nodeToLayer.get(nodeId) !== layer) {
        throw new Error(
          `Layer assignment index does not match node "${nodeId}".`,
        );
      }
      found.add(nodeId);
    }
  }

  if (found.size !== graph.nodes.length) {
    throw new Error('Layer assignment is missing one or more real nodes.');
  }
}

function allocateId(
  kind: 'dummy' | 'segment',
  edgeId: EdgeId,
  position: number,
  usedIds: Set<string>,
): string {
  const baseId = `__layout_${kind}__${JSON.stringify([edgeId, position])}`;
  let candidate = baseId;
  let suffix = 0;
  while (usedIds.has(candidate)) {
    suffix += 1;
    candidate = `${baseId}__${suffix}`;
  }
  usedIds.add(candidate);
  return candidate;
}
