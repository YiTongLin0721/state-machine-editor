import type { DiagramSnapshot } from '../model/types';
import { applyRouteResult, type RouteResult } from '../layout';
import { routeCollapsedRegionEdges } from '../region/projected-routing';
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
  private readonly listeners = new Map<DiagramControllerListener, object>();
  private readonly notifications: {
    state: DiagramControllerState;
    subscribers: [DiagramControllerListener, object][];
  }[] = [];
  private notifying = false;

  constructor(snapshot: DiagramSnapshot) {
    const result = projectDiagram(snapshot);

    if (!result.ok) {
      throw new Error(
        `Cannot initialize diagram controller: ${result.errors.join(' ')}`,
      );
    }

    this.state = {
      snapshot,
      projection: routeCollapsedRegionEdges(result.projection),
      errors: [],
    };
  }

  getState = (): DiagramControllerState => {
    return this.state;
  };

  subscribe = (
    listener: DiagramControllerListener,
  ): (() => void) => {
    const subscription = this.listeners.get(listener) ?? {};
    this.listeners.set(listener, subscription);

    return () => {
      if (this.listeners.get(listener) === subscription) {
        this.listeners.delete(listener);
      }
    };
  };

  dispatch(
    transaction: DiagramTransaction,
  ): TransactionResult {
    const result = applyDiagramTransaction(
      this.state.snapshot,
      transaction,
    );

    return this.commit(result);
  }

  applyAutomaticRoutes(result: RouteResult): TransactionResult {
    return this.commit(applyRouteResult(this.state.snapshot, result));
  }

  private commit(result: TransactionResult): TransactionResult {
    if (result.status !== 'applied') {
      return result;
    }

    const projectionResult = projectDiagram(result.snapshot);

    if (!projectionResult.ok) {
      const errors = [
        'Transaction was rejected because the resulting diagram projection is invalid.',
        ...projectionResult.errors,
      ];

      return {
        status: 'invalid',
        errors,
      };
    }

    this.updateState({
      snapshot: result.snapshot,
      projection: routeCollapsedRegionEdges(projectionResult.projection),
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

    // Capture the audience at commit time. A cancelled subscription is
    // skipped even if its callback has since subscribed again.
    this.notifications.push({ state: next, subscribers: [...this.listeners] });
    if (this.notifying) {
      return;
    }

    this.notifying = true;
    try {
      for (const { state, subscribers } of this.notifications) {
        for (const [listener, subscription] of subscribers) {
          if (this.listeners.get(listener) === subscription) {
            try {
              listener(state);
            } catch (error) {
              console.error('Diagram controller listener failed.', error);
            }
          }
        }
      }
    } finally {
      this.notifications.length = 0;
      this.notifying = false;
    }
  }
}
