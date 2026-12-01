import type { DiagramId, DiagramModel } from '../model/types';
import { validateDiagramModel } from '../model/validation';

export interface DiagramPersistence {
  load(diagramId: DiagramId): Promise<string | null>;
  save(diagramId: DiagramId, json: string): Promise<void>;
}

export type JsonResult =
  | { ok: true; json: string }
  | { ok: false; errors: string[] };

export type ModelResult =
  | { ok: true; model: DiagramModel }
  | { ok: false; errors: string[] };

export type RestoreResult =
  | { kind: 'new'; diagramId: DiagramId }
  | { kind: 'restored'; model: DiagramModel };

export function serializeDiagram(model: DiagramModel): JsonResult {
  const validation = validateDiagramModel(model, {
    requireCompleteLayout: true,
  });
  if (!validation.ok) {
    return validation;
  }
  return { ok: true, json: JSON.stringify(model) };
}

export function parseDiagramJson(json: string): ModelResult {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (error) {
    return {
      ok: false,
      errors: [
        error instanceof Error ? `Invalid JSON: ${error.message}` : 'Invalid JSON.',
      ],
    };
  }

  return validateDiagramModel(value, { requireCompleteLayout: true });
}

export async function restoreDiagram(
  persistence: DiagramPersistence,
  diagramId: DiagramId,
): Promise<RestoreResult | { kind: 'invalid'; errors: string[] }> {
  const json = await persistence.load(diagramId);
  if (json === null) {
    return { kind: 'new', diagramId };
  }

  const parsed = parseDiagramJson(json);
  if (!parsed.ok) {
    return { kind: 'invalid', errors: parsed.errors };
  }
  if (parsed.model.id !== diagramId) {
    return {
      kind: 'invalid',
      errors: ['Persisted diagram ID does not match the requested ID.'],
    };
  }
  return { kind: 'restored', model: parsed.model };
}

export async function saveDiagram(
  persistence: DiagramPersistence,
  model: DiagramModel,
): Promise<JsonResult> {
  const serialized = serializeDiagram(model);
  if (!serialized.ok) {
    return serialized;
  }
  await persistence.save(model.id, serialized.json);
  return serialized;
}
