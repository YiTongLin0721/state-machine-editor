import type {
  CrossingReductionOptions,
  CrossingReductionResult,
  CrossingReductionStopReason,
  CrossingReductionStrategy,
  LayerOrdering,
  LayeredLayoutGraph,
  OrderingHeuristic,
} from './algorithm-types';
import { refineByAdjacentTransposition } from './adjacent-transposition';
import { countTotalCrossings, validateLayerOrdering } from './crossing-count';
import { sweepLayers } from './crossing-ordering';

const DEFAULT_MAX_ITERATIONS = 24;
const DEFAULT_MAX_TRANSPOSITION_PASSES = 16;

export function reduceCrossings(
  graph: LayeredLayoutGraph,
  strategy: CrossingReductionStrategy,
  options: CrossingReductionOptions = {},
): CrossingReductionResult {
  const maxIterations = options.maxIterations ?? DEFAULT_MAX_ITERATIONS;
  const maxTranspositionPasses =
    options.maxTranspositionPasses ?? DEFAULT_MAX_TRANSPOSITION_PASSES;
  if (!Number.isInteger(maxIterations) || maxIterations < 0) {
    throw new RangeError('maxIterations must be a non-negative integer.');
  }
  if (
    !Number.isInteger(maxTranspositionPasses) ||
    maxTranspositionPasses < 0
  ) {
    throw new RangeError(
      'maxTranspositionPasses must be a non-negative integer.',
    );
  }

  const initialOrdering = cloneOrdering(
    options.initialOrdering ?? graph.layers,
  );
  validateLayerOrdering(graph, initialOrdering);
  const initialCrossings = countTotalCrossings(graph, initialOrdering);
  let currentOrdering: LayerOrdering = cloneOrdering(initialOrdering);
  let bestOrdering = cloneOrdering(initialOrdering);
  let bestCrossings = initialCrossings;
  let iterations = 0;
  let transpositionPasses = 0;
  let acceptedTranspositions = 0;
  let transpositionPassLimitReached = false;
  const crossingCountHistory = [initialCrossings];
  let stopReason: CrossingReductionStopReason =
    initialCrossings === 0 ? 'zero-crossings' : 'max-iterations';

  if (initialCrossings > 0) {
    stopReason = 'max-iterations';
    for (let iteration = 0; iteration < maxIterations; iteration += 1) {
      const previousOrdering = cloneOrdering(currentOrdering);

      currentOrdering = sweepLayers(
        graph,
        currentOrdering,
        'downward',
        heuristicFor(strategy),
      );
      recordCandidate(currentOrdering);
      if (bestCrossings === 0) {
        stopReason = 'zero-crossings';
        iterations = iteration + 1;
        break;
      }

      currentOrdering = sweepLayers(
        graph,
        currentOrdering,
        'upward',
        heuristicFor(strategy),
      );
      recordCandidate(currentOrdering);
      if (bestCrossings === 0) {
        stopReason = 'zero-crossings';
        iterations = iteration + 1;
        break;
      }

      if (usesTransposition(strategy)) {
        const transposition = refineByAdjacentTransposition(
          graph,
          currentOrdering,
          { maxPasses: maxTranspositionPasses },
        );
        currentOrdering = cloneOrdering(transposition.ordering);
        transpositionPasses += transposition.passes;
        acceptedTranspositions += transposition.acceptedSwaps;
        transpositionPassLimitReached ||=
          transposition.passLimitReached;
        recordCandidate(currentOrdering);
        if (bestCrossings === 0) {
          stopReason = 'zero-crossings';
          iterations = iteration + 1;
          break;
        }
      }

      iterations = iteration + 1;
      if (sameOrdering(previousOrdering, currentOrdering)) {
        stopReason = 'stable-order';
        break;
      }
    }
  }

  return {
    strategy,
    initialOrdering,
    bestOrdering,
    initialCrossings,
    finalCrossings: bestCrossings,
    iterations,
    transpositionPasses,
    improvementRatio:
      initialCrossings === 0
        ? null
        : (initialCrossings - bestCrossings) / initialCrossings,
    diagnostics: {
      stopReason,
      crossingCountHistory,
      acceptedTranspositions,
      transpositionPassLimitReached,
    },
  };

  function recordCandidate(candidate: LayerOrdering): void {
    const crossingCount = countTotalCrossings(graph, candidate);
    crossingCountHistory.push(crossingCount);
    if (crossingCount < bestCrossings) {
      bestCrossings = crossingCount;
      bestOrdering = cloneOrdering(candidate);
    }
  }
}

function heuristicFor(
  strategy: CrossingReductionStrategy,
): OrderingHeuristic {
  return strategy.startsWith('median') ? 'median' : 'barycenter';
}

function usesTransposition(strategy: CrossingReductionStrategy): boolean {
  return strategy.endsWith('-transposition');
}

function sameOrdering(
  left: LayerOrdering,
  right: LayerOrdering,
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (layer, layerIndex) =>
        layer.length === right[layerIndex]?.length &&
        layer.every((vertexId, position) => vertexId === right[layerIndex]?.[position]),
    )
  );
}

function cloneOrdering(ordering: LayerOrdering): string[][] {
  return ordering.map((layer) => [...layer]);
}
