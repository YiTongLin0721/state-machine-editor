import { getNodeBoundaryPoint } from '../src/model/geometry';
import type {
  DiagramGraph,
  Edge,
  EdgeId,
  EdgeRoute,
  LayoutData,
  NodeGeometry,
  NodeId,
  Point,
  Rect,
} from '../src/model/types';
import type {
  LayerOrdering,
  LayeredLayoutGraph,
} from '../src/layout/algorithm-types';
import { countTotalCrossings } from '../src/layout/crossing-count';

const EPSILON = 1e-8;
const PARALLEL_SINE_TOLERANCE = 1e-8;

export interface LayoutQualityOptions {
  readonly combinatorialCrossingCount?: number | null;
  readonly routingFailureEdgeIds?: readonly EdgeId[];
  readonly additionalRoutingFailures?: number;
  readonly runtimeMs?: number;
}

export interface LayoutQualityMetrics {
  readonly combinatorialCrossingCount: number | null;
  readonly geometricEdgeCrossingCount: number;
  readonly nodeOverlapCount: number;
  readonly edgeNodeIntersectionCount: number;
  readonly totalEdgeLength: number;
  readonly edgeBendCount: number;
  readonly collinearEdgeOverlapLength: number;
  readonly diagramBoundingArea: number;
  readonly regionContainmentViolationCount: number;
  readonly routingFailureCount: number;
  readonly missingGeometryCount: number;
  readonly runtimeMs: number | null;
  readonly qualityRank: readonly number[];
}

interface EdgePath {
  readonly edge: Edge;
  readonly points: readonly Point[];
  readonly segments: readonly Segment[];
}

interface Segment {
  readonly start: Point;
  readonly end: Point;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

type SegmentIntersection =
  | { readonly kind: 'none' }
  | { readonly kind: 'touch' }
  | { readonly kind: 'crossing'; readonly point: Point }
  | { readonly kind: 'overlap'; readonly length: number };

export function countCombinatorialCrossings(
  graph: LayeredLayoutGraph,
  ordering: LayerOrdering,
): number {
  return countTotalCrossings(graph, ordering);
}

export function evaluateLayoutQuality(
  graph: DiagramGraph,
  layout: LayoutData,
  options: LayoutQualityOptions = {},
): LayoutQualityMetrics {
  const combinatorialCrossingCount =
    options.combinatorialCrossingCount ?? null;
  if (
    combinatorialCrossingCount !== null &&
    (!Number.isInteger(combinatorialCrossingCount) ||
      combinatorialCrossingCount < 0)
  ) {
    throw new RangeError('Combinatorial crossing count must be non-negative.');
  }
  const additionalRoutingFailures = options.additionalRoutingFailures ?? 0;
  if (
    !Number.isInteger(additionalRoutingFailures) ||
    additionalRoutingFailures < 0
  ) {
    throw new RangeError('Additional routing failures must be non-negative.');
  }
  const runtimeMs = options.runtimeMs ?? null;
  if (runtimeMs !== null && (!Number.isFinite(runtimeMs) || runtimeMs < 0)) {
    throw new RangeError('Runtime must be a non-negative finite number.');
  }

  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const nodeGeometry = new Map<NodeId, NodeGeometry>();
  const nodeRects = new Map<NodeId, Rect>();
  let missingGeometryCount = 0;
  for (const node of graph.nodes) {
    const geometry = Object.hasOwn(layout.nodeGeometry, node.id)
      ? layout.nodeGeometry[node.id]
      : undefined;
    if (!geometry || !isValidNodeGeometry(geometry)) {
      missingGeometryCount += 1;
      continue;
    }
    nodeGeometry.set(node.id, geometry);
    nodeRects.set(node.id, nodeRect(geometry));
  }

  const regionRects = new Map<string, Rect>();
  for (const region of graph.regions) {
    const geometry = Object.hasOwn(layout.regionGeometry, region.id)
      ? layout.regionGeometry[region.id]
      : undefined;
    if (!geometry || !isValidRect(geometry.bounds)) {
      missingGeometryCount += 1;
      continue;
    }
    regionRects.set(region.id, geometry.bounds);
  }

  const routingFailures = new Set(options.routingFailureEdgeIds ?? []);
  const edgePaths: EdgePath[] = [];
  for (const edge of graph.edges) {
    const route = Object.hasOwn(layout.edgeRoutes, edge.id)
      ? layout.edgeRoutes[edge.id]
      : undefined;
    const source = nodeById.get(edge.source);
    const target = nodeById.get(edge.target);
    const sourceGeometry = nodeGeometry.get(edge.source);
    const targetGeometry = nodeGeometry.get(edge.target);
    if (
      !route ||
      !isValidRoute(route) ||
      !source ||
      !target ||
      !sourceGeometry ||
      !targetGeometry ||
      routingFailures.has(edge.id)
    ) {
      routingFailures.add(edge.id);
      continue;
    }
    const points = routePath(
      route,
      source,
      target,
      sourceGeometry,
      targetGeometry,
    );
    const segments = mergeCollinearSegments(points);
    if (segments.length === 0) {
      routingFailures.add(edge.id);
      continue;
    }
    edgePaths.push({ edge, points, segments });
  }

  const nodeOverlapCount = countRectOverlaps([...nodeRects.values()]);
  const geometricEdgeCrossingCount = countEdgeCrossings(edgePaths);
  const collinearEdgeOverlapLength = countCollinearEdgeOverlap(edgePaths);
  const edgeNodeIntersectionCount = countEdgeNodeIntersections(
    edgePaths,
    nodeRects,
  );
  const totalEdgeLength = edgePaths.reduce(
    (total, path) => total + path.segments.reduce(
      (length, segment) => length + distance(segment.start, segment.end),
      0,
    ),
    0,
  );
  const edgeBendCount = edgePaths.reduce(
    (total, path) => total + countBends(path.segments),
    0,
  );
  const diagramBoundingArea = boundingArea([
    ...nodeRects.values(),
    ...regionRects.values(),
    ...edgePaths.flatMap((path) => path.points.map(pointRect)),
  ]);
  const regionContainmentViolationCount = countRegionContainmentViolations(
    graph,
    nodeRects,
    regionRects,
  );
  const routingFailureCount =
    routingFailures.size + additionalRoutingFailures;

  return {
    combinatorialCrossingCount,
    geometricEdgeCrossingCount,
    nodeOverlapCount,
    edgeNodeIntersectionCount,
    totalEdgeLength,
    edgeBendCount,
    collinearEdgeOverlapLength,
    diagramBoundingArea,
    regionContainmentViolationCount,
    routingFailureCount,
    missingGeometryCount,
    runtimeMs,
    qualityRank: [
      routingFailureCount,
      missingGeometryCount,
      geometricEdgeCrossingCount,
      combinatorialCrossingCount ?? Number.MAX_SAFE_INTEGER,
      nodeOverlapCount,
      edgeNodeIntersectionCount,
      collinearEdgeOverlapLength,
      totalEdgeLength,
      edgeBendCount,
      diagramBoundingArea,
      regionContainmentViolationCount,
    ],
  };
}

function routePath(
  route: EdgeRoute,
  source: DiagramGraph['nodes'][number],
  target: DiagramGraph['nodes'][number],
  sourceGeometry: NodeGeometry,
  targetGeometry: NodeGeometry,
): Point[] {
  const firstToward = route.waypoints[0] ?? targetGeometry.center;
  const lastToward =
    route.waypoints[route.waypoints.length - 1] ?? sourceGeometry.center;
  return [
    getNodeBoundaryPoint(source.kind, sourceGeometry, firstToward),
    ...route.waypoints,
    getNodeBoundaryPoint(target.kind, targetGeometry, lastToward),
  ];
}

function isValidRoute(route: EdgeRoute): boolean {
  return (
    (route.mode === 'manual' || (route.mode === 'auto' && !route.stale)) &&
    Array.isArray(route.waypoints) &&
    route.waypoints.every(isPoint)
  );
}

function isValidNodeGeometry(geometry: NodeGeometry): boolean {
  return (
    isPoint(geometry.center) &&
    Number.isFinite(geometry.size.width) &&
    Number.isFinite(geometry.size.height) &&
    geometry.size.width > 0 &&
    geometry.size.height > 0
  );
}

function isValidRect(rect: Rect): boolean {
  return (
    Number.isFinite(rect.x) &&
    Number.isFinite(rect.y) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    rect.width > 0 &&
    rect.height > 0
  );
}

function isPoint(point: Point): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function nodeRect(geometry: NodeGeometry): Rect {
  return {
    x: geometry.center.x - geometry.size.width / 2,
    y: geometry.center.y - geometry.size.height / 2,
    width: geometry.size.width,
    height: geometry.size.height,
  };
}

function pointRect(point: Point): Rect {
  return { x: point.x, y: point.y, width: 0, height: 0 };
}

function countRectOverlaps(rectangles: readonly Rect[]): number {
  let count = 0;
  for (let firstIndex = 0; firstIndex < rectangles.length; firstIndex += 1) {
    for (
      let secondIndex = firstIndex + 1;
      secondIndex < rectangles.length;
      secondIndex += 1
    ) {
      if (rectanglesOverlap(rectangles[firstIndex]!, rectangles[secondIndex]!)) {
        count += 1;
      }
    }
  }
  return count;
}

function rectanglesOverlap(first: Rect, second: Rect): boolean {
  return (
    Math.min(first.x + first.width, second.x + second.width) >
      Math.max(first.x, second.x) + EPSILON &&
    Math.min(first.y + first.height, second.y + second.height) >
      Math.max(first.y, second.y) + EPSILON
  );
}

function mergeCollinearSegments(points: readonly Point[]): Segment[] {
  const segments: Segment[] = [];
  for (let index = 1; index < points.length; index += 1) {
    const start = points[index - 1]!;
    const end = points[index]!;
    if (distance(start, end) <= EPSILON) {
      continue;
    }
    const previous = segments.at(-1);
    if (
      previous &&
      samePoint(previous.end, start) &&
      sameDirection(previous.start, previous.end, end)
    ) {
      segments[segments.length - 1] = makeSegment(previous.start, end);
    } else {
      segments.push(makeSegment(start, end));
    }
  }
  return segments;
}

function sameDirection(start: Point, middle: Point, end: Point): boolean {
  const first = subtract(middle, start);
  const second = subtract(end, middle);
  return (
    Math.abs(cross(first, second)) <= EPSILON &&
    first.x * second.x + first.y * second.y > 0
  );
}

function countEdgeCrossings(paths: readonly EdgePath[]): number {
  let count = 0;
  for (let firstIndex = 0; firstIndex < paths.length; firstIndex += 1) {
    const first = paths[firstIndex]!;
    for (
      let secondIndex = firstIndex + 1;
      secondIndex < paths.length;
      secondIndex += 1
    ) {
      const second = paths[secondIndex]!;
      const crossingPoints = new Set<string>();
      for (const firstSegment of first.segments) {
        for (const secondSegment of second.segments) {
          if (!segmentBoundsOverlap(firstSegment, secondSegment)) {
            continue;
          }
          const intersection = intersectSegments(firstSegment, secondSegment);
          if (intersection.kind === 'crossing') {
            crossingPoints.add(pointKey(intersection.point));
          }
        }
      }
      count += crossingPoints.size;
    }
  }
  return count;
}

function countCollinearEdgeOverlap(paths: readonly EdgePath[]): number {
  let overlap = 0;
  for (let firstIndex = 0; firstIndex < paths.length; firstIndex += 1) {
    for (
      let secondIndex = firstIndex + 1;
      secondIndex < paths.length;
      secondIndex += 1
    ) {
      const first = paths[firstIndex]!;
      const second = paths[secondIndex]!;
      for (const firstSegment of first.segments) {
        for (const secondSegment of second.segments) {
          if (!segmentBoundsOverlap(firstSegment, secondSegment)) {
            continue;
          }
          const intersection = intersectSegments(firstSegment, secondSegment);
          if (intersection.kind === 'overlap') {
            overlap += intersection.length;
          }
        }
      }
    }
  }
  return overlap;
}

function makeSegment(start: Point, end: Point): Segment {
  return {
    start,
    end,
    minX: Math.min(start.x, end.x),
    maxX: Math.max(start.x, end.x),
    minY: Math.min(start.y, end.y),
    maxY: Math.max(start.y, end.y),
  };
}

function segmentBoundsOverlap(first: Segment, second: Segment): boolean {
  return (
    first.maxX >= second.minX - EPSILON &&
    second.maxX >= first.minX - EPSILON &&
    first.maxY >= second.minY - EPSILON &&
    second.maxY >= first.minY - EPSILON
  );
}

function intersectSegments(
  first: Segment,
  second: Segment,
): SegmentIntersection {
  const firstVector = subtract(first.end, first.start);
  const secondVector = subtract(second.end, second.start);
  const offset = subtract(second.start, first.start);
  const denominator = cross(firstVector, secondVector);
  const firstLength = distance(first.start, first.end);
  const secondLength = distance(second.start, second.end);
  const parallelTolerance = PARALLEL_SINE_TOLERANCE * firstLength * secondLength;

  if (Math.abs(denominator) > parallelTolerance) {
    const firstParameter = cross(offset, secondVector) / denominator;
    const secondParameter = cross(offset, firstVector) / denominator;
    if (
      firstParameter < -EPSILON ||
      firstParameter > 1 + EPSILON ||
      secondParameter < -EPSILON ||
      secondParameter > 1 + EPSILON
    ) {
      return { kind: 'none' };
    }
    if (
      firstParameter <= EPSILON ||
      firstParameter >= 1 - EPSILON ||
      secondParameter <= EPSILON ||
      secondParameter >= 1 - EPSILON
    ) {
      return { kind: 'touch' };
    }
    return {
      kind: 'crossing',
      point: {
        x: first.start.x + firstParameter * firstVector.x,
        y: first.start.y + firstParameter * firstVector.y,
      },
    };
  }

  // Cross products have squared length units. Scale the distance tolerance
  // only by the length of the line defining each perpendicular distance.
  if (
    Math.abs(cross(offset, firstVector)) > EPSILON * firstLength ||
    Math.abs(cross(subtract(second.end, first.start), firstVector)) >
      EPSILON * firstLength ||
    Math.abs(cross(offset, secondVector)) > EPSILON * secondLength ||
    Math.abs(cross(subtract(first.end, second.start), secondVector)) >
      EPSILON * secondLength
  ) {
    return { kind: 'none' };
  }

  // Project onto the bisector of the aligned unit vectors so overlap length
  // uses the same axis when either segment is reordered or reversed.
  const alignment =
    firstVector.x * secondVector.x + firstVector.y * secondVector.y < 0 ? -1 : 1;
  const axisX = firstVector.x / firstLength + alignment * secondVector.x / secondLength;
  const axisY = firstVector.y / firstLength + alignment * secondVector.y / secondLength;
  const axisLength = Math.hypot(axisX, axisY);
  const project = (point: Point): number => {
    const relative = subtract(point, first.start);
    return (relative.x * axisX + relative.y * axisY) / axisLength;
  };

  const firstEnd = project(first.end);
  const secondStart = project(second.start);
  const secondEnd = project(second.end);
  const overlapStart = Math.max(
    Math.min(0, firstEnd),
    Math.min(secondStart, secondEnd),
  );
  const overlapEnd = Math.min(
    Math.max(0, firstEnd),
    Math.max(secondStart, secondEnd),
  );
  const length = overlapEnd - overlapStart;
  return length <= EPSILON ? { kind: 'touch' } : { kind: 'overlap', length };
}

function countEdgeNodeIntersections(
  paths: readonly EdgePath[],
  nodeRects: ReadonlyMap<NodeId, Rect>,
): number {
  let count = 0;
  for (const path of paths) {
    for (const [nodeId, rect] of nodeRects) {
      if (
        nodeId === path.edge.source ||
        nodeId === path.edge.target
      ) {
        continue;
      }
      if (
        path.segments.some((segment) =>
          segmentIntersectsRectInterior(segment, rect),
        )
      ) {
        count += 1;
      }
    }
  }
  return count;
}

function segmentIntersectsRectInterior(segment: Segment, rect: Rect): boolean {
  let entry = 0;
  let exit = 1;
  for (const [start, delta, minimum, maximum] of [
    [segment.start.x, segment.end.x - segment.start.x, rect.x, rect.x + rect.width],
    [segment.start.y, segment.end.y - segment.start.y, rect.y, rect.y + rect.height],
  ]) {
    if (Math.abs(delta) <= EPSILON) {
      if (start <= minimum + EPSILON || start >= maximum - EPSILON) {
        return false;
      }
      continue;
    }
    const first = (minimum - start) / delta;
    const second = (maximum - start) / delta;
    entry = Math.max(entry, Math.min(first, second));
    exit = Math.min(exit, Math.max(first, second));
    if (exit - entry <= EPSILON) {
      return false;
    }
  }
  return exit - entry > EPSILON && exit > EPSILON && entry < 1 - EPSILON;
}

function countBends(segments: readonly Segment[]): number {
  let bends = 0;
  for (let index = 1; index < segments.length; index += 1) {
    const previous = subtract(
      segments[index - 1]!.end,
      segments[index - 1]!.start,
    );
    const current = subtract(
      segments[index]!.end,
      segments[index]!.start,
    );
    const scale = Math.max(1, distance(segments[index - 1]!.start, segments[index - 1]!.end) * distance(segments[index]!.start, segments[index]!.end));
    if (
      Math.abs(cross(previous, current)) > EPSILON * scale ||
      previous.x * current.x + previous.y * current.y < 0
    ) {
      bends += 1;
    }
  }
  return bends;
}

function countRegionContainmentViolations(
  graph: DiagramGraph,
  nodeRects: ReadonlyMap<NodeId, Rect>,
  regionRects: ReadonlyMap<string, Rect>,
): number {
  let violations = 0;
  for (const region of graph.regions) {
    const bounds = regionRects.get(region.id);
    if (!bounds) {
      violations += region.nodeIds.length;
      violations += graph.regions.filter(
        (child) => child.parentId === region.id,
      ).length;
      continue;
    }
    for (const nodeId of region.nodeIds) {
      const rect = nodeRects.get(nodeId);
      if (!rect || !contains(bounds, rect)) {
        violations += 1;
      }
    }
    for (const child of graph.regions) {
      if (child.parentId !== region.id) {
        continue;
      }
      const childBounds = regionRects.get(child.id);
      if (!childBounds || !contains(bounds, childBounds)) {
        violations += 1;
      }
    }
  }
  return violations;
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x - EPSILON &&
    inner.y >= outer.y - EPSILON &&
    inner.x + inner.width <= outer.x + outer.width + EPSILON &&
    inner.y + inner.height <= outer.y + outer.height + EPSILON
  );
}

function boundingArea(rectangles: readonly Rect[]): number {
  if (rectangles.length === 0) {
    return 0;
  }
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const rect of rectangles) {
    left = Math.min(left, rect.x);
    top = Math.min(top, rect.y);
    right = Math.max(right, rect.x + rect.width);
    bottom = Math.max(bottom, rect.y + rect.height);
  }
  return (right - left) * (bottom - top);
}

function pointKey(point: Point): string {
  return `${point.x.toFixed(8)},${point.y.toFixed(8)}`;
}

function samePoint(first: Point, second: Point): boolean {
  return (
    Math.abs(first.x - second.x) <= EPSILON &&
    Math.abs(first.y - second.y) <= EPSILON
  );
}

function subtract(first: Point, second: Point): Point {
  return { x: first.x - second.x, y: first.y - second.y };
}

function cross(first: Point, second: Point): number {
  return first.x * second.y - first.y * second.x;
}

function distance(first: Point, second: Point): number {
  return Math.hypot(first.x - second.x, first.y - second.y);
}