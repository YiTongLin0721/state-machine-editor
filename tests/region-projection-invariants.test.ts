import { describe, expect, it } from 'vitest';
import {
  projectDiagram,
  nodeDisplayId,
  regionDisplayId,
} from '../src/region/contracts';
import type { DiagramSnapshot } from '../src/model/types';
import { createDiagram } from './helpers/diagram';

function makeSnapshot(
  collapsedRegionIds: string[] = [],
): DiagramSnapshot {
  const model = createDiagram();
  model.view.collapsedRegionIds = collapsedRegionIds;

  return {
    diagramId: model.id,
    revision: 1,
    model,
  };
}

describe('region projection invariants', () => {
  it('does not mutate canonical geometry or routes during collapse', () => {
    const snapshot = makeSnapshot(['r1']);

    const before = structuredClone(snapshot.model.layout);

    const result = projectDiagram(snapshot);

    expect(result.ok).toBe(true);
    expect(snapshot.model.layout).toEqual(before);
  });

  it('preserves canonical manual routes when projected edges touch collapsed regions', () => {
    const snapshot = makeSnapshot(['r1']);

    snapshot.model.layout.edgeRoutes.e3 = {
      mode: 'manual',
      waypoints: [
        { x: 240, y: 120 },
        { x: 280, y: 150 },
      ],
    };

    const before = structuredClone(
      snapshot.model.layout.edgeRoutes,
    );

    const result = projectDiagram(snapshot);

    expect(result.ok).toBe(true);
    expect(snapshot.model.layout.edgeRoutes).toEqual(before);

    if (result.ok) {
      const projected = result.projection.edges.find(
        (edge) => edge.edgeId === 'e3',
      );

      expect(projected).toBeDefined();
    }
  });

  it('restores the original projection after collapse and expand', () => {
    const snapshot = makeSnapshot();

    const original = projectDiagram(snapshot);

    expect(original.ok).toBe(true);

    snapshot.model.view.collapsedRegionIds = ['r1'];

    const collapsed = projectDiagram(snapshot);

    expect(collapsed.ok).toBe(true);

    snapshot.model.view.collapsedRegionIds = [];

    const expanded = projectDiagram(snapshot);

    expect(expanded).toEqual(original);
  });

  it('keeps display identifiers collision-safe for special IDs', () => {
    const ids = [
      'constructor',
      'toString',
      '__proto__',
      'region:r1',
      'node:n1',
    ];

    for (const id of ids) {
      expect(nodeDisplayId(id)).not.toBe(regionDisplayId(id));
    }
  });

  it('projects deepest descendant nodes into the outermost collapsed region', () => {
    const snapshot = makeSnapshot();

    snapshot.model.graph.regions.push({
      id: 'r3',
      label: 'Inner most',
      parentId: 'r2',
      nodeIds: ['n3'],
    });

    snapshot.model.layout.regionGeometry.r3 = {
      bounds: {
        x: 280,
        y: 20,
        width: 100,
        height: 100,
      },
    };

    const originalModel = structuredClone(snapshot.model);
    const originalProjection = projectDiagram(snapshot);

    expect(originalProjection.ok).toBe(true);

    snapshot.model.view.collapsedRegionIds = ['r1', 'r2', 'r3'];

    const collapsed = projectDiagram(snapshot);

    expect(collapsed.ok).toBe(true);

    if (collapsed.ok) {
      const regionNodes = collapsed.projection.nodes.filter(
        (node) => node.kind === 'collapsed-region',
      );

      expect(regionNodes).toHaveLength(1);
      expect(regionNodes[0].regionId).toBe('r1');
      expect(regionNodes[0].sourceNodeIds).toEqual([
        'n1',
        'n2',
        'n3',
      ]);

      expect(
        collapsed.projection.nodes.some(
          (node) => node.id === nodeDisplayId('n3'),
        ),
      ).toBe(false);
    }

    expect(snapshot.model.layout).toEqual(originalModel.layout);
    expect(snapshot.model.graph).toEqual(originalModel.graph);

    snapshot.model.view.collapsedRegionIds = [];

    const expanded = projectDiagram(snapshot);

    expect(expanded).toEqual(originalProjection);
  });
});
