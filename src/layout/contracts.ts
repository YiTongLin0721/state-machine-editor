import type { DiagramGraph, EdgeId, NodeId, Point } from '../model/types';

export interface LayoutInput {
  graph: Pick<DiagramGraph, 'nodes' | 'edges'>;
  fixedPositions?: Partial<Record<NodeId, Point>>;
}

export interface LayoutResult {
  nodePositions: Partial<Record<NodeId, Point>>;
  edgeRoutes: Partial<Record<EdgeId, Point[]>>;
}

export type InitialLayout = (input: LayoutInput) => LayoutResult;
