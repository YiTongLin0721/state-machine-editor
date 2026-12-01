import { describe, expect, it } from 'vitest';
import {
  applyRouteResult,
  createLayoutInput,
  mergeMissingLayout,
  mergeRoutedEdges,
} from '../src/layout/contracts';
import { applyDiagramTransaction } from '../src/editor/transactions';
import type { DiagramSnapshot } from '../src/model/types';
import { createDiagram } from './helpers/diagram';

describe('layout result merging', () => {
  it('supplies dimensions for every node before initial layout', () => {
    const model = createDiagram();
    delete model.layout.nodeGeometry.n1;
    delete model.layout.nodeGeometry.n3;

    const input = createLayoutInput(model.graph, model.layout);

    expect(Object.keys(input.nodeSizes).sort()).toEqual(['n1', 'n2', 'n3']);
    expect(input.nodeSizes.n1).toEqual({ width: 120, height: 64 });
    expect(input.nodeSizes.n2).toEqual({ width: 120, height: 64 });
    expect(input.nodeSizes.n3).toEqual({ width: 40, height: 40 });
  });

  it('fills only missing geometry and routes without replacing saved data', () => {
    const model = createDiagram();
    delete model.layout.nodeGeometry.n3;
    delete model.layout.regionGeometry.r2;
    delete model.layout.edgeRoutes.e5;
    const generated = {
      nodeGeometry: {
        n1: { center: { x: 999, y: 999 }, size: { width: 1, height: 1 } },
        n3: { center: { x: 400, y: 60 }, size: { width: 40, height: 40 } },
      },
      regionGeometry: {
        r1: { bounds: { x: 999, y: 999, width: 1, height: 1 } },
        r2: { bounds: { x: 200, y: 0, width: 160, height: 120 } },
      },
      edgeRoutes: {
        e1: { mode: 'auto' as const, waypoints: [], stale: true },
        e5: { mode: 'auto' as const, waypoints: [], stale: false },
      },
    };

    const merged = mergeMissingLayout(model.layout, generated);

    expect(merged.nodeGeometry.n1).toEqual(model.layout.nodeGeometry.n1);
    expect(merged.nodeGeometry.n3).toEqual(generated.nodeGeometry.n3);
    expect(merged.regionGeometry.r1).toEqual(model.layout.regionGeometry.r1);
    expect(merged.regionGeometry.r2).toEqual(generated.regionGeometry.r2);
    expect(merged.edgeRoutes.e1).toEqual(model.layout.edgeRoutes.e1);
    expect(merged.edgeRoutes.e5).toEqual(generated.edgeRoutes.e5);
  });

  it('updates stale automatic routes but preserves manual and current routes', () => {
    const model = createDiagram();
    model.layout.edgeRoutes.e2 = {
      mode: 'auto',
      waypoints: [],
      stale: true,
    };
    const generated = {
      e1: { mode: 'auto' as const, waypoints: [{ x: 120, y: 80 }], stale: false },
      e2: { mode: 'auto' as const, waypoints: [{ x: 200, y: 80 }], stale: false },
      e3: { mode: 'auto' as const, waypoints: [], stale: false },
    };

    const merged = mergeRoutedEdges(model.layout.edgeRoutes, generated);

    expect(merged.e1).toEqual(model.layout.edgeRoutes.e1);
    expect(merged.e2).toEqual(generated.e2);
    expect(merged.e3).toEqual(model.layout.edgeRoutes.e3);
  });

  it('rejects late route results and applies current stale-route results by revision', () => {
    const model = createDiagram();
    const current: DiagramSnapshot = {
      diagramId: model.id,
      revision: 3,
      model,
    };
    const moved = applyDiagramTransaction(current, {
      diagramId: model.id,
      baseRevision: 3,
      operations: [{ type: 'move-node', nodeId: 'n2', center: { x: 180, y: 80 } }],
    });
    expect(moved.status).toBe('applied');
    if (moved.status !== 'applied') {
      return;
    }

    const lateResult = {
      diagramId: model.id,
      baseRevision: 3,
      routes: {
        e2: { mode: 'auto' as const, waypoints: [{ x: 220, y: 80 }], stale: false },
      },
    };
    expect(applyRouteResult(moved.snapshot, lateResult)).toEqual({
      status: 'conflict',
      currentRevision: 4,
    });

    const currentResult = applyRouteResult(moved.snapshot, {
      ...lateResult,
      baseRevision: moved.snapshot.revision,
    });
    expect(currentResult.status).toBe('applied');
    if (currentResult.status === 'applied') {
      expect(currentResult.snapshot.revision).toBe(5);
      expect(currentResult.snapshot.model.layout.edgeRoutes.e2).toEqual(
        lateResult.routes.e2,
      );
      expect(currentResult.snapshot.model.layout.edgeRoutes.e3).toEqual(
        model.layout.edgeRoutes.e3,
      );
    }
  });
});
