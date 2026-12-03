import type { DiagramId } from '../model/types';
import type { DiagramPersistence } from './contracts';

const STORAGE_PREFIX = 'state-machine-editor:';

export class LocalStoragePersistence implements DiagramPersistence {
  constructor(
    private readonly storage: Storage = window.localStorage,
  ) {}

  async load(diagramId: DiagramId): Promise<string | null> {
    return this.storage.getItem(this.getKey(diagramId));
  }

  async save(diagramId: DiagramId, json: string): Promise<void> {
    this.storage.setItem(this.getKey(diagramId), json);
  }

  private getKey(diagramId: DiagramId): string {
    return `${STORAGE_PREFIX}${diagramId}`;
  }
}
