import { getNodeBoundaryPoint } from '../model/geometry';
import type {
  AutoEdgeRoute,
  Edge,
  EdgeId,
  NodeGeometry,
  NodeId,
  Point,
} from '../model/types';
import type {
  LayeredLayoutGraph,
  EdgeChain,
  LayoutVertexId,
} from './algorithm-types';
import type { CoordinateAssignmentResult } from './coordinate-assignment';

export interface EdgeRoutingOptions {
  readonly clearance?: number;
  readonly parallelGap?: number;
  readonly selfLoopGap?: number;
  readonly maxSearchNodes?: number;
  readonly regionCrossingPenalty?: number;
  readonly useDummyWaypoints?: boolean;
}

export type EdgeRoutingDiagnosticCode =
  | 'unknown-edge'
  | 'missing-node-geometry'
  | 'route-not-found'
  | 'search-limit'
  | 'invalid-route';

export interface EdgeRoutingDiagnostic {
  readonly code: EdgeRoutingDiagnosticCode;
  readonly edgeId: EdgeId;
  readonly message: string;
}

export interface EdgeRoutingResult {
  readonly routes: Partial<Record<EdgeId, AutoEdgeRoute>>;
  readonly diagnostics: readonly EdgeRoutingDiagnostic[];
}

interface Obstacle {
  readonly nodeId: NodeId;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

interface SoftRegion {
  readonly regionId: string;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

interface ParallelLane {
  readonly offset: number;
  readonly index: number;
  readonly count: number;
}

type ExitSide = 'left' | 'right' | 'top' | 'bottom';

interface GridPoint {
  readonly xIndex: number;
  readonly yIndex: number;
  readonly point: Point;
}

interface SearchResult {
  readonly path?: readonly Point[];
  readonly limitReached: boolean;
}

interface HeapItem {
  readonly state: number;
  readonly cost: number;
  readonly priority: number;
  readonly order: number;
}

const DEFAULT_CLEARANCE = 12;
const DEFAULT_PARALLEL_GAP = 20;
const DEFAULT_SELF_LOOP_GAP = 24;
const DEFAULT_MAX_SEARCH_NODES = 50_000;
const DEFAULT_REGION_CROSSING_PENALTY = 600;
const TURN_PENALTY = 12;
const EPSILON = 1e-8;

export function routeLayeredEdges(
  graph: LayeredLayoutGraph,
  coordinates: CoordinateAssignmentResult,
  edges: readonly Edge[],
  edgeIds?: readonly EdgeId[],
  options: EdgeRoutingOptions = {},
): EdgeRoutingResult {
  validateOptions(options);
  const clearance = options.clearance ?? DEFAULT_CLEARANCE;
  const parallelGap = options.parallelGap ?? DEFAULT_PARALLEL_GAP;
  const selfLoopGap = options.selfLoopGap ?? DEFAULT_SELF_LOOP_GAP;
  const maxSearchNodes = options.maxSearchNodes ?? DEFAULT_MAX_SEARCH_NODES;
  const regionCrossingPenalty =
    options.regionCrossingPenalty ?? DEFAULT_REGION_CROSSING_PENALTY;
  const useDummyWaypoints = options.useDummyWaypoints ?? true;
  const edgeById = new Map(edges.map((edge) => [edge.id, edge]));
  const selectedIds = edgeIds
    ? [...new Set(edgeIds)].sort(compareIds)
    : edges.map((edge) => edge.id).sort(compareIds);
  const routeEntries: [EdgeId, AutoEdgeRoute][] = [];
  const diagnostics: EdgeRoutingDiagnostic[] = [];
  const loopIndexes = selfLoopIndexes(edges);
  const parallelLanes = createParallelLanes(
    edges,
    parallelGap,
  );

  for (const edgeId of selectedIds) {
    const edge = edgeById.get(edgeId);
    if (!edge) {
      diagnostics.push({
        code: 'unknown-edge',
        edgeId,
        message: `Cannot route unknown edge "${edgeId}".`,
      });
      continue;
    }

    const sourceGeometry = coordinates.allNodeGeometry.get(edge.source);
    const targetGeometry = coordinates.allNodeGeometry.get(edge.target);
    const sourceNode = graph.sourceGraph.nodeById.get(edge.source)?.node;
    const targetNode = graph.sourceGraph.nodeById.get(edge.target)?.node;
    if (!sourceGeometry || !targetGeometry || !sourceNode || !targetNode) {
      diagnostics.push({
        code: 'missing-node-geometry',
        edgeId,
        message: `Cannot route edge "${edgeId}" without both endpoint nodes and geometries.`,
      });
      continue;
    }

    const obstacles = createObstacles(
      coordinates.allNodeGeometry,
      new Set([edge.source, edge.target]),
      clearance,
    );
    if (!obstacles) {
      diagnostics.push({
        code: 'invalid-route',
        edgeId,
        message: `Obstacle bounds for edge "${edgeId}" are non-finite.`,
      });
      continue;
    }

    const chain = graph.edgeChains.get(edge.id);
    const selfLoop = edge.source === edge.target;
    const parallelLane = parallelLanes.get(edge.id) ?? {
      offset: 0,
      index: 0,
      count: 1,
    };
    const preferredRoutePoints =
      selfLoop
        ? createSelfLoopRoutePoints(
            sourceGeometry,
            loopIndexes.get(edge.id) ?? 0,
            selfLoopGap,
            clearance,
          )
        : createEdgeRoutePoints(
            edge,
            chain,
            coordinates.vertexCenters,
            coordinates.allNodeGeometry,
            parallelLane,
            useDummyWaypoints,
          );
    const routePoints = preferredRoutePoints
      ? moveAnchorsOutsideObstacles(
          preferredRoutePoints,
          sourceGeometry,
          targetGeometry,
          parallelLane,
          obstacles,
          parallelGap,
        )
      : undefined;
    if (
      !routePoints ||
      routePoints.some(
        (point) => !Number.isFinite(point.x) || !Number.isFinite(point.y),
      )
    ) {
      diagnostics.push({
        code: 'missing-node-geometry',
        edgeId,
        message: `Edge "${edgeId}" has a dummy chain with missing coordinates.`,
      });
      continue;
    }

    const startToward = routePoints[0] ?? targetGeometry.center;
    const endToward =
      routePoints[routePoints.length - 1] ?? sourceGeometry.center;
    const startApproach = createEndpointApproach(
      sourceNode.kind,
      sourceGeometry,
      selfLoop ? 'top' : selectExitSide(startToward, sourceGeometry),
      clearance,
    );
    const endApproach = createEndpointApproach(
      targetNode.kind,
      targetGeometry,
      selfLoop ? 'bottom' : selectExitSide(endToward, targetGeometry),
      clearance,
    );
    const anchors = [
      startApproach.boundary,
      startApproach.escape,
      ...routePoints,
      endApproach.escape,
      endApproach.boundary,
    ];
    const search = routeThroughAnchors(
      anchors,
      obstacles,
      softRegionsForEdge(graph, edge),
      regionCrossingPenalty,
      maxSearchNodes,
    );
    if (!search.path) {
      diagnostics.push({
        code: search.limitReached ? 'search-limit' : 'route-not-found',
        edgeId,
        message: search.limitReached
          ? `Obstacle avoidance search for edge "${edgeId}" exceeded its ${maxSearchNodes}-cell or expanded-state limit.`
          : `No obstacle-free polyline was found for edge "${edgeId}" within the visibility grid.`,
      });
      continue;
    }

    const simplified = preserveEndpointEscapes(
      simplifyPolyline(search.path),
      startApproach.escape,
      endApproach.escape,
    );
    if (
      simplified.length < 2 ||
      simplified.some(
        (point) => !Number.isFinite(point.x) || !Number.isFinite(point.y),
      ) ||
      polylineHitsObstacle(simplified, obstacles)
    ) {
      diagnostics.push({
        code: 'invalid-route',
        edgeId,
        message: `Generated route for edge "${edgeId}" failed its finite-coordinate or obstacle-clearance check.`,
      });
      continue;
    }

    routeEntries.push([
      edge.id,
      {
        mode: 'auto',
        waypoints: simplified.slice(1, -1).map((point) => ({ ...point })),
        stale: false,
      },
    ]);
  }

  return { routes: Object.fromEntries(routeEntries), diagnostics };
}

function createEdgeRoutePoints(
  edge: Edge,
  chain: EdgeChain | undefined,
  vertexCenters: ReadonlyMap<LayoutVertexId, Point>,
  nodeGeometry: ReadonlyMap<NodeId, NodeGeometry>,
  lane: ParallelLane,
  useDummyWaypoints: boolean,
): Point[] | undefined {
  if (!chain) {
    return undefined;
  }
  const vertexIds = chain.reversed
    ? [...chain.vertices].reverse()
    : [...chain.vertices];
  if (
    vertexIds[0] !== edge.source ||
    vertexIds[vertexIds.length - 1] !== edge.target
  ) {
    return undefined;
  }
  if (!useDummyWaypoints) {
    if (lane.offset === 0 && lane.count === 1) {
      return [];
    }
    const source = nodeGeometry.get(edge.source)?.center;
    const target = nodeGeometry.get(edge.target)?.center;
    return source && target
      ? [offsetMidpoint(edge, source, target, lane.offset)]
      : undefined;
  }
  const centers = vertexIds.map((vertexId) => vertexCenters.get(vertexId));
  const points: Point[] = [];
  for (const center of centers) {
    if (!center) {
      return undefined;
    }
    points.push(center);
  }
  const intermediate = points.slice(1, -1).map((point) => ({ ...point }));
  if (lane.offset !== 0 && intermediate.length === 0) {
    const source = nodeGeometry.get(edge.source)?.center;
    const target = nodeGeometry.get(edge.target)?.center;
    if (!source || !target) {
      return undefined;
    }
    intermediate.push(offsetMidpoint(edge, source, target, lane.offset));
  } else if (lane.offset !== 0) {
    const source = nodeGeometry.get(edge.source)?.center;
    const target = nodeGeometry.get(edge.target)?.center;
    if (!source || !target) {
      return undefined;
    }
    const normal = canonicalNormal(edge, source, target);
    for (let index = 0; index < intermediate.length; index += 1) {
      intermediate[index] = {
        x: intermediate[index]!.x + normal.x * lane.offset,
        y: intermediate[index]!.y + normal.y * lane.offset,
      };
    }
  } else if (lane.count > 1 && intermediate.length === 0) {
    const source = nodeGeometry.get(edge.source)?.center;
    const target = nodeGeometry.get(edge.target)?.center;
    if (!source || !target) {
      return undefined;
    }
    intermediate.push(offsetMidpoint(edge, source, target, 0));
  }
  return intermediate;
}

function moveAnchorsOutsideObstacles(
  anchors: readonly Point[],
  source: NodeGeometry,
  target: NodeGeometry,
  lane: ParallelLane,
  obstacles: readonly Obstacle[],
  parallelGap: number,
): Point[] {
  const horizontal = Math.abs(target.center.x - source.center.x) >=
    Math.abs(target.center.y - source.center.y);
  const negativeSide = lane.index < Math.ceil(lane.count / 2);
  const trackIndex = negativeSide
    ? lane.index
    : lane.count - lane.index - 1;
  const trackDistance = (trackIndex + 1) * parallelGap;

  return anchors.flatMap((anchor) => {
    let point = { ...anchor };
    for (let attempt = 0; attempt <= obstacles.length; attempt += 1) {
      const blocking = obstacles.find(
        (obstacle) =>
          point.x > obstacle.left + EPSILON &&
          point.x < obstacle.right - EPSILON &&
          point.y > obstacle.top + EPSILON &&
          point.y < obstacle.bottom - EPSILON,
      );
      if (!blocking) {
        return [point];
      }

      point = horizontal
        ? {
            x: point.x,
            y: negativeSide
              ? blocking.top - trackDistance
              : blocking.bottom + trackDistance,
          }
        : {
            x: negativeSide
              ? blocking.left - trackDistance
              : blocking.right + trackDistance,
            y: point.y,
          };
    }

    return pointBlocked(point, obstacles) ? [] : [point];
  });
}

function createSelfLoopRoutePoints(
  geometry: NodeGeometry,
  loopIndex: number,
  selfLoopGap: number,
  clearance: number,
): Point[] {
  const { center, size } = geometry;
  const outer = clearance + (loopIndex + 1) * selfLoopGap;
  const inner = clearance + loopIndex * selfLoopGap;
  return [
    { x: center.x + size.width / 2 + inner, y: center.y - size.height / 2 - inner },
    { x: center.x + size.width / 2 + outer, y: center.y - size.height / 2 - outer },
    { x: center.x + size.width / 2 + outer, y: center.y + size.height / 2 + outer },
    { x: center.x + size.width / 2 + inner, y: center.y + size.height / 2 + inner },
  ];
}

function createEndpointApproach(
  kind: 'state' | 'initial' | 'final',
  geometry: NodeGeometry,
  side: ExitSide,
  clearance: number,
): { boundary: Point; escape: Point } {
  const directions: Record<ExitSide, Point> = {
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
    top: { x: 0, y: -1 },
    bottom: { x: 0, y: 1 },
  };
  const direction = directions[side];
  const boundary = getNodeBoundaryPoint(kind, geometry, {
    x: geometry.center.x + direction.x,
    y: geometry.center.y + direction.y,
  });
  const distance = clearance + 1;
  return {
    boundary,
    escape: {
      x: boundary.x + direction.x * distance,
      y: boundary.y + direction.y * distance,
    },
  };
}

function selectExitSide(toward: Point, geometry: NodeGeometry): ExitSide {
  const dx = (toward.x - geometry.center.x) / Math.max(geometry.size.width, 1);
  const dy = (toward.y - geometry.center.y) / Math.max(geometry.size.height, 1);
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx < 0 ? 'left' : 'right';
  }
  return dy < 0 ? 'top' : 'bottom';
}

function selfLoopIndexes(edges: readonly Edge[]): ReadonlyMap<EdgeId, number> {
  const byNode = new Map<NodeId, Edge[]>();
  for (const edge of edges) {
    if (edge.source !== edge.target) {
      continue;
    }
    const loops = byNode.get(edge.source) ?? [];
    loops.push(edge);
    byNode.set(edge.source, loops);
  }
  const indexes = new Map<EdgeId, number>();
  for (const loops of byNode.values()) {
    loops.sort((left, right) => compareIds(left.id, right.id));
    loops.forEach((edge, index) => indexes.set(edge.id, index));
  }
  return indexes;
}

function offsetMidpoint(
  edge: Edge,
  source: Point,
  target: Point,
  offset: number,
): Point {
  const normal = canonicalNormal(edge, source, target);
  return {
    x: (source.x + target.x) / 2 + normal.x * offset,
    y: (source.y + target.y) / 2 + normal.y * offset,
  };
}

function canonicalNormal(edge: Edge, source: Point, target: Point): Point {
  return edge.source < edge.target
    ? normalizedNormal(source, target)
    : normalizedNormal(target, source);
}

function normalizedNormal(source: Point, target: Point): Point {
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return { x: 0, y: 1 };
  }
  return { x: -dy / length, y: dx / length };
}

function createObstacles(
  geometries: ReadonlyMap<NodeId, NodeGeometry>,
  excludedNodeIds: ReadonlySet<NodeId>,
  clearance: number,
): Obstacle[] | undefined {
  const obstacles: Obstacle[] = [];
  for (const [nodeId, geometry] of geometries) {
    if (excludedNodeIds.has(nodeId)) {
      continue;
    }
    const obstacle = {
      nodeId,
      left: geometry.center.x - geometry.size.width / 2 - clearance,
      right: geometry.center.x + geometry.size.width / 2 + clearance,
      top: geometry.center.y - geometry.size.height / 2 - clearance,
      bottom: geometry.center.y + geometry.size.height / 2 + clearance,
    };
    if (
      !Number.isFinite(obstacle.left) ||
      !Number.isFinite(obstacle.right) ||
      !Number.isFinite(obstacle.top) ||
      !Number.isFinite(obstacle.bottom)
    ) {
      return undefined;
    }
    obstacles.push(obstacle);
  }
  return obstacles;
}

function softRegionsForEdge(
  graph: LayeredLayoutGraph,
  edge: Edge,
): SoftRegion[] {
  const regionsById = new Map(
    graph.sourceGraph.regions.map((region) => [region.id, region]),
  );
  const endpointRegions = new Set<string>();
  for (const nodeId of [edge.source, edge.target]) {
    const directRegion = graph.sourceGraph.regions.find((region) =>
      region.region.nodeIds.includes(nodeId),
    );
    let regionId = directRegion?.id;
    while (regionId !== undefined && !endpointRegions.has(regionId)) {
      endpointRegions.add(regionId);
      regionId = regionsById.get(regionId)?.region.parentId;
    }
  }

  const softRegions: SoftRegion[] = [];
  for (const region of graph.sourceGraph.regions) {
    if (
      endpointRegions.has(region.id) ||
      !region.geometry ||
      !region.geometry.bounds
    ) {
      continue;
    }
    const { bounds } = region.geometry;
    const softRegion = {
      regionId: region.id,
      left: bounds.x,
      right: bounds.x + bounds.width,
      top: bounds.y,
      bottom: bounds.y + bounds.height,
    };
    if (
      !Number.isFinite(softRegion.left) ||
      !Number.isFinite(softRegion.right) ||
      !Number.isFinite(softRegion.top) ||
      !Number.isFinite(softRegion.bottom) ||
      softRegion.right <= softRegion.left ||
      softRegion.bottom <= softRegion.top
    ) {
      continue;
    }
    softRegions.push(softRegion);
  }
  return softRegions;
}

function softRegionCrossings(
  first: Point,
  second: Point,
  regions: readonly SoftRegion[],
): number {
  return regions.reduce((crossings, region) => {
    if (Math.abs(first.y - second.y) < EPSILON) {
      const y = first.y;
      const overlap =
        Math.min(Math.max(first.x, second.x), region.right) -
        Math.max(Math.min(first.x, second.x), region.left);
      return crossings + (
        y > region.top + EPSILON &&
        y < region.bottom - EPSILON &&
        overlap > EPSILON
          ? 1
          : 0
      );
    }

    if (Math.abs(first.x - second.x) < EPSILON) {
      const x = first.x;
      const overlap =
        Math.min(Math.max(first.y, second.y), region.bottom) -
        Math.max(Math.min(first.y, second.y), region.top);
      return crossings + (
        x > region.left + EPSILON &&
        x < region.right - EPSILON &&
        overlap > EPSILON
          ? 1
          : 0
      );
    }

    return crossings;
  }, 0);
}

function routeThroughAnchors(
  anchors: readonly Point[],
  obstacles: readonly Obstacle[],
  softRegions: readonly SoftRegion[],
  regionCrossingPenalty: number,
  maxSearchNodes: number,
): SearchResult {
  const route: Point[] = [];
  for (let index = 0; index < anchors.length - 1; index += 1) {
    const result = findOrthogonalPath(
      anchors[index]!,
      anchors[index + 1]!,
      obstacles,
      softRegions,
      regionCrossingPenalty,
      maxSearchNodes,
    );
    if (!result.path) {
      return { limitReached: result.limitReached };
    }
    if (route.length === 0) {
      route.push(...result.path);
    } else {
      route.push(...result.path.slice(1));
    }
  }
  return { path: simplifyPolyline(route), limitReached: false };
}

function findOrthogonalPath(
  start: Point,
  end: Point,
  obstacles: readonly Obstacle[],
  softRegions: readonly SoftRegion[],
  regionCrossingPenalty: number,
  maxSearchNodes: number,
): SearchResult {
  if (samePoint(start, end)) {
    return { path: [{ ...start }], limitReached: false };
  }

  const xs = uniqueSorted([
    start.x,
    end.x,
    ...obstacles.flatMap((obstacle) => [obstacle.left, obstacle.right]),
    ...softRegions.flatMap((region) => [region.left, region.right]),
  ]);
  const ys = uniqueSorted([
    start.y,
    end.y,
    ...obstacles.flatMap((obstacle) => [obstacle.top, obstacle.bottom]),
    ...softRegions.flatMap((region) => [region.top, region.bottom]),
  ]);
  if (xs.length * ys.length > maxSearchNodes) {
    return { limitReached: true };
  }
  const grid: number[][] = Array.from({ length: xs.length }, () =>
    Array<number>(ys.length).fill(-1),
  );
  const points: GridPoint[] = [];
  for (let xIndex = 0; xIndex < xs.length; xIndex += 1) {
    for (let yIndex = 0; yIndex < ys.length; yIndex += 1) {
      const point = { x: xs[xIndex]!, y: ys[yIndex]! };
      if (pointBlocked(point, obstacles)) {
        continue;
      }
      grid[xIndex]![yIndex] = points.length;
      points.push({ xIndex, yIndex, point });
    }
  }

  const startX = xs.indexOf(start.x);
  const startY = ys.indexOf(start.y);
  const endX = xs.indexOf(end.x);
  const endY = ys.indexOf(end.y);
  const startPointIndex = grid[startX]?.[startY] ?? -1;
  const endPointIndex = grid[endX]?.[endY] ?? -1;
  if (startPointIndex < 0 || endPointIndex < 0) {
    return { limitReached: false };
  }

  const stateCount = points.length * 3;
  const costs = new Float64Array(stateCount);
  costs.fill(Number.POSITIVE_INFINITY);
  const previous = new Int32Array(stateCount);
  previous.fill(-1);
  const heap = new MinHeap();
  const initialState = startPointIndex * 3;
  costs[initialState] = 0;
  heap.push({
    state: initialState,
    cost: 0,
    priority: manhattan(start, end),
    order: 0,
  });

  let expanded = 0;
  let finishState = -1;
  let sequence = 1;
  while (heap.size > 0) {
    const item = heap.pop()!;
    if (item.cost !== costs[item.state]) {
      continue;
    }
    const pointIndex = Math.floor(item.state / 3);
    const direction = item.state % 3;
    if (pointIndex === endPointIndex) {
      finishState = item.state;
      break;
    }
    expanded += 1;
    if (expanded > maxSearchNodes) {
      return { limitReached: true };
    }

    const current = points[pointIndex]!;
    const neighbors = [
      [current.xIndex + 1, current.yIndex, 1],
      [current.xIndex, current.yIndex + 1, 2],
      [current.xIndex - 1, current.yIndex, 1],
      [current.xIndex, current.yIndex - 1, 2],
    ] as const;
    for (const [xIndex, yIndex, nextDirection] of neighbors) {
      const nextPointIndex = grid[xIndex]?.[yIndex] ?? -1;
      if (nextPointIndex < 0) {
        continue;
      }
      const nextPoint = points[nextPointIndex]!;
      if (segmentBlocked(current.point, nextPoint.point, obstacles)) {
        continue;
      }
      const nextState = nextPointIndex * 3 + nextDirection;
      const edgeCost =
        manhattan(current.point, nextPoint.point) +
        (direction !== 0 && direction !== nextDirection ? TURN_PENALTY : 0) +
        softRegionCrossings(current.point, nextPoint.point, softRegions) *
          regionCrossingPenalty;
      const candidate = costs[item.state]! + edgeCost;
      if (candidate >= costs[nextState]!) {
        continue;
      }
      costs[nextState] = candidate;
      previous[nextState] = item.state;
      heap.push({
        state: nextState,
        cost: candidate,
        priority: candidate + manhattan(nextPoint.point, end),
        order: sequence,
      });
      sequence += 1;
    }
  }

  if (finishState < 0) {
    return { limitReached: false };
  }

  const path: Point[] = [];
  let state = finishState;
  while (state >= 0) {
    path.push({ ...points[Math.floor(state / 3)]!.point });
    state = previous[state]!;
  }
  path.reverse();
  return { path: simplifyPolyline(path), limitReached: false };
}

function polylineHitsObstacle(
  path: readonly Point[],
  obstacles: readonly Obstacle[],
): boolean {
  for (let index = 0; index < path.length - 1; index += 1) {
    if (segmentBlocked(path[index]!, path[index + 1]!, obstacles)) {
      return true;
    }
  }
  return false;
}

function pointBlocked(
  point: Point,
  obstacles: readonly Obstacle[],
): boolean {
  return obstacles.some(
    (obstacle) =>
      point.x > obstacle.left + EPSILON &&
      point.x < obstacle.right - EPSILON &&
      point.y > obstacle.top + EPSILON &&
      point.y < obstacle.bottom - EPSILON,
  );
}

function segmentBlocked(
  first: Point,
  second: Point,
  obstacles: readonly Obstacle[],
): boolean {
  for (const obstacle of obstacles) {
    if (Math.abs(first.y - second.y) < EPSILON) {
      const y = first.y;
      if (y <= obstacle.top + EPSILON || y >= obstacle.bottom - EPSILON) {
        continue;
      }
      const segmentLeft = Math.min(first.x, second.x);
      const segmentRight = Math.max(first.x, second.x);
      if (
        Math.max(segmentLeft, obstacle.left) <
        Math.min(segmentRight, obstacle.right) - EPSILON
      ) {
        return true;
      }
    } else if (Math.abs(first.x - second.x) < EPSILON) {
      const x = first.x;
      if (x <= obstacle.left + EPSILON || x >= obstacle.right - EPSILON) {
        continue;
      }
      const segmentTop = Math.min(first.y, second.y);
      const segmentBottom = Math.max(first.y, second.y);
      if (
        Math.max(segmentTop, obstacle.top) <
        Math.min(segmentBottom, obstacle.bottom) - EPSILON
      ) {
        return true;
      }
    } else {
      return true;
    }
  }
  return false;
}

function simplifyPolyline(points: readonly Point[]): Point[] {
  const result: Point[] = [];
  for (const point of points) {
    const previous = result[result.length - 1];
    if (previous && samePoint(previous, point)) {
      continue;
    }
    result.push({ ...point });
    while (result.length >= 3) {
      const first = result[result.length - 3]!;
      const middle = result[result.length - 2]!;
      const last = result[result.length - 1]!;
      const horizontal =
        Math.abs(first.y - middle.y) < EPSILON &&
        Math.abs(middle.y - last.y) < EPSILON;
      const vertical =
        Math.abs(first.x - middle.x) < EPSILON &&
        Math.abs(middle.x - last.x) < EPSILON;
      if (!horizontal && !vertical) {
        break;
      }
      result.splice(result.length - 2, 1);
    }
  }
  return result;
}

function preserveEndpointEscapes(
  path: readonly Point[],
  sourceEscape: Point,
  targetEscape: Point,
): Point[] {
  const result = path.map((point) => ({ ...point }));
  insertPointOnPath(result, sourceEscape);
  insertPointOnPath(result, targetEscape);
  return result;
}

function insertPointOnPath(path: Point[], point: Point): void {
  if (path.some((candidate) => samePoint(candidate, point))) {
    return;
  }
  for (let index = 0; index < path.length - 1; index += 1) {
    const first = path[index]!;
    const second = path[index + 1]!;
    const onHorizontal =
      Math.abs(first.y - second.y) < EPSILON &&
      Math.abs(point.y - first.y) < EPSILON &&
      point.x > Math.min(first.x, second.x) &&
      point.x < Math.max(first.x, second.x);
    const onVertical =
      Math.abs(first.x - second.x) < EPSILON &&
      Math.abs(point.x - first.x) < EPSILON &&
      point.y > Math.min(first.y, second.y) &&
      point.y < Math.max(first.y, second.y);
    if (onHorizontal || onVertical) {
      path.splice(index + 1, 0, { ...point });
      return;
    }
  }
}

function createParallelLanes(
  edges: readonly Edge[],
  parallelGap: number,
): ReadonlyMap<EdgeId, ParallelLane> {
  const groups = new Map<string, Edge[]>();
  for (const edge of edges) {
    if (edge.source === edge.target) {
      continue;
    }
    const key = JSON.stringify([edge.source, edge.target].sort(compareIds));
    const group = groups.get(key) ?? [];
    group.push(edge);
    groups.set(key, group);
  }

  const lanes = new Map<EdgeId, ParallelLane>();
  for (const group of groups.values()) {
    group.sort((left, right) => compareIds(left.id, right.id));
    group.forEach((edge, index) => {
      lanes.set(edge.id, {
        offset: (index - (group.length - 1) / 2) * parallelGap,
        index,
        count: group.length,
      });
    });
  }
  return lanes;
}

function uniqueSorted(values: readonly number[]): number[] {
  return [...new Set(values)].sort((left, right) => left - right);
}

function samePoint(first: Point, second: Point): boolean {
  return (
    Math.abs(first.x - second.x) < EPSILON &&
    Math.abs(first.y - second.y) < EPSILON
  );
}

function manhattan(first: Point, second: Point): number {
  return Math.abs(first.x - second.x) + Math.abs(first.y - second.y);
}

function compareIds(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function validateOptions(options: EdgeRoutingOptions): void {
  for (const [name, value] of [
    ['clearance', options.clearance],
  ] as const) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      throw new RangeError(`${name} must be a non-negative finite number.`);
    }
  }
  for (const [name, value] of [
    ['parallelGap', options.parallelGap],
    ['selfLoopGap', options.selfLoopGap],
  ] as const) {
    if (value !== undefined && (!Number.isFinite(value) || value <= 0)) {
      throw new RangeError(`${name} must be a positive finite number.`);
    }
  }
  const maxSearchNodes = options.maxSearchNodes ?? DEFAULT_MAX_SEARCH_NODES;
  if (!Number.isInteger(maxSearchNodes) || maxSearchNodes < 1) {
    throw new RangeError('maxSearchNodes must be a positive integer.');
  }
  const regionCrossingPenalty =
    options.regionCrossingPenalty ?? DEFAULT_REGION_CROSSING_PENALTY;
  if (
    !Number.isFinite(regionCrossingPenalty) ||
    regionCrossingPenalty < 0
  ) {
    throw new RangeError(
      'regionCrossingPenalty must be a non-negative finite number.',
    );
  }
}

class MinHeap {
  private readonly values: HeapItem[] = [];

  get size(): number {
    return this.values.length;
  }

  push(value: HeapItem): void {
    this.values.push(value);
    let index = this.values.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (compareHeap(this.values[parent]!, value) <= 0) {
        break;
      }
      this.values[index] = this.values[parent]!;
      index = parent;
    }
    this.values[index] = value;
  }

  pop(): HeapItem | undefined {
    if (this.values.length === 0) {
      return undefined;
    }
    const first = this.values[0]!;
    const last = this.values.pop()!;
    if (this.values.length > 0) {
      let index = 0;
      while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        if (left >= this.values.length) {
          break;
        }
        const child =
          right < this.values.length &&
          compareHeap(this.values[right]!, this.values[left]!) < 0
            ? right
            : left;
        if (compareHeap(last, this.values[child]!) <= 0) {
          break;
        }
        this.values[index] = this.values[child]!;
        index = child;
      }
      this.values[index] = last;
    }
    return first;
  }
}

function compareHeap(
  left: HeapItem,
  right: HeapItem,
): number {
  return left.priority - right.priority || left.order - right.order;
}
