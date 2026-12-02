import type {
  AdjacentTranspositionOptions,
  AdjacentTranspositionResult,
  LayerOrdering,
  LayeredLayoutGraph,
} from './algorithm-types';
import {
  countCrossingsBetweenLayers,
  countTotalCrossings,
  validateLayerOrdering,
} from './crossing-count';

const DEFAULT_MAX_PASSES = 16;

export function refineByAdjacentTransposition(
  graph: LayeredLayoutGraph,
  ordering: LayerOrdering = graph.layers,
  options: AdjacentTranspositionOptions = {},
): AdjacentTranspositionResult {
  const maxPasses = options.maxPasses ?? DEFAULT_MAX_PASSES;
  if (!Number.isInteger(maxPasses) || maxPasses < 0) {
    throw new RangeError('maxPasses must be a non-negative integer.');
  }
  validateLayerOrdering(graph, ordering);

  const result = ordering.map((layer) => [...layer]);
  const initialCrossings = countTotalCrossings(graph, result);
  let finalCrossings = initialCrossings;
  let passes = 0;
  let acceptedSwaps = 0;
  let changedOnLastPass = false;

  while (passes < maxPasses && hasAdjacentPair(result)) {
    passes += 1;
    let changed = false;

    for (let layerIndex = 0; layerIndex < result.length; layerIndex += 1) {
      const layer = result[layerIndex]!;
      for (let position = 0; position < layer.length - 1; position += 1) {
        const before = countAffectedCrossings(graph, result, layerIndex);
        [layer[position], layer[position + 1]] = [
          layer[position + 1]!,
          layer[position]!,
        ];
        const after = countAffectedCrossings(graph, result, layerIndex);

        if (after < before) {
          changed = true;
          acceptedSwaps += 1;
          finalCrossings += after - before;
        } else {
          [layer[position], layer[position + 1]] = [
            layer[position + 1]!,
            layer[position]!,
          ];
        }
      }
    }

    changedOnLastPass = changed;
    if (!changed) {
      break;
    }
  }

  if (!changedOnLastPass) {
    finalCrossings = countTotalCrossings(graph, result);
  }

  return {
    ordering: result,
    initialCrossings,
    finalCrossings,
    passes,
    acceptedSwaps,
    passLimitReached: changedOnLastPass && passes === maxPasses,
  };
}

function countAffectedCrossings(
  graph: LayeredLayoutGraph,
  ordering: LayerOrdering,
  layerIndex: number,
): number {
  let crossings = 0;
  if (layerIndex > 0) {
    crossings += countCrossingsBetweenLayers(graph, layerIndex - 1, ordering);
  }
  if (layerIndex < ordering.length - 1) {
    crossings += countCrossingsBetweenLayers(graph, layerIndex, ordering);
  }
  return crossings;
}

function hasAdjacentPair(ordering: LayerOrdering): boolean {
  return ordering.some((layer) => layer.length > 1);
}
