import { useEffect, useState, useSyncExternalStore } from 'react';
import { createInitialDiagram } from './app/create-initial-diagram';
import { DiagramController } from './controller/diagram-controller';
import { DiagramEditor } from './editor/DiagramEditor';
import { LocalStoragePersistence } from './persistence/local-storage';
import {
  restoreDiagram,
  saveDiagram,
} from './persistence/contracts';
import type { DiagramPersistence } from './persistence/contracts';
import type { DiagramModel } from './model/types';

const DIAGRAM_ID = 'diagram-1';

interface ReadyState {
  status: 'ready';
  controller: DiagramController;
  persistence: DiagramPersistence;
  initialPersistenceErrors: string[];
}

type InitializationState =
  | { status: 'loading' }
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

function EditorApplication({
  controller,
  persistence,
  initialPersistenceErrors,
}: ReadyState) {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getState,
    controller.getState,
  );

  const [transactionErrors, setTransactionErrors] = useState<string[]>([]);
  const [persistenceErrors, setPersistenceErrors] = useState(
    initialPersistenceErrors,
  );

  useEffect(() => {
    let active = true;
    let previousSnapshot = controller.getState().snapshot;
    let saveSequence = 0;

    const unsubscribe = controller.subscribe(() => {
      const snapshot = controller.getState().snapshot;

      // Controller notifications may also represent errors.
      // Only persist when the actual snapshot changes.
      if (snapshot === previousSnapshot) {
        return;
      }

      previousSnapshot = snapshot;
      const currentSequence = ++saveSequence;

      void saveDiagram(persistence, snapshot.model)
        .then((result) => {
          if (!active || currentSequence !== saveSequence) {
            return;
          }

          setPersistenceErrors(result.ok ? [] : result.errors);
        })
        .catch((error: unknown) => {
          if (!active || currentSequence !== saveSequence) {
            return;
          }

          setPersistenceErrors([
            `Unable to save diagram: ${getErrorMessage(error)}`,
          ]);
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

      {persistenceErrors.length > 0 && (
        <div role="alert" aria-live="polite">
          {persistenceErrors.map((error, index) => (
            <p key={`${index}-${error}`}>{error}</p>
          ))}
        </div>
      )}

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

    async function initialize() {
      try {
        const persistence = new LocalStoragePersistence();
        const restored = await restoreDiagram(persistence, DIAGRAM_ID);

        if (!active) {
          return;
        }

        if (restored.kind === 'invalid') {
          setInitialization({
            status: 'error',
            errors: restored.errors,
          });
          return;
        }

        if (restored.kind === 'restored') {
          const controller = new DiagramController({
            diagramId: restored.model.id,
            revision: 0,
            model: restored.model,
          });

          setInitialization({
            status: 'ready',
            controller,
            persistence,
            initialPersistenceErrors: [],
          });
          return;
        }

        const result = createInitialDiagram(createDefaultDiagram());

        if (!result.ok) {
          setInitialization({
            status: 'error',
            errors: result.errors,
          });
          return;
        }

        let initialPersistenceErrors: string[] = [];

        try {
          const saved = await saveDiagram(persistence, result.snapshot.model);

          if (!saved.ok) {
            initialPersistenceErrors = saved.errors;
          }
        } catch (error) {
          initialPersistenceErrors = [
            `Unable to save initial diagram: ${getErrorMessage(error)}`,
          ];
        }

        if (!active) {
          return;
        }

        setInitialization({
          status: 'ready',
          controller: result.controller,
          persistence,
          initialPersistenceErrors,
        });
      } catch (error) {
        if (!active) {
          return;
        }

        setInitialization({
          status: 'error',
          errors: [`Unable to initialize diagram: ${getErrorMessage(error)}`],
        });
      }
    }

    void initialize();

    return () => {
      active = false;
    };
  }, []);

  if (initialization.status === 'loading') {
    return (
      <main className="app-shell">
        <p role="status">Loading diagram...</p>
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
