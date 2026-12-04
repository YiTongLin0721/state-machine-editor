import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { EdgeProps, ReactFlowProps } from '@xyflow/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiagramEditor } from '../src/editor/DiagramEditor';
import { applyDiagramTransaction } from '../src/editor/transactions';
import type { DiagramTransaction } from '../src/editor/contracts';
import type { CanvasEdge, CanvasNode } from '../src/editor/flowAdapter';
import { projectDiagram } from '../src/region/contracts';
import { createDiagram } from './helpers/diagram';

// Drive React Flow callbacks directly. The Stage 1 component test still mounts real React Flow.
type FlowProps = ReactFlowProps<CanvasNode, CanvasEdge>;
const flow = vi.hoisted(() => ({ props: undefined as FlowProps | undefined }));
vi.mock('@xyflow/react', async (importOriginal) => ({
  ...await importOriginal<typeof import('@xyflow/react')>(),
  BaseEdge: () => null,
  Background: () => null,
  Controls: () => null,
  ViewportPortal: ({ children }: { children: React.ReactNode }) => children,
  EdgeLabelRenderer: ({ children }: { children: React.ReactNode }) => children,
  ReactFlow: (props: FlowProps) => {
    flow.props = props;
    const Edge = props.edgeTypes?.transition;
    return <>{props.children}{Edge && props.edges?.map((edge) => (
      <Edge key={edge.id} {...edge as EdgeProps<CanvasEdge>} type={edge.type} data={edge.data} />
    ))}</>;
  },
}));

afterEach(cleanup);

type DragEvent = Parameters<NonNullable<FlowProps['onNodeDrag']>>[0];
const dragEvent = {} as DragEvent;

function fixture(collapsed = false) {
  const model = createDiagram();
  if (collapsed) model.view.collapsedRegionIds = ['r1'];
  return { diagramId: model.id, revision: 1, model };
}

function editing(initial = fixture()) {
  const onTransaction = vi.fn<(transaction: DiagramTransaction) => void>();
  let current = initial;
  function Controller() {
    const [snapshot, setSnapshot] = useState(initial);
    current = snapshot;
    const projected = projectDiagram(snapshot);
    if (!projected.ok) throw new Error(projected.errors.join(' '));
    return <DiagramEditor snapshot={snapshot} projection={projected.projection} onTransaction={(transaction) => {
      onTransaction(transaction);
      setSnapshot((latest) => {
        const result = applyDiagramTransaction(latest, transaction);
        return result.status === 'applied' ? result.snapshot : latest;
      });
    }} />;
  }
  render(<Controller />);
  return { snapshot: () => current, onTransaction };
}

function connect(source: string, target: string) {
  act(() => flow.props!.onConnect!({ source, target, sourceHandle: null, targetHandle: null }));
}

function clickNode(id: string) {
  const node = flow.props!.nodes!.find((entry) => entry.id === id)!;
  act(() => flow.props!.onNodeClick!({} as Parameters<NonNullable<FlowProps['onNodeClick']>>[0], node));
}

function clickEdge(id: string) {
  const edge = flow.props!.edges!.find((entry) => entry.id === id)!;
  act(() => flow.props!.onEdgeClick!({} as Parameters<NonNullable<FlowProps['onEdgeClick']>>[0], edge));
}

function setViewport() {
  const screenToFlowPosition = ({ x, y }: { x: number; y: number }) => ({ x: (x - 20) / 2, y: (y - 40) / 2 });
  act(() => flow.props!.onInit!({ screenToFlowPosition, getZoom: () => 2 } as unknown as Parameters<NonNullable<FlowProps['onInit']>>[0]));
}

function doubleClickEdge(id: string, x: number, y: number) {
  const edge = flow.props!.edges!.find((entry) => entry.id === id)!;
  const event = { clientX: 2 * x + 20, clientY: 2 * y + 40, stopPropagation: vi.fn() };
  act(() => flow.props!.onEdgeDoubleClick!(event as unknown as Parameters<NonNullable<FlowProps['onEdgeDoubleClick']>>[0], edge));
}

function startWaypoint(x: number, y: number) {
  const button = screen.getByRole('button', { name: 'Waypoint 1' });
  button.setPointerCapture = vi.fn();
  button.hasPointerCapture = vi.fn(() => true);
  button.releasePointerCapture = vi.fn();
  fireEvent.pointerDown(button, { pointerId: 2, button: 0, clientX: x, clientY: y });
  expect(button.setPointerCapture).toHaveBeenCalledWith(2);
  return button;
}

describe('Diagram Editor editing', () => {
  it('previews drag locally and submits a canonical center once on drop', () => {
    const original = fixture();
    const { snapshot, onTransaction } = editing(original);
    const node = flow.props!.nodes!.find(({ id }) => id === 'node:n1')!;
    const moved = { ...node, position: { x: 90, y: 100 } };
    act(() => flow.props!.onNodeDragStart!(dragEvent, node, [node]));
    act(() => flow.props!.onNodeDrag!(dragEvent, moved, [moved]));
    expect(flow.props!.nodes!.find(({ id }) => id === node.id)?.position).toEqual(moved.position);
    expect(snapshot()).toBe(original);
    expect(onTransaction).not.toHaveBeenCalled();

    act(() => flow.props!.onNodeDragStop!(dragEvent, moved, [moved]));
    expect(onTransaction).toHaveBeenCalledExactlyOnceWith({
      diagramId: original.diagramId, baseRevision: 1,
      operations: [{ type: 'move-node', nodeId: 'n1', center: moved.position }],
    });
    expect(snapshot().model.layout.nodeGeometry.n1).toEqual({
      center: moved.position, size: original.model.layout.nodeGeometry.n1!.size,
    });
    expect(snapshot().model.layout.nodeGeometry.n2).toEqual(original.model.layout.nodeGeometry.n2);
    expect(snapshot().model.layout.edgeRoutes.e3).toEqual(original.model.layout.edgeRoutes.e3);
    for (const edgeId of ['e1', 'e2', 'e4']) {
      expect(snapshot().model.layout.edgeRoutes[edgeId]).toEqual({
        mode: 'auto',
        stale: true,
        waypoints: [],
      });
    }
  });

  it('drops a stale gesture after a newer projection and the reducer rejects stale transactions', () => {
    const original = fixture();
    const { snapshot, onTransaction } = editing(original);
    const node = flow.props!.nodes![0];
    act(() => flow.props!.onNodeDragStart!(dragEvent, node, [node]));
    connect('node:n2', 'node:n3');
    const latest = snapshot();
    expect(latest.revision).toBe(2);
    const moved = { ...node, position: { x: 900, y: 900 } };
    act(() => flow.props!.onNodeDrag!(dragEvent, moved, [moved]));
    act(() => flow.props!.onNodeDragStop!(dragEvent, moved, [moved]));
    expect(onTransaction).toHaveBeenCalledTimes(1);
    expect(snapshot()).toBe(latest);
    expect(flow.props!.nodes![0].position).toEqual(node.position);
    expect(applyDiagramTransaction(latest, {
      diagramId: latest.diagramId, baseRevision: 1,
      operations: [{ type: 'move-node', nodeId: 'n1', center: moved.position }],
    })).toEqual({ status: 'conflict', currentRevision: 2 });
  });

  it('adds distinct states near the converted viewport center and deletes node references atomically', () => {
    const original = fixture();
    const { snapshot } = editing(original);
    const screenToFlowPosition = vi.fn(() => ({ x: 600, y: 400 }));
    act(() => flow.props!.onInit!({ screenToFlowPosition, getZoom: () => 2 } as unknown as Parameters<NonNullable<FlowProps['onInit']>>[0]));
    fireEvent.click(screen.getByRole('button', { name: 'Add State' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add State' }));
    const [first, second] = snapshot().model.graph.nodes.slice(3);
    expect(new Set(snapshot().model.graph.nodes.map(({ id }) => id)).size).toBe(5);
    expect(screenToFlowPosition).toHaveBeenCalledTimes(2);
    expect(snapshot().model.layout.nodeGeometry[first.id]).toEqual({ center: { x: 600, y: 400 }, size: { width: 120, height: 64 } });
    expect(snapshot().model.layout.nodeGeometry[second.id]?.center).not.toEqual({ x: 600, y: 400 });
    expect(snapshot().model.graph.regions).toEqual(original.model.graph.regions);
    expect(snapshot().model.layout.nodeGeometry.n1).toEqual(original.model.layout.nodeGeometry.n1);

    clickNode('node:n1');
    fireEvent.click(screen.getByRole('button', { name: 'Delete selected' }));
    const { graph, layout } = snapshot().model;
    expect(graph.nodes.some(({ id }) => id === 'n1')).toBe(false);
    expect(graph.regions[0].nodeIds).toEqual([]);
    expect(graph.edges.map(({ id }) => id)).toEqual(['e2', 'e4', 'e5']);
    expect(layout.nodeGeometry.n1).toBeUndefined();
    expect(layout.edgeRoutes.e1).toBeUndefined();
    expect(layout.edgeRoutes.e3).toBeUndefined();
  });

  it('adds independent parallel and self edges with selectable fallback paths and deletes one by canonical ID', () => {
    const { snapshot } = editing();
    connect('node:n1', 'node:n3');
    connect('node:n1', 'node:n3');
    connect('node:n2', 'node:n2');
    const [first, second, loop] = snapshot().model.graph.edges.slice(5);
    expect(new Set([first.id, second.id, loop.id]).size).toBe(3);
    expect(first).toMatchObject({ source: 'n1', target: 'n3' });
    expect(second).toMatchObject({ source: 'n1', target: 'n3' });
    expect(loop).toMatchObject({ source: 'n2', target: 'n2' });
    const rendered = flow.props!.edges!.slice(5);
    expect(rendered[0].data?.path).not.toEqual(rendered[1].data?.path);
    expect(rendered[2].data?.path).toContain(' C ');
    clickEdge(`edge:${second.id}`);
    fireEvent.click(screen.getByRole('button', { name: 'Delete selected' }));
    expect(snapshot().model.graph.edges.slice(5)).toEqual([first, loop]);
    expect(snapshot().model.layout.edgeRoutes[second.id]).toBeUndefined();
  });

  it('keeps collapsed proxies and edges with proxy endpoints read-only', () => {
    const initial = fixture(true);
    const { snapshot, onTransaction } = editing(initial);
    const proxy = flow.props!.nodes!.find(({ id }) => id === 'region:r1')!;
    expect(proxy).toMatchObject({ draggable: false, connectable: false, deletable: false });
    expect(flow.props!.edges!.find(({ id }) => id === 'edge:e2')?.deletable).toBe(false);
    act(() => flow.props!.onNodeDragStart!(dragEvent, proxy, [proxy]));
    act(() => flow.props!.onNodeDragStop!(dragEvent, proxy, [proxy]));
    clickNode(proxy.id);
    expect(screen.getByRole('button', { name: 'Delete selected' })).toBeDisabled();
    clickEdge('edge:e2');
    expect(screen.getByRole('button', { name: 'Delete selected' })).toBeDisabled();
    connect(proxy.id, 'node:n3');
    connect('node:n3', proxy.id);
    setViewport();
    doubleClickEdge('edge:e2', 250, 65);
    expect(screen.queryByRole('button', { name: 'Waypoint 1' })).not.toBeInTheDocument();
    expect(onTransaction).not.toHaveBeenCalled();
    expect(snapshot()).toBe(initial);
  });

  it('inserts on the clicked segment and converts the visible automatic path to manual in order', () => {
    const original = fixture();
    const { snapshot, onTransaction } = editing(original);
    setViewport();
    doubleClickEdge('edge:e2', 245, 60);
    expect(snapshot().model.layout.edgeRoutes.e2).toEqual({
      mode: 'manual', waypoints: [{ x: 245, y: 60 }, { x: 260, y: 60 }],
    });
    expect(onTransaction.mock.calls[0][0].operations[0]).toMatchObject({ type: 'set-edge-route', edgeId: 'e2' });
    expect(snapshot().model.layout.edgeRoutes.e4).toEqual(original.model.layout.edgeRoutes.e4);
    expect(snapshot().model.layout.nodeGeometry).toEqual(original.model.layout.nodeGeometry);
    expect(screen.getByRole('button', { name: 'Waypoint 2' })).toBeInTheDocument();
  });

  it('previews and commits a waypoint using viewport coordinates, then deletes just that point', () => {
    const original = fixture();
    const { snapshot, onTransaction } = editing(original);
    setViewport();
    clickEdge('edge:e3');
    const button = startWaypoint(500, 280);
    fireEvent.pointerMove(button, { pointerId: 2, clientX: 540, clientY: 300 });
    expect(button).toHaveStyle({ left: '260px', top: '130px' });
    expect(snapshot()).toBe(original);
    expect(onTransaction).not.toHaveBeenCalled();
    fireEvent.pointerUp(button, { pointerId: 2, clientX: 540, clientY: 300 });
    expect(button.releasePointerCapture).toHaveBeenCalledWith(2);
    expect(snapshot().model.layout.edgeRoutes.e3).toEqual({ mode: 'manual', waypoints: [{ x: 260, y: 130 }] });

    startWaypoint(540, 300);
    fireEvent.pointerUp(button, { pointerId: 2, clientX: 540, clientY: 300 });
    expect(screen.getByRole('button', { name: 'Delete selected' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Waypoint' }));
    expect(snapshot().model.layout.edgeRoutes.e3).toEqual({ mode: 'manual', waypoints: [] });
    expect(snapshot().model.graph.edges).toEqual(original.model.graph.edges);
    expect(screen.queryByRole('button', { name: 'Waypoint 1' })).not.toBeInTheDocument();
    expect(onTransaction).toHaveBeenCalledTimes(2);
  });

  it('discards canceled and stale pointer gestures and restores the canonical preview', () => {
    const { snapshot, onTransaction } = editing();
    setViewport();
    clickEdge('edge:e3');
    const button = startWaypoint(500, 280);
    fireEvent.pointerMove(button, { pointerId: 2, clientX: 540, clientY: 300 });
    fireEvent.pointerCancel(button, { pointerId: 2 });
    expect(button).toHaveStyle({ left: '240px', top: '120px' });
    expect(onTransaction).not.toHaveBeenCalled();

    startWaypoint(500, 280);
    fireEvent.pointerMove(button, { pointerId: 2, clientX: 540, clientY: 300 });
    connect('node:n1', 'node:n3');
    const latest = snapshot();
    fireEvent.pointerUp(button, { pointerId: 2, clientX: 540, clientY: 300 });
    expect(snapshot()).toBe(latest);
    expect(onTransaction).toHaveBeenCalledTimes(1);
    expect(button).toHaveStyle({ left: '240px', top: '120px' });
  });
});

it('resets only a current editable canonical route and protects projected edges', () => {
  const original = fixture();
  const { snapshot, onTransaction } = editing(original);
  const button = screen.getByRole('button', { name: 'Reset Route' });
  expect(button).toBeDisabled();
  clickEdge('edge:e3');
  expect(button).toBeEnabled();
  fireEvent.click(button);
  expect(onTransaction).toHaveBeenCalledExactlyOnceWith({
    diagramId: original.diagramId,
    baseRevision: original.revision,
    operations: [{ type: 'set-edge-route', edgeId: 'e3', route: { mode: 'auto', stale: true, waypoints: [] } }],
  });
  expect(snapshot().model.layout.edgeRoutes.e5).toEqual(original.model.layout.edgeRoutes.e5);
  expect(snapshot().model.layout.nodeGeometry).toEqual(original.model.layout.nodeGeometry);
  expect(button).toBeDisabled();

  cleanup();
  const collapsed = editing(fixture(true));
  clickEdge('edge:e3');
  const proxyButton = screen.getByRole('button', { name: 'Reset Route' });
  expect(proxyButton).toBeDisabled();
  fireEvent.click(proxyButton);
  expect(collapsed.onTransaction).not.toHaveBeenCalled();
});

it('uses canonical Region bounds and picks the deepest overlapping boundary', () => {
  const original = fixture();
  original.model.layout.regionGeometry.r2 = { bounds: { x: 100, y: 0, width: 130, height: 100 } };
  const { snapshot, onTransaction } = editing(original);
  expect(screen.getByText('Outer').parentElement).toHaveStyle({
    left: '0px', top: '0px', width: '240px', height: '140px', pointerEvents: 'none',
  });
  expect(screen.getByText('Inner').parentElement).toHaveStyle({
    left: '100px', top: '0px', width: '130px', height: '100px',
  });
  setViewport();
  rightClickBoundary(160, 0);
  expect(onTransaction).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Collapse Region' }));
  expect(onTransaction).toHaveBeenCalledExactlyOnceWith({
    diagramId: original.diagramId, baseRevision: 1,
    operations: [{ type: 'set-region-collapsed', regionId: 'r2', collapsed: true }],
  });
  expect(snapshot().model.view.collapsedRegionIds).toEqual(['r2']);
  expect(snapshot().model.layout).toEqual(original.model.layout);

  rightClickBoundary(10, 0);
  fireEvent.click(screen.getByRole('button', { name: 'Collapse Region' }));
  expect(flow.props!.nodes!.map(({ id }) => id)).toEqual(['node:n3', 'region:r1']);
  expect(flow.props!.edges!.map(({ id }) => id)).not.toContain('edge:e1');
  expect(flow.props!.edges!.find(({ id }) => id === 'edge:e3')?.data?.route)
    .toEqual({ mode: 'auto', stale: true, waypoints: [] });
  expect(snapshot().model.layout.edgeRoutes.e3).toEqual(original.model.layout.edgeRoutes.e3);

  rightClickProxy('region:r1');
  fireEvent.click(screen.getByRole('button', { name: 'Expand Region' }));
  expect(snapshot().model.view.collapsedRegionIds).toEqual(['r2']);
  expect(flow.props!.nodes!.map(({ id }) => id)).toContain('region:r2');
  rightClickProxy('region:r2');
  fireEvent.click(screen.getByRole('button', { name: 'Expand Region' }));
  expect(snapshot().model.view.collapsedRegionIds).toEqual([]);
  expect(snapshot().model.layout).toEqual(original.model.layout);
  expect(flow.props!.edges!.find(({ id }) => id === 'edge:e3')?.data?.route)
    .toEqual(original.model.layout.edgeRoutes.e3);
});

it('dismisses the menu without editing on Escape, outside click and stale revision', () => {
  const { onTransaction } = editing();
  setViewport();
  rightClickBoundary(20, 0);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('button', { name: 'Collapse Region' })).toBeNull();
  rightClickBoundary(20, 0);
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('button', { name: 'Collapse Region' })).toBeNull();
  expect(onTransaction).not.toHaveBeenCalled();
  rightClickBoundary(20, 0);
  connect('node:n2', 'node:n3');
  expect(screen.queryByRole('button', { name: 'Collapse Region' })).toBeNull();
  expect(onTransaction).toHaveBeenCalledTimes(1);
});

function rightClickBoundary(x: number, y: number) {
  const event = { clientX: 2 * x + 20, clientY: 2 * y + 40, preventDefault: vi.fn() };
  act(() => flow.props!.onPaneContextMenu!(event as unknown as React.MouseEvent));
  expect(event.preventDefault).toHaveBeenCalled();
}

function rightClickProxy(id: string) {
  const node = flow.props!.nodes!.find((entry) => entry.id === id)!;
  const event = { clientX: 50, clientY: 70, preventDefault: vi.fn() };
  act(() => flow.props!.onNodeContextMenu!(event as unknown as React.MouseEvent, node));
  expect(event.preventDefault).toHaveBeenCalled();
}
