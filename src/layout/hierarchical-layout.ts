import type {
  AutomaticEdgeRouter,
  InitialLayout,
  LayoutInput,
  LayoutResult,
  RouteInput,
  RouteResult,
} from './contracts';
import type {
  CrossingReductionResult,
  LayerAssignmentResult,
} from './algorithm-types';
import type {
  FlatLayoutOptions,
} from './flat-layout';
import { layoutFlatGraph, layoutFlatGraphGeometry, routeAutomaticEdges } from './flat-layout';
import type {
  CoordinateDiagnostic,
  CoordinateDiagnosticCode,
} from './coordinate-assignment';
import { validateDiagramModel } from '../model/validation';
import type {
  DiagramGraph,
  Edge,
  EdgeId,
  Node,
  NodeGeometry,
  NodeId,
  Point,
  Rect,
  Region,
  RegionGeometry,
  RegionId,
  Size,
} from '../model/types';

const INTERNAL_DIAGRAM_ID = '__layout_engine_validation__';
const DEFAULT_REGION_PADDING = 24;
const DEFAULT_REGION_GAP = 48;
const DEFAULT_MIN_REGION_SIZE: Size = { width: 160, height: 120 };
const GEOMETRY_EPSILON = 1e-8;

export interface HierarchicalLayoutOptions extends FlatLayoutOptions {
  readonly regionPadding?: number;
  readonly regionGap?: number;
  readonly minRegionSize?: Size;
}

export type LayoutEngineDiagnosticSeverity = 'warning' | 'error';

export type LayoutEngineDiagnosticCode =
  | 'fixed-geometry-conflict'
  | 'fixed-region-bounds-overflow'
  | 'fixed-region-overlap'
  | 'generated-node-overlap'
  | 'generated-region-overlap'
  | 'generated-node-region-overlap'
  | 'fixed-node-overlap'
  | 'fixed-layer-order-conflict'
  | 'fixed-geometry-collision'
  | 'generated-node-shifted'
  | 'region-layout-unsupported'
  | 'invalid-node-geometry'
  | 'invalid-region-geometry'
  | 'missing-node-geometry'
  | 'missing-region-geometry'
  | 'route-failed'
  | 'invalid-model';

export interface LayoutEngineDiagnostic {
  readonly severity: LayoutEngineDiagnosticSeverity;
  readonly code: LayoutEngineDiagnosticCode;
  readonly stage: 'validation' | 'coordinates' | 'regions' | 'routing';
  readonly message: string;
  readonly entityIds: readonly string[];
}

export interface CompositeEdgeMapping {
  readonly internalEdgeId: EdgeId;
  readonly originalEdgeId: EdgeId;
  readonly sourceUnitId: NodeId;
  readonly targetUnitId: NodeId;
  readonly scopeRegionId?: RegionId;
}

export interface LayoutScopeResult {
  readonly scopeRegionId?: RegionId;
  readonly crossingReduction: CrossingReductionResult;
  readonly layerAssignment: LayerAssignmentResult;
  readonly nodeCount: number;
  readonly edgeCount: number;
}

export interface LayoutEngineResult extends LayoutResult {
  readonly algorithm: 'flat' | 'hierarchical';
  readonly diagnostics: readonly LayoutEngineDiagnostic[];
  readonly edgeMappings: readonly CompositeEdgeMapping[];
  readonly scopes: readonly LayoutScopeResult[];
}

export interface AutomaticRouterRunResult extends RouteResult {
  readonly diagnostics: readonly LayoutEngineDiagnostic[];
  readonly coordinateDiagnostics: readonly CoordinateDiagnostic[];
}

export class LayoutExecutionError extends Error {
  readonly diagnostics: readonly LayoutEngineDiagnostic[];

  constructor(diagnostics: readonly LayoutEngineDiagnostic[]) {
    super(diagnostics.map((diagnostic) => diagnostic.message).join('\n'));
    this.name = 'LayoutExecutionError';
    this.diagnostics = [...diagnostics];
  }
}

interface RegionTreeNode {
  readonly region: Region;
  readonly children: RegionId[];
  readonly descendantNodeIds: Set<NodeId>;
  readonly subtreeRegionIds: Set<RegionId>;
}

interface RegionForest {
  readonly nodes: ReadonlyMap<RegionId, RegionTreeNode>;
  readonly roots: readonly RegionId[];
  readonly postorder: readonly RegionId[];
  readonly directlyAssignedRegionByNode: ReadonlyMap<NodeId, RegionId>;
}

interface RegionAnchorIndex {
  readonly hasAnchor: ReadonlySet<RegionId>;
  readonly hasDescendantAnchor: ReadonlySet<RegionId>;
}

interface MutableLayoutState {
  readonly allNodeGeometry: Map<NodeId, NodeGeometry>;
  readonly generatedNodeGeometry: Map<NodeId, NodeGeometry>;
  readonly allRegionGeometry: Map<RegionId, RegionGeometry>;
  readonly generatedRegionGeometry: Map<RegionId, RegionGeometry>;
  readonly diagnostics: LayoutEngineDiagnostic[];
  readonly edgeMappings: CompositeEdgeMapping[];
  readonly scopes: LayoutScopeResult[];
  readonly mappedEdgeIds: Set<EdgeId>;
}

interface RegionMemberBounds {
  readonly id: string;
  readonly bounds: Rect;
}

export function runInitialLayout(
  input: LayoutInput,
  options: HierarchicalLayoutOptions = {},
): LayoutEngineResult {
  validateLayoutInput(input);
  validateOptions(options);

  if (input.graph.regions.length === 0) {
    const flat = layoutFlatGraph(input, options);
    return {
      algorithm: 'flat',
      nodeGeometry: flat.nodeGeometry,
      regionGeometry: flat.regionGeometry,
      edgeRoutes: flat.edgeRoutes,
      diagnostics: [
        ...flat.diagnostics.coordinates.map((diagnostic) =>
          toCoordinateDiagnostic(diagnostic.code, diagnostic.message, diagnostic.entityIds),
        ),
        ...flat.diagnostics.routing.map((diagnostic) => ({
          severity: 'error' as const,
          code: 'route-failed' as const,
          stage: 'routing' as const,
          message: diagnostic.message,
          entityIds: [diagnostic.edgeId],
        })),
      ],
      edgeMappings: [],
      scopes: [
        {
          crossingReduction: flat.crossingReduction,
          layerAssignment: flat.layerAssignment,
          nodeCount: input.graph.nodes.length,
          edgeCount: input.graph.edges.length,
        },
      ],
    };
  }

  return runHierarchicalLayout(input, options);
}

export function createInitialLayout(
  options: HierarchicalLayoutOptions = {},
): InitialLayout {
  validateOptions(options);
  return (input) => {
    const result = runInitialLayout(input, options);
    const failures = result.diagnostics.filter(
      (diagnostic) => diagnostic.severity === 'error',
    );
    if (failures.length > 0) {
      throw new LayoutExecutionError(failures);
    }
    return {
      nodeGeometry: result.nodeGeometry,
      regionGeometry: result.regionGeometry,
      edgeRoutes: result.edgeRoutes,
    };
  };
}

export const initialLayout = createInitialLayout();

export function runAutomaticEdgeRouter(
  input: RouteInput,
  options: HierarchicalLayoutOptions = {},
): AutomaticRouterRunResult {
  validateOptions(options);
  validateGraphAndLayout(input.graph, input.layout);
  const routing = routeAutomaticEdges(input, {
    ...options,
    useDummyWaypoints: input.graph.regions.length === 0,
  });
  return {
    diagramId: routing.diagramId,
    baseRevision: routing.baseRevision,
    routes: routing.routes,
    diagnostics: routing.diagnostics.map((diagnostic) => ({
      severity: 'error',
      code: 'route-failed',
      stage: 'routing',
      message: diagnostic.message,
      entityIds: [diagnostic.edgeId],
    })),
    coordinateDiagnostics: routing.coordinateDiagnostics,
  };
}

export function createAutomaticEdgeRouter(
  options: HierarchicalLayoutOptions = {},
): AutomaticEdgeRouter {
  validateOptions(options);
  return (input): RouteResult => {
    const result = runAutomaticEdgeRouter(input, options);
    return {
      diagramId: result.diagramId,
      baseRevision: result.baseRevision,
      routes: result.routes,
    };
  };
}

export const automaticEdgeRouter = createAutomaticEdgeRouter();

function runHierarchicalLayout(
  input: LayoutInput,
  options: HierarchicalLayoutOptions,
): LayoutEngineResult {
  const forest = createRegionForest(input.graph);
  const anchors = createRegionAnchorIndex(input, forest);
  const state = createState(input);
  const reservedIds = new Set<string>([
    ...input.graph.nodes.map((node) => node.id),
    ...input.graph.edges.map((edge) => edge.id),
    ...input.graph.regions.map((region) => region.id),
  ]);
  const proxyIdByRegion = new Map<RegionId, NodeId>();
  const regionByProxyId = new Map<NodeId, RegionId>();
  for (const regionId of [...forest.nodes.keys()].sort(compareIds)) {
    const proxyId = allocateInternalId('region-proxy', regionId, reservedIds);
    proxyIdByRegion.set(regionId, proxyId);
    regionByProxyId.set(proxyId, regionId);
  }

  for (const regionId of forest.postorder) {
    const regionNode = forest.nodes.get(regionId)!;
    layoutScope(
      input,
      options,
      forest,
      anchors,
      state,
      proxyIdByRegion,
      regionByProxyId,
      reservedIds,
      regionId,
      regionNode.region.nodeIds,
      regionNode.children,
    );
  }

  const rootNodeIds = input.graph.nodes
    .map((node) => node.id)
    .filter((nodeId) => !forest.directlyAssignedRegionByNode.has(nodeId))
    .sort(compareIds);
  layoutScope(
    input,
    options,
    forest,
    anchors,
    state,
    proxyIdByRegion,
    regionByProxyId,
    reservedIds,
    undefined,
    rootNodeIds,
    forest.roots,
  );

  const originalEdgeIds = new Set(input.graph.edges.map((edge) => edge.id));
  if (
    state.mappedEdgeIds.size !== originalEdgeIds.size ||
    [...originalEdgeIds].some((edgeId) => !state.mappedEdgeIds.has(edgeId))
  ) {
    const unmapped = [...originalEdgeIds].filter(
      (edgeId) => !state.mappedEdgeIds.has(edgeId),
    );
    state.diagnostics.push({
      severity: 'error',
      code: 'invalid-model',
      stage: 'validation',
      message: `Hierarchical preprocessing did not map every canonical edge: ${unmapped.join(', ')}.`,
      entityIds: unmapped,
    });
  }

  for (const node of input.graph.nodes) {
    if (!state.allNodeGeometry.has(node.id)) {
      addDiagnostic(
        state.diagnostics,
        'error',
        'missing-node-geometry',
        'coordinates',
        `No geometry was generated for node "${node.id}".`,
        [node.id],
      );
    }
  }
  for (const region of input.graph.regions) {
    if (!state.allRegionGeometry.has(region.id)) {
      addDiagnostic(
        state.diagnostics,
        'error',
        'missing-region-geometry',
        'regions',
        `No bounds were generated for region "${region.id}".`,
        [region.id],
      );
    }
  }

  diagnoseGlobalGeometry(input, forest, anchors, state);
  const geometryValid = validateComputedGeometry(input, state);
  const missingNodeGeometry = input.graph.nodes.some(
    (node) => !state.allNodeGeometry.has(node.id),
  );
  const missingRegionGeometry = input.graph.regions.some(
    (region) => !state.allRegionGeometry.has(region.id),
  );
  let generatedRoutes: LayoutResult['edgeRoutes'] = {};
  if (!missingNodeGeometry && !missingRegionGeometry && geometryValid) {
    const finalLayoutInput: LayoutInput = {
      graph: input.graph,
      existingLayout: {
        nodeGeometry: mergeRecords(
          input.existingLayout.nodeGeometry,
          state.generatedNodeGeometry,
        ),
        regionGeometry: mergeRecords(
          input.existingLayout.regionGeometry,
          state.generatedRegionGeometry,
        ),
        edgeRoutes: input.existingLayout.edgeRoutes,
      },
      nodeSizes: input.nodeSizes,
    };
    const missingEdgeIds = input.graph.edges
      .filter(
        (edge) => !Object.hasOwn(input.existingLayout.edgeRoutes, edge.id),
      )
      .map((edge) => edge.id);
    const routed = layoutFlatGraph(finalLayoutInput, {
      ...options,
      useDummyWaypoints: false,
    });
    generatedRoutes = routed.edgeRoutes;
    state.diagnostics.push(
      ...routed.diagnostics.routing.map((diagnostic) => ({
        severity: 'error' as const,
        code: 'route-failed' as const,
        stage: 'routing' as const,
        message: diagnostic.message,
        entityIds: [diagnostic.edgeId],
      })),
    );
    for (const edgeId of missingEdgeIds) {
      if (!Object.hasOwn(routed.edgeRoutes, edgeId)) {
        addDiagnostic(
          state.diagnostics,
          'error',
          'route-failed',
          'routing',
          `No route was generated for missing edge "${edgeId}".`,
          [edgeId],
        );
      }
    }
  }

  return {
    algorithm: 'hierarchical',
    nodeGeometry: mapToRecord(state.generatedNodeGeometry),
    regionGeometry: mapToRecord(state.generatedRegionGeometry),
    edgeRoutes: generatedRoutes,
    diagnostics: state.diagnostics,
    edgeMappings: [...state.edgeMappings].sort(
      (left, right) =>
        compareIds(left.originalEdgeId, right.originalEdgeId) ||
        compareIds(left.scopeRegionId ?? '', right.scopeRegionId ?? ''),
    ),
    scopes: state.scopes,
  };
}

function layoutScope(
  input: LayoutInput,
  options: HierarchicalLayoutOptions,
  forest: RegionForest,
  anchors: RegionAnchorIndex,
  state: MutableLayoutState,
  proxyIdByRegion: ReadonlyMap<RegionId, NodeId>,
  regionByProxyId: ReadonlyMap<NodeId, RegionId>,
  reservedIds: Set<string>,
  scopeRegionId: RegionId | undefined,
  directNodeIds: readonly NodeId[],
  childRegionIds: readonly RegionId[],
): void {
  const nodeById = new Map(input.graph.nodes.map((node) => [node.id, node]));
  const directUnits = new Map<NodeId, NodeId>();
  for (const nodeId of directNodeIds) {
    directUnits.set(nodeId, nodeId);
  }
  for (const childRegionId of childRegionIds) {
    const proxyId = proxyIdByRegion.get(childRegionId)!;
    for (const nodeId of forest.nodes.get(childRegionId)!.descendantNodeIds) {
      directUnits.set(nodeId, proxyId);
    }
  }

  const nodes: Node[] = directNodeIds
    .map((nodeId) => nodeById.get(nodeId)!)
    .sort((left, right) => compareIds(left.id, right.id))
    .map((node) => ({ ...node }));
  const nodeSizes = new Map<NodeId, Size>();
  for (const nodeId of directNodeIds) {
    nodeSizes.set(nodeId, { ...input.nodeSizes[nodeId]! });
  }
  const fixedGeometry = new Map<NodeId, NodeGeometry>();
  for (const nodeId of directNodeIds) {
    const saved = getOwn(input.existingLayout.nodeGeometry, nodeId);
    if (saved) {
      fixedGeometry.set(nodeId, cloneNodeGeometry(saved));
    }
  }

  const proxyAliases = new Map<NodeId, RegionId>();
  for (const childRegionId of [...childRegionIds].sort(compareIds)) {
    const proxyId = proxyIdByRegion.get(childRegionId)!;
    const region = forest.nodes.get(childRegionId)!.region;
    const bounds = state.allRegionGeometry.get(childRegionId)?.bounds;
    if (!bounds) {
      throw new LayoutExecutionError([
        createDiagnostic(
          'error',
          'missing-region-geometry',
          'regions',
          `Child region "${childRegionId}" has no bounds before its parent layout.`,
          [childRegionId],
        ),
      ]);
    }
    nodes.push({
      id: proxyId,
      label: region.label,
      kind: 'state',
    });
    nodeSizes.set(proxyId, {
      width: bounds.width,
      height: bounds.height,
    });
    proxyAliases.set(proxyId, childRegionId);
    const hasAnchor = anchors.hasAnchor.has(childRegionId);
    if (hasAnchor) {
      fixedGeometry.set(proxyId, {
        center: rectCenter(bounds),
        size: { width: bounds.width, height: bounds.height },
      });
    }
  }

  const edges: Edge[] = [];
  for (const edge of input.graph.edges) {
    const sourceUnitId = directUnits.get(edge.source);
    const targetUnitId = directUnits.get(edge.target);
    if (!sourceUnitId || !targetUnitId) {
      continue;
    }
    if (
      sourceUnitId === targetUnitId &&
      (edge.source !== edge.target ||
        proxyAliases.has(sourceUnitId))
    ) {
      continue;
    }

    if (state.mappedEdgeIds.has(edge.id)) {
      throw new LayoutExecutionError([
        createDiagnostic(
          'error',
          'invalid-model',
          'validation',
          `Canonical edge "${edge.id}" was mapped at more than one hierarchy level.`,
          [edge.id],
        ),
      ]);
    }

    const internalEdgeId = allocateInternalId(
      'composite-edge',
      `${scopeRegionId ?? 'root'}:${edge.id}`,
      reservedIds,
    );
    edges.push({
      ...edge,
      id: internalEdgeId,
      source: sourceUnitId,
      target: targetUnitId,
    });
    state.mappedEdgeIds.add(edge.id);
    state.edgeMappings.push({
      internalEdgeId,
      originalEdgeId: edge.id,
      sourceUnitId,
      targetUnitId,
      ...(scopeRegionId === undefined ? {} : { scopeRegionId }),
    });
  }

  const localGraph: DiagramGraph = {
    nodes,
    edges,
    regions: [],
  };
  const scopeHasChildRegions = childRegionIds.length > 0;
  const regionGap = options.regionGap ?? DEFAULT_REGION_GAP;
  const localOptions: FlatLayoutOptions = {
    ...options,
    ...(scopeHasChildRegions
      ? {
          nodeGap: Math.max(options.nodeGap ?? 48, regionGap),
          layerGap: Math.max(options.layerGap ?? 80, regionGap),
        }
      : {}),
  };
  const flatInput: LayoutInput = {
    graph: localGraph,
    existingLayout: {
      nodeGeometry: mapToRecord(fixedGeometry),
      regionGeometry: {},
      edgeRoutes: {},
    },
    nodeSizes: Object.fromEntries(nodeSizes) as Record<NodeId, Size>,
  };
  const flat = layoutFlatGraphGeometry(flatInput, localOptions);
  for (const diagnostic of flat.coordinates.diagnostics) {
    const entityIds = diagnostic.entityIds.map(
      (entityId) => regionByProxyId.get(entityId) ?? entityId,
    );
    state.diagnostics.push(
      toCoordinateDiagnostic(
        diagnostic.code,
        diagnostic.message,
        entityIds,
        scopeRegionId,
      ),
    );
  }

  for (const nodeId of directNodeIds) {
    const geometry = flat.coordinates.allNodeGeometry.get(nodeId);
    if (!geometry) {
      addDiagnostic(
        state.diagnostics,
        'error',
        'missing-node-geometry',
        'coordinates',
        `Flat scope did not produce geometry for node "${nodeId}".`,
        [nodeId],
      );
      continue;
    }
    if (!Object.hasOwn(input.existingLayout.nodeGeometry, nodeId)) {
      const copy = cloneNodeGeometry(geometry);
      state.generatedNodeGeometry.set(nodeId, copy);
      state.allNodeGeometry.set(nodeId, copy);
    }
  }

  for (const childRegionId of childRegionIds) {
    const proxyId = proxyIdByRegion.get(childRegionId)!;
    const proxyGeometry = flat.coordinates.allNodeGeometry.get(proxyId);
    const childBounds = state.allRegionGeometry.get(childRegionId)?.bounds;
    if (!proxyGeometry || !childBounds) {
      continue;
    }
    if (!anchors.hasAnchor.has(childRegionId)) {
      translateRegionSubtree(
        childRegionId,
        proxyGeometry.center.x - rectCenter(childBounds).x,
        proxyGeometry.center.y - rectCenter(childBounds).y,
        forest,
        state,
      );
    }
  }

  if (scopeRegionId !== undefined) {
    positionRegionContentsAgainstSavedBounds(
      scopeRegionId,
      input,
      forest,
      anchors,
      state,
    );
    finalizeRegionBounds(scopeRegionId, input, options, forest, state);
  }

  state.scopes.push({
    ...(scopeRegionId === undefined ? {} : { scopeRegionId }),
    crossingReduction: flat.crossingReduction,
    layerAssignment: flat.layerAssignment,
    nodeCount: localGraph.nodes.length,
    edgeCount: localGraph.edges.length,
  });
}

function positionRegionContentsAgainstSavedBounds(
  regionId: RegionId,
  input: LayoutInput,
  forest: RegionForest,
  anchors: RegionAnchorIndex,
  state: MutableLayoutState,
): void {
  const saved = getOwn(input.existingLayout.regionGeometry, regionId);
  if (!saved || anchors.hasDescendantAnchor.has(regionId)) {
    return;
  }
  const members = regionMemberBounds(regionId, forest, state);
  if (members.length === 0) {
    return;
  }
  const content = unionBounds(members.map((member) => member.bounds));
  const target = rectCenter(saved.bounds);
  const center = rectCenter(content);
  translateRegionContents(
    regionId,
    target.x - center.x,
    target.y - center.y,
    forest,
    state,
  );
}

function finalizeRegionBounds(
  regionId: RegionId,
  input: LayoutInput,
  options: HierarchicalLayoutOptions,
  forest: RegionForest,
  state: MutableLayoutState,
): void {
  const members = regionMemberBounds(regionId, forest, state);
  const saved = getOwn(input.existingLayout.regionGeometry, regionId);
  if (saved) {
    state.allRegionGeometry.set(regionId, cloneRegionGeometry(saved));
    if (members.some((member) => !rectContains(saved.bounds, member.bounds))) {
      addDiagnostic(
        state.diagnostics,
        'warning',
        'fixed-region-bounds-overflow',
        'regions',
        `Saved bounds for region "${regionId}" do not contain all direct members and child regions; saved bounds were preserved.`,
        [regionId, ...members.map((member) => member.id)],
      );
    }
    return;
  }

  const bounds = createRegionBounds(
    members.map((member) => member.bounds),
    options.regionPadding ?? DEFAULT_REGION_PADDING,
    options.minRegionSize ?? DEFAULT_MIN_REGION_SIZE,
  );
  const geometry: RegionGeometry = { bounds };
  state.generatedRegionGeometry.set(regionId, geometry);
  state.allRegionGeometry.set(regionId, geometry);
}

function regionMemberBounds(
  regionId: RegionId,
  forest: RegionForest,
  state: MutableLayoutState,
): RegionMemberBounds[] {
  const regionNode = forest.nodes.get(regionId)!;
  const members: RegionMemberBounds[] = [];
  for (const nodeId of regionNode.region.nodeIds) {
    const geometry = state.allNodeGeometry.get(nodeId);
    if (geometry) {
      members.push({
        id: nodeId,
        bounds: nodeRect(geometry),
      });
    }
  }
  for (const childRegionId of regionNode.children) {
    const geometry = state.allRegionGeometry.get(childRegionId);
    if (geometry) {
      members.push({
        id: childRegionId,
        bounds: { ...geometry.bounds },
      });
    }
  }
  return members;
}

function diagnoseGlobalGeometry(
  input: LayoutInput,
  forest: RegionForest,
  anchors: RegionAnchorIndex,
  state: MutableLayoutState,
): void {
  const nodes = [...state.allNodeGeometry.entries()];
  for (let firstIndex = 0; firstIndex < nodes.length; firstIndex += 1) {
    const [firstId, first] = nodes[firstIndex]!;
    for (let secondIndex = firstIndex + 1; secondIndex < nodes.length; secondIndex += 1) {
      const [secondId, second] = nodes[secondIndex]!;
      if (!rectanglesOverlap(nodeRect(first), nodeRect(second))) {
        continue;
      }
      const fixed =
        Object.hasOwn(input.existingLayout.nodeGeometry, firstId) ||
        Object.hasOwn(input.existingLayout.nodeGeometry, secondId);
      addDiagnostic(
        state.diagnostics,
        fixed ? 'warning' : 'error',
        fixed ? 'fixed-geometry-conflict' : 'generated-node-overlap',
        'coordinates',
        `Nodes "${firstId}" and "${secondId}" overlap${fixed ? ' because of fixed geometry' : ''}.`,
        [firstId, secondId],
      );
    }
  }

  const regions = [...state.allRegionGeometry.entries()];
  for (let firstIndex = 0; firstIndex < regions.length; firstIndex += 1) {
    const [firstId, first] = regions[firstIndex]!;
    for (let secondIndex = firstIndex + 1; secondIndex < regions.length; secondIndex += 1) {
      const [secondId, second] = regions[secondIndex]!;
      if (
        isRegionAncestor(firstId, secondId, forest) ||
        isRegionAncestor(secondId, firstId, forest) ||
        !rectanglesOverlap(first.bounds, second.bounds)
      ) {
        continue;
      }
      const fixed =
        Object.hasOwn(input.existingLayout.regionGeometry, firstId) ||
        Object.hasOwn(input.existingLayout.regionGeometry, secondId) ||
        anchors.hasAnchor.has(firstId) ||
        anchors.hasAnchor.has(secondId);
      addDiagnostic(
        state.diagnostics,
        fixed ? 'warning' : 'error',
        fixed ? 'fixed-region-overlap' : 'generated-region-overlap',
        'regions',
        `Unrelated regions "${firstId}" and "${secondId}" overlap${fixed ? ' because of fixed geometry' : ''}.`,
        [firstId, secondId],
      );
    }
  }

  const directRegionByNode = forest.directlyAssignedRegionByNode;
  for (const [nodeId, geometry] of state.allNodeGeometry) {
    const directRegionId = directRegionByNode.get(nodeId);
    for (const [regionId, regionGeometry] of state.allRegionGeometry) {
      if (
        directRegionId !== undefined &&
        (regionId === directRegionId ||
          isRegionAncestor(regionId, directRegionId, forest))
      ) {
        continue;
      }
      if (!rectanglesOverlap(nodeRect(geometry), regionGeometry.bounds)) {
        continue;
      }
      const fixed =
        Object.hasOwn(input.existingLayout.nodeGeometry, nodeId) ||
        Object.hasOwn(input.existingLayout.regionGeometry, regionId) ||
        anchors.hasAnchor.has(regionId);
      addDiagnostic(
        state.diagnostics,
        fixed ? 'warning' : 'error',
        fixed
          ? 'fixed-geometry-conflict'
          : 'generated-node-region-overlap',
        'regions',
        `Node "${nodeId}" overlaps unrelated region "${regionId}".`,
        [nodeId, regionId],
      );
    }
  }
}

function validateComputedGeometry(
  input: LayoutInput,
  state: MutableLayoutState,
): boolean {
  let valid = true;
  for (const node of input.graph.nodes) {
    const geometry = state.allNodeGeometry.get(node.id);
    if (
      geometry &&
      Number.isFinite(geometry.center.x) &&
      Number.isFinite(geometry.center.y) &&
      Number.isFinite(geometry.size.width) &&
      Number.isFinite(geometry.size.height) &&
      geometry.size.width > 0 &&
      geometry.size.height > 0
    ) {
      continue;
    }
    valid = false;
    addDiagnostic(
      state.diagnostics,
      'error',
      'invalid-node-geometry',
      'coordinates',
      `Node "${node.id}" has missing or non-finite computed geometry.`,
      [node.id],
    );
  }
  for (const region of input.graph.regions) {
    const bounds = state.allRegionGeometry.get(region.id)?.bounds;
    if (
      bounds &&
      Number.isFinite(bounds.x) &&
      Number.isFinite(bounds.y) &&
      Number.isFinite(bounds.width) &&
      Number.isFinite(bounds.height) &&
      bounds.width > 0 &&
      bounds.height > 0
    ) {
      continue;
    }
    valid = false;
    addDiagnostic(
      state.diagnostics,
      'error',
      'invalid-region-geometry',
      'regions',
      `Region "${region.id}" has missing or non-finite computed bounds.`,
      [region.id],
    );
  }
  return valid;
}

function createRegionForest(graph: DiagramGraph): RegionForest {
  const nodes = new Map<RegionId, RegionTreeNode>();
  const directlyAssignedRegionByNode = new Map<NodeId, RegionId>();
  for (const region of graph.regions) {
    nodes.set(region.id, {
      region: { ...region, nodeIds: [...region.nodeIds] },
      children: [],
      descendantNodeIds: new Set(),
      subtreeRegionIds: new Set([region.id]),
    });
    for (const nodeId of region.nodeIds) {
      directlyAssignedRegionByNode.set(nodeId, region.id);
    }
  }

  const roots: RegionId[] = [];
  for (const region of nodes.values()) {
    if (region.region.parentId === undefined) {
      roots.push(region.region.id);
    } else {
      nodes.get(region.region.parentId)!.children.push(region.region.id);
    }
  }
  roots.sort(compareIds);
  for (const region of nodes.values()) {
    region.children.sort(compareIds);
  }

  const postorder: RegionId[] = [];
  const stack = roots.map((regionId) => ({ regionId, expanded: false })).reverse();
  while (stack.length > 0) {
    const current = stack.pop()!;
    const region = nodes.get(current.regionId)!;
    if (!current.expanded) {
      stack.push({ regionId: current.regionId, expanded: true });
      for (let index = region.children.length - 1; index >= 0; index -= 1) {
        stack.push({
          regionId: region.children[index]!,
          expanded: false,
        });
      }
      continue;
    }

    for (const nodeId of region.region.nodeIds) {
      region.descendantNodeIds.add(nodeId);
    }
    for (const childId of region.children) {
      const child = nodes.get(childId)!;
      for (const nodeId of child.descendantNodeIds) {
        region.descendantNodeIds.add(nodeId);
      }
      for (const descendantRegionId of child.subtreeRegionIds) {
        region.subtreeRegionIds.add(descendantRegionId);
      }
    }
    postorder.push(current.regionId);
  }

  return {
    nodes,
    roots,
    postorder,
    directlyAssignedRegionByNode,
  };
}

function createRegionAnchorIndex(
  input: LayoutInput,
  forest: RegionForest,
): RegionAnchorIndex {
  const hasAnchor = new Set<RegionId>();
  const hasDescendantAnchor = new Set<RegionId>();
  for (const regionId of forest.postorder) {
    const region = forest.nodes.get(regionId)!;
    const hasDescendant =
      region.region.nodeIds.some((nodeId) =>
        Object.hasOwn(input.existingLayout.nodeGeometry, nodeId),
      ) ||
      region.children.some((childId) => hasAnchor.has(childId));
    if (hasDescendant) {
      hasDescendantAnchor.add(regionId);
    }
    if (
      hasDescendant ||
      Object.hasOwn(input.existingLayout.regionGeometry, regionId)
    ) {
      hasAnchor.add(regionId);
    }
  }
  return { hasAnchor, hasDescendantAnchor };
}

function translateRegionSubtree(
  regionId: RegionId,
  dx: number,
  dy: number,
  forest: RegionForest,
  state: MutableLayoutState,
): void {
  translateRegionAndDescendants(regionId, dx, dy, forest, state, true);
}

function translateRegionContents(
  regionId: RegionId,
  dx: number,
  dy: number,
  forest: RegionForest,
  state: MutableLayoutState,
): void {
  const region = forest.nodes.get(regionId)!;
  for (const nodeId of region.region.nodeIds) {
    translateGeneratedNode(nodeId, dx, dy, state);
  }
  for (const childId of region.children) {
    translateRegionSubtree(childId, dx, dy, forest, state);
  }
}

function translateRegionAndDescendants(
  regionId: RegionId,
  dx: number,
  dy: number,
  forest: RegionForest,
  state: MutableLayoutState,
  includeRoot: boolean,
): void {
  const region = forest.nodes.get(regionId)!;
  if (includeRoot) {
    translateGeneratedRegion(regionId, dx, dy, state);
  }
  for (const nodeId of region.region.nodeIds) {
    translateGeneratedNode(nodeId, dx, dy, state);
  }
  for (const childId of region.children) {
    translateRegionAndDescendants(childId, dx, dy, forest, state, true);
  }
}

function translateGeneratedNode(
  nodeId: NodeId,
  dx: number,
  dy: number,
  state: MutableLayoutState,
): void {
  const geometry = state.generatedNodeGeometry.get(nodeId);
  if (!geometry) {
    return;
  }
  const translated = {
    center: { x: geometry.center.x + dx, y: geometry.center.y + dy },
    size: { ...geometry.size },
  };
  state.generatedNodeGeometry.set(nodeId, translated);
  state.allNodeGeometry.set(nodeId, translated);
}

function translateGeneratedRegion(
  regionId: RegionId,
  dx: number,
  dy: number,
  state: MutableLayoutState,
): void {
  const geometry = state.generatedRegionGeometry.get(regionId);
  if (!geometry) {
    return;
  }
  const translated = {
    bounds: {
      ...geometry.bounds,
      x: geometry.bounds.x + dx,
      y: geometry.bounds.y + dy,
    },
  };
  state.generatedRegionGeometry.set(regionId, translated);
  state.allRegionGeometry.set(regionId, translated);
}

function createRegionBounds(
  memberBounds: readonly Rect[],
  padding: number,
  minSize: Size,
): Rect {
  if (memberBounds.length === 0) {
    return {
      x: 0,
      y: 0,
      width: minSize.width,
      height: minSize.height,
    };
  }
  const left = Math.min(...memberBounds.map((bounds) => bounds.x));
  const top = Math.min(...memberBounds.map((bounds) => bounds.y));
  const right = Math.max(
    ...memberBounds.map((bounds) => bounds.x + bounds.width),
  );
  const bottom = Math.max(
    ...memberBounds.map((bounds) => bounds.y + bounds.height),
  );
  const width = Math.max(minSize.width, right - left + padding * 2);
  const height = Math.max(minSize.height, bottom - top + padding * 2);
  const centerX = (left + right) / 2;
  const centerY = (top + bottom) / 2;
  return {
    x: centerX - width / 2,
    y: centerY - height / 2,
    width,
    height,
  };
}

function unionBounds(bounds: readonly Rect[]): Rect {
  const left = Math.min(...bounds.map((rect) => rect.x));
  const top = Math.min(...bounds.map((rect) => rect.y));
  const right = Math.max(...bounds.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...bounds.map((rect) => rect.y + rect.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function nodeRect(geometry: NodeGeometry): Rect {
  return {
    x: geometry.center.x - geometry.size.width / 2,
    y: geometry.center.y - geometry.size.height / 2,
    width: geometry.size.width,
    height: geometry.size.height,
  };
}

function rectCenter(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function rectContains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x - GEOMETRY_EPSILON &&
    inner.y >= outer.y - GEOMETRY_EPSILON &&
    inner.x + inner.width <= outer.x + outer.width + GEOMETRY_EPSILON &&
    inner.y + inner.height <= outer.y + outer.height + GEOMETRY_EPSILON
  );
}

function rectanglesOverlap(first: Rect, second: Rect): boolean {
  return (
    Math.min(first.x + first.width, second.x + second.width) -
      Math.max(first.x, second.x) >
    GEOMETRY_EPSILON &&
    Math.min(first.y + first.height, second.y + second.height) -
      Math.max(first.y, second.y) >
    GEOMETRY_EPSILON
  );
}

function isRegionAncestor(
  ancestorId: RegionId,
  descendantId: RegionId,
  forest: RegionForest,
): boolean {
  let current = forest.nodes.get(descendantId)?.region.parentId;
  while (current !== undefined) {
    if (current === ancestorId) {
      return true;
    }
    current = forest.nodes.get(current)?.region.parentId;
  }
  return false;
}

function createState(input: LayoutInput): MutableLayoutState {
  return {
    allNodeGeometry: new Map(
      Object.entries(input.existingLayout.nodeGeometry).map(([id, geometry]) => [
        id,
        cloneNodeGeometry(geometry!),
      ]),
    ),
    generatedNodeGeometry: new Map(),
    allRegionGeometry: new Map(
      Object.entries(input.existingLayout.regionGeometry).map(
        ([id, geometry]) => [id, cloneRegionGeometry(geometry!)],
      ),
    ),
    generatedRegionGeometry: new Map(),
    diagnostics: [],
    edgeMappings: [],
    scopes: [],
    mappedEdgeIds: new Set(),
  };
}

function validateLayoutInput(input: LayoutInput): void {
  if (
    !input ||
    !input.graph ||
    !input.existingLayout ||
    !input.nodeSizes
  ) {
    throw new LayoutExecutionError([
      createDiagnostic(
        'error',
        'invalid-model',
        'validation',
        'Layout input is missing graph, layout, or nodeSizes data.',
        [],
      ),
    ]);
  }
  validateGraphAndLayout(input.graph, input.existingLayout);
  for (const node of input.graph.nodes) {
    const size = getOwn(input.nodeSizes, node.id);
    if (
      !size ||
      !Number.isFinite(size.width) ||
      !Number.isFinite(size.height) ||
      size.width <= 0 ||
      size.height <= 0
    ) {
      throw new LayoutExecutionError([
        createDiagnostic(
          'error',
          'invalid-model',
          'validation',
          `Node "${node.id}" has no positive finite layout size.`,
          [node.id],
        ),
      ]);
    }
  }
}

function validateGraphAndLayout(
  graph: DiagramGraph,
  layout: LayoutInput['existingLayout'],
): void {
  const validation = validateDiagramModel({
    schemaVersion: 1,
    id: INTERNAL_DIAGRAM_ID,
    graph,
    layout,
    view: { collapsedRegionIds: [] },
  });
  if (!validation.ok) {
    throw new LayoutExecutionError(
      validation.errors.map((message) =>
        createDiagnostic('error', 'invalid-model', 'validation', message, []),
      ),
    );
  }
}

function validateOptions(options: HierarchicalLayoutOptions): void {
  for (const [name, value] of [
    ['regionPadding', options.regionPadding],
    ['regionGap', options.regionGap],
  ] as const) {
    if (
      value !== undefined &&
      (!Number.isFinite(value) || value < 0)
    ) {
      throw new RangeError(`${name} must be a non-negative finite number.`);
    }
  }
  const minSize = options.minRegionSize ?? DEFAULT_MIN_REGION_SIZE;
  if (
    !Number.isFinite(minSize.width) ||
    !Number.isFinite(minSize.height) ||
    minSize.width <= 0 ||
    minSize.height <= 0
  ) {
    throw new RangeError('minRegionSize must have positive finite dimensions.');
  }
}

function allocateInternalId(
  kind: 'region-proxy' | 'composite-edge',
  seed: string,
  reserved: Set<string>,
): string {
  const base = `__layout_${kind}__:${seed}`;
  let candidate = base;
  let suffix = 1;
  while (reserved.has(candidate)) {
    candidate = `${base}#${suffix}`;
    suffix += 1;
  }
  reserved.add(candidate);
  return candidate;
}

function mergeRecords<T>(
  existing: Partial<Record<string, T>>,
  generated: ReadonlyMap<string, T>,
): Partial<Record<string, T>> {
  const merged = new Map<string, T>();
  for (const [id, value] of Object.entries(existing)) {
    if (value !== undefined) {
      merged.set(id, value);
    }
  }
  for (const [id, value] of generated) {
    if (!merged.has(id)) {
      merged.set(id, value);
    }
  }
  return mapToRecord(merged);
}

function mapToRecord<T>(
  values: ReadonlyMap<string, T>,
): Partial<Record<string, T>> {
  return Object.fromEntries(values) as Partial<Record<string, T>>;
}

function getOwn<T>(
  record: Partial<Record<string, T>>,
  id: string,
): T | undefined {
  return Object.hasOwn(record, id) ? record[id] : undefined;
}

function cloneNodeGeometry(geometry: NodeGeometry): NodeGeometry {
  return {
    center: { ...geometry.center },
    size: { ...geometry.size },
  };
}

function cloneRegionGeometry(geometry: RegionGeometry): RegionGeometry {
  return { bounds: { ...geometry.bounds } };
}

function toCoordinateDiagnostic(
  code: CoordinateDiagnosticCode,
  message: string,
  entityIds: readonly string[],
  scopeRegionId?: RegionId,
): LayoutEngineDiagnostic {
  return {
    severity: 'warning',
    code,
    stage: 'coordinates',
    message: scopeRegionId
      ? `Region "${scopeRegionId}" layout: ${message}`
      : message,
    entityIds: [...entityIds],
  };
}

function addDiagnostic(
  diagnostics: LayoutEngineDiagnostic[],
  severity: LayoutEngineDiagnosticSeverity,
  code: LayoutEngineDiagnosticCode,
  stage: LayoutEngineDiagnostic['stage'],
  message: string,
  entityIds: readonly string[],
): void {
  const key = `${severity}:${code}:${[...entityIds].sort(compareIds).join('|')}`;
  if (diagnostics.some(
    (diagnostic) =>
      `${diagnostic.severity}:${diagnostic.code}:${[...diagnostic.entityIds]
        .sort(compareIds)
        .join('|')}` === key,
  )) {
    return;
  }
  diagnostics.push({
    severity,
    code,
    stage,
    message,
    entityIds: [...entityIds],
  });
}

function createDiagnostic(
  severity: LayoutEngineDiagnosticSeverity,
  code: LayoutEngineDiagnosticCode,
  stage: LayoutEngineDiagnostic['stage'],
  message: string,
  entityIds: readonly string[],
): LayoutEngineDiagnostic {
  return { severity, code, stage, message, entityIds: [...entityIds] };
}

function compareIds(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
