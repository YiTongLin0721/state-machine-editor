import { describe, expect, it } from 'vitest';
import { getNodeBoundaryPoint, createDefaultNodeGeometry } from '../src/model/geometry';
import { validateDiagramModel } from '../src/model/validation';
import { createDiagram } from './helpers/diagram';

describe('diagram model validation', () => {
  it('accepts a complete model with nested regions and routed edges', () => {
    expect(
      validateDiagramModel(createDiagram(), { requireCompleteLayout: true }).ok,
    ).toBe(true);
  });

  it('rejects duplicate IDs, broken references, and cyclic region parents', () => {
    const model = createDiagram();
    model.graph.nodes.push({ ...model.graph.nodes[0]! });
    model.graph.edges[0]!.source = 'missing';
    model.graph.regions[0]!.parentId = 'r2';

    const result = validateDiagramModel(model);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join('\n')).toContain('Node ID "n1" is duplicated');
      expect(result.errors.join('\n')).toContain('missing source node "missing"');
      expect(result.errors.join('\n')).toContain('hierarchy contains a cycle');
    }
  });

  it('requires finite coordinates and positive geometry dimensions', () => {
    const model = createDiagram();
    model.layout.nodeGeometry.n1!.center.x = Number.NaN;
    model.layout.regionGeometry.r1!.bounds.width = 0;

    const result = validateDiagramModel(model);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join('\n')).toContain('Node geometry "n1"');
      expect(result.errors.join('\n')).toContain('Region geometry "r1"');
    }
  });

  it('uses center-anchored geometry and calculates ellipse/rectangle boundaries', () => {
    const stateGeometry = createDefaultNodeGeometry('state', { x: 10, y: 20 });
    const ellipseGeometry = createDefaultNodeGeometry('final', { x: 10, y: 20 });

    expect(stateGeometry).toEqual({
      center: { x: 10, y: 20 },
      size: { width: 120, height: 64 },
    });
    expect(
      getNodeBoundaryPoint('state', stateGeometry, { x: 200, y: 20 }),
    ).toEqual({ x: 70, y: 20 });
    expect(
      getNodeBoundaryPoint('final', ellipseGeometry, { x: 200, y: 20 }),
    ).toEqual({ x: 30, y: 20 });
  });
});
