import { describe, expect, it, vi } from 'vitest';
import { DiagramController } from '../src/controller/diagram-controller';
import type { DiagramSnapshot } from '../src/model/types';
import type { DiagramTransaction } from '../src/editor/contracts';
import * as region from '../src/region/contracts';
import { createDiagram } from './helpers/diagram';

function snapshot(): DiagramSnapshot {
  const model = createDiagram();
  return {
    diagramId: model.id,
    revision: 4,
    model,
  };
}

function transaction(
  current: DiagramSnapshot,
  operations: DiagramTransaction['operations'],
): DiagramTransaction {
  return {
    diagramId: current.diagramId,
    baseRevision: current.revision,
    operations,
  };
}

describe('DiagramController', () => {
  it('initializes with a matching snapshot and projection', () => {
    const current = snapshot();
    const controller = new DiagramController(current);
    const state = controller.getState();

    expect(state.snapshot).toBe(current);
    expect(state.snapshot.revision).toBe(4);
    expect(state.projection.diagramId).toBe(current.diagramId);
    expect(state.projection.revision).toBe(current.revision);
    expect(state.errors).toEqual([]);
  });

  it('updates the snapshot and projection after a successful transaction', () => {
    const controller = new DiagramController(snapshot());
    const current = controller.getState().snapshot;

    const result = controller.dispatch(
      transaction(current, [
        {
          type: 'move-node',
          nodeId: 'n2',
          center: { x: 190, y: 90 },
        },
      ]),
    );

    expect(result.status).toBe('applied');

    const state = controller.getState();

    expect(state.snapshot.revision).toBe(5);
    expect(state.snapshot.model.layout.nodeGeometry.n2?.center).toEqual({
      x: 190,
      y: 90,
    });
    expect(state.projection.revision).toBe(5);
    expect(state.projection.diagramId).toBe(state.snapshot.diagramId);
    expect(state.errors).toEqual([]);
  });

  it('reroutes collapsed Region edges around visible nodes without writing canonical routes', () => {
    const original = snapshot();
    original.model.graph.nodes.push({ id: 'obstacle', label: 'Obstacle', kind: 'state' });
    original.model.layout.nodeGeometry.obstacle = {
      center: { x: 240, y: 65 }, size: { width: 40, height: 40 },
    };
    const controller = new DiagramController(original);
    const states: ReturnType<DiagramController['getState']>[] = [];
    controller.subscribe((state) => states.push(state));

    const setCollapsed = (collapsed: boolean) => controller.dispatch(transaction(
      controller.getState().snapshot,
      [{ type: 'set-region-collapsed', regionId: 'r1', collapsed }],
    ));
    expect(setCollapsed(true).status).toBe('applied');

    const collapsed = controller.getState();
    const proxy = collapsed.projection.nodes.find(({ id }) => id === 'region:r1');
    expect(proxy).toMatchObject({
      shape: 'ellipse', geometry: { size: { width: 56, height: 56 } },
    });
    const incoming = collapsed.projection.edges.find(({ edgeId }) => edgeId === 'e3');
    const outgoing = collapsed.projection.edges.find(({ edgeId }) => edgeId === 'e2');
    expect(incoming).toMatchObject({
      source: 'node:n3', target: 'region:r1', route: { mode: 'auto', stale: false },
    });
    expect(outgoing).toMatchObject({
      source: 'region:r1', target: 'node:n3', route: { mode: 'auto', stale: false },
    });
    expect(incoming?.route.waypoints.length).toBeGreaterThan(0);
    expect(outgoing?.route.waypoints.length).toBeGreaterThan(0);
    expect(collapsed.snapshot.model.layout).toEqual(original.model.layout);
    expect(collapsed.projection.nodes.find(({ id }) => id === 'node:obstacle')?.geometry)
      .toEqual(original.model.layout.nodeGeometry.obstacle);
    expect(states).toEqual([collapsed]);

    expect(setCollapsed(false).status).toBe('applied');
    const expanded = controller.getState();
    expect(expanded.projection.nodes.find(({ id }) => id === 'node:n1')?.geometry)
      .toEqual(original.model.layout.nodeGeometry.n1);
    expect(expanded.projection.edges.find(({ edgeId }) => edgeId === 'e3')?.route)
      .toEqual(original.model.layout.edgeRoutes.e3);
    expect(expanded.snapshot.model.layout).toEqual(original.model.layout);
  });


  it('preserves the snapshot when a transaction has a stale revision', () => {
    const controller = new DiagramController(snapshot());
    const originalSnapshot = controller.getState().snapshot;

    const result = controller.dispatch({
      diagramId: originalSnapshot.diagramId,
      baseRevision: originalSnapshot.revision - 1,
      operations: [
        {
          type: 'set-region-collapsed',
          regionId: 'r1',
          collapsed: true,
        },
      ],
    });

    expect(result).toEqual({
      status: 'conflict',
      currentRevision: 4,
    });

    const state = controller.getState();

    expect(state.snapshot).toBe(originalSnapshot);
    expect(state.snapshot.revision).toBe(4);
    expect(state.snapshot.model.view.collapsedRegionIds).toEqual([]);
    expect(state.projection.revision).toBe(4);
    expect(state.errors).toEqual([]);
  });

  it('preserves the snapshot when a transaction is invalid', () => {
    const controller = new DiagramController(snapshot());
    const originalSnapshot = controller.getState().snapshot;

    const result = controller.dispatch(
      transaction(originalSnapshot, [
        {
          type: 'delete-edge',
          edgeId: 'missing-edge',
        },
      ]),
    );

    expect(result.status).toBe('invalid');

    const state = controller.getState();

    expect(state.snapshot).toBe(originalSnapshot);
    expect(state.snapshot.revision).toBe(4);
    expect(state.projection.revision).toBe(4);
    expect(state.errors).toEqual([]);
  });

  it('notifies subscribers when the controller state changes', () => {
    const controller = new DiagramController(snapshot());
    const listener = vi.fn();

    const unsubscribe = controller.subscribe(listener);
    const current = controller.getState().snapshot;

    controller.dispatch(
      transaction(current, [
        {
          type: 'move-node',
          nodeId: 'n1',
          center: { x: 80, y: 90 },
        },
      ]),
    );

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(controller.getState());

    unsubscribe();

    const next = controller.getState().snapshot;

    controller.dispatch(
      transaction(next, [
        {
          type: 'move-node',
          nodeId: 'n2',
          center: { x: 200, y: 100 },
        },
      ]),
    );

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('does not notify subscribers when clearing an empty error state', () => {
    const controller = new DiagramController(snapshot());
    const listener = vi.fn();

    controller.subscribe(listener);
    controller.clearErrors();

    expect(listener).not.toHaveBeenCalled();
  });
});

function move(controller: DiagramController, x: number) {
  return controller.dispatch(transaction(controller.getState().snapshot, [
    { type: 'move-node', nodeId: 'n1', center: { x, y: 90 } },
  ]));
}

describe('DiagramController notification delivery', () => {
  it('delivers every committed snapshot and projection in order through repeated reentry', () => {
    const controller = new DiagramController({ ...snapshot(), revision: 0 });
    const calls: [string, number, number, number | undefined][] = [];
    for (const name of ['A', 'B', 'C']) {
      controller.subscribe(({ snapshot, projection }) => {
        calls.push([name, snapshot.revision, projection.revision, snapshot.model.layout.nodeGeometry.n1?.center.x]);
        if (name === 'A' && snapshot.revision < 3) {
          move(controller, 80 + snapshot.revision);
        }
      });
    }

    move(controller, 80);

    expect(calls).toEqual([
      ['A', 1, 1, 80], ['B', 1, 1, 80], ['C', 1, 1, 80],
      ['A', 2, 2, 81], ['B', 2, 2, 81], ['C', 2, 2, 81],
      ['A', 3, 3, 82], ['B', 3, 3, 82], ['C', 3, 3, 82],
    ]);
  });

  it('skips cancelled callbacks and delivers to new subscriptions on the next commit', () => {
    const controller = new DiagramController(snapshot());
    const listener = vi.fn();
    controller.subscribe(({ snapshot }) => {
      if (snapshot.revision === 5) {
        unsubscribe();
        controller.subscribe(listener);
        unsubscribe();
        move(controller, 81);
      }
    });
    const unsubscribe = controller.subscribe(listener);

    move(controller, 80);

    expect(listener).toHaveBeenCalledExactlyOnceWith(controller.getState());
    expect(controller.getState().snapshot.revision).toBe(6);
  });

  it('continues draining queued notifications and accepts later commits after a listener throws', () => {
    const controller = new DiagramController(snapshot());
    const failure = new Error('listener failed');
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    const listener = vi.fn();
    controller.subscribe(({ snapshot }) => {
      if (snapshot.revision === 5) {
        move(controller, 81);
        throw failure;
      }
    });
    controller.subscribe(listener);

    try {
      expect(move(controller, 80).status).toBe('applied');
      expect(move(controller, 82).status).toBe('applied');
      expect(listener.mock.calls.map(([state]) => state.snapshot.revision)).toEqual([5, 6, 7]);
      expect(report).toHaveBeenCalledExactlyOnceWith('Diagram controller listener failed.', failure);
    } finally {
      report.mockRestore();
    }
  });

  it('does not notify on revision conflicts, invalid operations, or projection failure', () => {
    const controller = new DiagramController(snapshot());
    const original = controller.getState();
    const listener = vi.fn();
    controller.subscribe(listener);

    expect(controller.dispatch({ ...transaction(original.snapshot, []), baseRevision: 0 }).status).toBe('conflict');
    expect(controller.dispatch(transaction(original.snapshot, [
      { type: 'delete-edge', edgeId: 'missing-edge' },
    ])).status).toBe('invalid');

    const project = vi.spyOn(region, 'projectDiagram')
      .mockReturnValueOnce({ ok: false, errors: ['projection failure'] });
    try {
      expect(move(controller, 80)).toEqual({
        status: 'invalid',
        errors: [
          'Transaction was rejected because the resulting diagram projection is invalid.',
          'projection failure',
        ],
      });
      expect(controller.getState()).toBe(original);
      expect(listener).not.toHaveBeenCalled();
    } finally {
      project.mockRestore();
    }
    expect(move(controller, 81).status).toBe('applied');
    expect(listener).toHaveBeenCalledExactlyOnceWith(controller.getState());
  });
});
