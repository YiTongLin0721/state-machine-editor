export type NodeId = string;
export type EdgeId = string;
export type RegionId = string;

export type NodeKind = 'state' | 'initial' | 'final';

export interface Point {
  x: number;
  y: number;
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

export interface LayoutData {
  nodePositions: Partial<Record<NodeId, Point>>;
  edgeRoutes: Partial<Record<EdgeId, Point[]>>;
}

export interface DiagramViewState {
  collapsedRegionIds: RegionId[];
}

export interface DiagramModel {
  schemaVersion: 1;
  graph: DiagramGraph;
  layout: LayoutData;
  view: DiagramViewState;
}
