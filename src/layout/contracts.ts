import type {
  AutoEdgeRoute,
  DiagramGraph,
  DiagramSnapshot,
  EdgeId,
  EdgeRoute,
  LayoutData,
  NodeId,
  NodeGeometry,
  RegionId,
  RegionGeometry,
  Size,
} from '../model/types';
import { DEFAULT_NODE_SIZE } from '../model/geometry';
import { validateDiagramModel } from '../model/validation';

export interface LayoutInput {
  graph: DiagramGraph;
  existingLayout: LayoutData;
  nodeSizes: Readonly<Record<NodeId, Size>>;
}

export interface LayoutResult {
  nodeGeometry: Partial<Record<NodeId, NodeGeometry>>;
  regionGeometry: Partial<Record<RegionId, RegionGeometry>>;
  edgeRoutes: Partial<Record<EdgeId, EdgeRoute>>;
}

export type InitialLayout = (input: LayoutInput) => LayoutResult;

export interface RouteInput {
  diagramId: DiagramSnapshot['diagramId'];
  revision: number;
  graph: DiagramGraph;
  layout: LayoutData;
  edgeIds: EdgeId[];
}

export interface RouteResult {
  diagramId: DiagramSnapshot['diagramId'];
  baseRevision: number;
  routes: Partial<Record<EdgeId, AutoEdgeRoute>>;
}

export type AutomaticEdgeRouter = (
  input: RouteInput,
) => RouteResult;

export type RouteApplyResult =
  | { status: 'applied'; snapshot: DiagramSnapshot }
  | { status: 'conflict'; currentRevision: number }
  | { status: 'invalid'; errors: string[] };

export function createLayoutInput(
  graph: DiagramGraph,
  existingLayout: LayoutData,
): LayoutInput {
  const nodeSizes = Object.fromEntries(
    graph.nodes.map((node) => {
      const savedGeometry = Object.hasOwn(
        existingLayout.nodeGeometry,
        node.id,
      )
        ? existingLayout.nodeGeometry[node.id]
        : undefined;
      return [
        node.id,
        savedGeometry?.size ?? { ...DEFAULT_NODE_SIZE[node.kind] },
      ];
    }),
  ) as Record<NodeId, Size>;
  return { graph, existingLayout, nodeSizes };
}

export function mergeMissingLayout(
  existing: LayoutData,
  generated: LayoutResult,
): LayoutData {
  return {
    nodeGeometry: mergeMissing(existing.nodeGeometry, generated.nodeGeometry),
    regionGeometry: mergeMissing(
      existing.regionGeometry,
      generated.regionGeometry,
    ),
    edgeRoutes: mergeMissing(existing.edgeRoutes, generated.edgeRoutes),
  };
}

export function mergeRoutedEdges(
  existing: LayoutData['edgeRoutes'],
  generated: Partial<Record<EdgeId, AutoEdgeRoute>>,
): LayoutData['edgeRoutes'] {
  const merged: LayoutData['edgeRoutes'] = { ...existing };

  for (const [edgeId, route] of Object.entries(generated)) {
    const current = Object.hasOwn(existing, edgeId)
      ? existing[edgeId]
      : undefined;
    if (
      route &&
      !route.stale &&
      (!current || (current.mode === 'auto' && current.stale))
    ) {
      Object.defineProperty(merged, edgeId, {
        value: route,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }

  return merged;
}

export function applyRouteResult(
  current: DiagramSnapshot,
  result: RouteResult,
): RouteApplyResult {
  if (
    current.diagramId !== current.model.id ||
    !Number.isInteger(current.revision) ||
    current.revision < 0 ||
    result.diagramId !== current.diagramId
  ) {
    return { status: 'invalid', errors: ['Route result identity is invalid.'] };
  }
  if (result.baseRevision !== current.revision) {
    return { status: 'conflict', currentRevision: current.revision };
  }

  const validation = validateDiagramModel(current.model);
  if (!validation.ok) {
    return { status: 'invalid', errors: validation.errors };
  }

  const edgeIds = new Set(current.model.graph.edges.map((edge) => edge.id));
  const eligible: Partial<Record<EdgeId, AutoEdgeRoute>> = {};
  for (const [edgeId, route] of Object.entries(result.routes)) {
    if (!route) {
      return {
        status: 'invalid',
        errors: [`Route result for edge "${edgeId}" is missing.`],
      };
    }
    if (!edgeIds.has(edgeId)) {
      return {
        status: 'invalid',
        errors: [`Route result references missing edge "${edgeId}".`],
      };
    }
    if (route.stale) {
      return {
        status: 'invalid',
        errors: [`Route result for edge "${edgeId}" is still stale.`],
      };
    }
    const currentRoute = Object.hasOwn(
      current.model.layout.edgeRoutes,
      edgeId,
    )
      ? current.model.layout.edgeRoutes[edgeId]
      : undefined;
    if (!currentRoute || (currentRoute.mode === 'auto' && currentRoute.stale)) {
      Object.defineProperty(eligible, edgeId, {
        value: route,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }

  if (Object.keys(eligible).length === 0) {
    return {
      status: 'invalid',
      errors: ['Route result contains no missing or stale automatic routes.'],
    };
  }

  const routes = mergeRoutedEdges(current.model.layout.edgeRoutes, eligible);
  const model = {
    ...current.model,
    layout: { ...current.model.layout, edgeRoutes: routes },
  };
  const updatedValidation = validateDiagramModel(model);
  if (!updatedValidation.ok) {
    return { status: 'invalid', errors: updatedValidation.errors };
  }

  return {
    status: 'applied',
    snapshot: {
      diagramId: current.diagramId,
      revision: current.revision + 1,
      model,
    },
  };
}

function mergeMissing<T>(
  existing: Partial<Record<string, T>>,
  generated: Partial<Record<string, T>>,
): Partial<Record<string, T>> {
  const merged: Partial<Record<string, T>> = { ...existing };

  for (const [id, value] of Object.entries(generated)) {
    if (!Object.hasOwn(existing, id)) {
      Object.defineProperty(merged, id, {
        value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }

  return merged;
}
