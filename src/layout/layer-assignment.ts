import type {
  AcyclicLayoutGraph,
  LayerAssignmentResult,
} from './algorithm-types';

export function assignLongestPathLayers(
  graph: AcyclicLayoutGraph,
): LayerAssignmentResult {
  const inDegree = new Map(
    graph.nodes.map((node) => [
      node.id,
      graph.incomingEdges.get(node.id)?.length ?? 0,
    ]),
  );
  const nodeToLayer = new Map(graph.nodes.map((node) => [node.id, 0]));
  const ready = graph.nodes
    .filter((node) => inDegree.get(node.id) === 0)
    .map((node) => node.id);
  const topologicalOrder: string[] = [];

  for (let cursor = 0; cursor < ready.length; cursor += 1) {
    const nodeId = ready[cursor]!;
    topologicalOrder.push(nodeId);
    const currentLayer = nodeToLayer.get(nodeId)!;

    for (const edge of graph.outgoingEdges.get(nodeId) ?? []) {
      const candidateLayer = currentLayer + 1;
      if (candidateLayer > nodeToLayer.get(edge.target)!) {
        nodeToLayer.set(edge.target, candidateLayer);
      }

      const remainingInDegree = inDegree.get(edge.target)! - 1;
      inDegree.set(edge.target, remainingInDegree);
      if (remainingInDegree === 0) {
        ready.push(edge.target);
      }
    }
  }

  if (topologicalOrder.length !== graph.nodes.length) {
    const unresolved = graph.nodes
      .filter((node) => (inDegree.get(node.id) ?? 0) > 0)
      .map((node) => node.id);
    throw new Error(
      `Layer assignment requires a DAG; unresolved nodes: ${unresolved.join(', ')}.`,
    );
  }

  for (const edge of graph.nonSelfEdges) {
    if (nodeToLayer.get(edge.source)! >= nodeToLayer.get(edge.target)!) {
      throw new Error(
        `Layer assignment invariant failed for edge "${edge.id}".`,
      );
    }
  }

  let maximumLayer = -1;
  for (const layer of nodeToLayer.values()) {
    maximumLayer = Math.max(maximumLayer, layer);
  }
  const layers: string[][] = Array.from(
    { length: maximumLayer + 1 },
    () => [],
  );
  for (const node of graph.nodes) {
    layers[nodeToLayer.get(node.id)!]!.push(node.id);
  }

  return {
    nodeToLayer,
    layers,
    topologicalOrder,
  };
}
