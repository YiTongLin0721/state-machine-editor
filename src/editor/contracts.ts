import type {
  DiagramId,
  DiagramSnapshot,
  Edge,
  EdgeId,
  EdgeRoute,
  Node,
  NodeGeometry,
  NodeId,
  Point,
  RegionGeometry,
  RegionId,
  Size,
} from '../model/types';
import type { RegionProjection } from '../region/contracts';

export type DiagramOperation =
  | { type: 'add-node'; node: Node; geometry: NodeGeometry }
  | { type: 'delete-node'; nodeId: NodeId }
  | { type: 'move-node'; nodeId: NodeId; center: Point }
  | { type: 'resize-node'; nodeId: NodeId; size: Size }
  | { type: 'add-edge'; edge: Edge; route: EdgeRoute }
  | { type: 'delete-edge'; edgeId: EdgeId }
  | { type: 'set-edge-route'; edgeId: EdgeId; route: EdgeRoute }
  | {
      type: 'set-region-geometry';
      regionId: RegionId;
      geometry: RegionGeometry;
    }
  | {
      type: 'set-region-membership';
      nodeId: NodeId;
      regionId?: RegionId;
    }
  | {
      type: 'set-region-collapsed';
      regionId: RegionId;
      collapsed: boolean;
    };

export interface DiagramTransaction {
  diagramId: DiagramId;
  baseRevision: number;
  operations: DiagramOperation[];
}

export type TransactionResult =
  | { status: 'applied'; snapshot: DiagramSnapshot }
  | { status: 'conflict'; currentRevision: number }
  | { status: 'invalid'; errors: string[] };

export interface DiagramEditorProps {
  snapshot: DiagramSnapshot;
  projection: RegionProjection;
  onTransaction: (transaction: DiagramTransaction) => void;
}
