import type {
  LayerOrdering,
  LayeredLayoutGraph,
  LayoutVertex,
  LayoutVertexId,
} from './algorithm-types';
import type { CrossingReductionResult } from './algorithm-types';
import type { LayoutInput } from './contracts';
import type { NodeGeometry, NodeId, Point, Size } from '../model/types';

export type LayoutDirection =
  | 'top-to-bottom'
  | 'bottom-to-top'
  | 'left-to-right'
  | 'right-to-left';

export interface CoordinateAssignmentOptions {
  readonly nodeGap?: number;
  readonly layerGap?: number;
  readonly dummyGap?: number;
  readonly direction?: LayoutDirection;
}

export type CoordinateDiagnosticCode =
  | 'fixed-node-overlap'
  | 'fixed-layer-order-conflict'
  | 'fixed-geometry-collision'
  | 'generated-node-shifted'
  | 'region-layout-unsupported';

export interface CoordinateDiagnostic {
  readonly code: CoordinateDiagnosticCode;
  readonly message: string;
  readonly entityIds: readonly string[];
}

export interface CoordinateAssignmentResult {
  readonly nodeGeometry: Partial<Record<NodeId, NodeGeometry>>;
  readonly allNodeGeometry: ReadonlyMap<NodeId, NodeGeometry>;
  readonly vertexCenters: ReadonlyMap<LayoutVertexId, Point>;
  readonly diagnostics: readonly CoordinateDiagnostic[];
}

const DEFAULT_NODE_GAP = 48;
const DEFAULT_LAYER_GAP = 80;
const DEFAULT_DUMMY_GAP = 24;
const ALIGNMENT_PASSES = 4;

export function assignCoordinates(
  graph: LayeredLayoutGraph,
  crossingReduction: CrossingReductionResult,
  input: LayoutInput,
  options: CoordinateAssignmentOptions = {},
): CoordinateAssignmentResult {
  const ordering = crossingReduction.bestOrdering;
  validateOptions(options);
  validateOrdering(graph, ordering);

  const nodeGap = options.nodeGap ?? DEFAULT_NODE_GAP;
  const layerGap = options.layerGap ?? DEFAULT_LAYER_GAP;
  const dummyGap = options.dummyGap ?? DEFAULT_DUMMY_GAP;
  const direction = options.direction ?? 'top-to-bottom';
  const axes = axesForDirection(direction);
  const diagnostics: CoordinateDiagnostic[] = [];
  const reported = new Set<string>();
  const centers = new Map<LayoutVertexId, Point>();
  const fixedIds = new Set<NodeId>();
  const nodeSizes = new Map<NodeId, Size>();

  for (const vertex of graph.vertices) {
    if (vertex.kind !== 'real') {
      continue;
    }
    const saved = getOwn(input.existingLayout.nodeGeometry, vertex.id);
    const size = saved?.size ?? vertex.node.size;
    if (
      !Number.isFinite(size.width) ||
      !Number.isFinite(size.height) ||
      size.width <= 0 ||
      size.height <= 0 ||
      (saved &&
        (!Number.isFinite(saved.center.x) ||
          !Number.isFinite(saved.center.y)))
    ) {
      throw new RangeError(
        `Node "${vertex.id}" has invalid saved geometry or dimensions.`,
      );
    }
    nodeSizes.set(vertex.id, { ...size });
    if (saved) {
      fixedIds.add(vertex.id);
      centers.set(vertex.id, { ...saved.center });
    }
  }

  const layerMainSizes = ordering.map((layer) =>
    Math.max(
      0,
      ...layer.map((vertexId) => {
        const vertex = graph.vertexById.get(vertexId)!;
        return mainSize(vertex, nodeSizes, axes.mainAxis);
      }),
    ),
  );
  const layerMainCenters: number[] = [];
  let mainCursor = 0;
  for (const size of layerMainSizes) {
    layerMainCenters.push(mainCursor + size / 2);
    mainCursor += size + layerGap;
  }

  for (let layerIndex = 0; layerIndex < ordering.length; layerIndex += 1) {
    const layer = ordering[layerIndex]!;
    let previousVertex: LayoutVertex | undefined;
    let previousCross = 0;
    for (let index = 0; index < layer.length; index += 1) {
      const vertex = graph.vertexById.get(layer[index]!)!;
      const crossSize = vertexCrossSize(vertex, nodeSizes, axes.crossAxis);
      const saved = vertex.kind === 'real'
        ? getOwn(input.existingLayout.nodeGeometry, vertex.id)
        : undefined;
      const cross = saved
        ? coordinateOnAxis(saved.center, axes.crossAxis)
        : previousVertex
          ? previousCross +
            vertexCrossSize(previousVertex, nodeSizes, axes.crossAxis) / 2 +
            gapBetween(previousVertex, vertex, nodeGap, dummyGap) +
            crossSize / 2
          : crossSize / 2;

      if (!Number.isFinite(cross)) {
        throw new RangeError(
          `Coordinate assignment produced a non-finite center for "${vertex.id}".`,
        );
      }
      if (!saved) {
        centers.set(
          vertex.id,
          pointFromAxes(cross, layerMainCenters[layerIndex]!, axes),
        );
      }
      previousVertex = vertex;
      previousCross = cross;
    }
  }

  for (let pass = 0; pass < ALIGNMENT_PASSES; pass += 1) {
    const layerIndexes =
      pass % 2 === 0
        ? Array.from({ length: ordering.length }, (_, index) => index)
        : Array.from(
            { length: ordering.length },
            (_, index) => ordering.length - index - 1,
          );
    for (const layerIndex of layerIndexes) {
      alignLayer(
        graph,
        ordering,
        layerIndex,
        centers,
        fixedIds,
        nodeSizes,
        axes,
        nodeGap,
        dummyGap,
      );
    }
  }

  const allNodeGeometry = new Map<NodeId, NodeGeometry>();
  for (const vertex of graph.vertices) {
    if (vertex.kind !== 'real') {
      continue;
    }
    const center = centers.get(vertex.id)!;
    if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) {
      throw new RangeError(
        `Coordinate assignment produced a non-finite center for "${vertex.id}".`,
      );
    }
    const geometry: NodeGeometry = {
      center: { ...center },
      size: { ...nodeSizes.get(vertex.id)! },
    };
    allNodeGeometry.set(vertex.id, geometry);
  }

  avoidFixedAndGeneratedOverlap(
    graph,
    ordering,
    allNodeGeometry,
    centers,
    fixedIds,
    nodeSizes,
    axes,
    nodeGap,
    dummyGap,
    diagnostics,
    reported,
  );

  reportRemainingOverlaps(
    allNodeGeometry,
    fixedIds,
    diagnostics,
    reported,
  );
  reportLayerOrderConflicts(
    graph,
    ordering,
    allNodeGeometry,
    centers,
    fixedIds,
    axes,
    nodeGap,
    dummyGap,
    layerGap,
    diagnostics,
    reported,
  );

  const generated = [...allNodeGeometry]
    .filter(([nodeId]) => !fixedIds.has(nodeId))
    .map(([nodeId, geometry]) => [
      nodeId,
      {
        center: { ...geometry.center },
        size: { ...geometry.size },
      },
    ] as const);

  if (graph.sourceGraph.regions.length > 0) {
    reportDiagnostic(
      diagnostics,
      reported,
      'region-layout-unsupported',
      'Region data is retained, but this flat coordinate stage does not position region bounds.',
      graph.sourceGraph.regions.map((region) => region.id),
    );
  }

  return {
    nodeGeometry: Object.fromEntries(generated),
    allNodeGeometry,
    vertexCenters: new Map(
      [...centers].map(([id, center]) => [id, { ...center }]),
    ),
    diagnostics,
  };
}

function alignLayer(
  graph: LayeredLayoutGraph,
  ordering: LayerOrdering,
  layerIndex: number,
  centers: Map<LayoutVertexId, Point>,
  fixedIds: ReadonlySet<NodeId>,
  nodeSizes: ReadonlyMap<NodeId, Size>,
  axes: Axes,
  nodeGap: number,
  dummyGap: number,
): void {
  const layer = ordering[layerIndex]!;
  if (layer.length < 2) {
    return;
  }

  const desired = new Map<LayoutVertexId, number>();
  const neighborsByVertex = adjacentVerticesByLayer(graph, layerIndex);
  for (const vertexId of layer) {
    const vertex = graph.vertexById.get(vertexId)!;
    if (vertex.kind === 'real' && fixedIds.has(vertex.id)) {
      desired.set(
        vertexId,
        coordinateOnAxis(centers.get(vertexId)!, axes.crossAxis),
      );
      continue;
    }
    const neighborPositions = (neighborsByVertex.get(vertexId) ?? [])
      .map((neighborId) => centers.get(neighborId))
      .filter((point): point is Point => point !== undefined)
      .map((point) => coordinateOnAxis(point, axes.crossAxis));
    const current = coordinateOnAxis(centers.get(vertexId)!, axes.crossAxis);
    const target =
      neighborPositions.length === 0
        ? current
        : neighborPositions.reduce((sum, value) => sum + value, 0) /
          neighborPositions.length;
    desired.set(vertexId, (current + target) / 2);
  }

  for (const vertexId of layer) {
    const vertex = graph.vertexById.get(vertexId)!;
    if (vertex.kind === 'real' && fixedIds.has(vertex.id)) {
      continue;
    }
    centers.set(
      vertexId,
      pointWithCross(
        centers.get(vertexId)!,
        desired.get(vertexId)!,
        axes,
      ),
    );
  }

  for (let index = 1; index < layer.length; index += 1) {
    const previousId = layer[index - 1]!;
    const currentId = layer[index]!;
    const previous = graph.vertexById.get(previousId)!;
    const current = graph.vertexById.get(currentId)!;
    const minimum = coordinateOnAxis(centers.get(previousId)!, axes.crossAxis) +
      vertexCrossSize(previous, nodeSizes, axes.crossAxis) / 2 +
      gapBetween(previous, current, nodeGap, dummyGap) +
      vertexCrossSize(current, nodeSizes, axes.crossAxis) / 2;
    const currentCross = coordinateOnAxis(
      centers.get(currentId)!,
      axes.crossAxis,
    );
    if (currentCross >= minimum) {
      continue;
    }

    if (current.kind === 'real' && fixedIds.has(current.id)) {
      continue;
    }
    centers.set(
      currentId,
      pointWithCross(
        centers.get(currentId)!,
        minimum,
        axes,
      ),
    );
  }

  for (let index = layer.length - 2; index >= 0; index -= 1) {
    const currentId = layer[index]!;
    const nextId = layer[index + 1]!;
    const current = graph.vertexById.get(currentId)!;
    const next = graph.vertexById.get(nextId)!;
    const maximum = coordinateOnAxis(centers.get(nextId)!, axes.crossAxis) -
      vertexCrossSize(next, nodeSizes, axes.crossAxis) / 2 -
      gapBetween(current, next, nodeGap, dummyGap) -
      vertexCrossSize(current, nodeSizes, axes.crossAxis) / 2;
    const currentCross = coordinateOnAxis(
      centers.get(currentId)!,
      axes.crossAxis,
    );
    if (currentCross <= maximum) {
      continue;
    }
    if (current.kind === 'real' && fixedIds.has(current.id)) {
      continue;
    }
    centers.set(
      currentId,
      pointWithCross(
        centers.get(currentId)!,
        maximum,
        axes,
      ),
    );
  }
}

function adjacentVerticesByLayer(
  graph: LayeredLayoutGraph,
  layerIndex: number,
): ReadonlyMap<LayoutVertexId, readonly LayoutVertexId[]> {
  const neighbors = new Map<LayoutVertexId, LayoutVertexId[]>();
  for (const pairIndex of [layerIndex - 1, layerIndex]) {
    if (pairIndex < 0 || pairIndex >= graph.layers.length - 1) {
      continue;
    }
    for (const segment of graph.segmentsByLayerPair.get(pairIndex) ?? []) {
      const currentVertex =
        pairIndex === layerIndex ? segment.source : segment.target;
      const neighbor =
        pairIndex === layerIndex ? segment.target : segment.source;
      const list = neighbors.get(currentVertex) ?? [];
      list.push(neighbor);
      neighbors.set(currentVertex, list);
    }
  }
  return neighbors;
}

function avoidFixedAndGeneratedOverlap(
  graph: LayeredLayoutGraph,
  ordering: LayerOrdering,
  geometries: Map<NodeId, NodeGeometry>,
  centers: Map<LayoutVertexId, Point>,
  fixedIds: ReadonlySet<NodeId>,
  nodeSizes: ReadonlyMap<NodeId, Size>,
  axes: Axes,
  nodeGap: number,
  dummyGap: number,
  diagnostics: CoordinateDiagnostic[],
  reported: Set<string>,
): void {
  const fixed = [...geometries.entries()]
    .filter(([nodeId]) => fixedIds.has(nodeId))
    .map(([nodeId, geometry]) => ({ nodeId, geometry }));
  const placedGeneratedIds: NodeId[] = [];

  for (let layerIndex = 0; layerIndex < ordering.length; layerIndex += 1) {
    const layer = ordering[layerIndex]!;
    for (let index = 0; index < layer.length; index += 1) {
      const vertexId = layer[index]!;
      const vertex = graph.vertexById.get(vertexId)!;
      if (vertex.kind !== 'real' || fixedIds.has(vertex.id)) {
        continue;
      }

      const geometry = geometries.get(vertex.id)!;
      let candidate = { ...geometry.center };
      const previousId = layer[index - 1];
      if (previousId) {
        const previous = graph.vertexById.get(previousId)!;
        const previousCenter = centers.get(previousId)!;
        const previousCrossSize =
          previous.kind === 'dummy'
            ? 0
            : crossSizeOf(
                geometries.get(previous.id)!.size,
                axes.crossAxis,
              );
        const minimumCross =
          coordinateOnAxis(previousCenter, axes.crossAxis) +
          previousCrossSize / 2 +
          gapBetween(
            previous,
            vertex,
            nodeGap,
            dummyGap,
          ) +
          vertexCrossSize(vertex, nodeSizes, axes.crossAxis) / 2;
        if (coordinateOnAxis(candidate, axes.crossAxis) < minimumCross) {
          candidate = pointWithCross(candidate, minimumCross, axes);
        }
      }
      const obstacles = [
        ...fixed,
        ...placedGeneratedIds.map((nodeId) => ({
          nodeId,
          geometry: geometries.get(nodeId)!,
        })),
      ].sort(
        (left, right) =>
          crossRightEdge(left.geometry, axes.crossAxis) -
          crossRightEdge(right.geometry, axes.crossAxis),
      );
      for (const obstacle of obstacles) {
        if (
          !rectanglesOverlap(
            candidate,
            geometry.size,
            obstacle.geometry.center,
            obstacle.geometry.size,
          )
        ) {
          continue;
        }
        const nextCross =
          crossRightEdge(obstacle.geometry, axes.crossAxis) +
          vertexCrossSize(vertex, nodeSizes, axes.crossAxis) / 2 +
          nodeGap;
        candidate = pointWithCross(candidate, nextCross, axes);
        reportDiagnostic(
          diagnostics,
          reported,
          fixedIds.has(obstacle.nodeId)
            ? 'fixed-geometry-collision'
            : 'generated-node-shifted',
          `Generated node "${vertex.id}" was shifted to avoid overlap with "${obstacle.nodeId}".`,
          [vertex.id, obstacle.nodeId],
        );
      }

      if (!Number.isFinite(candidate.x) || !Number.isFinite(candidate.y)) {
        throw new RangeError(
          `Coordinate assignment produced a non-finite center for "${vertex.id}".`,
        );
      }
      centers.set(vertex.id, candidate);
      geometries.set(vertex.id, {
        center: { ...candidate },
        size: { ...nodeSizes.get(vertex.id)! },
      });
      placedGeneratedIds.push(vertex.id);
    }

    for (const vertexId of layer) {
      const vertex = graph.vertexById.get(vertexId)!;
      if (vertex.kind !== 'dummy') {
        continue;
      }
      let candidate = { ...centers.get(vertexId)! };
      const obstacles = [...geometries.entries()]
        .map(([nodeId, geometry]) => ({ nodeId, geometry }))
        .sort(
          (left, right) =>
            crossRightEdge(left.geometry, axes.crossAxis) -
            crossRightEdge(right.geometry, axes.crossAxis),
        );
      for (const { nodeId, geometry } of obstacles) {
        if (!pointInsideRect(candidate, geometry.center, geometry.size)) {
          continue;
        }
        const nextCross =
          crossRightEdge(geometry, axes.crossAxis) +
          dummyGap;
        candidate = pointWithCross(candidate, nextCross, axes);
        reportDiagnostic(
          diagnostics,
          reported,
          'generated-node-shifted',
          `Dummy vertex "${vertexId}" was shifted away from node "${nodeId}".`,
          [vertexId, nodeId],
        );
      }
      centers.set(vertexId, candidate);
    }
  }
}

function reportRemainingOverlaps(
  geometries: ReadonlyMap<NodeId, NodeGeometry>,
  fixedIds: ReadonlySet<NodeId>,
  diagnostics: CoordinateDiagnostic[],
  reported: Set<string>,
): void {
  const entries = [...geometries.entries()];
  for (let firstIndex = 0; firstIndex < entries.length; firstIndex += 1) {
    const [firstId, first] = entries[firstIndex]!;
    for (let secondIndex = firstIndex + 1; secondIndex < entries.length; secondIndex += 1) {
      const [secondId, second] = entries[secondIndex]!;
      if (!rectanglesOverlap(first.center, first.size, second.center, second.size)) {
        continue;
      }
      const bothFixed = fixedIds.has(firstId) && fixedIds.has(secondId);
      reportDiagnostic(
        diagnostics,
        reported,
        bothFixed ? 'fixed-node-overlap' : 'fixed-geometry-collision',
        bothFixed
          ? `Fixed nodes "${firstId}" and "${secondId}" overlap; their saved positions are preserved.`
          : `Nodes "${firstId}" and "${secondId}" overlap after coordinate assignment.`,
        [firstId, secondId],
      );
    }
  }
}

function reportLayerOrderConflicts(
  graph: LayeredLayoutGraph,
  ordering: LayerOrdering,
  geometries: ReadonlyMap<NodeId, NodeGeometry>,
  centers: ReadonlyMap<LayoutVertexId, Point>,
  fixedIds: ReadonlySet<NodeId>,
  axes: Axes,
  nodeGap: number,
  dummyGap: number,
  layerGap: number,
  diagnostics: CoordinateDiagnostic[],
  reported: Set<string>,
): void {
  for (const layer of ordering) {
    for (let index = 1; index < layer.length; index += 1) {
      const previousId = layer[index - 1]!;
      const currentId = layer[index]!;
      const previous = graph.vertexById.get(previousId)!;
      const current = graph.vertexById.get(currentId)!;
      const previousCrossSize =
        previous.kind === 'dummy'
          ? 0
          : crossSizeOf(geometries.get(previous.id)!.size, axes.crossAxis);
      const currentCrossSize =
        current.kind === 'dummy'
          ? 0
          : crossSizeOf(geometries.get(current.id)!.size, axes.crossAxis);
      const minimum =
        coordinateOnAxis(centers.get(previousId)!, axes.crossAxis) +
        previousCrossSize / 2 +
        gapBetween(previous, current, nodeGap, dummyGap) +
        currentCrossSize / 2;
      if (
        coordinateOnAxis(centers.get(currentId)!, axes.crossAxis) <
        minimum
      ) {
        reportDiagnostic(
          diagnostics,
          reported,
          'fixed-layer-order-conflict',
          `Saved or constrained geometry for "${previousId}" and "${currentId}" cannot satisfy the layer ordering and spacing.`,
          [previousId, currentId],
        );
      }
    }
  }

  const realVertices = graph.vertices.filter(
    (vertex): vertex is Extract<LayoutVertex, { kind: 'real' }> =>
      vertex.kind === 'real',
  );
  for (const previous of realVertices) {
    for (const current of realVertices) {
      if (previous.layer >= current.layer) {
        continue;
      }
      if (!fixedIds.has(previous.id) && !fixedIds.has(current.id)) {
        continue;
      }
      const previousGeometry = geometries.get(previous.id)!;
      const currentGeometry = geometries.get(current.id)!;
      const previousMain =
        coordinateOnAxis(previousGeometry.center, axes.mainAxis) *
        axes.mainSign;
      const currentMain =
        coordinateOnAxis(currentGeometry.center, axes.mainAxis) *
        axes.mainSign;
      if (
        currentMain -
          crossSizeOf(currentGeometry.size, axes.mainAxis) / 2 <
        previousMain +
          crossSizeOf(previousGeometry.size, axes.mainAxis) / 2 +
          layerGap
      ) {
        reportDiagnostic(
          diagnostics,
          reported,
          'fixed-layer-order-conflict',
          `Saved or constrained geometry for "${previous.id}" and "${current.id}" conflicts with layer order or layer gap.`,
          [previous.id, current.id],
        );
      }
    }
  }
}

function validateOrdering(
  graph: LayeredLayoutGraph,
  ordering: LayerOrdering,
): void {
  if (ordering.length !== graph.layers.length) {
    throw new Error('Coordinate assignment requires one ordered list per layer.');
  }
  for (let layerIndex = 0; layerIndex < ordering.length; layerIndex += 1) {
    const expected = new Set(graph.layers[layerIndex]);
    const actual = ordering[layerIndex]!;
    if (
      actual.length !== expected.size ||
      actual.some((vertexId) => !expected.has(vertexId)) ||
      new Set(actual).size !== actual.length
    ) {
      throw new Error(`Coordinate assignment received an invalid layer ${layerIndex}.`);
    }
  }
}

interface Axes {
  readonly mainAxis: 'x' | 'y';
  readonly crossAxis: 'x' | 'y';
  readonly mainSign: 1 | -1;
}

function axesForDirection(direction: LayoutDirection): Axes {
  switch (direction) {
    case 'top-to-bottom':
      return { mainAxis: 'y', crossAxis: 'x', mainSign: 1 };
    case 'bottom-to-top':
      return { mainAxis: 'y', crossAxis: 'x', mainSign: -1 };
    case 'left-to-right':
      return { mainAxis: 'x', crossAxis: 'y', mainSign: 1 };
    case 'right-to-left':
      return { mainAxis: 'x', crossAxis: 'y', mainSign: -1 };
  }
}

function validateOptions(options: CoordinateAssignmentOptions): void {
  for (const [name, value] of [
    ['nodeGap', options.nodeGap],
    ['layerGap', options.layerGap],
    ['dummyGap', options.dummyGap],
  ] as const) {
    if (
      value !== undefined &&
      (!Number.isFinite(value) || value < 0)
    ) {
      throw new RangeError(`${name} must be a non-negative finite number.`);
    }
  }
  if (
    options.direction !== undefined &&
    ![
      'top-to-bottom',
      'bottom-to-top',
      'left-to-right',
      'right-to-left',
    ].includes(options.direction)
  ) {
    throw new RangeError(`Unsupported layout direction "${options.direction}".`);
  }
}

function mainSize(
  vertex: LayoutVertex,
  nodeSizes: ReadonlyMap<NodeId, Size>,
  axis: 'x' | 'y',
): number {
  return vertex.kind === 'dummy'
    ? 0
    : crossSizeOf(nodeSizes.get(vertex.id)!, axis);
}

function vertexCrossSize(
  vertex: LayoutVertex,
  nodeSizes: ReadonlyMap<NodeId, Size>,
  axis: 'x' | 'y',
): number {
  return vertex.kind === 'dummy'
    ? 0
    : crossSizeOf(nodeSizes.get(vertex.id)!, axis);
}

function crossSizeOf(size: Size, axis: 'x' | 'y'): number {
  return axis === 'x' ? size.width : size.height;
}

function crossRightEdge(geometry: NodeGeometry, axis: 'x' | 'y'): number {
  return (
    coordinateOnAxis(geometry.center, axis) +
    crossSizeOf(geometry.size, axis) / 2
  );
}

function gapBetween(
  previous: LayoutVertex,
  current: LayoutVertex,
  nodeGap: number,
  dummyGap: number,
): number {
  return previous.kind === 'dummy' || current.kind === 'dummy'
    ? dummyGap
    : nodeGap;
}

function coordinateOnAxis(point: Point, axis: 'x' | 'y'): number {
  return point[axis];
}

function getOwn<T>(
  record: Partial<Record<string, T>>,
  id: string,
): T | undefined {
  return Object.hasOwn(record, id) ? record[id] : undefined;
}

function pointFromAxes(cross: number, main: number, axes: Axes): Point {
  const signedMain = signedCoordinate(main, axes.mainSign);
  return axes.mainAxis === 'x'
    ? { x: signedMain, y: cross }
    : { x: cross, y: signedMain };
}

function pointWithCross(point: Point, cross: number, axes: Axes): Point {
  return axes.crossAxis === 'x'
    ? { x: cross, y: point.y }
    : { x: point.x, y: cross };
}

function signedCoordinate(value: number, sign: 1 | -1): number {
  return value * sign;
}

function rectanglesOverlap(
  firstCenter: Point,
  firstSize: Size,
  secondCenter: Point,
  secondSize: Size,
): boolean {
  return (
    Math.abs(firstCenter.x - secondCenter.x) <
      (firstSize.width + secondSize.width) / 2 &&
    Math.abs(firstCenter.y - secondCenter.y) <
      (firstSize.height + secondSize.height) / 2
  );
}

function pointInsideRect(
  point: Point,
  center: Point,
  size: Size,
): boolean {
  return (
    point.x > center.x - size.width / 2 &&
    point.x < center.x + size.width / 2 &&
    point.y > center.y - size.height / 2 &&
    point.y < center.y + size.height / 2
  );
}

function reportDiagnostic(
  diagnostics: CoordinateDiagnostic[],
  reported: Set<string>,
  code: CoordinateDiagnosticCode,
  message: string,
  entityIds: readonly string[],
): void {
  const key = `${code}:${[...entityIds].sort().join('|')}`;
  if (reported.has(key)) {
    return;
  }
  reported.add(key);
  diagnostics.push({ code, message, entityIds: [...entityIds] });
}
