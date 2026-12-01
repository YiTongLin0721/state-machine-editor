import type {
  LayoutInput,
  LayoutResult,
  RouteInput,
  RouteResult,
} from './contracts';
import { createLayoutInput } from './contracts';
import type {
  CrossingReductionOptions,
  CrossingReductionResult,
  CrossingReductionStrategy,
  LayerAssignmentResult,
  LayeredLayoutGraph,
} from './algorithm-types';
import {
  assignCoordinates,
  type CoordinateAssignmentOptions,
  type CoordinateAssignmentResult,
  type CoordinateDiagnostic,
} from './coordinate-assignment';
import {
  routeLayeredEdges,
  type EdgeRoutingDiagnostic,
  type EdgeRoutingOptions,
} from './edge-routing';
import { reverseDfsBackEdges } from './cycle-handling';
import { insertDummyNodes } from './dummy-node-insertion';
import { assignLongestPathLayers } from './layer-assignment';
import { preprocessLayoutInput } from './graph-preprocessing';
import { reduceCrossings } from './crossing-reduction';
import type { AutoEdgeRoute, EdgeId, NodeGeometry, NodeId } from '../model/types';

export interface FlatLayoutOptions
  extends CoordinateAssignmentOptions,
    EdgeRoutingOptions {
  readonly crossingStrategy?: CrossingReductionStrategy;
  readonly crossingOptions?: Omit<CrossingReductionOptions, 'initialOrdering'>;
}

export interface FlatLayoutDiagnostics {
  readonly coordinates: readonly CoordinateDiagnostic[];
  readonly routing: readonly EdgeRoutingDiagnostic[];
  readonly regionsNotLaidOut: readonly string[];
}

export interface FlatLayoutResult extends LayoutResult {
  readonly edgeRoutes: Partial<Record<EdgeId, AutoEdgeRoute>>;
  readonly diagnostics: FlatLayoutDiagnostics;
  readonly crossingReduction: CrossingReductionResult;
  readonly coordinates: CoordinateAssignmentResult;
  readonly layerAssignment: LayerAssignmentResult;
  readonly layeredGraph: LayeredLayoutGraph;
}

export interface FlatLayoutGeometryResult {
  readonly nodeGeometry: Partial<Record<NodeId, NodeGeometry>>;
  readonly coordinates: CoordinateAssignmentResult;
  readonly crossingReduction: CrossingReductionResult;
  readonly layerAssignment: LayerAssignmentResult;
  readonly layeredGraph: LayeredLayoutGraph;
}

export interface AutomaticRoutingResult extends RouteResult {
  readonly diagnostics: readonly EdgeRoutingDiagnostic[];
  readonly coordinateDiagnostics: readonly CoordinateDiagnostic[];
}

const DEFAULT_CROSSING_STRATEGY: CrossingReductionStrategy =
  'barycenter-transposition';

export function layoutFlatGraph(
  input: LayoutInput,
  options: FlatLayoutOptions = {},
): FlatLayoutResult {
  const missingRouteIds = input.graph.edges
    .filter((edge) => !Object.hasOwn(input.existingLayout.edgeRoutes, edge.id))
    .map((edge) => edge.id);
  return executeFlatPipeline(input, missingRouteIds, options);
}

export function layoutFlatGraphGeometry(
  input: LayoutInput,
  options: FlatLayoutOptions = {},
): FlatLayoutGeometryResult {
  const preprocessed = preprocessLayoutInput(input);
  const acyclic = reverseDfsBackEdges(preprocessed);
  const layerAssignment = assignLongestPathLayers(acyclic);
  const layeredGraph = insertDummyNodes(acyclic, layerAssignment);
  const crossingReduction = reduceCrossings(
    layeredGraph,
    options.crossingStrategy ?? DEFAULT_CROSSING_STRATEGY,
    options.crossingOptions,
  );
  const coordinates = assignCoordinates(
    layeredGraph,
    crossingReduction,
    input,
    options,
  );

  return {
    nodeGeometry: coordinates.nodeGeometry,
    coordinates,
    crossingReduction,
    layerAssignment,
    layeredGraph,
  };
}

export function routeAutomaticEdges(
  input: RouteInput,
  options: FlatLayoutOptions = {},
): AutomaticRoutingResult {
  const requested = [...new Set(input.edgeIds)].sort(compareIds);
  const eligible: EdgeId[] = [];
  const diagnostics: EdgeRoutingDiagnostic[] = [];

  if (!Number.isInteger(input.revision) || input.revision < 0) {
    return {
      diagramId: input.diagramId,
      baseRevision: input.revision,
      routes: {},
      diagnostics: requested.map((edgeId) => ({
        code: 'invalid-route',
        edgeId,
        message: 'Route input revision must be a non-negative integer.',
      })),
      coordinateDiagnostics: [],
    };
  }

  const edgeIds = new Set(input.graph.edges.map((edge) => edge.id));
  for (const edgeId of requested) {
    if (!edgeIds.has(edgeId)) {
      diagnostics.push({
        code: 'unknown-edge',
        edgeId,
        message: `Cannot route unknown edge "${edgeId}".`,
      });
      continue;
    }
    const existing = Object.hasOwn(input.layout.edgeRoutes, edgeId)
      ? input.layout.edgeRoutes[edgeId]
      : undefined;
    if (
      !existing ||
      (existing.mode === 'auto' && existing.stale)
    ) {
      eligible.push(edgeId);
    }
  }

  if (eligible.length === 0) {
    return {
      diagramId: input.diagramId,
      baseRevision: input.revision,
      routes: {},
      diagnostics,
      coordinateDiagnostics: [],
    };
  }

  const missingGeometry = input.graph.nodes
    .filter((node) => !Object.hasOwn(input.layout.nodeGeometry, node.id))
    .map((node) => node.id);
  if (missingGeometry.length > 0) {
    return {
      diagramId: input.diagramId,
      baseRevision: input.revision,
      routes: {},
      diagnostics: [
        ...diagnostics,
        ...eligible.map((edgeId) => ({
          code: 'missing-node-geometry' as const,
          edgeId,
          message: `Cannot reroute edge "${edgeId}" until all node geometry is saved.`,
        })),
      ],
      coordinateDiagnostics: [],
    };
  }

  const layoutInput = createLayoutInput(input.graph, input.layout);
  const pipeline = executeFlatPipeline(layoutInput, eligible, options);
  return {
    diagramId: input.diagramId,
    baseRevision: input.revision,
    routes: pipeline.edgeRoutes,
    diagnostics: [...diagnostics, ...pipeline.diagnostics.routing],
    coordinateDiagnostics: pipeline.diagnostics.coordinates,
  };
}

function executeFlatPipeline(
  input: LayoutInput,
  routeEdgeIds: readonly EdgeId[],
  options: FlatLayoutOptions,
): FlatLayoutResult {
  const geometry = layoutFlatGraphGeometry(input, options);
  const routing = routeLayeredEdges(
    geometry.layeredGraph,
    geometry.coordinates,
    input.graph.edges,
    routeEdgeIds,
    options,
  );

  return {
    nodeGeometry: geometry.nodeGeometry,
    regionGeometry: {},
    edgeRoutes: routing.routes,
    diagnostics: {
      coordinates: geometry.coordinates.diagnostics,
      routing: routing.diagnostics,
      regionsNotLaidOut: geometry.layeredGraph.sourceGraph.regions.map(
        (region) => region.id,
      ),
    },
    crossingReduction: geometry.crossingReduction,
    coordinates: geometry.coordinates,
    layerAssignment: geometry.layerAssignment,
    layeredGraph: geometry.layeredGraph,
  };
}

function compareIds(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
