import type { NodeGeometry, NodeKind, Point, Size } from './types';

export const DEFAULT_NODE_SIZE: Readonly<Record<NodeKind, Size>> = {
  state: { width: 120, height: 64 },
  initial: { width: 28, height: 28 },
  final: { width: 40, height: 40 },
};

export function createDefaultNodeGeometry(
  kind: NodeKind,
  center: Point,
): NodeGeometry {
  return {
    center: { ...center },
    size: { ...DEFAULT_NODE_SIZE[kind] },
  };
}

export function nodeShape(kind: NodeKind): 'rectangle' | 'ellipse' {
  return kind === 'state' ? 'rectangle' : 'ellipse';
}

export function getNodeBoundaryPoint(
  kind: NodeKind,
  geometry: NodeGeometry,
  toward: Point,
): Point {
  const { center, size } = geometry;
  const dx = toward.x - center.x;
  const dy = toward.y - center.y;

  if (dx === 0 && dy === 0) {
    return { x: center.x + size.width / 2, y: center.y };
  }

  if (nodeShape(kind) === 'ellipse') {
    const scale = 1 / Math.sqrt(
      (dx * dx) / ((size.width / 2) ** 2) +
        (dy * dy) / ((size.height / 2) ** 2),
    );
    return { x: center.x + dx * scale, y: center.y + dy * scale };
  }

  const scale = Math.min(
    dx === 0 ? Number.POSITIVE_INFINITY : size.width / 2 / Math.abs(dx),
    dy === 0 ? Number.POSITIVE_INFINITY : size.height / 2 / Math.abs(dy),
  );
  return { x: center.x + dx * scale, y: center.y + dy * scale };
}
