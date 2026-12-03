import type { DiagramSnapshot } from '../model/types';
import { applyDiagramTransaction } from '../editor/transactions';
import type {
  DiagramTransaction,
  TransactionResult,
} from '../editor/contracts';
import {
  projectDiagram,
} from '../region/contracts';
import type {
  RegionProjection,
} from '../region/contracts';

export interface DiagramControllerState {
  snapshot: DiagramSnapshot;
  projection: RegionProjection;
  errors: string[];
}

export type DiagramControllerListener = (
  state: DiagramControllerState,
) => void;

export class DiagramController {
  private state: DiagramControllerState;
  private readonly listeners = new Set<DiagramControllerListener>();

  constructor(snapshot: DiagramSnapshot) {
    const result = projectDiagram(snapshot);

    if (!result.ok) {
      throw new Error(
        `Cannot initialize diagram controller: ${result.errors.join(' ')}`,
      );
    }

    this.state = {
      snapshot,
      projection: result.projection,
      errors: [],
    };
  }

  getState = (): DiagramControllerState => {
    return this.state;
  };

  subscribe = (
    listener: DiagramControllerListener,
  ): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  dispatch(
    transaction: DiagramTransaction,
  ): TransactionResult {
    const result = applyDiagramTransaction(
      this.state.snapshot,
      transaction,
    );

    if (result.status !== 'applied') {
      this.updateState({
        ...this.state,
        errors:
          result.status === 'invalid'
            ? result.errors
            : [
                `Revision conflict. Current revision: ${result.currentRevision}.`,
              ],
      });

      return result;
    }

    const projectionResult = projectDiagram(result.snapshot);

    if (!projectionResult.ok) {
      const errors = [
        'Transaction was rejected because the resulting diagram projection is invalid.',
        ...projectionResult.errors,
      ];

      this.updateState({
        ...this.state,
        errors,
      });

      return {
        status: 'invalid',
        errors,
      };
    }

    this.updateState({
      snapshot: result.snapshot,
      projection: projectionResult.projection,
      errors: [],
    });

    return result;
  }

  clearErrors(): void {
    if (this.state.errors.length === 0) {
      return;
    }

    this.updateState({
      ...this.state,
      errors: [],
    });
  }

  private updateState(next: DiagramControllerState): void {
    this.state = next;

    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}
