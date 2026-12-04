import type { DiagramId } from '../model/types';

// One queue instance per storage target in this application runtime.
// Adapter wrappers for the same backing store share the queue.
export class PersistenceQueue {
  private readonly tails = new Map<DiagramId, Promise<void>>();

  run<T>(diagramId: DiagramId, operation: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(diagramId) ?? Promise.resolve();
    const result = previous.then(operation);
    const tail: Promise<void> = result.then(
      () => this.removeTail(diagramId, tail),
      () => this.removeTail(diagramId, tail),
    );
    this.tails.set(diagramId, tail);
    return result;
  }

  private removeTail(diagramId: DiagramId, tail: Promise<void>): void {
    if (this.tails.get(diagramId) === tail) {
      this.tails.delete(diagramId);
    }
  }
}
