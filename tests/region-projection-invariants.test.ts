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

  it('supports three levels of nested collapsed regions', () => {
    const snapshot = makeSnapshot();

    snapshot.model.graph.regions.push({
      id: 'r3',
      label: 'Inner most',
      parentId: 'r2',
      nodeIds: [],
    });

    snapshot.model.layout.regionGeometry.r3 = {
      bounds: {
        x: 120,
        y: 30,
        width: 60,
        height: 50,
      },
    };

    snapshot.model.view.collapsedRegionIds = ['r1', 'r2', 'r3'];

    const result = projectDiagram(snapshot);

    expect(result.ok).toBe(true);

    if (result.ok) {
      const regionNodes = result.projection.nodes.filter(
        (node) => node.kind === 'collapsed-region',
      );

      expect(regionNodes.map((node) => node.regionId)).toEqual(['r1']);
    }
  });
});
