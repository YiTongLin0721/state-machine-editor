import { MarkerType, Position, type Edge, type Node } from '@xyflow/react';
import { transitionPath } from './edgePath';
import type { DiagramSnapshot, Point } from '../model/types';
import { validateDiagramModel } from '../model/validation';
import type { DisplayEdge, DisplayNode, RegionProjection } from '../region/contracts';

export type CanvasNode = Node<Pick<DisplayNode, 'nodeId' | 'regionId' | 'kind' | 'label' | 'shape'> & { sourceHandleHeight?: number }, 'diagram-node'>;
export type CanvasEdge = Edge<Pick<DisplayEdge, 'edgeId' | 'route'> & { path: string; points: Point[] }, 'transition'>;

type FlowResult =
  | { ok: true; nodes: CanvasNode[]; edges: CanvasEdge[] }
  | { ok: false; errors: string[] };

export function adaptDiagramToFlow(
  snapshot: DiagramSnapshot,
  projection: RegionProjection,
  preview?: { displayId: string; center: Point },
  routePreview?: { displayId: string; waypoints: Point[] },
): FlowResult {
  if (
    snapshot.diagramId !== snapshot.model.id ||
    projection.diagramId !== snapshot.diagramId ||
    projection.revision !== snapshot.revision
  ) {
    return { ok: false, errors: ['The diagram projection does not match the current snapshot.'] };
  }

  const validation = validateDiagramModel(snapshot.model, { requireCompleteLayout: true });
  if (!validation.ok) {
    return validation;
  }

  const handleCenter = (node: DisplayNode) =>
    node.nodeId !== undefined && node.kind !== 'collapsed-region' && preview?.displayId === node.id
      ? preview.center
      : node.geometry.center;
  const targetPositions = new Set(projection.nodes
    .filter(({ nodeId, kind, geometry }) => nodeId !== undefined && kind !== 'collapsed-region' && geometry?.center && geometry?.size)
    .map((node) => {
      const { x, y } = handleCenter(node);
      return JSON.stringify([x - node.geometry.size.width / 2, y]);
    }));
  const displayNodes = new Map<string, DisplayNode>();
  const nodes: CanvasNode[] = [];
  for (const node of projection.nodes) {
    const { id, nodeId, regionId, kind, label, shape, geometry } = node;
    if (
      !Number.isFinite(geometry?.center?.x) ||
      !Number.isFinite(geometry?.center?.y) ||
      !Number.isFinite(geometry?.size?.width) ||
      !Number.isFinite(geometry?.size?.height) ||
      geometry.size.width <= 0 ||
      geometry.size.height <= 0
    ) {
      return { ok: false, errors: [`Display node "${id}" has missing or invalid geometry.`] };
    }
    const editable = nodeId !== undefined && kind !== 'collapsed-region';
    const center = handleCenter(node);
    // When the next state's target covers this source, move just that source.
    const sourceHandleHeight = editable && targetPositions.has(
      JSON.stringify([center.x + geometry.size.width / 2, center.y]),
    ) ? 0.75 : undefined;
    displayNodes.set(id, { ...node, geometry: { ...geometry, center } });
    nodes.push({
      id,
      type: 'diagram-node',
      data: { nodeId, regionId, kind, label, shape, sourceHandleHeight },
      position: { ...center },
      origin: [0.5, 0.5],
      ...geometry.size,
      handles: [
        { type: 'source', position: Position.Right, x: geometry.size.width, y: geometry.size.height * (sourceHandleHeight ?? 0.5) },
        { type: 'target', position: Position.Left, x: 0, y: geometry.size.height / 2 },
      ],
      ariaLabel: kind === 'collapsed-region' ? `Collapsed region: ${label}` : label,
      draggable: editable,
      connectable: editable,
      selectable: false,
      deletable: editable,
    });
  }

  const labels = new Map(snapshot.model.graph.edges.map((edge) => [edge.id, edge.label]));
  const parallelCounts = new Map<string, number>();
  const edges: CanvasEdge[] = [];
  for (const edge of projection.edges) {
    const { id, edgeId, source, target, route } = edge;
    const sourceNode = displayNodes.get(source);
    const targetNode = displayNodes.get(target);
    if (!sourceNode || !targetNode) {
      return { ok: false, errors: [`Display edge "${id}" has a missing endpoint.`] };
    }
    const pair = JSON.stringify([source, target]);
    const parallelIndex = parallelCounts.get(pair) ?? 0;
    parallelCounts.set(pair, parallelIndex + 1);
    const editable = sourceNode.kind !== 'collapsed-region' && targetNode.kind !== 'collapsed-region';
    const copiedRoute = { ...route, waypoints: route.waypoints.map((point) => ({ ...point })) };
    const displayRoute = editable && routePreview?.displayId === id
      ? { mode: 'manual' as const, waypoints: routePreview.waypoints }
      : copiedRoute;
    edges.push({
      id,
      source,
      target,
      type: 'transition',
      data: {
        edgeId,
        route: copiedRoute,
        ...transitionPath(sourceNode, targetNode, displayRoute, parallelIndex),
      },
      ariaLabel: labels.get(edgeId) || edgeId,
      markerEnd: { type: MarkerType.ArrowClosed },
      selectable: false,
      deletable: editable,
      reconnectable: false,
    });
  }

  return { ok: true, nodes, edges };
}
