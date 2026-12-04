import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AutomaticRouting, pendingEdges, type RoutingStatus } from './app/automatic-routing';
import { PersistenceQueue } from './app/persistence-queue';
import { createInitialDiagram } from './app/create-initial-diagram';
import { DiagramController } from './controller/diagram-controller';
import { DiagramEditor } from './editor/DiagramEditor';
import { LocalStoragePersistence } from './persistence/local-storage';
import {
  restoreDiagram,
  saveDiagram,
} from './persistence/contracts';
import type { DiagramPersistence } from './persistence/contracts';
import type { DiagramModel, DiagramSnapshot } from './model/types';

const DIAGRAM_ID = 'diagram-1';
// All default LocalStoragePersistence instances target the same storage here.
const persistenceQueue = new PersistenceQueue();

type SaveResult = { kind: 'saved' } | { kind: 'failed'; errors: string[] };
type SaveStatus = SaveResult | { kind: 'saving' } | { kind: 'unsaved' };

const saveLabels: Record<SaveStatus['kind'], string> = {
  unsaved: 'Unsaved',
  saving: 'Saving...',
  saved: 'Saved',
  failed: 'Save failed',
};

interface ReadyState {
  status: 'ready';
  controller: DiagramController;
  persistence: DiagramPersistence;
  initialSaveResult: SaveResult;
}

type InitializationState =
  | { status: 'loading' }
  | { status: 'saving' }
  | { status: 'error'; errors: string[] }
  | ReadyState;

function createDefaultDiagram(): DiagramModel {
  return {
    schemaVersion: 1,
    id: DIAGRAM_ID,
    graph: {
      nodes: [
        { id: 'start', label: 'Start', kind: 'initial' },
        { id: 'ready', label: 'Ready', kind: 'state' },
      ],
      edges: [
        { id: 'start-ready', source: 'start', target: 'ready' },
      ],
      regions: [],
    },
    layout: {
      nodeGeometry: {},
      regionGeometry: {},
      edgeRoutes: {},
    },
    view: {
      collapsedRegionIds: [],
    },
  };
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function persistSnapshot(
  persistence: DiagramPersistence,
  snapshot: DiagramSnapshot,
): Promise<SaveResult> {
  try {
    const saved = await saveDiagram(persistence, snapshot.model);
    return saved.ok ? { kind: 'saved' } : { kind: 'failed', errors: saved.errors };
  } catch (error) {
    return {
      kind: 'failed',
      errors: [`Unable to save diagram: ${getErrorMessage(error)}`],
    };
  }
}

function RoutingFeedback({ status, canRetry, retry }: { status: RoutingStatus; canRetry: boolean; retry: () => void }) {
  if (status.kind === 'idle') {
    return canRetry ? <button type="button" onClick={retry}>Retry Routing</button> : null;
  }
  if (status.kind === 'routing') {
    return <p aria-live="polite">Routing...</p>;
  }
  const reasons = [...status.diagnostics, ...status.coordinateDiagnostics].map(
    ({ entityIds, message }) => entityIds.length
      ? `${entityIds.join(', ')}: ${message}`
      : message,
  );
  return (
    <section aria-label="Automatic routing">
      <p aria-live="polite">
        {status.failedEdges.length
          ? `Routing incomplete (${status.failedEdges.length} failed): ${status.failedEdges.join(', ')}`
          : 'Routing complete'}
      </p>
      {[...new Set([...status.errors, ...reasons])].map((reason) => <p key={reason}>{reason}</p>)}
      {status.failedEdges.length > 0 && <button type="button" onClick={retry}>Retry Routing</button>}
    </section>
  );
}

function EditorApplication({
  controller,
  persistence,
  initialSaveResult,
}: ReadyState) {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getState,
    controller.getState,
  );

  const routing = useRef<AutomaticRouting | null>(null);
  const [routingStatus, setRoutingStatus] = useState<RoutingStatus>({ kind: 'idle' });
  useLayoutEffect(() => {
    const coordinator = new AutomaticRouting(controller, setRoutingStatus);
    routing.current = coordinator;
    return () => {
      coordinator.cancel();
      routing.current = null;
    };
  }, [controller]);

  const [transactionErrors, setTransactionErrors] = useState<string[]>([]);
  const [save, setSave] = useState<{
    snapshot: DiagramSnapshot;
    status: SaveStatus;
  }>(() => ({ snapshot: state.snapshot, status: initialSaveResult }));
  const saveStatus: SaveStatus = save.snapshot === state.snapshot
    ? save.status
    : { kind: 'unsaved' };

  useLayoutEffect(() => {
    let active = true;
    let previousSnapshot = controller.getState().snapshot;

    const unsubscribe = controller.subscribe(({ snapshot }) => {
      if (snapshot === previousSnapshot) {
        return;
      }

      previousSnapshot = snapshot;
      setSave({ snapshot, status: { kind: 'saving' } });

      void persistenceQueue.run(
        snapshot.diagramId,
        () => persistSnapshot(persistence, snapshot),
      ).then((status) => {
        if (active && controller.getState().snapshot === snapshot) {
          setSave({ snapshot, status });
        }
      });
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [controller, persistence]);

  return (
    <main className="app-shell">
      <header className="app-header">
        <p className="eyebrow">Group O · State Machine Editor</p>
        <h1>State Machine Editor</h1>
        <p className="intro">
          Create and edit state machine diagrams.
        </p>
      </header>

      {transactionErrors.length > 0 && (
        <div role="alert" aria-live="polite">
          {transactionErrors.map((error, index) => (
            <p key={`${index}-${error}`}>{error}</p>
          ))}
        </div>
      )}

      <p role="status">{saveLabels[saveStatus.kind]}</p>
      {saveStatus.kind === 'failed' && (
        <div role="alert" aria-live="polite">
          {saveStatus.errors.map((error, index) => (
            <p key={`${index}-${error}`}>{error}</p>
          ))}
        </div>
      )}

      <RoutingFeedback
        status={routingStatus}
        canRetry={pendingEdges(state.snapshot).length > 0}
        retry={() => void routing.current?.request()}
      />
      <section className="diagram-canvas" aria-label="Diagram canvas">
        <DiagramEditor
          snapshot={state.snapshot}
          projection={state.projection}
          onTransaction={(transaction) => {
            const result = controller.dispatch(transaction);
            if (result.status === 'conflict') {
              setTransactionErrors([
                `Revision conflict. Current revision: ${result.currentRevision}.`,
              ]);
              return;
            }
            setTransactionErrors(result.status === 'invalid' ? result.errors : []);
            if (result.status === 'applied') {
              if (transaction.operations.every(({ type }) => type === 'set-region-collapsed')) {
                routing.current?.cancel();
                setRoutingStatus((status) => status.kind === 'routing' ? { kind: 'idle' } : status);
              } else {
                void routing.current?.request();
              }
            }
          }}
        />
      </section>
    </main>
  );
}

export default function App() {
  const [initialization, setInitialization] =
    useState<InitializationState>({ status: 'loading' });

  useEffect(() => {
    let active = true;

    void persistenceQueue.run(DIAGRAM_ID, async (): Promise<InitializationState | undefined> => {
      // StrictMode can clean up the first effect before its queued work starts.
      if (!active) {
        return;
      }

      const persistence = new LocalStoragePersistence();
      const restored = await restoreDiagram(persistence, DIAGRAM_ID);
      if (!active) {
        return;
      }

      if (restored.kind === 'invalid') {
        return { status: 'error', errors: restored.errors };
      }

      if (restored.kind === 'restored') {
        return {
          status: 'ready',
          controller: new DiagramController({
            diagramId: restored.model.id,
            revision: 0,
            model: restored.model,
          }),
          persistence,
          initialSaveResult: { kind: 'saved' },
        };
      }

      const result = createInitialDiagram(createDefaultDiagram());
      if (!result.ok) {
        return { status: 'error', errors: result.errors };
      }

      // Hold the same queue slot across restore and the first save so a
      // remount cannot read between initialization and its pending write.
      setInitialization({ status: 'saving' });
      const initialSaveResult = await persistSnapshot(persistence, result.snapshot);
      return {
        status: 'ready',
        controller: result.controller,
        persistence,
        initialSaveResult,
      };
    }).then((result) => {
      if (active && result) {
        setInitialization(result);
      }
    }).catch((error: unknown) => {
      if (active) {
        setInitialization({
          status: 'error',
          errors: [`Unable to initialize diagram: ${getErrorMessage(error)}`],
        });
      }
    });

    return () => {
      active = false;
    };
  }, []);

  if (initialization.status === 'loading' || initialization.status === 'saving') {
    return (
      <main className="app-shell">
        <p role="status">
          {initialization.status === 'saving' ? 'Saving...' : 'Loading diagram...'}
        </p>
      </main>
    );
  }

  if (initialization.status === 'error') {
    return (
      <main className="app-shell">
        <h1>State Machine Editor</h1>
        <div role="alert" aria-live="polite">
          {initialization.errors.map((error, index) => (
            <p key={`${index}-${error}`}>{error}</p>
          ))}
        </div>
      </main>
    );
  }

  return <EditorApplication {...initialization} />;
}
