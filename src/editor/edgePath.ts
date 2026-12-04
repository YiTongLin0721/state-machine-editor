import { getNodeBoundaryPoint } from '../model/geometry';
import type { Point } from '../model/types';
import type { DisplayEdge, DisplayNode } from '../region/contracts';

interface EdgePath {
  path: string;
  points: Point[];
}

function polyline(points: Point[]): EdgePath {
  return { path: `M ${points.map(coordinates).join(' L ')}`, points };
}

export function insertWaypoint(points: readonly Point[], click: Point): Point[] | undefined {
  let closest: { segment: number; distance: number; t: number; point: Point } | undefined;
  for (let segment = 0; segment < points.length - 1; segment++) {
    const start = points[segment];
    const end = points[segment + 1];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) continue;
    const t = Math.max(0, Math.min(1, ((click.x - start.x) * dx + (click.y - start.y) * dy) / lengthSquared));
    const point = { x: start.x + t * dx, y: start.y + t * dy };
    const distance = Math.hypot(click.x - point.x, click.y - point.y);
    if (!closest || distance < closest.distance) closest = { segment, distance, t, point };
  }

  if (!closest || closest.t <= 0.000001 || closest.t >= 0.999999) return;
  const waypoints = points.slice(1, -1);
  waypoints.splice(closest.segment, 0, closest.point);
  return waypoints;
}

function boundary(node: Pick<DisplayNode, 'kind' | 'geometry'>, toward: Point): Point {
  const kind = node.kind === 'collapsed-region' ? 'initial' : node.kind;
  return getNodeBoundaryPoint(kind, node.geometry, toward);
}

function closeNodeBounds(source: DisplayNode, target: DisplayNode): boolean {
  const { center: a, size: first } = source.geometry;
  const { center: b, size: second } = target.geometry;
  const minimumGap = 2;
  return Math.abs(a.x - b.x) <= first.width / 2 + second.width / 2 + minimumGap &&
    Math.abs(a.y - b.y) <= first.height / 2 + second.height / 2 + minimumGap;
}

function closeNodeDetour(source: DisplayNode, target: DisplayNode, parallelIndex: number): EdgePath {
  const a = source.geometry.center;
  const b = target.geometry.center;
  const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const along = horizontal ? 'x' : 'y';
  const across = horizontal ? 'y' : 'x';
  const dimension = horizontal ? 'height' : 'width';
  // Opposite directions use opposite sides; parallel edges get separate tracks.
  const side = source.id < target.id ? -1 : 1;
  const offset = 28 * (parallelIndex + 1);
  const track = side === -1
    ? Math.min(a[across] - source.geometry.size[dimension] / 2, b[across] - target.geometry.size[dimension] / 2) - offset
    : Math.max(a[across] + source.geometry.size[dimension] / 2, b[across] + target.geometry.size[dimension] / 2) + offset;
  const delta = b[along] - a[along];
  const direction = Math.sign(delta) || side;
  const spread = Math.abs(delta) < 24 ? 16 : 0;
  const first = { ...a, [along]: a[along] - direction * spread, [across]: track };
  const last = { ...b, [along]: b[along] + direction * spread, [across]: track };
  return polyline([boundary(source, first), first, last, boundary(target, last)]);
}

function isInsideRectangle(node: DisplayNode, points: readonly Point[]): boolean {
  if (node.shape !== 'rectangle') return false;
  const { center, size } = node.geometry;
  return points.every(({ x, y }) =>
    Math.abs(x - center.x) <= size.width / 2 &&
    Math.abs(y - center.y) <= size.height / 2,
  );
}

export function isZeroLengthRoute(
  source: Pick<DisplayNode, 'kind' | 'geometry'>,
  target: Pick<DisplayNode, 'kind' | 'geometry'>,
  waypoints: readonly Point[],
): boolean {
  const start = boundary(source, waypoints[0] ?? target.geometry.center);
  const end = boundary(target, waypoints.at(-1) ?? source.geometry.center);
  return [...waypoints, end].every(({ x, y }) => x === start.x && y === start.y);
}

export function transitionPath(source: DisplayNode, target: DisplayNode, route: DisplayEdge['route'], parallelIndex: number): EdgePath {
  let waypoints = route.mode === 'auto' && route.stale ? [] : route.waypoints;
  const sourceCenter = source.geometry.center;
  const targetCenter = target.geometry.center;

  if (source.id === target.id && waypoints.length === 0) {
    const { x, y } = sourceCenter;
    const dx = source.geometry.size.width / 2 + 30 + parallelIndex * 16;
    const dy = source.geometry.size.height / 2 + 30 + parallelIndex * 24;
    const left = { x: x - dx, y: y - dy };
    const right = { x: x + dx, y: y - dy };
    const start = boundary(source, left);
    const end = boundary(target, right);
    const points = [start];
    // Sample the visible cubic when converting its fallback into an editable polyline.
    for (let step = 1; step < 12; step++) {
      const t = step / 12;
      const s = 1 - t;
      points.push({
        x: s ** 3 * start.x + 3 * s ** 2 * t * left.x + 3 * s * t ** 2 * right.x + t ** 3 * end.x,
        y: s ** 3 * start.y + 3 * s ** 2 * t * left.y + 3 * s * t ** 2 * right.y + t ** 3 * end.y,
      });
    }
    return { path: `M ${coordinates(start)} C ${coordinates(left)} ${coordinates(right)} ${coordinates(end)}`, points: [...points, end] };
  }

  if (waypoints.length === 0 && closeNodeBounds(source, target)) {
    return closeNodeDetour(source, target, parallelIndex);
  }

  if (waypoints.length === 0 && parallelIndex > 0) {
    const dx = targetCenter.x - sourceCenter.x;
    const dy = targetCenter.y - sourceCenter.y;
    const distance = Math.hypot(dx, dy);
    const lane = (parallelIndex % 2 === 0 ? -1 : 1) * Math.ceil(parallelIndex / 2) * 36;
    if (distance > 0) {
      waypoints = [{
        x: (sourceCenter.x + targetCenter.x) / 2 - dy / distance * lane,
        y: (sourceCenter.y + targetCenter.y) / 2 + dx / distance * lane,
      }];
    }
  }

  if (source.id === target.id && waypoints.length === 1) {
    const [waypoint] = waypoints;
    const offset = {
      x: -(waypoint.y - sourceCenter.y) / 3,
      y: (waypoint.x - sourceCenter.x) / 3,
    };
    const start = boundary(source, { x: waypoint.x - offset.x, y: waypoint.y - offset.y });
    const end = boundary(target, { x: waypoint.x + offset.x, y: waypoint.y + offset.y });
    return polyline([start, waypoint, end]);
  }

  const start = boundary(source, waypoints[0] ?? targetCenter);
  const end = boundary(target, waypoints.at(-1) ?? sourceCenter);
  const points = [start, ...waypoints, end];
  // A saved zero-length route or a path covered by a touching state needs a visible detour.
  // Use the same display detour as the fallback while preserving the route.
  if (route.mode === 'auto' && source.id !== target.id && closeNodeBounds(source, target) &&
    (isZeroLengthRoute(source, target, waypoints) ||
      isInsideRectangle(source, points) || isInsideRectangle(target, points))) {
    return closeNodeDetour(source, target, parallelIndex);
  }
  return polyline(points);
}

function coordinates({ x, y }: Point): string {
  return `${x} ${y}`;
}
