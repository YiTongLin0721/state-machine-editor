import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import App from '../src/App';
import type { DiagramEditorProps } from '../src/editor/contracts';
import type { RouteInput } from '../src/layout';
import { createDiagram } from './helpers/diagram';

const run = vi.hoisted(() => vi.fn());
vi.mock('../src/layout', async (original) => ({
  ...await original<typeof import('../src/layout')>(),
  runAutomaticEdgeRouter: run,
}));
vi.mock('../src/editor/DiagramEditor', () => ({
  DiagramEditor: ({ snapshot, onTransaction }: DiagramEditorProps) => (
    <button onClick={() => onTransaction({
      diagramId: snapshot.diagramId,
      baseRevision: snapshot.revision,
      operations: [{ type: 'move-node', nodeId: 'n3', center: { x: 380, y: 90 } }],
    })}>Move node</button>
  ),
}));

it('renders partial diagnostics and persists only actual commits; explicit Retry cleans diagnostics', async () => {
  const model = createDiagram();
  const key = 'state-machine-editor:diagram-1';
  localStorage.setItem(key, JSON.stringify(model));
  const route = { mode: 'auto', stale: false, waypoints: [] };
  run.mockImplementationOnce((input: RouteInput) => ({
    diagramId: input.diagramId,
    baseRevision: input.revision,
    routes: { e1: { ...route, waypoints: [{ x: 110, y: 98 }] } },
    diagnostics: [{ entityIds: ['e2'], message: 'Obstacle blocks path' }],
    coordinateDiagnostics: [{ entityIds: ['n3'], message: 'Fixed position' }],
  })).mockImplementationOnce((input: RouteInput) => ({
    diagramId: input.diagramId,
    baseRevision: input.revision,
    routes: { e2: route, e4: route },
    diagnostics: [],
    coordinateDiagnostics: [],
  }));
  const store = vi.spyOn(Storage.prototype, 'setItem');
  try {
    render(<App />);
    const edit = await screen.findByRole('button', { name: 'Move node' });
    expect(run).not.toHaveBeenCalled();
    expect(store).not.toHaveBeenCalled();
    fireEvent.click(edit);
    expect(await screen.findByText('Routing incomplete (2 failed): e2, e4')).toBeInTheDocument();
    expect(screen.getByText('e2: Obstacle blocks path')).toBeInTheDocument();
    expect(screen.getByText('n3: Fixed position')).toBeInTheDocument();
    await screen.findByText('Saved');
    expect(run).toHaveBeenCalledTimes(1);
    expect(store).toHaveBeenCalledTimes(2);
    const saved = store.mock.calls.map(([, json]) => JSON.parse(json).layout.edgeRoutes);
    expect(saved[0].e1.stale).toBe(true);
    expect(saved[1].e1.stale).toBe(false);
    expect(saved[1].e2.stale).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Retry Routing' }));
    await screen.findByText('Routing complete');
    await screen.findByText('Saved');
    expect(screen.queryByText('e2: Obstacle blocks path')).toBeNull();
    expect(run.mock.calls[1]?.[0].edgeIds).toEqual(['e2', 'e4']);
    expect(store).toHaveBeenCalledTimes(3);
    const persisted = JSON.parse(localStorage.getItem(key)!);
    expect(persisted.layout.edgeRoutes.e2.stale).toBe(false);
    expect(persisted.layout.edgeRoutes.e3).toEqual(model.layout.edgeRoutes.e3);
    expect(persisted.diagnostics).toBeUndefined();
  } finally {
    store.mockRestore();
  }
});
