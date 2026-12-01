import type { DiagramModel } from '../../src/model/types';

export function createDiagram(): DiagramModel {
  return {
    schemaVersion: 1,
    id: 'diagram-1',
    graph: {
      nodes: [
        { id: 'n1', label: 'One', kind: 'state' },
        { id: 'n2', label: 'Two', kind: 'state' },
        { id: 'n3', label: 'Three', kind: 'final' },
      ],
      edges: [
        { id: 'e1', source: 'n1', target: 'n2' },
        { id: 'e2', source: 'n2', target: 'n3' },
        { id: 'e3', source: 'n3', target: 'n1' },
        { id: 'e4', source: 'n2', target: 'n3', label: 'parallel' },
        { id: 'e5', source: 'n3', target: 'n3', label: 'loop' },
      ],
      regions: [
        { id: 'r1', label: 'Outer', nodeIds: ['n1'] },
        {
          id: 'r2',
          label: 'Inner',
          parentId: 'r1',
          nodeIds: ['n2'],
        },
      ],
    },
    layout: {
      nodeGeometry: {
        n1: { center: { x: 50, y: 60 }, size: { width: 120, height: 64 } },
        n2: { center: { x: 170, y: 60 }, size: { width: 120, height: 64 } },
        n3: { center: { x: 360, y: 60 }, size: { width: 40, height: 40 } },
      },
      regionGeometry: {
        r1: { bounds: { x: 0, y: 0, width: 240, height: 140 } },
        r2: { bounds: { x: 100, y: 20, width: 130, height: 100 } },
      },
      edgeRoutes: {
        e1: { mode: 'auto', waypoints: [{ x: 110, y: 60 }], stale: false },
        e2: { mode: 'auto', waypoints: [{ x: 260, y: 60 }], stale: false },
        e3: { mode: 'manual', waypoints: [{ x: 240, y: 120 }] },
        e4: { mode: 'auto', waypoints: [{ x: 270, y: 80 }], stale: false },
        e5: { mode: 'manual', waypoints: [{ x: 400, y: 20 }] },
      },
    },
    view: { collapsedRegionIds: [] },
  };
}
