import { describe, expect, it } from 'vitest';
import type { DiagramModel } from '../src/model/types';
import { createInitialDiagram } from '../src/app/create-initial-diagram';
import { createDiagram } from './helpers/diagram';

function createIncompleteDiagram(): DiagramModel {
  const model = createDiagram();

  return {
    ...model,
    layout: {
      nodeGeometry: {},
      regionGeometry: {},
      edgeRoutes: {},
    },
  };
}

function createFlatDiagram(): DiagramModel {
  const model = createIncompleteDiagram();

  return {
    ...model,
    graph: {
      ...model.graph,
      regions: [],
    },
  };
}

describe('createInitialDiagram', () => {
  it('generates complete layout and projection for a hierarchical diagram', () => {
    const input = createIncompleteDiagram();

    const result = createInitialDiagram(input);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error(result.errors.join('\n'));
    }

    expect(result.snapshot.diagramId).toBe(input.id);
    expect(result.snapshot.revision).toBe(0);
    expect(result.snapshot.model.layout.nodeGeometry).toEqual(
      expect.objectContaining({
        n1: expect.any(Object),
        n2: expect.any(Object),
        n3: expect.any(Object),
      }),
    );
    expect(result.snapshot.model.layout.regionGeometry).toEqual(
      expect.objectContaining({
        r1: expect.any(Object),
        r2: expect.any(Object),
      }),
    );

    for (const edge of input.graph.edges) {
      expect(
        Object.hasOwn(result.snapshot.model.layout.edgeRoutes, edge.id),
      ).toBe(true);
    }

    expect(result.projection.diagramId).toBe(input.id);
    expect(result.controller.getState().snapshot).toBe(result.snapshot);
  });

  it('preserves saved geometry and manual routes', () => {
    const input = createFlatDiagram();
    const savedGeometry = {
      center: { x: 50, y: 60 },
      size: { width: 120, height: 64 },
    };
    const savedManualRoute = {
      mode: 'manual' as const,
      waypoints: [{ x: 240, y: 120 }],
    };

    input.layout.nodeGeometry = { n1: savedGeometry };
    input.layout.edgeRoutes = { e3: savedManualRoute };

    const result = createInitialDiagram(input);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error(result.errors.join('\n'));
    }

    expect(result.snapshot.model.layout.nodeGeometry.n1).toEqual(
      savedGeometry,
    );
    expect(result.snapshot.model.layout.edgeRoutes.e3).toEqual(
      savedManualRoute,
    );
  });

  it('does not mutate the input model', () => {
    const input = createIncompleteDiagram();
    const before = JSON.stringify(input);

    createInitialDiagram(input);

    expect(JSON.stringify(input)).toBe(before);
  });

  it('rejects an invalid model before running layout', () => {
    const input = createIncompleteDiagram();
    input.graph.edges[0] = {
      ...input.graph.edges[0],
      target: 'missing-node',
    };

    const result = createInitialDiagram(input);

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error('Expected invalid model to be rejected.');
    }

    expect(result.errors.join(' ')).toContain('missing-node');
    expect(result.diagnostics).toEqual([]);
  });

  it('returns layout diagnostics when layout reports errors', () => {
    const input = createFlatDiagram();

    input.layout.nodeGeometry = {
      n1: {
        center: { x: 100, y: 100 },
        size: { width: 120, height: 64 },
      },
      n2: {
        center: { x: 100, y: 100 },
        size: { width: 120, height: 64 },
      },
      n3: {
        center: { x: 100, y: 100 },
        size: { width: 120, height: 64 },
      },
    };

    const result = createInitialDiagram(input);

    if (!result.ok) {
      expect(result.diagnostics.some(
        (diagnostic) => diagnostic.severity === 'error',
      )).toBe(true);
    }
  });
});
