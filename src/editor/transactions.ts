import type {
  DiagramModel,
  DiagramSnapshot,
  EdgeRoute,
  LayoutData,
  NodeGeometry,
} from '../model/types';
import { validateDiagramModel } from '../model/validation';
import type {
  DiagramOperation,
  DiagramTransaction,
  TransactionResult,
} from './contracts';

export function applyDiagramTransaction(
  current: DiagramSnapshot,
  transaction: DiagramTransaction,
): TransactionResult {
  if (
    current.diagramId !== current.model.id ||
    transaction.diagramId !== current.diagramId ||
    !Number.isInteger(current.revision) ||
    current.revision < 0 ||
    !Number.isInteger(transaction.baseRevision)
  ) {
    return { status: 'invalid', errors: ['Transaction identity or revision is invalid.'] };
  }
  if (transaction.baseRevision !== current.revision) {
    return { status: 'conflict', currentRevision: current.revision };
  }
  if (transaction.operations.length === 0) {
    return { status: 'invalid', errors: ['A transaction must contain an operation.'] };
  }

  const initialValidation = validateDiagramModel(current.model);
  if (!initialValidation.ok) {
    return { status: 'invalid', errors: initialValidation.errors };
  }

  const next = cloneModel(current.model);
  for (const operation of transaction.operations) {
    const error = applyOperation(next, operation);
    if (error) {
      return { status: 'invalid', errors: [error] };
    }
  }

  const validation = validateDiagramModel(next);
  if (!validation.ok) {
    return { status: 'invalid', errors: validation.errors };
  }

  if (routingConditionsChanged(current.model, next)) {
    invalidateAutomaticRoutes(next);
  }

  return {
    status: 'applied',
    snapshot: {
      diagramId: current.diagramId,
      revision: current.revision + 1,
      model: next,
    },
  };
}

function applyOperation(
  model: DiagramModel,
  operation: DiagramOperation,
): string | undefined {
  switch (operation.type) {
    case 'add-node':
      model.graph.nodes.push({ ...operation.node });
      setOwnRecordValue(
        model.layout.nodeGeometry,
        operation.node.id,
        cloneNodeGeometry(operation.geometry),
      );
      return;

    case 'delete-node': {
      if (!model.graph.nodes.some((node) => node.id === operation.nodeId)) {
        return `Node "${operation.nodeId}" does not exist.`;
      }
      if (collapsedRegionContainingNode(model, operation.nodeId)) {
        return 'Expand the containing region before editing a hidden node.';
      }
      const removedEdgeIds = model.graph.edges
        .filter(
          (edge) =>
            edge.source === operation.nodeId || edge.target === operation.nodeId,
        )
        .map((edge) => edge.id);
      model.graph.nodes = model.graph.nodes.filter(
        (node) => node.id !== operation.nodeId,
      );
      model.graph.edges = model.graph.edges.filter(
        (edge) =>
          edge.source !== operation.nodeId && edge.target !== operation.nodeId,
      );
      model.graph.regions = model.graph.regions.map((region) => ({
        ...region,
        nodeIds: region.nodeIds.filter((nodeId) => nodeId !== operation.nodeId),
      }));
      delete model.layout.nodeGeometry[operation.nodeId];
      for (const edgeId of removedEdgeIds) {
        delete model.layout.edgeRoutes[edgeId];
      }
      return;
    }

    case 'move-node': {
      const geometry = model.layout.nodeGeometry[operation.nodeId];
      if (!geometry) {
        return `Node "${operation.nodeId}" or its geometry does not exist.`;
      }
      if (collapsedRegionContainingNode(model, operation.nodeId)) {
        return 'Expand the containing region before editing a hidden node.';
      }
      model.layout.nodeGeometry[operation.nodeId] = {
        ...geometry,
        center: { ...operation.center },
      };
      return;
    }

    case 'resize-node': {
      const geometry = model.layout.nodeGeometry[operation.nodeId];
      if (!geometry) {
        return `Node "${operation.nodeId}" or its geometry does not exist.`;
      }
      if (collapsedRegionContainingNode(model, operation.nodeId)) {
        return 'Expand the containing region before editing a hidden node.';
      }
      model.layout.nodeGeometry[operation.nodeId] = {
        ...geometry,
        size: { ...operation.size },
      };
      return;
    }

    case 'add-edge':
      if (
        collapsedRegionContainingNode(model, operation.edge.source) ||
        collapsedRegionContainingNode(model, operation.edge.target)
      ) {
        return 'Expand the containing region before connecting to a hidden node.';
      }
      model.graph.edges.push({ ...operation.edge });
      setOwnRecordValue(
        model.layout.edgeRoutes,
        operation.edge.id,
        cloneRoute(operation.route),
      );
      return;

    case 'delete-edge':
      if (!model.graph.edges.some((edge) => edge.id === operation.edgeId)) {
        return `Edge "${operation.edgeId}" does not exist.`;
      }
      model.graph.edges = model.graph.edges.filter(
        (edge) => edge.id !== operation.edgeId,
      );
      delete model.layout.edgeRoutes[operation.edgeId];
      return;

    case 'set-edge-route': {
      const edge = model.graph.edges.find(
        (entry) => entry.id === operation.edgeId,
      );
      if (!edge) {
        return `Edge "${operation.edgeId}" does not exist.`;
      }
      if (
        collapsedRegionContainingNode(model, edge.source) ||
        collapsedRegionContainingNode(model, edge.target)
      ) {
        return 'Expand the containing region before editing a projected edge route.';
      }
      setOwnRecordValue(
        model.layout.edgeRoutes,
        operation.edgeId,
        cloneRoute(operation.route),
      );
      return;
    }

    case 'set-region-geometry':
      if (!model.graph.regions.some((region) => region.id === operation.regionId)) {
        return `Region "${operation.regionId}" does not exist.`;
      }
      if (regionIsHiddenOrCollapsed(model, operation.regionId)) {
        return 'Expand the region and its ancestors before editing its bounds.';
      }
      Object.defineProperty(model.layout.regionGeometry, operation.regionId, {
        value: { bounds: { ...operation.geometry.bounds } },
        enumerable: true,
        configurable: true,
        writable: true,
      });
      return;

    case 'set-region-membership': {
      if (!model.graph.nodes.some((node) => node.id === operation.nodeId)) {
        return `Node "${operation.nodeId}" does not exist.`;
      }
      if (collapsedRegionContainingNode(model, operation.nodeId)) {
        return 'Expand the containing region before changing hidden membership.';
      }
      if (
        operation.regionId !== undefined &&
        !model.graph.regions.some((region) => region.id === operation.regionId)
      ) {
        return `Region "${operation.regionId}" does not exist.`;
      }
      if (
        operation.regionId !== undefined &&
        regionIsHiddenOrCollapsed(model, operation.regionId)
      ) {
        return 'Expand the target region before changing its membership.';
      }
      model.graph.regions = model.graph.regions.map((region) => ({
        ...region,
        nodeIds: region.nodeIds.filter((nodeId) => nodeId !== operation.nodeId),
      }));
      if (operation.regionId !== undefined) {
        const region = model.graph.regions.find(
          (entry) => entry.id === operation.regionId,
        );
        region?.nodeIds.push(operation.nodeId);
      }
      return;
    }

    case 'set-region-collapsed': {
      if (!model.graph.regions.some((region) => region.id === operation.regionId)) {
        return `Region "${operation.regionId}" does not exist.`;
      }
      const collapsed = new Set(model.view.collapsedRegionIds);
      if (operation.collapsed) {
        collapsed.add(operation.regionId);
      } else {
        collapsed.delete(operation.regionId);
      }
      model.view.collapsedRegionIds = [...collapsed];
      return;
    }
  }
}

function collapsedRegionContainingNode(
  model: DiagramModel,
  nodeId: string,
): string | undefined {
  const directRegion = model.graph.regions.find((region) =>
    region.nodeIds.includes(nodeId),
  );
  const regionById = new Map(
    model.graph.regions.map((region) => [region.id, region]),
  );
  const collapsed = new Set(model.view.collapsedRegionIds);
  let regionId = directRegion?.id;
  let containingCollapsedRegion: string | undefined;

  while (regionId) {
    if (collapsed.has(regionId)) {
      containingCollapsedRegion = regionId;
    }
    regionId = regionById.get(regionId)?.parentId;
  }
  return containingCollapsedRegion;
}

function regionIsHiddenOrCollapsed(
  model: DiagramModel,
  regionId: string,
): boolean {
  const regions = new Map(
    model.graph.regions.map((region) => [region.id, region]),
  );
  const collapsed = new Set(model.view.collapsedRegionIds);
  let current = regions.get(regionId);

  while (current) {
    if (collapsed.has(current.id)) {
      return true;
    }
    current = current.parentId ? regions.get(current.parentId) : undefined;
  }
  return false;
}

function routingConditionsChanged(
  before: DiagramModel,
  after: DiagramModel,
): boolean {
  return (
    !sameNodeDefinitions(before.graph.nodes, after.graph.nodes) ||
    !sameNodeGeometry(before.layout.nodeGeometry, after.layout.nodeGeometry) ||
    !sameRegionDefinitions(before.graph.regions, after.graph.regions) ||
    !sameRegionGeometry(
      before.layout.regionGeometry,
      after.layout.regionGeometry,
    )
  );
}

function sameNodeDefinitions(
  before: DiagramModel['graph']['nodes'],
  after: DiagramModel['graph']['nodes'],
): boolean {
  if (before.length !== after.length) {
    return false;
  }
  const afterById = new Map(after.map((node) => [node.id, node]));
  return before.every((node) => afterById.get(node.id)?.kind === node.kind);
}

function sameNodeGeometry(
  before: DiagramModel['layout']['nodeGeometry'],
  after: DiagramModel['layout']['nodeGeometry'],
): boolean {
  const nodeIds = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const nodeId of nodeIds) {
    const left = Object.prototype.hasOwnProperty.call(before, nodeId)
      ? before[nodeId]
      : undefined;
    const right = Object.prototype.hasOwnProperty.call(after, nodeId)
      ? after[nodeId]
      : undefined;
    if (!left || !right) {
      if (left !== right) {
        return false;
      }
      continue;
    }
    if (
      left.center.x !== right.center.x ||
      left.center.y !== right.center.y ||
      left.size.width !== right.size.width ||
      left.size.height !== right.size.height
    ) {
      return false;
    }
  }
  return true;
}

function sameRegionDefinitions(
  before: DiagramModel['graph']['regions'],
  after: DiagramModel['graph']['regions'],
): boolean {
  if (before.length !== after.length) {
    return false;
  }
  const afterById = new Map(after.map((region) => [region.id, region]));
  return before.every((region) => {
    const other = afterById.get(region.id);
    return (
      other !== undefined &&
      other.parentId === region.parentId &&
      sameStringSet(region.nodeIds, other.nodeIds)
    );
  });
}

function sameStringSet(before: readonly string[], after: readonly string[]): boolean {
  const afterSet = new Set(after);
  return (
    new Set(before).size === afterSet.size &&
    before.every((value) => afterSet.has(value))
  );
}

function sameRegionGeometry(
  before: DiagramModel['layout']['regionGeometry'],
  after: DiagramModel['layout']['regionGeometry'],
): boolean {
  const regionIds = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const regionId of regionIds) {
    const left = Object.prototype.hasOwnProperty.call(before, regionId)
      ? before[regionId]
      : undefined;
    const right = Object.prototype.hasOwnProperty.call(after, regionId)
      ? after[regionId]
      : undefined;
    if (!left || !right) {
      if (left !== right) {
        return false;
      }
      continue;
    }
    if (
      left.bounds.x !== right.bounds.x ||
      left.bounds.y !== right.bounds.y ||
      left.bounds.width !== right.bounds.width ||
      left.bounds.height !== right.bounds.height
    ) {
      return false;
    }
  }
  return true;
}

function invalidateAutomaticRoutes(model: DiagramModel): void {
  for (const [edgeId, route] of Object.entries(model.layout.edgeRoutes)) {
    if (route?.mode === 'auto') {
      Object.defineProperty(model.layout.edgeRoutes, edgeId, {
        value: { mode: 'auto', waypoints: [], stale: true },
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }
}

function cloneModel(model: DiagramModel): DiagramModel {
  const layout: LayoutData = {
    nodeGeometry: Object.fromEntries(
      Object.entries(model.layout.nodeGeometry).map(([id, geometry]) => [
        id,
        geometry ? cloneNodeGeometry(geometry) : geometry,
      ]),
    ),
    regionGeometry: Object.fromEntries(
      Object.entries(model.layout.regionGeometry).map(([id, geometry]) => [
        id,
        geometry ? { bounds: { ...geometry.bounds } } : geometry,
      ]),
    ),
    edgeRoutes: Object.fromEntries(
      Object.entries(model.layout.edgeRoutes).map(([id, route]) => [
        id,
        route ? cloneRoute(route) : route,
      ]),
    ),
  };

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
    layout,
    view: { collapsedRegionIds: [...model.view.collapsedRegionIds] },
  };
}


function setOwnRecordValue<T>(
  record: Partial<Record<string, T>>,
  id: string,
  value: T,
): void {
  Object.defineProperty(record, id, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}
function cloneNodeGeometry(
  geometry: NodeGeometry,
): NodeGeometry {
  return {
    center: { ...geometry.center },
    size: { ...geometry.size },
  };
}

function cloneRoute(route: EdgeRoute): EdgeRoute {
  return {
    ...route,
    waypoints: route.waypoints.map((point) => ({ ...point })),
  };
}
