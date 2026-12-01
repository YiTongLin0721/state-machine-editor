import { describe, expect, it } from 'vitest';
import {
  nodeDisplayId,
  projectDiagram,
  regionDisplayId,
} from '../src/region/contracts';
import type { DiagramSnapshot } from '../src/model/types';
import { createDiagram } from './helpers/diagram';

function snapshot(collapsedRegionIds: string[]): DiagramSnapshot {
  const model = createDiagram();
  model.view.collapsedRegionIds = collapsedRegionIds;
  return { diagramId: model.id, revision: 7, model };
}

describe('region display projection', () => {
  it('keeps entity-kind prefixes collision-safe for arbitrary source IDs', () => {
    expect(nodeDisplayId('region:r1')).not.toBe(regionDisplayId('r1'));
  });

  it('collapses descendants, hides internal edges, preserves crossing edge identity', () => {
    const input = snapshot(['r1', 'r2']);
    const originalUnrelatedGeometry = structuredClone(
      input.model.layout.nodeGeometry.n3,
    );
    const result = projectDiagram(input);

    expect(result.ok).toBe(true);
    if (result.ok) {
      const { projection } = result;
      expect(projection.nodes.map((node) => node.id)).toContain('region:r1');
      expect(projection.nodes.map((node) => node.id)).toContain('node:n3');
      expect(projection.nodes.map((node) => node.id)).not.toContain('region:r2');
      expect(projection.edges.map((edge) => edge.edgeId)).not.toContain('e1');
      expect(projection.edges.map((edge) => edge.edgeId)).toEqual([
        'e2',
        'e3',
        'e4',
        'e5',
      ]);
      expect(projection.edges.filter((edge) => edge.edgeId === 'e2')).toHaveLength(1);
      expect(projection.edges.find((edge) => edge.edgeId === 'e4')?.source).toBe(
        'region:r1',
      );
      expect(
        projection.edges.find((edge) => edge.edgeId === 'e4')?.route,
      ).toEqual({ mode: 'auto', waypoints: [], stale: true });
      expect(projection.nodes.find((node) => node.id === 'region:r1')?.geometry).toEqual({
        center: { x: 120, y: 70 },
        size: { width: 56, height: 56 },
      });
      expect(projection.nodes.find((node) => node.id === 'node:n3')?.geometry).toEqual(
        originalUnrelatedGeometry,
      );
      expect(projection.expandedRegions).toEqual([]);
    }

    expect(input.model.layout.nodeGeometry.n3).toEqual(originalUnrelatedGeometry);
    expect(input.model.view.collapsedRegionIds).toEqual(['r1', 'r2']);
  });

  it('restores original nodes, routes, and expanded region bounds on projection', () => {
    const input = snapshot([]);
    const result = projectDiagram(input);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.projection.nodes.map((node) => node.id)).toContain('node:n1');
      expect(result.projection.nodes.map((node) => node.id)).toContain('node:n2');
      expect(result.projection.edges).toHaveLength(input.model.graph.edges.length);
      expect(result.projection.expandedRegions).toEqual([
        {
          regionId: 'r1',
          bounds: { x: 0, y: 0, width: 240, height: 140 },
          parentId: undefined,
        },
        {
          regionId: 'r2',
          bounds: { x: 100, y: 20, width: 130, height: 100 },
          parentId: 'r1',
        },
      ]);
    }
  });

  it('returns an explicit error when geometry is incomplete', () => {
    const input = snapshot([]);
    delete input.model.layout.nodeGeometry.n1;

    const result = projectDiagram(input);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join('\n')).toContain('Node "n1" is missing geometry');
    }
  });
});
