import type {
  DiagramModel,
  DiagramSnapshot,
} from '../model/types';
import { validateDiagramModel } from '../model/validation';
import {
  createLayoutInput,
  mergeMissingLayout,
} from '../layout/contracts';
import {
  LayoutExecutionError,
  runInitialLayout,
} from '../layout/hierarchical-layout';
import type {
  HierarchicalLayoutOptions,
  LayoutEngineDiagnostic,
} from '../layout/hierarchical-layout';
import { projectDiagram } from '../region/contracts';
import type { RegionProjection } from '../region/contracts';
import { DiagramController } from '../controller/diagram-controller';

export interface CreateInitialDiagramSuccess {
  ok: true;
  controller: DiagramController;
  snapshot: DiagramSnapshot;
  projection: RegionProjection;
  diagnostics: readonly LayoutEngineDiagnostic[];
}

export interface CreateInitialDiagramFailure {
  ok: false;
  errors: string[];
  diagnostics: readonly LayoutEngineDiagnostic[];
}

export type CreateInitialDiagramResult =
  | CreateInitialDiagramSuccess
  | CreateInitialDiagramFailure;

export function createInitialDiagram(
  input: DiagramModel,
  options: HierarchicalLayoutOptions = {},
): CreateInitialDiagramResult {
  const inputValidation = validateDiagramModel(input);
  if (!inputValidation.ok) {
    return {
      ok: false,
      errors: inputValidation.errors,
      diagnostics: [],
    };
  }

  const model = cloneDiagramModel(input);

  let layoutResult;
  try {
    layoutResult = runInitialLayout(
      createLayoutInput(model.graph, model.layout),
      options,
    );
  } catch (error) {
    if (error instanceof LayoutExecutionError) {
      return {
        ok: false,
        errors: error.diagnostics.map((diagnostic) => diagnostic.message),
        diagnostics: error.diagnostics,
      };
    }
    throw error;
  }

  const layoutFailures = layoutResult.diagnostics.filter(
    (diagnostic) => diagnostic.severity === 'error',
  );

  if (layoutFailures.length > 0) {
    return {
      ok: false,
      errors: layoutFailures.map((diagnostic) => diagnostic.message),
      diagnostics: layoutResult.diagnostics,
    };
  }

  const completedModel: DiagramModel = {
    ...model,
    layout: mergeMissingLayout(model.layout, layoutResult),
  };

  const completedValidation = validateDiagramModel(
    completedModel,
    { requireCompleteLayout: true },
  );

  if (!completedValidation.ok) {
    return {
      ok: false,
      errors: completedValidation.errors,
      diagnostics: layoutResult.diagnostics,
    };
  }

  const snapshot: DiagramSnapshot = {
    diagramId: completedModel.id,
    revision: 0,
    model: completedModel,
  };

  const projectionResult = projectDiagram(snapshot);
  if (!projectionResult.ok) {
    return {
      ok: false,
      errors: projectionResult.errors,
      diagnostics: layoutResult.diagnostics,
    };
  }

  const controller = new DiagramController(snapshot);

  return {
    ok: true,
    controller,
    snapshot,
    projection: controller.getState().projection,
    diagnostics: layoutResult.diagnostics,
  };
}

function cloneDiagramModel(model: DiagramModel): DiagramModel {
  const nodeGeometry: DiagramModel['layout']['nodeGeometry'] = {};
  for (const [id, geometry] of Object.entries(model.layout.nodeGeometry)) {
    if (!geometry) continue;

    Object.defineProperty(nodeGeometry, id, {
      value: {
        center: { ...geometry.center },
        size: { ...geometry.size },
      },
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }

  const regionGeometry: DiagramModel['layout']['regionGeometry'] = {};
  for (const [id, geometry] of Object.entries(model.layout.regionGeometry)) {
    if (!geometry) continue;

    Object.defineProperty(regionGeometry, id, {
      value: { bounds: { ...geometry.bounds } },
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }

  const edgeRoutes: DiagramModel['layout']['edgeRoutes'] = {};
  for (const [id, route] of Object.entries(model.layout.edgeRoutes)) {
    if (!route) continue;

    const copiedRoute =
      route.mode === 'auto'
        ? {
            mode: 'auto' as const,
            stale: route.stale,
            waypoints: route.waypoints.map((point) => ({ ...point })),
          }
        : {
            mode: 'manual' as const,
            waypoints: route.waypoints.map((point) => ({ ...point })),
          };

    Object.defineProperty(edgeRoutes, id, {
      value: copiedRoute,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }

  return {
    ...model,
    graph: {
      nodes: model.graph.nodes.map((node) => ({ ...node })),
      edges: model.graph.edges.map((edge) => ({ ...edge })),
      regions: model.graph.regions.map((region) => ({
        ...region,
        nodeIds: [...region.nodeIds],
      })),
    },
    layout: {
      nodeGeometry,
      regionGeometry,
      edgeRoutes,
    },
    view: {
      collapsedRegionIds: [...model.view.collapsedRegionIds],
    },
  };
}
