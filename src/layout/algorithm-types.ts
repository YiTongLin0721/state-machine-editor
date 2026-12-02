import type {
  Edge as DiagramEdge,
  EdgeId,
  Node as DiagramNode,
  NodeId,
  Region as DiagramRegion,
  RegionGeometry,
  RegionId,
  Size,
} from '../model/types';

export interface LayoutAlgorithmNode {
  readonly id: NodeId;
  readonly node: Readonly<DiagramNode>;
  readonly size: Readonly<Size>;
}

export interface LayoutAlgorithmEdge {
  readonly id: EdgeId;
  readonly source: NodeId;
  readonly target: NodeId;
  readonly originalSource: NodeId;
  readonly originalTarget: NodeId;
  readonly reversed: boolean;
  readonly edge: Readonly<DiagramEdge>;
}

export interface LayoutAlgorithmRegion {
  readonly id: RegionId;
  readonly region: Readonly<DiagramRegion>;
  readonly geometry?: Readonly<RegionGeometry>;
}

export interface LayoutGraphIndex {
  readonly nodes: readonly LayoutAlgorithmNode[];
  readonly nodeById: ReadonlyMap<NodeId, LayoutAlgorithmNode>;
  readonly regions: readonly LayoutAlgorithmRegion[];
  readonly regionById: ReadonlyMap<RegionId, LayoutAlgorithmRegion>;
  readonly edges: readonly LayoutAlgorithmEdge[];
  readonly nonSelfEdges: readonly LayoutAlgorithmEdge[];
  readonly selfLoops: readonly LayoutAlgorithmEdge[];
  readonly incomingEdges: ReadonlyMap<NodeId, readonly LayoutAlgorithmEdge[]>;
  readonly outgoingEdges: ReadonlyMap<NodeId, readonly LayoutAlgorithmEdge[]>;
  readonly adjacencyLists: ReadonlyMap<NodeId, readonly NodeId[]>;
}

export interface PreprocessedLayoutGraph extends LayoutGraphIndex {
  readonly stage: 'preprocessed';
}

export interface ReversedEdgeRecord {
  readonly edgeId: EdgeId;
  readonly originalSource: NodeId;
  readonly originalTarget: NodeId;
  readonly layoutSource: NodeId;
  readonly layoutTarget: NodeId;
}

export interface AcyclicLayoutGraph extends LayoutGraphIndex {
  readonly stage: 'acyclic';
  readonly reversedEdges: readonly ReversedEdgeRecord[];
}

export interface LayerAssignmentResult {
  readonly nodeToLayer: ReadonlyMap<NodeId, number>;
  readonly layers: readonly (readonly NodeId[])[];
  readonly topologicalOrder: readonly NodeId[];
}

export type LayoutVertexId = string;
export type LayerOrdering = readonly (readonly LayoutVertexId[])[];

export interface RealLayoutVertex {
  readonly id: NodeId;
  readonly kind: 'real';
  readonly layer: number;
  readonly node: LayoutAlgorithmNode;
}

export interface DummyNode {
  readonly id: LayoutVertexId;
  readonly kind: 'dummy';
  readonly layer: number;
  readonly edgeId: EdgeId;
  readonly chainIndex: number;
}

export type LayoutVertex = RealLayoutVertex | DummyNode;

export interface EdgeSegment {
  readonly id: string;
  readonly edgeId: EdgeId;
  readonly index: number;
  readonly source: LayoutVertexId;
  readonly target: LayoutVertexId;
  readonly sourceLayer: number;
  readonly targetLayer: number;
  readonly reversed: boolean;
}

export interface EdgeChain {
  readonly edgeId: EdgeId;
  readonly originalSource: NodeId;
  readonly originalTarget: NodeId;
  readonly layoutSource: NodeId;
  readonly layoutTarget: NodeId;
  readonly reversed: boolean;
  readonly vertices: readonly LayoutVertexId[];
  readonly segments: readonly EdgeSegment[];
}

export interface LayeredLayoutGraph {
  readonly stage: 'layered';
  readonly sourceGraph: AcyclicLayoutGraph;
  readonly layerAssignment: LayerAssignmentResult;
  readonly layers: LayerOrdering;
  readonly vertices: readonly LayoutVertex[];
  readonly vertexById: ReadonlyMap<LayoutVertexId, LayoutVertex>;
  readonly dummyNodes: readonly DummyNode[];
  readonly segments: readonly EdgeSegment[];
  readonly segmentsByLayerPair: ReadonlyMap<
    number,
    readonly EdgeSegment[]
  >;
  readonly edgeChains: ReadonlyMap<EdgeId, EdgeChain>;
  readonly selfLoops: readonly LayoutAlgorithmEdge[];
}

export type OrderingHeuristic = 'barycenter' | 'median';
export type SweepDirection = 'downward' | 'upward';
export type CrossingReductionStrategy =
  | 'barycenter'
  | 'median'
  | 'barycenter-transposition'
  | 'median-transposition';

export type CrossingReductionStopReason =
  | 'zero-crossings'
  | 'stable-order'
  | 'max-iterations';

export interface CrossingReductionOptions {
  readonly initialOrdering?: LayerOrdering;
  readonly maxIterations?: number;
  readonly maxTranspositionPasses?: number;
}

export interface AdjacentTranspositionResult {
  readonly ordering: LayerOrdering;
  readonly initialCrossings: number;
  readonly finalCrossings: number;
  readonly passes: number;
  readonly acceptedSwaps: number;
  readonly passLimitReached: boolean;
}

export interface AdjacentTranspositionOptions {
  readonly maxPasses?: number;
}

export interface CrossingReductionDiagnostics {
  readonly stopReason: CrossingReductionStopReason;
  readonly crossingCountHistory: readonly number[];
  readonly acceptedTranspositions: number;
  readonly transpositionPassLimitReached: boolean;
}

export interface CrossingReductionResult {
  readonly strategy: CrossingReductionStrategy;
  readonly initialOrdering: LayerOrdering;
  readonly bestOrdering: LayerOrdering;
  readonly initialCrossings: number;
  readonly finalCrossings: number;
  readonly iterations: number;
  readonly transpositionPasses: number;
  readonly improvementRatio: number | null;
  readonly diagnostics: CrossingReductionDiagnostics;
}
