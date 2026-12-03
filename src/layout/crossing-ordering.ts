import type {
  LayerOrdering,
  LayeredLayoutGraph,
  OrderingHeuristic,
  SweepDirection,
} from './algorithm-types';
import { validateLayerOrdering } from './crossing-count';

interface OrderedVertex {
  id: string;
  previousIndex: number;
  score: number;
}

export function orderLayerByBarycenter(
  graph: LayeredLayoutGraph,
  ordering: LayerOrdering,
  layerIndex: number,
  direction: SweepDirection,
): LayerOrdering {
  return orderLayer(
    graph,
    ordering,
    layerIndex,
    direction,
    'barycenter',
  );
}

export function orderLayerByMedian(
  graph: LayeredLayoutGraph,
  ordering: LayerOrdering,
  layerIndex: number,
  direction: SweepDirection,
): LayerOrdering {
  return orderLayer(graph, ordering, layerIndex, direction, 'median');
}

export function sweepLayers(
  graph: LayeredLayoutGraph,
  ordering: LayerOrdering,
  direction: SweepDirection,
  heuristic: OrderingHeuristic,
): LayerOrdering {
  validateLayerOrdering(graph, ordering);
  const result = ordering.map((layer) => [...layer]);

  if (direction === 'downward') {
    for (let layerIndex = 1; layerIndex < result.length; layerIndex += 1) {
      const reordered = orderLayer(
        graph,
        result,
        layerIndex,
        direction,
        heuristic,
      );
      result[layerIndex] = [...reordered[layerIndex]!];
    }
  } else {
    for (
      let layerIndex = result.length - 2;
      layerIndex >= 0;
      layerIndex -= 1
    ) {
      const reordered = orderLayer(
        graph,
        result,
        layerIndex,
        direction,
        heuristic,
      );
      result[layerIndex] = [...reordered[layerIndex]!];
    }
  }

  return result;
}

function orderLayer(
  graph: LayeredLayoutGraph,
  ordering: LayerOrdering,
  layerIndex: number,
  direction: SweepDirection,
  heuristic: OrderingHeuristic,
): LayerOrdering {
  validateLayerOrdering(graph, ordering);
  const currentLayer = ordering[layerIndex];
  if (!currentLayer) {
    throw new RangeError(`Layer index ${layerIndex} does not exist.`);
  }

  const referenceLayerIndex =
    direction === 'downward' ? layerIndex - 1 : layerIndex + 1;
  const referenceLayer = ordering[referenceLayerIndex];
  if (!referenceLayer) {
    throw new RangeError(
      `${direction} ordering requires an adjacent layer for layer ${layerIndex}.`,
    );
  }

  const referencePositions = new Map(
    referenceLayer.map((vertexId, position) => [vertexId, position]),
  );
  const neighborPositions = new Map<string, number[]>();
  const pairIndex = Math.min(layerIndex, referenceLayerIndex);

  for (const segment of graph.segmentsByLayerPair.get(pairIndex) ?? []) {
    const vertexId =
      direction === 'downward' ? segment.target : segment.source;
    const neighborId =
      direction === 'downward' ? segment.source : segment.target;
    const neighborPosition = referencePositions.get(neighborId);
    if (neighborPosition === undefined) {
      continue;
    }
    const positions = neighborPositions.get(vertexId) ?? [];
    positions.push(neighborPosition);
    neighborPositions.set(vertexId, positions);
  }

  const movable: OrderedVertex[] = [];
  const movableSlots: number[] = [];
  for (let previousIndex = 0; previousIndex < currentLayer.length; previousIndex += 1) {
    const id = currentLayer[previousIndex]!;
    const neighbors = neighborPositions.get(id);
    if (!neighbors || neighbors.length === 0) {
      continue;
    }
    movableSlots.push(previousIndex);
    movable.push({
      id,
      previousIndex,
      score: scoreNeighbors(neighbors, heuristic),
    });
  }

  movable.sort(
    (left, right) =>
      left.score - right.score ||
      left.previousIndex - right.previousIndex ||
      compareIds(left.id, right.id),
  );

  const reorderedLayer = [...currentLayer];
  for (let index = 0; index < movable.length; index += 1) {
    reorderedLayer[movableSlots[index]!] = movable[index]!.id;
  }

  const result = ordering.map((layer) => [...layer]);
  result[layerIndex] = reorderedLayer;
  return result;
}

function scoreNeighbors(
  positions: readonly number[],
  heuristic: OrderingHeuristic,
): number {
  if (heuristic === 'barycenter') {
    return positions.reduce((sum, position) => sum + position, 0) /
      positions.length;
  }

  const sorted = [...positions].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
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
