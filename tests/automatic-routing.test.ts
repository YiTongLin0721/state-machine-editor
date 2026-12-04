import { expect, it, vi } from 'vitest';
import { AutomaticRouting, pendingEdges } from '../src/app/automatic-routing';
import { DiagramController } from '../src/controller/diagram-controller';
import { runAutomaticEdgeRouter, type AutomaticRouterRunResult, type RouteInput } from '../src/layout';
import type { DiagramOperation } from '../src/editor/contracts';
import { createDiagram } from './helpers/diagram';

const route = { mode: 'auto', stale: false, waypoints: [{ x: 220, y: 150 }] } as const;
const eligibleRoute = { ...route, waypoints: [...route.waypoints] };

function fixture() {
  const model = createDiagram();
  const controller = new DiagramController({ diagramId: model.id, revision: 0, model });
  const edit = (operation: DiagramOperation) => {
    const { diagramId, revision } = controller.getState().snapshot;
    expect(controller.dispatch({ diagramId, baseRevision: revision, operations: [operation] }).status).toBe('applied');
  };
  return { controller, model, edit };
}

function deferred() {
  const requests: { input: RouteInput; complete: (value: AutomaticRouterRunResult) => void }[] = [];
  const run = (input: RouteInput) => new Promise<AutomaticRouterRunResult>((complete) => {
    requests.push({ input, complete });
  });
  return { requests, run };
}

function result(input: RouteInput, routes: AutomaticRouterRunResult['routes'] = {}): AutomaticRouterRunResult {
  return { diagramId: input.diagramId, baseRevision: input.revision, routes, diagnostics: [], coordinateDiagnostics: [] };
}

it('preserves fallback when the real router cannot route a newly added edge through nested regions', async () => {
  const { controller, edit, model } = fixture();
  const run = vi.fn(runAutomaticEdgeRouter);
  const report = vi.fn();
  const coordinator = new AutomaticRouting(controller, report, run);
  edit({ type: 'add-edge', edge: { id: 'new', source: 'n1', target: 'n3' }, route: { mode: 'auto', stale: true, waypoints: [] } });
  const before = controller.getState().snapshot;
  await coordinator.request();
  const after = controller.getState();
  expect(run.mock.calls[0]?.[0].edgeIds).toEqual(['new']);
  expect(after.snapshot).toBe(before);
  expect(after.snapshot.model.layout.edgeRoutes.new).toMatchObject({ mode: 'auto', stale: true });
  expect(report).toHaveBeenLastCalledWith(expect.objectContaining({
    failedEdges: ['new'],
    diagnostics: [expect.objectContaining({
      code: 'route-failed',
      entityIds: ['new'],
      message: 'No obstacle-free polyline was found for edge "new" within the visibility grid.',
    })],
  }));
  expect(after.snapshot.model.layout.edgeRoutes.e2).toEqual(model.layout.edgeRoutes.e2);
  expect(after.snapshot.model.layout.nodeGeometry).toEqual(before.model.layout.nodeGeometry);
  expect(after.snapshot.model.layout.regionGeometry).toEqual(before.model.layout.regionGeometry);
  expect(after.projection.revision).toBe(after.snapshot.revision);
});

it('detects missing routes before validation and uses the real router for a new edge', async () => {
  const model = createDiagram();
  model.graph.nodes = model.graph.nodes.slice(0, 2);
  model.graph.edges = [model.graph.edges[0]!];
  model.graph.regions = [];
  model.layout.regionGeometry = {};
  delete model.layout.nodeGeometry.n3;
  model.layout.nodeGeometry.n2!.center = { x: 400, y: 60 };
  model.layout.edgeRoutes = {};
  expect(pendingEdges({ diagramId: model.id, revision: 0, model })).toEqual(['e1']);
  model.layout.edgeRoutes.e1 = { mode: 'auto', stale: false, waypoints: [] };
  const controller = new DiagramController({ diagramId: model.id, revision: 0, model });
  expect(controller.dispatch({
    diagramId: model.id, baseRevision: 0, operations: [{
      type: 'add-edge', edge: { id: 'new', source: 'n2', target: 'n1' },
      route: { mode: 'auto', stale: true, waypoints: [] },
    }],
  }).status).toBe('applied');
  const run = vi.fn(runAutomaticEdgeRouter);
  const coordinator = new AutomaticRouting(controller, vi.fn(), run);
  await coordinator.request();
  expect(run.mock.calls[0]?.[0].edgeIds).toEqual(['new']);
  const after = controller.getState();
  expect(after.snapshot.model.layout.edgeRoutes.new).toMatchObject({ mode: 'auto', stale: false });
  expect(after.snapshot.model.layout.edgeRoutes.e1).toMatchObject({ mode: 'auto', stale: false });
  expect(after.snapshot.model.layout.nodeGeometry).toEqual(model.layout.nodeGeometry);
  expect(after.projection.revision).toBe(after.snapshot.revision);
});

it('targets all stale canonical routes including non-incident edges and applies partial results once', async () => {
  const { controller, edit } = fixture();
  const report = vi.fn();
  const run = vi.fn((input: RouteInput) => ({
    ...result(input, { e1: eligibleRoute, e3: eligibleRoute, projection: eligibleRoute }),
    diagnostics: [{ severity: 'error', code: 'route-failed', stage: 'routing', message: 'Blocked', entityIds: ['e2'] }] as const,
    coordinateDiagnostics: [{ code: 'fixed-position-overlap', message: 'Overlap', entityIds: ['n1'] }] as unknown as AutomaticRouterRunResult['coordinateDiagnostics'],
  }));
  const coordinator = new AutomaticRouting(controller, report, run);
  edit({ type: 'move-node', nodeId: 'n3', center: { x: 380, y: 90 } });
  const before = controller.getState().snapshot;
  await coordinator.request();
  const after = controller.getState().snapshot;
  expect(run.mock.calls[0]?.[0].edgeIds).toEqual(['e1', 'e2', 'e4']);
  expect(after.revision).toBe(before.revision + 1);
  expect(after.model.layout.edgeRoutes.e1).toEqual(eligibleRoute);
  expect(after.model.layout.edgeRoutes.e2?.mode === 'auto' && after.model.layout.edgeRoutes.e2.stale).toBe(true);
  expect(after.model.layout.edgeRoutes.e3).toEqual(before.model.layout.edgeRoutes.e3);
  expect(after.model.layout.edgeRoutes.projection).toBeUndefined();
  expect(report).toHaveBeenLastCalledWith(expect.objectContaining({
    failedEdges: ['e2', 'e4'], diagnostics: [expect.objectContaining({ message: 'Blocked' })],
    coordinateDiagnostics: [expect.objectContaining({ message: 'Overlap' })],
  }));
  expect(run).toHaveBeenCalledTimes(1);
  await coordinator.request();
  expect(run.mock.calls[1]?.[0].edgeIds).toEqual(['e2', 'e4']);
});

it('discards stale requests when edges are made manual or deleted, then accepts the latest request', async () => {
  const { controller, edit } = fixture();
  const { requests, run } = deferred();
  const coordinator = new AutomaticRouting(controller, vi.fn(), run);
  edit({ type: 'move-node', nodeId: 'n3', center: { x: 380, y: 90 } });
  const old = coordinator.request();
  edit({ type: 'set-edge-route', edgeId: 'e1', route: { mode: 'manual', waypoints: [{ x: 9, y: 10 }] } });
  edit({ type: 'delete-edge', edgeId: 'e2' });
  const latest = coordinator.request();
  const before = controller.getState().snapshot;
  requests[0]!.complete(result(requests[0]!.input, { e1: eligibleRoute, e2: eligibleRoute }));
  await old;
  expect(controller.getState().snapshot).toBe(before);
  expect(requests[1]!.input.edgeIds).toEqual(['e4']);
  requests[1]!.complete(result(requests[1]!.input, { e4: eligibleRoute }));
  await latest;
  expect(controller.getState().snapshot.model.layout.edgeRoutes.e1).toEqual(before.model.layout.edgeRoutes.e1);
  expect(controller.getState().snapshot.model.layout.edgeRoutes.e2).toBeUndefined();
  expect(controller.getState().snapshot.model.layout.edgeRoutes.e4).toEqual(eligibleRoute);
});

it('drops old mounted work and rejects invalid identity, revision, empty results and throws without commits', async () => {
  const { controller, edit } = fixture();
  edit({ type: 'move-node', nodeId: 'n3', center: { x: 380, y: 90 } });
  const before = controller.getState().snapshot;
  const first = deferred();
  const oldReport = vi.fn();
  const old = new AutomaticRouting(controller, oldReport, first.run);
  const oldRequest = old.request();
  old.cancel();
  const report = vi.fn();
  const run = vi.fn<(input: RouteInput) => AutomaticRouterRunResult>()
    .mockImplementationOnce((input) => ({ ...result(input, { e1: eligibleRoute }), diagramId: 'other' }))
    .mockImplementationOnce((input) => ({ ...result(input, { e1: eligibleRoute }), baseRevision: input.revision - 1 }))
    .mockImplementationOnce((input) => result(input))
    .mockImplementationOnce(() => { throw new Error('router failed'); });
  const next = new AutomaticRouting(controller, report, run);
  for (let index = 0; index < 4; index += 1) {
    await next.request();
    expect(controller.getState().snapshot).toBe(before);
  }
  first.requests[0]!.complete(result(first.requests[0]!.input, { e1: eligibleRoute }));
  await oldRequest;
  expect(oldReport.mock.calls).toEqual([[{ kind: 'routing' }]]);
  expect(report).toHaveBeenLastCalledWith(expect.objectContaining({ errors: ['router failed'] }));
  expect(run).toHaveBeenCalledTimes(4);
  expect(controller.getState().snapshot).toBe(before);
});

it('keeps a zero-length router result stale and retries the same edge without touching manual routes', async () => {
  const { controller, edit, model } = fixture();
  const report = vi.fn();
  const run = vi.fn<(input: RouteInput) => AutomaticRouterRunResult>()
    .mockImplementationOnce((input) => result(input, {
      e1: { mode: 'auto', stale: false, waypoints: [{ x: 110, y: 60 }] },
    }))
    .mockImplementationOnce((input) => result(input, { e1: eligibleRoute }));
  const coordinator = new AutomaticRouting(controller, report, run);
  expect(pendingEdges(controller.getState().snapshot)).not.toContain('e1');
  edit({ type: 'set-edge-route', edgeId: 'e1', route: { mode: 'auto', stale: true, waypoints: [] } });
  const reset = controller.getState().snapshot;
  await coordinator.request();
  expect(controller.getState().snapshot).toBe(reset);
  expect(report).toHaveBeenLastCalledWith(expect.objectContaining({
    failedEdges: ['e1'], errors: ['The automatic router returned a zero-length route for edge "e1".'],
  }));
  await coordinator.request();
  const saved = controller.getState().snapshot;
  expect(saved.model.layout.edgeRoutes.e1).toEqual(eligibleRoute);
  expect(saved.model.layout.edgeRoutes.e3).toEqual(model.layout.edgeRoutes.e3);
  expect(saved.model.layout.nodeGeometry).toEqual(model.layout.nodeGeometry);
  expect(saved.model.layout.regionGeometry).toEqual(model.layout.regionGeometry);
});
