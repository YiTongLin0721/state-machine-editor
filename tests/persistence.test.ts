import { describe, expect, it } from 'vitest';
import {
  parseDiagramJson,
  restoreDiagram,
  saveDiagram,
  serializeDiagram,
  type DiagramPersistence,
} from '../src/persistence/contracts';
import { createDiagram } from './helpers/diagram';

class MemoryPersistence implements DiagramPersistence {
  value: string | null = null;

  async load(): Promise<string | null> {
    return this.value;
  }

  async save(_diagramId: string, json: string): Promise<void> {
    this.value = json;
  }
}

describe('JSON diagram persistence contracts', () => {
  it('round-trips the semantic graph, layout, routes, and collapsed state', async () => {
    const persistence = new MemoryPersistence();
    const model = createDiagram();
    model.view.collapsedRegionIds = ['r1'];

    const saved = await saveDiagram(persistence, model);
    const restored = await restoreDiagram(persistence, model.id);

    expect(saved.ok).toBe(true);
    expect(restored).toEqual({ kind: 'restored', model });
  });

  it('persists and restores stale Auto routes without running layout', async () => {
    const persistence = new MemoryPersistence();
    const model = createDiagram();
    model.layout.edgeRoutes.e2 = {
      mode: 'auto',
      waypoints: [{ x: 260, y: 60 }],
      stale: true,
    };

    await saveDiagram(persistence, model);
    const restored = await restoreDiagram(persistence, model.id);

    expect(restored).toEqual({ kind: 'restored', model });
  });

  it('rejects unsupported schema versions and incomplete persisted geometry', () => {
    const model = createDiagram();
    const unsupported = JSON.stringify({ ...model, schemaVersion: 2 });
    const incompleteModel = createDiagram();
    delete incompleteModel.layout.nodeGeometry.n1;

    expect(parseDiagramJson(unsupported).ok).toBe(false);
    expect(serializeDiagram(incompleteModel).ok).toBe(false);
  });

  it('returns a new-diagram result when no saved JSON exists', async () => {
    const result = await restoreDiagram(new MemoryPersistence(), 'new-diagram');

    expect(result).toEqual({ kind: 'new', diagramId: 'new-diagram' });
  });

  it('rejects malformed or mismatched persisted data instead of relayouting it', async () => {
    const persistence = new MemoryPersistence();
    persistence.value = '{"schemaVersion":1}';
    const malformed = await restoreDiagram(persistence, 'diagram-1');
    expect(malformed.kind).toBe('invalid');

    persistence.value = JSON.stringify(createDiagram());
    const mismatched = await restoreDiagram(persistence, 'another-id');
    expect(mismatched).toEqual({
      kind: 'invalid',
      errors: ['Persisted diagram ID does not match the requested ID.'],
    });
  });
});
