import { describe, expect, it } from 'vitest';
import { applyDiagramTransaction } from '../src/editor/transactions';
import type { DiagramSnapshot } from '../src/model/types';
import { validateDiagramModel } from '../src/model/validation';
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
  const manualRoute = {
    mode: 'manual' as const,
    waypoints: [{ x: 405, y: 25 }],
  };

  function makeAutomaticRouteUnrelatedToNodeMove(
    current: DiagramSnapshot,
  ): void {
    current.model.layout.edgeRoutes.e3 = {
      mode: 'auto',
      waypoints: [{ x: 240, y: 120 }],
      stale: false,
    };
    current.model.layout.edgeRoutes.e5 = manualRoute;
  }

  it('invalidates an automatic route when a non-endpoint obstacle moves', () => {
    const current = snapshot();
    makeAutomaticRouteUnrelatedToNodeMove(current);

    const result = applyDiagramTransaction(
      current,
      transaction(current, [
        { type: 'move-node', nodeId: 'n2', center: { x: 190, y: 90 } },
      ]),
    );

    expect(result.status).toBe('applied');
    if (result.status === 'applied') {
      expect(result.snapshot.model.layout.edgeRoutes.e3).toEqual({
        mode: 'auto',
        waypoints: [],
        stale: true,
      });
    }
    expect(current.model.layout.edgeRoutes.e3).toEqual({
      mode: 'auto',
      waypoints: [{ x: 240, y: 120 }],
      stale: false,
    });
  });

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

  it('invalidates automatic routes globally after routing geometry changes and preserves manual routes', () => {
    const operations: Array<{
      name: string;
      operation: DiagramTransaction['operations'][number];
    }> = [
      {
        name: 'node move',
        operation: { type: 'move-node', nodeId: 'n2', center: { x: 190, y: 90 } },
      },
      {
        name: 'node resize',
        operation: { type: 'resize-node', nodeId: 'n2', size: { width: 140, height: 72 } },
      },
      {
        name: 'node add',
        operation: {
          type: 'add-node',
          node: { id: 'n4', kind: 'state', label: 'Four' },
          geometry: { center: { x: 600, y: 200 }, size: { width: 120, height: 64 } },
        },
      },
      {
        name: 'node delete',
        operation: { type: 'delete-node', nodeId: 'n2' },
      },
      {
        name: 'region geometry change',
        operation: {
          type: 'set-region-geometry',
          regionId: 'r1',
          geometry: { bounds: { x: 0, y: 0, width: 260, height: 150 } },
        },
      },
      {
        name: 'region membership change',
        operation: { type: 'set-region-membership', nodeId: 'n1', regionId: 'r2' },
      },
    ];

    for (const { name, operation } of operations) {
      const current = snapshot();
      makeAutomaticRouteUnrelatedToNodeMove(current);
      const originalManualRoute = structuredClone(current.model.layout.edgeRoutes.e5);
      const result = applyDiagramTransaction(
        current,
        transaction(current, [operation]),
      );

      expect(result.status, name).toBe('applied');
      if (result.status !== 'applied') continue;

      for (const edge of result.snapshot.model.graph.edges) {
        const route = result.snapshot.model.layout.edgeRoutes[edge.id];
        if (route?.mode === 'auto') {
          expect(route, `${name}: ${edge.id}`).toEqual({
            mode: 'auto',
            waypoints: [],
            stale: true,
          });
        } else if (route?.mode === 'manual') {
          expect(route, `${name}: manual ${edge.id}`).toEqual(
            current.model.layout.edgeRoutes[edge.id],
          );
        }
      }
      expect(result.snapshot.model.layout.edgeRoutes.e5).toEqual(
        originalManualRoute,
      );
    }
  });

  it.each([
    'constructor',
    'toString',
    '__proto__',
    'hasOwnProperty',
    'ordinary-region',
  ])('sets geometry and invalidates routes for Region ID "%s"', (regionId) => {
    const current = snapshot();
    current.model.graph.regions.push({
      id: regionId,
      label: 'Empty',
      nodeIds: [],
    });
    delete current.model.layout.regionGeometry[regionId];
    expect(Object.hasOwn(current.model.layout.regionGeometry, regionId)).toBe(false);
    expect(validateDiagramModel(current.model).ok).toBe(true);

    const geometry = { bounds: { x: 10, y: 20, width: 100, height: 80 } };
    const result = applyDiagramTransaction(
      current,
      transaction(current, [
        { type: 'set-region-geometry', regionId, geometry },
      ]),
    );

    expect(result.status).toBe('applied');
    if (result.status === 'applied') {
      expect(Object.hasOwn(result.snapshot.model.layout.regionGeometry, regionId)).toBe(true);
      expect(result.snapshot.model.layout.regionGeometry[regionId]).toEqual(geometry);
      expect(result.snapshot.model.layout.edgeRoutes.e1).toEqual({
        mode: 'auto',
        waypoints: [],
        stale: true,
      });
    }
  });

  it('rejects geometry updates for nonexistent Region IDs without changing the model', () => {
    const current = snapshot();
    const original = structuredClone(current.model);
    const result = applyDiagramTransaction(
      current,
      transaction(current, [
        {
          type: 'set-region-geometry',
          regionId: 'missing-region',
          geometry: { bounds: { x: 10, y: 20, width: 100, height: 80 } },
        },
      ]),
    );

    expect(result.status).toBe('invalid');
    expect(current.model).toEqual(original);
  });

  it('does not invalidate routes for unchanged geometry, membership, or collapse state', () => {
    const current = snapshot();
    makeAutomaticRouteUnrelatedToNodeMove(current);
    const originalRoutes = structuredClone(current.model.layout.edgeRoutes);
    const originalGeometry = structuredClone(current.model.layout.nodeGeometry);
    const originalRegions = structuredClone(current.model.layout.regionGeometry);
    const result = applyDiagramTransaction(
      current,
      transaction(current, [
        { type: 'move-node', nodeId: 'n2', center: { x: 170, y: 60 } },
        { type: 'resize-node', nodeId: 'n2', size: { width: 120, height: 64 } },
        {
          type: 'set-region-geometry',
          regionId: 'r1',
          geometry: { bounds: { x: 0, y: 0, width: 240, height: 140 } },
        },
        { type: 'set-region-membership', nodeId: 'n1', regionId: 'r1' },
        { type: 'set-region-collapsed', regionId: 'r1', collapsed: true },
        { type: 'set-region-collapsed', regionId: 'r1', collapsed: false },
      ]),
    );

    expect(result.status).toBe('applied');
    if (result.status === 'applied') {
      expect(result.snapshot.revision).toBe(5);
      expect(result.snapshot.model.layout.edgeRoutes).toEqual(originalRoutes);
      expect(result.snapshot.model.layout.nodeGeometry).toEqual(originalGeometry);
      expect(result.snapshot.model.layout.regionGeometry).toEqual(originalRegions);
      expect(result.snapshot.model.view.collapsedRegionIds).toEqual([]);
    }
    expect(current.model.layout.nodeGeometry.n2?.center).toEqual({ x: 170, y: 60 });
    expect(current.model.view.collapsedRegionIds).toEqual([]);
  });

  it('keeps canonical routes unchanged when collapsing and expanding regions', () => {
    let current = snapshot();
    const originalRoutes = structuredClone(current.model.layout.edgeRoutes);

    for (const collapsed of [true, false]) {
      const result = applyDiagramTransaction(
        current,
        transaction(current, [
          { type: 'set-region-collapsed', regionId: 'r1', collapsed },
        ]),
      );
      expect(result.status).toBe('applied');
      if (result.status !== 'applied') return;
      current = result.snapshot;
      expect(current.model.layout.edgeRoutes).toEqual(originalRoutes);
    }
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
    makeAutomaticRouteUnrelatedToNodeMove(current);
    const original = structuredClone(current.model);
    const result = applyDiagramTransaction(
      current,
      transaction(current, [
        { type: 'move-node', nodeId: 'n2', center: { x: 190, y: 90 } },
        { type: 'delete-edge', edgeId: 'missing' },
      ]),
    );

    expect(result.status).toBe('invalid');
    expect(current.model).toEqual(original);
  });
});
