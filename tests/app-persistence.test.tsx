import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramEditorProps } from '../src/editor/contracts';
import type { DiagramModel } from '../src/model/types';

vi.mock('../src/editor/DiagramEditor', () => ({
  DiagramEditor: ({ snapshot, onTransaction }: DiagramEditorProps) => (
    <div role="region" aria-label="Diagram editor">
      <output data-testid="node-labels">
        {snapshot.model.graph.nodes.map((node) => node.label).join('|')}
      </output>

      <output data-testid="revision">{snapshot.revision}</output>
      <button type="button" onClick={() => onTransaction({
        diagramId: snapshot.diagramId,
        baseRevision: snapshot.revision + 1,
        operations: [],
      })}>
        Submit conflicting edit
      </button>
      <button
        type="button"
        onClick={() => {
          onTransaction({
            diagramId: snapshot.diagramId,
            baseRevision: snapshot.revision,
            operations: [
              {
                type: 'add-node',
                node: {
                  id: 'added-node',
                  label: 'Added Node',
                  kind: 'state',
                },
                geometry: {
                  center: { x: 800, y: 500 },
                  size: { width: 120, height: 60 },
                },
              },
            ],
          });
        }}
      >
        Add test node
      </button>
    </div>
  ),
}));

import App from '../src/App';

const STORAGE_KEY = 'state-machine-editor:diagram-1';

describe('App persistence integration', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('creates and persists a new diagram when storage is empty', async () => {
    render(<App />);

    await waitFor(() => {
      const json = localStorage.getItem(STORAGE_KEY);
      expect(json).not.toBeNull();

      const model = JSON.parse(json!) as DiagramModel;
      expect(model.id).toBe('diagram-1');
      expect(model.graph.nodes).toHaveLength(2);
    });

    expect(
      await screen.findByRole('region', { name: 'Diagram editor' }),
    ).toBeInTheDocument();
  });

  it('restores an existing diagram without replacing its saved data', async () => {
    const firstRender = render(<App />);

    await waitFor(() => {
      expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull();
    });

    const original = JSON.parse(
      localStorage.getItem(STORAGE_KEY)!,
    ) as DiagramModel;

    original.graph.nodes[0].label = 'Restored Start';

    const restoredJson = JSON.stringify(original);
    localStorage.setItem(STORAGE_KEY, restoredJson);

    firstRender.unmount();

    render(<App />);

    expect(
      await screen.findByText('Restored Start|Ready'),
    ).toBeInTheDocument();

    expect(localStorage.getItem(STORAGE_KEY)).toBe(restoredJson);
  });

  it('does not overwrite invalid persisted data', async () => {
    const invalidJson = '{invalid json';
    localStorage.setItem(STORAGE_KEY, invalidJson);

    render(<App />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Invalid JSON',
    );

    expect(localStorage.getItem(STORAGE_KEY)).toBe(invalidJson);

    expect(
      screen.queryByRole('region', { name: 'Diagram editor' }),
    ).not.toBeInTheDocument();
  });

  it('automatically saves a successfully applied transaction', async () => {
    render(<App />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Add test node' }),
    );

    await waitFor(() => {
      const json = localStorage.getItem(STORAGE_KEY);
      expect(json).not.toBeNull();

      const model = JSON.parse(json!) as DiagramModel;
      expect(
        model.graph.nodes.some((node) => node.id === 'added-node'),
      ).toBe(true);
    });

    expect(
      await screen.findByText('Start|Ready|Added Node'),
    ).toBeInTheDocument();
  });

  it('shows a rejected edit without changing the canvas or writing storage', async () => {
    render(<App />);
    const add = await screen.findByRole('button', { name: 'Add test node' });
    fireEvent.click(add);
    await screen.findByText('Start|Ready|Added Node');
    const saved = localStorage.getItem(STORAGE_KEY);
    const write = vi.spyOn(Storage.prototype, 'setItem');
    try {
      fireEvent.click(add);
      expect(await screen.findByRole('alert')).toHaveTextContent('added-node');
      expect(screen.getByText('Start|Ready|Added Node')).toBeInTheDocument();
      expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
      expect(write).not.toHaveBeenCalled();
    } finally {
      write.mockRestore();
    }
  });

  it('preserves revision and storage on conflict, then clears the alert and saves a valid edit', async () => {
    render(<App />);
    const conflict = await screen.findByRole('button', { name: 'Submit conflicting edit' });
    const saved = localStorage.getItem(STORAGE_KEY);
    const write = vi.spyOn(Storage.prototype, 'setItem');
    try {
      fireEvent.click(conflict);
      expect(await screen.findByRole('alert')).toHaveTextContent('Revision conflict. Current revision: 0.');
      expect(screen.getByTestId('revision')).toHaveTextContent(/^0$/);
      expect(screen.getByTestId('node-labels')).toHaveTextContent(/^Start\|Ready$/);
      expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
      expect(write).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'Add test node' }));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByTestId('revision')).toHaveTextContent(/^1$/);
      await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).graph.nodes)
        .toEqual(expect.arrayContaining([expect.objectContaining({ id: 'added-node' })]));
    } finally {
      write.mockRestore();
    }
  });
});
