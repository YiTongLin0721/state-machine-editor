import type {
  LayerOrdering,
  LayeredLayoutGraph,
  LayoutVertexId,
} from './algorithm-types';

export function countCrossingsBetweenLayers(
  graph: LayeredLayoutGraph,
  layerIndex: number,
  ordering: LayerOrdering = graph.layers,
): number {
  const layerPairCount = graph.layers.length - 1;
  if (
    !Number.isInteger(layerIndex) ||
    layerIndex < 0 ||
    layerIndex >= layerPairCount
  ) {
    throw new RangeError(
      `Layer pair index must be between 0 and ${layerPairCount - 1}.`,
    );
  }

  const positions = createLayerPositions(graph, ordering);
  return countCrossingsForPair(graph, layerIndex, positions);
}

export function countTotalCrossings(
  graph: LayeredLayoutGraph,
  ordering: LayerOrdering = graph.layers,
): number {
  const positions = createLayerPositions(graph, ordering);
  let crossings = 0;
  for (let layerIndex = 0; layerIndex < graph.layers.length - 1; layerIndex += 1) {
    crossings += countCrossingsForPair(graph, layerIndex, positions);
  }
  return crossings;
}

export function validateLayerOrdering(
  graph: LayeredLayoutGraph,
  ordering: LayerOrdering,
): void {
  if (ordering.length !== graph.layers.length) {
    throw new Error('Layer ordering must preserve the number of layers.');
  }

  for (let layerIndex = 0; layerIndex < graph.layers.length; layerIndex += 1) {
    const expected = new Set(graph.layers[layerIndex]);
    const actual = ordering[layerIndex]!;
    if (actual.length !== expected.size) {
      throw new Error(`Layer ${layerIndex} has an invalid number of vertices.`);
    }

    const seen = new Set<LayoutVertexId>();
    for (const vertexId of actual) {
      if (!expected.has(vertexId) || seen.has(vertexId)) {
        throw new Error(
          `Layer ${layerIndex} contains an unexpected or duplicate vertex "${vertexId}".`,
        );
      }
      seen.add(vertexId);
    }
  }
}

function createLayerPositions(
  graph: LayeredLayoutGraph,
  ordering: LayerOrdering,
): ReadonlyMap<number, ReadonlyMap<LayoutVertexId, number>> {
  validateLayerOrdering(graph, ordering);
  return new Map(
    ordering.map((layer, layerIndex) => [
      layerIndex,
      new Map(layer.map((vertexId, position) => [vertexId, position])),
    ]),
  );
}

function countCrossingsForPair(
  graph: LayeredLayoutGraph,
  layerIndex: number,
  positions: ReadonlyMap<number, ReadonlyMap<LayoutVertexId, number>>,
): number {
  const segments = graph.segmentsByLayerPair.get(layerIndex) ?? [];
  const sourcePositions = positions.get(layerIndex)!;
  const targetPositions = positions.get(layerIndex + 1)!;
  let crossings = 0;

  for (let firstIndex = 0; firstIndex < segments.length; firstIndex += 1) {
    const first = segments[firstIndex]!;
    for (
      let secondIndex = firstIndex + 1;
      secondIndex < segments.length;
      secondIndex += 1
    ) {
      const second = segments[secondIndex]!;
      if (areParallelEdges(graph, first.edgeId, second.edgeId)) {
        continue;
      }
      if (sharesEndpoint(first, second)) {
        continue;
      }

      const sourceDelta =
        sourcePositions.get(first.source)! -
        sourcePositions.get(second.source)!;
      const targetDelta =
        targetPositions.get(first.target)! -
        targetPositions.get(second.target)!;
      if (sourceDelta * targetDelta < 0) {
        crossings += 1;
      }
    }
  }

  return crossings;
}

function areParallelEdges(
  graph: LayeredLayoutGraph,
  firstEdgeId: string,
  secondEdgeId: string,
): boolean {
  if (firstEdgeId === secondEdgeId) {
    return true;
  }
  const first = graph.edgeChains.get(firstEdgeId);
  const second = graph.edgeChains.get(secondEdgeId);
  return (
    first !== undefined &&
    second !== undefined &&
    first.layoutSource === second.layoutSource &&
    first.layoutTarget === second.layoutTarget
  );
}

function sharesEndpoint(
  first: { source: string; target: string },
  second: { source: string; target: string },
): boolean {
  return (
    first.source === second.source ||
    first.source === second.target ||
    first.target === second.source ||
    first.target === second.target
  );
}
