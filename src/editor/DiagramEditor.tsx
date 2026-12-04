import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type NodeProps,
  type ReactFlowInstance,
  type ReactFlowProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { createDefaultNodeGeometry } from '../model/geometry';
import type { DiagramSnapshot, NodeId, Point, RegionId } from '../model/types';
import type { DiagramEditorProps, DiagramOperation } from './contracts';
import { adaptDiagramToFlow, type CanvasEdge, type CanvasNode } from './flowAdapter';
import { insertWaypoint } from './edgePath';
import { RegionBoundaries, RegionMenu, regionAtBoundary } from './RegionOverlay';
import { TransitionEdge, WaypointControls } from './TransitionEdge';

function DiagramNode({ data }: NodeProps<CanvasNode>) {
  const compoundBorder = data.kind === 'final';
  return (
    <div
      style={{
        position: 'relative',
        boxSizing: 'border-box',
        width: '100%',
        height: '100%',
        display: 'grid',
        placeItems: 'center',
        border: compoundBorder ? '4px double #1e293b' : '1px solid #1e293b',
        borderRadius: data.shape === 'ellipse' ? '50%' : 0,
        background: data.kind === 'initial' ? '#1e293b' : data.kind === 'collapsed-region' ? '#e0e7ff' : '#fff',
        color: data.kind === 'initial' ? '#fff' : '#1e293b',
        fontSize: data.kind === 'state' ? 14 : 10,
      }}
    >
      <span style={{ maxWidth: '85%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {data.label}
      </span>
      <Handle type="target" position={Position.Left} isConnectable={data.nodeId !== undefined} style={{ visibility: data.nodeId === undefined ? 'hidden' : undefined }} />
      <Handle type="source" position={Position.Right} isConnectable={data.nodeId !== undefined} style={{ top: data.sourceHandleHeight === undefined ? undefined : `${data.sourceHandleHeight * 100}%`, visibility: data.nodeId === undefined ? 'hidden' : undefined }} />
    </div>
  );
}

const nodeTypes = { 'diagram-node': DiagramNode };
const edgeTypes = { transition: TransitionEdge };

type Gesture = Pick<DiagramSnapshot, 'diagramId' | 'revision'> & {
  displayId: string;
  nodeId: NodeId;
};

type Selection = { diagramId: string; revision: number; kind: 'node' | 'edge'; displayId: string };
type WaypointSelection = Pick<DiagramSnapshot, 'diagramId' | 'revision'> & {
  displayId: string;
  index: number;
};

type WaypointGesture = WaypointSelection & {
  pointerId: number;
  clientStart: Point;
  flowStart: Point;
  waypoints: Point[];
};

export function DiagramEditor({ snapshot, projection, onTransaction }: DiagramEditorProps) {
  const canvas = useRef<HTMLDivElement>(null);
  const [instance, setInstance] = useState<ReactFlowInstance<CanvasNode, CanvasEdge>>();
  const gesture = useRef<Gesture | null>(null);
  const [preview, setPreview] = useState<(Gesture & { center: Point }) | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const waypointGesture = useRef<WaypointGesture | null>(null);
  const [waypointSelection, setWaypointSelection] = useState<WaypointSelection | null>(null);
  const [routePreview, setRoutePreview] = useState<(WaypointSelection & { waypoints: Point[] }) | null>(null);
  const [regionMenu, setRegionMenu] = useState<{
    snapshot: DiagramSnapshot;
    regionId: RegionId;
    collapse: boolean;
    client: Point;
  } | null>(null);
  const closeRegionMenu = useCallback(() => setRegionMenu(null), []);
  const activeRegionMenu = regionMenu?.snapshot === snapshot && (
    regionMenu.collapse
      ? projection.expandedRegions.some(({ regionId }) => regionId === regionMenu.regionId)
      : projection.nodes.some(({ regionId, kind }) => regionId === regionMenu.regionId && kind === 'collapsed-region')
  ) ? regionMenu : null;
  const currentPreview = preview?.diagramId === snapshot.diagramId && preview.revision === snapshot.revision
    ? preview
    : undefined;
  const currentRoutePreview = routePreview?.diagramId === snapshot.diagramId &&
    routePreview.revision === snapshot.revision && selection?.displayId === routePreview.displayId
    ? routePreview
    : undefined;
  const flow = useMemo(() => adaptDiagramToFlow(snapshot, projection, currentPreview, currentRoutePreview), [snapshot, projection, currentPreview, currentRoutePreview]);

  function submit(operation: DiagramOperation) {
    onTransaction({ diagramId: snapshot.diagramId, baseRevision: snapshot.revision, operations: [operation] });
  }

  function activeDrag(displayId: string) {
    const active = gesture.current;
    return active?.displayId === displayId &&
      active.diagramId === snapshot.diagramId && active.revision === snapshot.revision
      ? active
      : null;
  }

  if (!flow.ok) {
    return <p role="alert">{flow.errors.join(' ')}</p>;
  }

  const canonicalNodeId = (id: string | null) => flow.nodes.find((node) => node.id === id && node.connectable)?.data.nodeId;
  const selected = selection?.diagramId === snapshot.diagramId ? selection : null;
  const selectedNode = selected?.kind === 'node' ? flow.nodes.find((node) => node.id === selected.displayId && node.deletable) : undefined;
  const selectedEdge = selected?.kind === 'edge' ? flow.edges.find((edge) => edge.id === selected.displayId && edge.deletable) : undefined;
  const resetEdgeId = selected?.revision === snapshot.revision && !currentRoutePreview
    ? selectedEdge?.data?.edgeId
    : undefined;
  const selectedWaypoint = waypointSelection?.diagramId === snapshot.diagramId &&
    waypointSelection.revision === snapshot.revision && waypointSelection.displayId === selectedEdge?.id
    ? waypointSelection
    : null;

  function setManualRoute(edge: CanvasEdge, waypoints: Point[]) {
    if (!edge.deletable || !edge.data) return;
    submit({ type: 'set-edge-route', edgeId: edge.data.edgeId, route: { mode: 'manual', waypoints } });
    setWaypointSelection(null);
  }

  function activeWaypoint() {
    const active = waypointGesture.current;
    return active?.displayId === selectedEdge?.id &&
      active?.diagramId === snapshot.diagramId && active.revision === snapshot.revision
      ? active
      : null;
  }

  const addWaypoint: NonNullable<ReactFlowProps<CanvasNode, CanvasEdge>['onEdgeDoubleClick']> = (event, hit) => {
    event.stopPropagation();
    const edge = flow.edges.find(({ id, deletable }) => id === hit.id && deletable);
    if (!edge?.data || !instance || activeWaypoint()) return;
    const point = instance.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const waypoints = insertWaypoint(edge.data.points, point);
    if (waypoints) {
      select('edge', edge.id, true);
      setManualRoute(edge, waypoints);
    }
  };

  function waypointTarget(index: number) {
    if (!selectedEdge) return null;
    return { diagramId: snapshot.diagramId, revision: snapshot.revision, displayId: selectedEdge.id, index };
  }

  function beginWaypoint(index: number, pointerId: number, clientStart: Point): boolean {
    if (!selectedEdge?.data || !instance || activeWaypoint()) return false;
    const waypoints = selectedEdge.data.points.slice(1, -1);
    const target = waypointTarget(index);
    if (!target || !waypoints[index]) return false;
    waypointGesture.current = { ...target, pointerId, clientStart, flowStart: instance.screenToFlowPosition(clientStart), waypoints };
    setWaypointSelection(target);
    return true;
  }

  function waypointPosition(client: Point) {
    const active = activeWaypoint();
    if (!instance || !active ||
      Math.hypot(client.x - active.clientStart.x, client.y - active.clientStart.y) < 2) return;
    const point = instance.screenToFlowPosition(client);
    const waypoints = [...active.waypoints];
    const origin = waypoints[active.index];
    waypoints[active.index] = {
      x: origin.x + point.x - active.flowStart.x,
      y: origin.y + point.y - active.flowStart.y,
    };
    return waypoints;
  }

  function cancelWaypoint() {
    waypointGesture.current = null;
    setRoutePreview(null);
  }

  function finishWaypoint(pointerId: number, client?: Point) {
    if (waypointGesture.current?.pointerId !== pointerId) return;
    const waypoints = client && waypointPosition(client);
    cancelWaypoint();
    if (waypoints && selectedEdge) setManualRoute(selectedEdge, waypoints);
  }

  function deleteWaypoint() {
    if (!selectedWaypoint || !selectedEdge?.data || activeWaypoint()) return;
    const waypoints = selectedEdge.data.points.slice(1, -1);
    if (!waypoints[selectedWaypoint.index]) return;
    waypoints.splice(selectedWaypoint.index, 1);
    setManualRoute(selectedEdge, waypoints);
  }

  function select(kind: Selection['kind'], displayId: string, editable: boolean) {
    cancelWaypoint();
    setWaypointSelection(null);
    setSelection(editable ? { diagramId: snapshot.diagramId, revision: snapshot.revision, kind, displayId } : null);
  }

  function addState() {
    if (!instance || !canvas.current) return;
    const bounds = canvas.current.getBoundingClientRect();
    const center = instance.screenToFlowPosition({ x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 });
    const geometry = createDefaultNodeGeometry('state', center);
    // Stagger repeated additions without moving existing nodes or invoking layout.
    while (projection.nodes.some(({ geometry: other }) =>
      Math.abs(geometry.center.x - other.center.x) < (geometry.size.width + other.size.width) / 2 + 12 &&
      Math.abs(geometry.center.y - other.center.y) < (geometry.size.height + other.size.height) / 2 + 12
    )) {
      geometry.center.x += 32;
      geometry.center.y += 32;
    }
    submit({
      type: 'add-node',
      node: { id: uniqueId('state', snapshot.model.graph.nodes), kind: 'state', label: 'State' },
      geometry,
    });
  }

  const connect: NonNullable<ReactFlowProps<CanvasNode, CanvasEdge>['onConnect']> = ({ source, target }) => {
    const from = canonicalNodeId(source);
    const to = canonicalNodeId(target);
    if (from === undefined || to === undefined) return;
    submit({
      type: 'add-edge',
      edge: { id: uniqueId('transition', snapshot.model.graph.edges), source: from, target: to },
      route: { mode: 'auto', stale: true, waypoints: [] },
    });
  };

  function resetRoute() {
    if (resetEdgeId === undefined || activeWaypoint()) return;
    setWaypointSelection(null);
    submit({
      type: 'set-edge-route',
      edgeId: resetEdgeId,
      route: { mode: 'auto', stale: true, waypoints: [] },
    });
  }

  function deleteSelection() {
    if (selectedWaypoint) return;
    const nodeId = selectedNode?.data.nodeId;
    const edgeId = selectedEdge?.data?.edgeId;
    if (nodeId !== undefined) submit({ type: 'delete-node', nodeId });
    if (edgeId !== undefined) submit({ type: 'delete-edge', edgeId });
    setSelection(null);
  }

  return (
    <div role="region" aria-label="Diagram editor" style={{ display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)', height: '100%', minHeight: 320 }}>
      <div role="group" aria-label="Diagram actions" style={{ display: 'flex', gap: 8, padding: 8 }}>
        <button type="button" onClick={addState} disabled={!instance}>Add State</button>
        <button type="button" onClick={deleteSelection} disabled={!!selectedWaypoint || (!selectedNode && !selectedEdge)}>Delete selected</button>
        <button type="button" onClick={resetRoute} disabled={resetEdgeId === undefined}>Reset Route</button>
        <button type="button" onClick={deleteWaypoint} disabled={!selectedWaypoint || !!currentRoutePreview}>Delete Waypoint</button>
      </div>
      <div ref={canvas}>
        <WaypointControls.Provider value={selectedEdge ? {
          displayId: selectedEdge.id,
          selectedIndex: selectedWaypoint?.index,
          select: (index) => setWaypointSelection(waypointTarget(index)),
          begin: beginWaypoint,
          move: (pointerId, client) => {
            const active = activeWaypoint();
            if (active?.pointerId !== pointerId) return;
            const waypoints = waypointPosition(client);
            setRoutePreview(waypoints ? { ...active, waypoints } : null);
          },
          finish: finishWaypoint,
        } : null}>
          <ReactFlow<CanvasNode, CanvasEdge>
            nodes={flow.nodes.map((node) => node === selectedNode ? { ...node, style: { outline: '2px solid #2563eb', outlineOffset: 2, borderRadius: node.data.shape === 'ellipse' ? '50%' : 0 } } : node)}
            edges={flow.edges.map((edge) => edge === selectedEdge ? { ...edge, style: { stroke: '#2563eb', strokeWidth: 3 } } : edge)}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onInit={setInstance}
            onNodeDragStart={(_, node) => {
              const nodeId = canonicalNodeId(node.id);
              gesture.current = nodeId === undefined ? null : {
                diagramId: snapshot.diagramId, revision: snapshot.revision, displayId: node.id, nodeId,
              };
              setPreview(null);
            }}
            onNodeDrag={(_, node) => {
              const active = activeDrag(node.id);
              if (active) setPreview({ ...active, center: { ...node.position } });
            }}
            onNodeDragStop={(_, node) => {
              const active = activeDrag(node.id);
              gesture.current = null;
              setPreview(null);
              if (active && canonicalNodeId(node.id) === active.nodeId) {
                submit({ type: 'move-node', nodeId: active.nodeId, center: { ...node.position } });
              }
            }}
            onPaneContextMenu={(event) => {
              if (!instance) return;
              const client = { x: event.clientX, y: event.clientY };
              const region = regionAtBoundary(
                projection.expandedRegions,
                instance.screenToFlowPosition(client, { snapToGrid: false }),
                7 / instance.getZoom(),
              );
              if (!region) return;
              event.preventDefault();
              setRegionMenu({ snapshot, regionId: region.regionId, collapse: true, client });
            }}
            onNodeContextMenu={(event, node) => {
              const proxy = projection.nodes.find(({ id, kind }) => id === node.id && kind === 'collapsed-region');
              if (proxy?.regionId === undefined) return;
              event.preventDefault();
              setRegionMenu({
                snapshot, regionId: proxy.regionId, collapse: false,
                client: { x: event.clientX, y: event.clientY },
              });
            }}
            onMoveStart={closeRegionMenu}
            onNodeClick={(_, node) => select('node', node.id, node.deletable === true)}
            onEdgeClick={(_, edge) => select('edge', edge.id, edge.deletable === true)}
            onEdgeDoubleClick={addWaypoint}
            onPaneClick={() => select('node', '', false)}
            onConnect={connect}
            isValidConnection={({ source, target }) => canonicalNodeId(source) !== undefined && canonicalNodeId(target) !== undefined}
            edgesReconnectable={false}
            elementsSelectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            deleteKeyCode={null}
            panOnDrag
            zoomOnScroll
            zoomOnDoubleClick={false}
            fitView
          >
            {projection.expandedRegions.length > 0 && (
              <RegionBoundaries regions={projection.expandedRegions} definitions={snapshot.model.graph.regions} />
            )}
            <Background />
            <Controls showInteractive={false} />
          </ReactFlow>
        </WaypointControls.Provider>
      </div>
      {activeRegionMenu && (
        <RegionMenu
          client={activeRegionMenu.client}
          collapse={activeRegionMenu.collapse}
          close={closeRegionMenu}
          apply={() => {
            closeRegionMenu();
            submit({
              type: 'set-region-collapsed',
              regionId: activeRegionMenu.regionId,
              collapsed: activeRegionMenu.collapse,
            });
          }}
        />
      )}
    </div>
  );
}

function uniqueId(prefix: string, entities: readonly { id: string }[]): string {
  const used = new Set(entities.map(({ id }) => id));
  let id = `${prefix}-${crypto.randomUUID()}`;
  while (used.has(id)) id = `${prefix}-${crypto.randomUUID()}`;
  return id;
}
