import { StrictMode, useEffect } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import App from '../src/App';
import { PersistenceQueue } from '../src/app/persistence-queue';
import { saveDiagram } from '../src/persistence/contracts';
import type { DiagramEditorProps } from '../src/editor/contracts';
import { createDiagram } from './helpers/diagram';

const disk = vi.hoisted(() => {
  const store = {
    json: null as string | null,
    writes: [] as { json: string; finish(): void; fail(): void }[],
    throwNext: false,
    editOnMount: false,
  };
  return {
    store,
    load: vi.fn(async () => store.json),
    save: vi.fn((_id: string, json: string) => {
      if (store.throwNext) {
        store.throwNext = false;
        throw new Error('sync disk failure');
      }
      return new Promise<void>((resolve, reject) => {
        store.writes.push({
          json,
          finish() { store.json = json; resolve(); },
          fail() { reject(new Error('async disk failure')); },
        });
      });
    }),
  };
});

// Routing commits are verified in the routing integration suite.
vi.mock('../src/app/automatic-routing', () => ({
  AutomaticRouting: class {
    request() {}
    cancel() {}
  },
  pendingEdges: () => [],
}));

vi.mock('../src/persistence/local-storage', () => ({
  LocalStoragePersistence: class {
    load = disk.load;
    save = disk.save;
  },
}));

vi.mock('../src/app/create-initial-diagram', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/app/create-initial-diagram')>();
  return { ...actual, createInitialDiagram: vi.fn(actual.createInitialDiagram) };
});

vi.mock('../src/editor/DiagramEditor', () => ({
  DiagramEditor: ({ snapshot, onTransaction }: DiagramEditorProps) => {
    useEffect(() => {
      if (!disk.store.editOnMount) return;
      disk.store.editOnMount = false;
      onTransaction({
        diagramId: snapshot.diagramId,
        baseRevision: snapshot.revision,
        operations: [{ type: 'move-node', nodeId: 'n1', center: { x: 80, y: 60 } }],
      });
    }, [snapshot, onTransaction]);

    return (
      <>
        <div data-testid="restored-model">{JSON.stringify(snapshot.model)}</div>
        {[80, 81, 82].map((x) => (
          <button key={x} onClick={() => onTransaction({
            diagramId: snapshot.diagramId,
            baseRevision: snapshot.revision,
            operations: [{ type: 'move-node', nodeId: 'n1', center: { x, y: 60 } }],
          })}>Move {x}</button>
        ))}
      </>
    );
  },
}));

import { createInitialDiagram } from '../src/app/create-initial-diagram';

beforeEach(() => {
  vi.clearAllMocks();
  disk.store.json = JSON.stringify(createDiagram());
  disk.store.writes = [];
  disk.store.throwNext = false;
  disk.store.editOnMount = false;
});

const flush = () => act(async () => {});
const edit = (x: number) => fireEvent.click(screen.getByRole('button', { name: `Move ${x}` }));
const finish = (index: number, method: 'finish' | 'fail' = 'finish') =>
  act(async () => disk.store.writes[index]![method]());
const status = () => screen.getByRole('status');
const xIn = (json: string) => JSON.parse(json).layout.nodeGeometry.n1.center.x;

it('saves the first edit when a mounted editor sends a transaction immediately', async () => {
  disk.store.editOnMount = true;
  render(<App />);
  await screen.findByText('Saving...');
  expect(disk.store.writes.map(({ json }) => xIn(json))).toEqual([80]);
  await finish(0);
  expect(xIn(disk.store.json!)).toBe(80);
  expect(status()).toHaveTextContent('Saved');
});

it('starts each write only after the previous one settles and saves x=81', async () => {
  render(<App />);
  await screen.findByText('Saved');
  edit(80);
  edit(81);
  await flush();
  expect(disk.store.writes.map(({ json }) => xIn(json))).toEqual([80]);
  expect(status()).toHaveTextContent('Saving...');
  await finish(0);
  expect(disk.store.writes.map(({ json }) => xIn(json))).toEqual([80, 81]);
  expect(xIn(disk.store.json!)).toBe(80);
  expect(status()).toHaveTextContent('Saving...');
  await finish(1);
  expect(xIn(disk.store.json!)).toBe(81);
  expect(status()).toHaveTextContent('Saved');
});

it('keeps three snapshots in order and proceeds after rejection and a synchronous throw', async () => {
  render(<App />);
  await screen.findByText('Saved');
  edit(80);
  edit(81);
  edit(82);
  await flush();
  expect(disk.save.mock.calls.map(([, json]) => xIn(json))).toEqual([80]);
  disk.store.throwNext = true;
  await finish(0, 'fail');
  expect(disk.save.mock.calls.map(([, json]) => xIn(json))).toEqual([80, 81, 82]);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(status()).toHaveTextContent('Saving...');
  await finish(1);
  expect(xIn(disk.store.json!)).toBe(82);
  expect(status()).toHaveTextContent('Saved');
});

it('shows the current write failure and clears it after a later successful edit', async () => {
  render(<App />);
  await screen.findByText('Saved');
  edit(80);
  await flush();
  await finish(0, 'fail');
  expect(status()).toHaveTextContent('Save failed');
  expect(screen.getByRole('alert')).toHaveTextContent('async disk failure');
  edit(81);
  await flush();
  await finish(1);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(status()).toHaveTextContent('Saved');
});

it('waits for pending writes across remount, restores the last committed layout and ignores the old failure', async () => {
  const first = render(<App />);
  await screen.findByText('Saved');
  edit(80);
  edit(81);
  await flush();
  first.unmount();
  render(<App />);
  await flush();
  expect(disk.load).toHaveBeenCalledTimes(1);
  expect(status()).toHaveTextContent('Loading diagram...');
  await finish(0, 'fail');
  expect(disk.load).toHaveBeenCalledTimes(1);
  expect(disk.store.writes.map(({ json }) => xIn(json))).toEqual([80, 81]);
  await finish(1);
  await screen.findByText('Saved');
  expect(disk.load).toHaveBeenCalledTimes(2);
  expect(xIn(screen.getByTestId('restored-model').textContent!)).toBe(81);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(createInitialDiagram).not.toHaveBeenCalled();
});

it('restores the full saved model in StrictMode without layout or writes', async () => {
  const source = createDiagram();
  source.view.collapsedRegionIds = ['r1'];
  disk.store.json = JSON.stringify(source);
  render(<StrictMode><App /></StrictMode>);
  await screen.findByText('Saved');
  expect(JSON.parse(screen.getByTestId('restored-model').textContent!)).toEqual(source);
  expect(createInitialDiagram).not.toHaveBeenCalled();
  expect(disk.load).toHaveBeenCalledTimes(1);
  expect(disk.save).not.toHaveBeenCalled();
});

it('initializes and writes once in StrictMode and waits for that first save across remount', async () => {
  disk.store.json = null;
  const first = render(<StrictMode><App /></StrictMode>);
  await screen.findByText('Saving...');
  expect(createInitialDiagram).toHaveBeenCalledTimes(1);
  expect(disk.load).toHaveBeenCalledTimes(1);
  expect(disk.save).toHaveBeenCalledTimes(1);
  first.unmount();
  render(<StrictMode><App /></StrictMode>);
  await flush();
  expect(disk.load).toHaveBeenCalledTimes(1);
  await finish(0);
  await screen.findByText('Saved');
  expect(disk.load).toHaveBeenCalledTimes(2);
  expect(createInitialDiagram).toHaveBeenCalledTimes(1);
  expect(disk.save).toHaveBeenCalledTimes(1);
});

it('keeps the editor available when the initial write fails', async () => {
  disk.store.json = null;
  render(<App />);
  await screen.findByText('Saving...');
  await finish(0, 'fail');
  expect(await screen.findByText('Save failed')).toBeInTheDocument();
  expect(screen.getByTestId('restored-model')).toBeInTheDocument();
});

it('separates diagram IDs and continues after a validation failure result', async () => {
  const queue = new PersistenceQueue();
  let release!: () => void;
  const blocked = queue.run('a', () => new Promise<void>((resolve) => { release = resolve; }));
  const later = vi.fn(async () => 'finished a');
  const next = queue.run('a', later);
  const invalid = createDiagram();
  invalid.layout.nodeGeometry = {};
  const result = await queue.run('b', () => saveDiagram(disk, invalid));
  expect(result.ok).toBe(false);
  expect(disk.save).not.toHaveBeenCalled();
  await expect(queue.run('b', async () => 'finished b')).resolves.toBe('finished b');
  expect(later).not.toHaveBeenCalled();
  release();
  await blocked;
  await expect(next).resolves.toBe('finished a');
});


it('persists three successful edits in order', async () => {
  render(<App />);
  await screen.findByText('Saved');
  edit(80);
  edit(81);
  edit(82);
  await flush();
  for (const [index, x] of [80, 81, 82].entries()) {
    expect(disk.store.writes).toHaveLength(index + 1);
    await finish(index);
    expect(xIn(disk.store.json!)).toBe(x);
  }
  expect(status()).toHaveTextContent('Saved');
});

it('continues a queue after a rejected operation or a synchronous throw', async () => {
  const queue = new PersistenceQueue();
  const rejected = queue.run('a', () => Promise.reject(new Error('rejected')));
  const thrown = queue.run('a', () => { throw new Error('thrown'); });
  const next = queue.run('a', async () => 'finished');
  await expect(rejected).rejects.toThrow('rejected');
  await expect(thrown).rejects.toThrow('thrown');
  await expect(next).resolves.toBe('finished');
});
