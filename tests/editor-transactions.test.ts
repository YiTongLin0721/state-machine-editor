import { describe, expect, it } from 'vitest';
import { applyDiagramTransaction } from '../src/editor/transactions';
import type { DiagramSnapshot } from '../src/model/types';
import type { DiagramTransaction } from '../src/editor/contracts';
import { createDiagram } from './helpers/diagram';

function snapshot(): DiagramSnapshot {
  const model = createDiagram();
  return { diagramId: model.id, revision: 4, model };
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

describe('diagram edit transactions', () => {
  it('rejects stale revisions without changing the model', () => {
    const current = snapshot();
    const result = applyDiagramTransaction(current, {
      diagramId: current.diagramId,
      baseRevision: current.revision - 1,
      operations: [{ type: 'set-region-collapsed', regionId: 'r1', collapsed: true }],
    });

    expect(result).toEqual({ status: 'conflict', currentRevision: 4 });
    expect(current.model.view.collapsedRegionIds).toEqual([]);
  });

  it('applies a transaction atomically and invalidates only incident auto routes', () => {
    const current = snapshot();
    const result = applyDiagramTransaction(
      current,
      transaction(current, [
        { type: 'move-node', nodeId: 'n2', center: { x: 190, y: 90 } },
        { type: 'set-region-collapsed', regionId: 'r1', collapsed: true },
      ]),
    );

    expect(result.status).toBe('applied');
    if (result.status === 'applied') {
      expect(result.snapshot.revision).toBe(5);
      expect(result.snapshot.model.layout.edgeRoutes.e2).toEqual({
        mode: 'auto',
        waypoints: [],
        stale: true,
      });
      expect(result.snapshot.model.layout.edgeRoutes.e3).toEqual(
        current.model.layout.edgeRoutes.e3,
      );
      expect(result.snapshot.model.view.collapsedRegionIds).toEqual(['r1']);
    }
    expect(current.model.layout.nodeGeometry.n2?.center).toEqual({ x: 170, y: 60 });
    expect(current.model.view.collapsedRegionIds).toEqual([]);
  });

  it('deletes nodes, incident edges, routes, geometry, and memberships together', () => {
    const current = snapshot();
    const result = applyDiagramTransaction(
      current,
      transaction(current, [{ type: 'delete-node', nodeId: 'n1' }]),
    );

    expect(result.status).toBe('applied');
    if (result.status === 'applied') {
      expect(result.snapshot.model.graph.nodes.map((node) => node.id)).not.toContain('n1');
      expect(result.snapshot.model.graph.edges.map((edge) => edge.id)).not.toContain('e1');
      expect(result.snapshot.model.graph.edges.map((edge) => edge.id)).not.toContain('e3');
      expect(result.snapshot.model.layout.nodeGeometry).not.toHaveProperty('n1');
      expect(result.snapshot.model.layout.edgeRoutes).not.toHaveProperty('e1');
      expect(result.snapshot.model.layout.edgeRoutes).not.toHaveProperty('e3');
      expect(result.snapshot.model.graph.regions[0]?.nodeIds).not.toContain('n1');
    }
  });

  it('moves a node between direct region memberships atomically', () => {
    const current = snapshot();
    const result = applyDiagramTransaction(
      current,
      transaction(current, [
        { type: 'set-region-membership', nodeId: 'n1', regionId: 'r2' },
      ]),
    );

    expect(result.status).toBe('applied');
    if (result.status === 'applied') {
      expect(result.snapshot.model.graph.regions[0]?.nodeIds).not.toContain('n1');
      expect(result.snapshot.model.graph.regions[1]?.nodeIds).toContain('n1');
    }
  });

  it('prevents editing hidden nodes, collapsed bounds, and proxy routes', () => {
    const current = snapshot();
    current.model.view.collapsedRegionIds = ['r1'];
    const operations: DiagramTransaction['operations'] = [
      { type: 'move-node', nodeId: 'n2', center: { x: 200, y: 70 } },
      { type: 'delete-node', nodeId: 'n1' },
      { type: 'set-edge-route', edgeId: 'e2', route: { mode: 'manual', waypoints: [] } },
      {
        type: 'set-region-geometry',
        regionId: 'r1',
        geometry: { bounds: { x: 0, y: 0, width: 300, height: 200 } },
      },
    ];

    for (const operation of operations) {
      const result = applyDiagramTransaction(
        current,
        transaction(current, [operation]),
      );
      expect(result.status).toBe('invalid');
    }
    expect(current.model.layout.nodeGeometry.n2?.center).toEqual({ x: 170, y: 60 });
    expect(current.model.graph.nodes).toHaveLength(3);
  });

  it('rejects invalid multi-operation transactions without partial changes', () => {
    const current = snapshot();
    const result = applyDiagramTransaction(
      current,
      transaction(current, [
        { type: 'set-region-collapsed', regionId: 'r1', collapsed: true },
        { type: 'delete-edge', edgeId: 'missing' },
      ]),
    );

    expect(result.status).toBe('invalid');
    expect(current.model.view.collapsedRegionIds).toEqual([]);
  });
});
