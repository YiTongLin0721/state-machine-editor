import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import App from '../src/App';
import type { DiagramEditorProps } from '../src/editor/contracts';
import { createDiagram } from './helpers/diagram';

const route = vi.hoisted(() => vi.fn());
vi.mock('../src/layout', async (original) => ({
  ...await original<typeof import('../src/layout')>(),
  runAutomaticEdgeRouter: route,
}));
vi.mock('../src/editor/DiagramEditor', () => ({
  DiagramEditor: ({ snapshot, projection, onTransaction }: DiagramEditorProps) => (
    <button onClick={() => onTransaction({
      diagramId: snapshot.diagramId,
      baseRevision: snapshot.revision,
      operations: [{ type: 'set-region-collapsed', regionId: 'r1', collapsed: true }],
    })}>{projection.nodes.some(({ id }) => id === 'region:r1') ? 'Outer collapsed' : 'Collapse outer'}</button>
  ),
}));

it('persists a pure Region view edit once and restores it without routing or changing layout', async () => {
  const model = createDiagram();
  const key = 'state-machine-editor:diagram-1';
  model.layout.edgeRoutes.e2 = { mode: 'auto', stale: true, waypoints: [] };
  localStorage.setItem(key, JSON.stringify(model));
  const store = vi.spyOn(Storage.prototype, 'setItem');
  try {
    const first = render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Collapse outer' }));
    await screen.findByRole('button', { name: 'Outer collapsed' });
    await waitFor(() => expect(store).toHaveBeenCalledTimes(1));
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({
      ...model, view: { collapsedRegionIds: ['r1'] },
    });
    first.unmount();
    render(<App />);
    await screen.findByRole('button', { name: 'Outer collapsed' });
    expect(store).toHaveBeenCalledTimes(1);
    expect(route).not.toHaveBeenCalled();
  } finally {
    store.mockRestore();
  }
});
