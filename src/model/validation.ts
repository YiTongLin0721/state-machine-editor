import type {
  DiagramModel,
  Edge,
  EdgeRoute,
  LayoutData,
  Node,
  NodeGeometry,
  Region,
  RegionGeometry,
} from './types';

export interface ValidationOptions {
  requireCompleteLayout?: boolean;
}

export type ValidationResult =
  | { ok: true; model: DiagramModel }
  | { ok: false; errors: string[] };

export function validateDiagramModel(
  value: unknown,
  options: ValidationOptions = {},
): ValidationResult {
  if (!isDiagramModel(value)) {
    return {
      ok: false,
      errors: ['Diagram model has an invalid shape or unsupported schemaVersion.'],
    };
  }

  const errors: string[] = [];
  const { graph, layout, view } = value;
  const nodeIds = collectUniqueIds(graph.nodes, 'Node', errors);
  const edgeIds = collectUniqueIds(graph.edges, 'Edge', errors);
  const regionIds = collectUniqueIds(graph.regions, 'Region', errors);

  if (!isValidId(value.id)) {
    errors.push('Diagram ID must be a non-empty string.');
  }

  for (const edge of graph.edges) {
    if (!nodeIds.has(edge.source)) {
      errors.push(`Edge "${edge.id}" references missing source node "${edge.source}".`);
    }
    if (!nodeIds.has(edge.target)) {
      errors.push(`Edge "${edge.id}" references missing target node "${edge.target}".`);
    }
  }

  const directlyAssignedNodes = new Set<string>();
  const regionById = new Map(graph.regions.map((region) => [region.id, region]));
  for (const region of graph.regions) {
    if (region.parentId !== undefined && !regionIds.has(region.parentId)) {
      errors.push(`Region "${region.id}" references missing parent "${region.parentId}".`);
    }

    const localMembers = new Set<string>();
    for (const nodeId of region.nodeIds) {
      if (!nodeIds.has(nodeId)) {
        errors.push(`Region "${region.id}" references missing node "${nodeId}".`);
      }
      if (localMembers.has(nodeId)) {
        errors.push(`Region "${region.id}" lists node "${nodeId}" more than once.`);
      }
      if (directlyAssignedNodes.has(nodeId)) {
        errors.push(`Node "${nodeId}" is a direct member of more than one region.`);
      }
      localMembers.add(nodeId);
      directlyAssignedNodes.add(nodeId);
    }
  }

  for (const region of graph.regions) {
    const visited = new Set<string>();
    let current: Region | undefined = region;
    while (current?.parentId) {
      if (visited.has(current.id)) {
        errors.push(`Region hierarchy contains a cycle involving "${current.id}".`);
        break;
      }
      visited.add(current.id);
      current = regionById.get(current.parentId);
    }
  }

  validateLayoutKeys(layout.nodeGeometry, nodeIds, 'node geometry', errors);
  validateLayoutKeys(layout.regionGeometry, regionIds, 'region geometry', errors);
  validateLayoutKeys(layout.edgeRoutes, edgeIds, 'edge route', errors);

  for (const [id, geometry] of Object.entries(layout.nodeGeometry)) {
    if (!isValidNodeGeometry(geometry)) {
      errors.push(`Node geometry "${id}" must have finite coordinates and positive dimensions.`);
    }
  }
  for (const [id, geometry] of Object.entries(layout.regionGeometry)) {
    if (!isValidRegionGeometry(geometry)) {
      errors.push(`Region geometry "${id}" must have finite bounds and positive dimensions.`);
    }
  }
  for (const [id, route] of Object.entries(layout.edgeRoutes)) {
    if (!isValidEdgeRoute(route)) {
      errors.push(`Edge route "${id}" has an invalid mode or waypoint.`);
    }
  }

  const collapsedIds = new Set<string>();
  for (const regionId of view.collapsedRegionIds) {
    if (!regionIds.has(regionId)) {
      errors.push(`Collapsed region "${regionId}" does not exist.`);
    }
    if (collapsedIds.has(regionId)) {
      errors.push(`Collapsed region "${regionId}" is listed more than once.`);
    }
    collapsedIds.add(regionId);
  }

  if (options.requireCompleteLayout) {
    for (const id of nodeIds) {
      if (!Object.hasOwn(layout.nodeGeometry, id)) {
        errors.push(`Node "${id}" is missing geometry.`);
      }
    }
    for (const id of regionIds) {
      if (!Object.hasOwn(layout.regionGeometry, id)) {
        errors.push(`Region "${id}" is missing geometry.`);
      }
    }
    for (const id of edgeIds) {
      if (!Object.hasOwn(layout.edgeRoutes, id)) {
        errors.push(`Edge "${id}" is missing a route.`);
      }
    }
  }

  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, model: value };
}

function isDiagramModel(value: unknown): value is DiagramModel {
  if (!isRecord(value) || value.schemaVersion !== 1) {
    return false;
  }
  if (
    typeof value.id !== 'string' ||
    !isRecord(value.graph) ||
    !Array.isArray(value.graph.nodes) ||
    !value.graph.nodes.every(isNode) ||
    !Array.isArray(value.graph.edges) ||
    !value.graph.edges.every(isEdge) ||
    !Array.isArray(value.graph.regions) ||
    !value.graph.regions.every(isRegion) ||
    !isLayoutData(value.layout) ||
    !isRecord(value.view) ||
    !Array.isArray(value.view.collapsedRegionIds) ||
    !value.view.collapsedRegionIds.every((id) => typeof id === 'string')
  ) {
    return false;
  }
  return true;
}

function isNode(value: unknown): value is Node {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.label === 'string' &&
    (value.kind === 'state' || value.kind === 'initial' || value.kind === 'final')
  );
}

function isEdge(value: unknown): value is Edge {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.id === 'string' &&
    typeof value.source === 'string' &&
    typeof value.target === 'string' &&
    optionalString(value, 'label') &&
    optionalString(value, 'guard') &&
    optionalString(value, 'action')
  );
}

function isRegion(value: unknown): value is Region {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.label === 'string' &&
    (value.parentId === undefined || typeof value.parentId === 'string') &&
    Array.isArray(value.nodeIds) &&
    value.nodeIds.every((id) => typeof id === 'string')
  );
}

function isLayoutData(value: unknown): value is LayoutData {
  return (
    isRecord(value) &&
    isRecord(value.nodeGeometry) &&
    isRecord(value.regionGeometry) &&
    isRecord(value.edgeRoutes)
  );
}

function isValidNodeGeometry(value: unknown): value is NodeGeometry {
  return (
    isRecord(value) &&
    isPoint(value.center) &&
    isRecord(value.size) &&
    isPositiveFinite(value.size.width) &&
    isPositiveFinite(value.size.height)
  );
}

function isValidRegionGeometry(value: unknown): value is RegionGeometry {
  return (
    isRecord(value) &&
    isRecord(value.bounds) &&
    isFiniteNumber(value.bounds.x) &&
    isFiniteNumber(value.bounds.y) &&
    isPositiveFinite(value.bounds.width) &&
    isPositiveFinite(value.bounds.height)
  );
}

function isValidEdgeRoute(value: unknown): value is EdgeRoute {
  if (!isRecord(value) || !Array.isArray(value.waypoints) || !value.waypoints.every(isPoint)) {
    return false;
  }
  if (value.mode === 'manual') {
    return true;
  }
  return value.mode === 'auto' && typeof value.stale === 'boolean';
}

function isPoint(value: unknown): value is { x: number; y: number } {
  return (
    isRecord(value) &&
    isFiniteNumber(value.x) &&
    isFiniteNumber(value.y)
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPositiveFinite(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0;
}

function optionalString(value: Record<string, unknown>, key: string): boolean {
  return value[key] === undefined || typeof value[key] === 'string';
}

function isValidId(id: string): boolean {
  return id.trim().length > 0;
}

function collectUniqueIds<T extends { id: string }>(
  entities: T[],
  label: string,
  errors: string[],
): Set<string> {
  const ids = new Set<string>();
  for (const entity of entities) {
    if (!isValidId(entity.id)) {
      errors.push(`${label} ID must be a non-empty string.`);
    }
    if (ids.has(entity.id)) {
      errors.push(`${label} ID "${entity.id}" is duplicated.`);
    }
    ids.add(entity.id);
  }
  return ids;
}

function validateLayoutKeys(
  entries: Record<string, unknown>,
  validIds: Set<string>,
  label: string,
  errors: string[],
): void {
  for (const id of Object.keys(entries)) {
    if (!validIds.has(id)) {
      errors.push(`Unknown ${label} key "${id}".`);
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
