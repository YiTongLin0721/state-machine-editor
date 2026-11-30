import type {
  EdgeId,
  NodeId,
  NodeKind,
  Point,
  RegionId,
} from '../model/types';

export type DisplayNodeId = NodeId | `region:${RegionId}`;

export interface DisplayNode {
  id: DisplayNodeId;
  kind: NodeKind | 'collapsed-region';
  label: string;
  position: Point;
  sourceNodeIds: NodeId[];
}

export interface DisplayEdge {
  id: string;
  source: DisplayNodeId;
  target: DisplayNodeId;
  sourceEdgeIds: EdgeId[];
  points: Point[];
}

export interface RegionProjection {
  nodes: DisplayNode[];
  edges: DisplayEdge[];
}
