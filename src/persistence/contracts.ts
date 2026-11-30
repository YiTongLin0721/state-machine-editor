import type { DiagramModel } from '../model/types';

export interface DiagramPersistence {
  load(): Promise<DiagramModel | null>;
  save(model: DiagramModel): Promise<void>;
}
