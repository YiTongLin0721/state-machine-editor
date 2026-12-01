export type DiagramId = string;
export type NodeId = string;
export type EdgeId = string;
export type RegionId = string;

export type NodeKind = 'state' | 'initial' | 'final';

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Node {
  id: NodeId;
  label: string;
  kind: NodeKind;
}

export interface Edge {
  id: EdgeId;
  source: NodeId;
  target: NodeId;
  label?: string;
  guard?: string;
  action?: string;
}

export interface Region {
  id: RegionId;
  label: string;
  parentId?: RegionId;
  nodeIds: NodeId[];
}

export interface DiagramGraph {
  nodes: Node[];
  edges: Edge[];
  regions: Region[];
}

export interface NodeGeometry {
  center: Point;
  size: Size;
}

export interface RegionGeometry {
  bounds: Rect;
}

export interface AutoEdgeRoute {
  mode: 'auto';
  waypoints: Point[];
  stale: boolean;
}

export interface ManualEdgeRoute {
  mode: 'manual';
  waypoints: Point[];
}

export type EdgeRoute = AutoEdgeRoute | ManualEdgeRoute;

export interface LayoutData {
  nodeGeometry: Partial<Record<NodeId, NodeGeometry>>;
  regionGeometry: Partial<Record<RegionId, RegionGeometry>>;
  edgeRoutes: Partial<Record<EdgeId, EdgeRoute>>;
}

export interface DiagramViewState {
  collapsedRegionIds: RegionId[];
}

export interface DiagramModel {
  schemaVersion: 1;
  id: DiagramId;
  graph: DiagramGraph;
  layout: LayoutData;
  view: DiagramViewState;
}

export interface DiagramSnapshot {
  diagramId: DiagramId;
  revision: number;
  model: DiagramModel;
}
