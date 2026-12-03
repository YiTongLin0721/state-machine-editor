import { describe, expect, it, vi } from 'vitest';
import { DiagramController } from '../src/controller/diagram-controller';
import type { DiagramSnapshot } from '../src/model/types';
import type { DiagramTransaction } from '../src/editor/contracts';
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
    expect(state.errors).toContain('Revision conflict. Current revision: 4.');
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
    expect(state.errors.length).toBeGreaterThan(0);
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

  it('clears errors and notifies subscribers', () => {
    const controller = new DiagramController(snapshot());
    const listener = vi.fn();

    controller.subscribe(listener);

    const current = controller.getState().snapshot;

    controller.dispatch({
      diagramId: current.diagramId,
      baseRevision: current.revision - 1,
      operations: [
        {
          type: 'set-region-collapsed',
          regionId: 'r1',
          collapsed: true,
        },
      ],
    });

    expect(controller.getState().errors.length).toBeGreaterThan(0);
    expect(listener).toHaveBeenCalledTimes(1);

    controller.clearErrors();

    expect(controller.getState().errors).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('does not notify subscribers when clearing an empty error state', () => {
    const controller = new DiagramController(snapshot());
    const listener = vi.fn();

    controller.subscribe(listener);
    controller.clearErrors();

    expect(listener).not.toHaveBeenCalled();
  });
});
