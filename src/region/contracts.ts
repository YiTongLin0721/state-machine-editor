import type {
  DiagramId,
  DiagramSnapshot,
  EdgeId,
  EdgeRoute,
  NodeId,
  NodeKind,
  NodeGeometry,
  Point,
  Rect,
  Region,
  RegionId,
} from '../model/types';
import { validateDiagramModel } from '../model/validation';

export type DisplayNodeId = `node:${string}` | `region:${string}`;
export type DisplayEdgeId = `edge:${string}`;

export interface DisplayNode {
  id: DisplayNodeId;
  kind: NodeKind | 'collapsed-region';
  label: string;
  nodeId?: NodeId;
  regionId?: RegionId;
  geometry: NodeGeometry;
  shape: 'rectangle' | 'ellipse';
  sourceNodeIds: NodeId[];
}

export interface DisplayRegion {
  regionId: RegionId;
  bounds: Rect;
  parentId?: RegionId;
}

export interface DisplayEdge {
  id: DisplayEdgeId;
  edgeId: EdgeId;
  source: DisplayNodeId;
  target: DisplayNodeId;
  route: EdgeRoute;
}

export interface RegionProjection {
  diagramId: DiagramId;
  revision: number;
  nodes: DisplayNode[];
  edges: DisplayEdge[];
  expandedRegions: DisplayRegion[];
}

export type ProjectionResult =
  | { ok: true; projection: RegionProjection }
  | { ok: false; errors: string[] };

export const COLLAPSED_REGION_DIAMETER = 56;

export function projectDiagram(snapshot: DiagramSnapshot): ProjectionResult {
  if (
    snapshot.diagramId !== snapshot.model.id ||
    !Number.isInteger(snapshot.revision) ||
    snapshot.revision < 0
  ) {
    return { ok: false, errors: ['Snapshot identity or revision is invalid.'] };
  }

  const validation = validateDiagramModel(snapshot.model, {
    requireCompleteLayout: true,
  });
  if (!validation.ok) {
    return validation;
  }

  const { graph, layout, view } = snapshot.model;
  const regionById = new Map(graph.regions.map((region) => [region.id, region]));
  const directRegionByNode = new Map<NodeId, RegionId>();

  for (const region of graph.regions) {
    for (const nodeId of region.nodeIds) {
      directRegionByNode.set(nodeId, region.id);
    }
  }

  const collapsed = new Set(view.collapsedRegionIds);
  const visibleCollapsedRegionIds = view.collapsedRegionIds.filter(
    (regionId) => !hasCollapsedAncestor(regionId, regionById, collapsed),
  );
  const displayIdByNode = new Map<NodeId, DisplayNodeId>();

  for (const node of graph.nodes) {
    const collapsedAncestor = getVisibleCollapsedAncestor(
      node.id,
      directRegionByNode,
      regionById,
      collapsed,
    );
    displayIdByNode.set(
      node.id,
      collapsedAncestor
        ? regionDisplayId(collapsedAncestor)
        : nodeDisplayId(node.id),
    );
  }

  const nodes: DisplayNode[] = [];
  for (const node of graph.nodes) {
    if (displayIdByNode.get(node.id) !== nodeDisplayId(node.id)) {
      continue;
    }

    nodes.push({
      id: nodeDisplayId(node.id),
      kind: node.kind,
      label: node.label,
      nodeId: node.id,
      geometry: cloneNodeGeometry(layout.nodeGeometry[node.id]!),
      shape: shapeForNodeKind(node.kind),
      sourceNodeIds: [node.id],
    });
  }

  for (const regionId of visibleCollapsedRegionIds) {
    const region = regionById.get(regionId)!;
    const bounds = layout.regionGeometry[regionId]!.bounds;
    const center = {
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
    };

    nodes.push({
      id: regionDisplayId(regionId),
      kind: 'collapsed-region',
      label: region.label,
      regionId,
      geometry: {
        center,
        size: {
          width: COLLAPSED_REGION_DIAMETER,
          height: COLLAPSED_REGION_DIAMETER,
        },
      },
      shape: 'ellipse',
      sourceNodeIds: collectDescendantNodeIds(regionId, graph.regions),
    });
  }

  const edges: DisplayEdge[] = [];
  for (const edge of graph.edges) {
    const source = displayIdByNode.get(edge.source)!;
    const target = displayIdByNode.get(edge.target)!;

    if (source === target && source.startsWith('region:')) {
      continue;
    }

    const touchesCollapsedRegion =
      source.startsWith('region:') || target.startsWith('region:');
    const originalRoute = layout.edgeRoutes[edge.id]!;

    edges.push({
      id: edgeDisplayId(edge.id),
      edgeId: edge.id,
      source,
      target,
      route: touchesCollapsedRegion
        ? { mode: 'auto', waypoints: [], stale: true }
        : cloneRoute(originalRoute),
    });
  }

  const expandedRegions = graph.regions
    .filter(
      (region) =>
        !collapsed.has(region.id) &&
        !hasCollapsedAncestor(region.id, regionById, collapsed),
    )
    .map((region) => ({
      regionId: region.id,
      bounds: { ...layout.regionGeometry[region.id]!.bounds },
      parentId: region.parentId,
    }));

  return {
    ok: true,
    projection: {
      diagramId: snapshot.diagramId,
      revision: snapshot.revision,
      nodes,
      edges,
      expandedRegions,
    },
  };
}

export function nodeDisplayId(nodeId: NodeId): DisplayNodeId {
  return `node:${nodeId}`;
}

export function regionDisplayId(regionId: RegionId): DisplayNodeId {
  return `region:${regionId}`;
}

export function edgeDisplayId(edgeId: EdgeId): DisplayEdgeId {
  return `edge:${edgeId}`;
}

function shapeForNodeKind(kind: NodeKind): 'rectangle' | 'ellipse' {
  return kind === 'state' ? 'rectangle' : 'ellipse';
}

function hasCollapsedAncestor(
  regionId: RegionId,
  regionById: Map<RegionId, Region>,
  collapsed: Set<RegionId>,
): boolean {
  let parentId = regionById.get(regionId)?.parentId;
  while (parentId) {
    if (collapsed.has(parentId)) {
      return true;
    }
    parentId = regionById.get(parentId)?.parentId;
  }
  return false;
}

function getVisibleCollapsedAncestor(
  nodeId: NodeId,
  directRegionByNode: Map<NodeId, RegionId>,
  regionById: Map<RegionId, Region>,
  collapsed: Set<RegionId>,
): RegionId | undefined {
  let regionId = directRegionByNode.get(nodeId);
  let visibleCollapsed: RegionId | undefined;

  while (regionId) {
    if (collapsed.has(regionId)) {
      visibleCollapsed = regionId;
    }
    regionId = regionById.get(regionId)?.parentId;
  }

  return visibleCollapsed;
}

function collectDescendantNodeIds(
  regionId: RegionId,
  regions: DiagramSnapshot['model']['graph']['regions'],
): NodeId[] {
  const descendantRegionIds = new Set<RegionId>([regionId]);
  let changed = true;

  while (changed) {
    changed = false;
    for (const region of regions) {
      if (
        region.parentId &&
        descendantRegionIds.has(region.parentId) &&
        !descendantRegionIds.has(region.id)
      ) {
        descendantRegionIds.add(region.id);
        changed = true;
      }
    }
  }

  return regions
    .filter((region) => descendantRegionIds.has(region.id))
    .flatMap((region) => region.nodeIds);
}

function cloneNodeGeometry(geometry: NodeGeometry): NodeGeometry {
  return {
    center: { ...geometry.center },
    size: { ...geometry.size },
  };
}

function cloneRoute(route: EdgeRoute): EdgeRoute {
  return {
    ...route,
    waypoints: route.waypoints.map((point: Point) => ({ ...point })),
  };
}
