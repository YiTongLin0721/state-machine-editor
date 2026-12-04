import { automaticEdgeRouter } from '../layout/hierarchical-layout';
import type { RegionProjection } from './contracts';

export function routeCollapsedRegionEdges(projection: RegionProjection): RegionProjection {
  const projectedEdges = projection.edges.filter(({ source, target }) =>
    source.startsWith('region:') || target.startsWith('region:'),
  );
  if (projectedEdges.length === 0) {
    return projection;
  }

  // The router uses a separate graph with display IDs and fixed visible geometry.
  // A collapsed region uses the same ellipse shape as an initial node.
  const result = automaticEdgeRouter({
    diagramId: projection.diagramId,
    revision: projection.revision,
    graph: {
      nodes: projection.nodes.map(({ id, kind, label }) => ({
        id,
        kind: kind === 'collapsed-region' ? 'initial' : kind,
        label,
      })),
      edges: projection.edges.map(({ id, source, target }) => ({ id, source, target })),
      regions: [],
    },
    layout: {
      nodeGeometry: Object.fromEntries(projection.nodes.map(({ id, geometry }) => [id, geometry])),
      regionGeometry: {},
      edgeRoutes: Object.fromEntries(projection.edges.map(({ id, route }) => [id, route])),
    },
    edgeIds: projectedEdges.map(({ id }) => id),
  });

  return {
    ...projection,
    edges: projection.edges.map((edge) => {
      const route = result.routes[edge.id];
      // Failed routes keep the projection's existing stale fallback.
      return route ? { ...edge, route } : edge;
    }),
  };
}
