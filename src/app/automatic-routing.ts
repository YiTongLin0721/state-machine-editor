import {
  runAutomaticEdgeRouter,
  type AutomaticRouterRunResult,
  type RouteInput,
} from '../layout';
import { isZeroLengthRoute } from '../editor/edgePath';
import type { DiagramSnapshot, EdgeId } from '../model/types';
import type { DiagramController } from '../controller/diagram-controller';

export type RoutingStatus =
  | { kind: 'idle' }
  | { kind: 'routing' }
  | {
    kind: 'finished';
    failedEdges: EdgeId[];
    errors: string[];
    diagnostics: AutomaticRouterRunResult['diagnostics'];
    coordinateDiagnostics: AutomaticRouterRunResult['coordinateDiagnostics'];
  };

type RunRouter = (input: RouteInput) =>
  AutomaticRouterRunResult | Promise<AutomaticRouterRunResult>;

export function pendingEdges(snapshot: DiagramSnapshot): EdgeId[] {
  const { graph, layout } = snapshot.model;
  return graph.edges.filter(({ id }) => {
    const route = Object.hasOwn(layout.edgeRoutes, id) ? layout.edgeRoutes[id] : undefined;
    return !route || (route.mode === 'auto' && route.stale);
  }).map(({ id }) => id);
}

export class AutomaticRouting {
  private generation = 0;

  constructor(
    private readonly controller: DiagramController,
    private readonly report: (status: RoutingStatus) => void,
    private readonly runRouter: RunRouter = runAutomaticEdgeRouter,
  ) {}

  cancel(): void {
    this.generation += 1;
  }

  async request(): Promise<void> {
    const generation = ++this.generation;
    const snapshot = this.controller.getState().snapshot;
    const edgeIds = pendingEdges(snapshot);
    if (edgeIds.length === 0) {
      this.report({ kind: 'idle' });
      return;
    }

    const isLatest = () => generation === this.generation;
    const isCurrent = () => isLatest() && this.controller.getState().snapshot === snapshot;
    this.report({ kind: 'routing' });

    let result: AutomaticRouterRunResult;
    try {
      result = await this.runRouter({
        diagramId: snapshot.diagramId,
        revision: snapshot.revision,
        graph: snapshot.model.graph,
        layout: snapshot.model.layout,
        edgeIds,
      });
    } catch (error) {
      if (isCurrent()) {
        this.report({
          kind: 'finished',
          failedEdges: edgeIds,
          errors: [error instanceof Error ? error.message : String(error)],
          diagnostics: [],
          coordinateDiagnostics: [],
        });
      }
      return;
    }

    if (!isCurrent()) {
      return;
    }

    const errors: string[] = [];
    let failedEdges = edgeIds;
    if (result.diagramId !== snapshot.diagramId || result.baseRevision !== snapshot.revision) {
      errors.push('The automatic router returned a result for a different diagram or revision.');
    } else {
      const { graph, layout } = snapshot.model;
      const targetEdges = new Map(graph.edges.filter(({ id }) => edgeIds.includes(id)).map((edge) => [edge.id, edge]));
      const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
      const routes = Object.fromEntries(Object.entries(result.routes).filter(([id, route]) => {
        const edge = targetEdges.get(id);
        if (!edge || route?.mode !== 'auto' || route.stale !== false ||
          !Array.isArray(route.waypoints) || !route.waypoints.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))) {
          return false;
        }
        const source = nodes.get(edge.source);
        const target = nodes.get(edge.target);
        const sourceGeometry = layout.nodeGeometry[edge.source];
        const targetGeometry = layout.nodeGeometry[edge.target];
        if (edge.source !== edge.target && source && target && sourceGeometry && targetGeometry &&
          isZeroLengthRoute(
            { kind: source.kind, geometry: sourceGeometry },
            { kind: target.kind, geometry: targetGeometry },
            route.waypoints,
          )) {
          errors.push(`The automatic router returned a zero-length route for edge "${id}".`);
          return false;
        }
        return true;
      }));
      if (Object.keys(routes).length > 0) {
        const applied = this.controller.applyAutomaticRoutes({ ...result, routes });
        if (applied.status === 'applied') {
          failedEdges = edgeIds.filter((id) => !Object.hasOwn(routes, id));
        } else if (applied.status === 'invalid') {
          errors.push(...applied.errors);
        }
      }
    }

    if (isLatest()) {
      this.report({
        kind: 'finished',
        failedEdges,
        errors,
        diagnostics: result.diagnostics,
        coordinateDiagnostics: result.coordinateDiagnostics,
      });
    }
  }
}
