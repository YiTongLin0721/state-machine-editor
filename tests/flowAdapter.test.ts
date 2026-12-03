import { describe, expect, it } from 'vitest';
import { adaptDiagramToFlow } from '../src/editor/flowAdapter';
import { createDefaultNodeGeometry } from '../src/model/geometry';
import { projectDiagram } from '../src/region/contracts';
import { createDiagram } from './helpers/diagram';

function fixture(collapsed = false) {
  const model = createDiagram();
  model.graph.nodes[1].kind = 'initial';
  model.layout.nodeGeometry.n2 = createDefaultNodeGeometry('initial', { x: 170, y: 60 });
  if (collapsed) {
    model.view.collapsedRegionIds = ['r1'];
  }
  const snapshot = { diagramId: model.id, revision: 3, model };
  const result = projectDiagram(snapshot);
  if (!result.ok) {
    throw new Error(result.errors.join(' '));
  }
  return { snapshot, projection: result.projection };
}

describe('React Flow diagram adapter', () => {
  it('maps three nodes and five transitions with canonical IDs, center coordinates and saved sizes', () => {
    const { snapshot, projection } = fixture();
    const flow = adaptDiagramToFlow(snapshot, projection);
    expect(flow.ok).toBe(true);
    if (!flow.ok) return;

    expect(flow.nodes.map(({ id, data }) => [id, data?.nodeId, data?.shape])).toEqual([
      ['node:n1', 'n1', 'rectangle'],
      ['node:n2', 'n2', 'ellipse'],
      ['node:n3', 'n3', 'ellipse'],
    ]);
    expect(flow.nodes[0]).toMatchObject({ position: { x: 50, y: 60 }, origin: [0.5, 0.5], width: 120, height: 64 });
    expect(flow.nodes[1]).toMatchObject({ position: { x: 170, y: 60 }, width: 28, height: 28 });
    expect(flow.nodes[2]).toMatchObject({ width: 40, height: 40 });
    expect(flow.edges.map(({ id, data }) => [id, data?.edgeId])).toEqual(
      ['e1', 'e2', 'e3', 'e4', 'e5'].map((id) => [`edge:${id}`, id]),
    );
    expect(flow.edges[0]).toMatchObject({ source: 'node:n1', target: 'node:n2', data: { path: 'M 110 60 L 110 60 L 156 60' } });
    expect(flow.edges[4].data?.path).toContain(' L 400 20 L ');
    expect(flow.edges[4].data?.path.split(' ').slice(1, 3)).not.toEqual(flow.edges[4].data?.path.split(' ').slice(-2));
  });

  it('preserves routes without sharing waypoint references or changing source data', () => {
    const { snapshot, projection } = fixture();
    const original = structuredClone({ snapshot, projection });
    const flow = adaptDiagramToFlow(snapshot, projection);
    if (!flow.ok) throw new Error(flow.errors.join(' '));

    for (const [index, edge] of flow.edges.entries()) {
      expect(edge.data?.route).toEqual(snapshot.model.layout.edgeRoutes[edge.data!.edgeId]);
      expect(edge.data?.route.waypoints[0]).not.toBe(projection.edges[index].route.waypoints[0]);
    }
    flow.edges[2].data!.route.waypoints[0].x = 0;
    flow.nodes[0].position.x = 0;
    expect({ snapshot, projection }).toEqual(original);
  });

  it('renders collapse proxies read-only using projection routes and preserves parallel edge IDs', () => {
    const { snapshot, projection } = fixture(true);
    const flow = adaptDiagramToFlow(snapshot, projection);
    if (!flow.ok) throw new Error(flow.errors.join(' '));

    expect(flow.nodes.find((node) => node.id === 'region:r1')).toMatchObject({
      position: { x: 120, y: 70 }, width: 56, height: 56,
      data: { kind: 'collapsed-region', regionId: 'r1', nodeId: undefined },
      draggable: false, connectable: false, selectable: false, deletable: false,
    });
    expect(flow.edges.map((edge) => edge.id)).toEqual(['edge:e2', 'edge:e3', 'edge:e4', 'edge:e5']);
    expect(flow.edges[0]).toMatchObject({
      source: 'region:r1', target: 'node:n3', reconnectable: false,
      data: { route: { mode: 'auto', stale: true, waypoints: [] } },
    });
    expect(snapshot.model.layout.edgeRoutes.e3?.mode).toBe('manual');
  });

  it('rejects mismatched revision, diagram identity, and missing model or projection geometry', () => {
    const { snapshot, projection } = fixture();
    expect(adaptDiagramToFlow({ ...snapshot, revision: 4 }, projection).ok).toBe(false);
    expect(adaptDiagramToFlow(snapshot, { ...projection, diagramId: 'another' }).ok).toBe(false);
    projection.nodes[0].geometry.center.x = NaN;
    expect(adaptDiagramToFlow(snapshot, projection)).toEqual({
      ok: false, errors: ['Display node "node:n1" has missing or invalid geometry.'],
    });
    delete snapshot.model.layout.nodeGeometry.n1;
    expect(adaptDiagramToFlow(snapshot, projection)).toEqual({
      ok: false, errors: ['Node "n1" is missing geometry.'],
    });
  });
});
