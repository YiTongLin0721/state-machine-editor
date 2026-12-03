import { describe, expect, it } from 'vitest';
import { applyDiagramTransaction } from '../src/editor/transactions';
import type { DiagramSnapshot } from '../src/model/types';
import type { DiagramTransaction } from '../src/editor/contracts';
import { createDiagram } from './helpers/diagram';

function makeSnapshot(): DiagramSnapshot {
  const model = createDiagram();

  return {
    diagramId: model.id,
    revision: 1,
    model,
  };
}

function makeTransaction(
  snapshot: DiagramSnapshot,
  operations: DiagramTransaction['operations'],
): DiagramTransaction {
  return {
    diagramId: snapshot.diagramId,
    baseRevision: snapshot.revision,
    operations,
  };
}

describe('transaction special IDs', () => {
  it('safely stores and updates "__proto__" node geometry and edge routes', () => {
    const initial = makeSnapshot();

    const nodeGeometry = {
      center: { x: 600, y: 200 },
      size: { width: 120, height: 64 },
    };

    const addNode = applyDiagramTransaction(
      initial,
      makeTransaction(initial, [
        {
          type: 'add-node',
          node: {
            id: '__proto__',
            kind: 'state',
            label: 'Special node',
          },
          geometry: nodeGeometry,
        },
      ]),
    );

    expect(addNode.status).toBe('applied');
    if (addNode.status !== 'applied') return;

    expect(
      Object.hasOwn(
        addNode.snapshot.model.layout.nodeGeometry,
        '__proto__',
      ),
    ).toBe(true);

    expect(
      addNode.snapshot.model.layout.nodeGeometry['__proto__'],
    ).toEqual(nodeGeometry);

    const initialRoute = {
      mode: 'manual' as const,
      waypoints: [{ x: 300, y: 120 }],
    };

    const addEdge = applyDiagramTransaction(
      addNode.snapshot,
      makeTransaction(addNode.snapshot, [
        {
          type: 'add-edge',
          edge: {
            id: '__proto__',
            source: 'n1',
            target: 'n2',
          },
          route: initialRoute,
        },
      ]),
    );

    expect(addEdge.status).toBe('applied');
    if (addEdge.status !== 'applied') return;

    expect(
      Object.hasOwn(
        addEdge.snapshot.model.layout.edgeRoutes,
        '__proto__',
      ),
    ).toBe(true);

    expect(
      addEdge.snapshot.model.layout.edgeRoutes['__proto__'],
    ).toEqual(initialRoute);

    const updatedRoute = {
      mode: 'manual' as const,
      waypoints: [{ x: 350, y: 160 }],
    };

    const updateEdge = applyDiagramTransaction(
      addEdge.snapshot,
      makeTransaction(addEdge.snapshot, [
        {
          type: 'set-edge-route',
          edgeId: '__proto__',
          route: updatedRoute,
        },
      ]),
    );

    expect(updateEdge.status).toBe('applied');
    if (updateEdge.status !== 'applied') return;

    expect(
      Object.hasOwn(
        updateEdge.snapshot.model.layout.edgeRoutes,
        '__proto__',
      ),
    ).toBe(true);

    expect(
      updateEdge.snapshot.model.layout.edgeRoutes['__proto__'],
    ).toEqual(updatedRoute);
  });
});
