import { describe, expect, it, vi } from 'vitest';
import { DiagramController } from '../src/controller/diagram-controller';
import {
  parseDiagramJson,
  restoreDiagram,
  serializeDiagram,
} from '../src/persistence/contracts';
import type { DiagramPersistence } from '../src/persistence/contracts';
import type { DiagramModel } from '../src/model/types';
import { createDiagram } from './helpers/diagram';

function createRegionModel(): DiagramModel {
  const model = structuredClone(createDiagram());

  // Collapse the outer Region while preserving its nested Region.
  model.view.collapsedRegionIds = ['r1'];

  // Keep a manual canonical route with waypoints.
  model.layout.edgeRoutes.e3 = {
    mode: 'manual',
    waypoints: [
      { x: 315, y: 145 },
      { x: 420, y: 210 },
    ],
  };

  return model;
}

describe('Region persistence round-trip', () => {
  it('preserves nested Regions, geometry, routes and collapse state through JSON', () => {
    const original = createRegionModel();

    const serialized = serializeDiagram(original);

    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;

    const parsed = parseDiagramJson(serialized.json);

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.model).toEqual(original);
    expect(parsed.model.graph.regions).toEqual(original.graph.regions);
    expect(parsed.model.layout.regionGeometry).toEqual(
      original.layout.regionGeometry,
    );
    expect(parsed.model.layout.nodeGeometry).toEqual(
      original.layout.nodeGeometry,
    );
    expect(parsed.model.layout.edgeRoutes).toEqual(
      original.layout.edgeRoutes,
    );
    expect(parsed.model.view.collapsedRegionIds).toEqual(['r1']);
  });

  it('restores the saved Region model without writing or regenerating layout', async () => {
    const original = createRegionModel();
    const serialized = serializeDiagram(original);

    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;

    const save = vi.fn<DiagramPersistence['save']>();
    const load = vi.fn<DiagramPersistence['load']>()
      .mockResolvedValue(serialized.json);

    const persistence: DiagramPersistence = { load, save };

    const restored = await restoreDiagram(persistence, original.id);

    expect(restored.kind).toBe('restored');
    expect(load).toHaveBeenCalledOnce();
    expect(load).toHaveBeenCalledWith(original.id);
    expect(save).not.toHaveBeenCalled();

    if (restored.kind !== 'restored') return;

    // Restore uses the saved model directly, rather than running Initial Layout.
    expect(restored.model).toEqual(original);

    const controller = new DiagramController({
      diagramId: restored.model.id,
      revision: 0,
      model: restored.model,
    });

    const state = controller.getState();

    expect(state.snapshot.model.layout).toEqual(original.layout);
    expect(state.snapshot.model.view).toEqual(original.view);

    expect(state.projection.nodes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'region:r1',
          kind: 'collapsed-region',
          regionId: 'r1',
        }),
      ]),
    );

    // The collapsed outer Region is displayed instead of its descendants.
    expect(
      state.projection.nodes.some((node) => node.id === 'region:r2'),
    ).toBe(false);

    // Projection must not mutate the restored canonical data.
    expect(state.snapshot.model).toEqual(original);
  });
});
