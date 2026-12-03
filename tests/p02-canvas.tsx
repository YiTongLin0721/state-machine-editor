import { useMemo, useReducer } from 'react';
import { createRoot } from 'react-dom/client';
import { DiagramEditor } from '../src/editor/DiagramEditor';
import type { DiagramTransaction } from '../src/editor/contracts';
import { applyDiagramTransaction } from '../src/editor/transactions';
import type { DiagramSnapshot } from '../src/model/types';
import { projectDiagram } from '../src/region/contracts';
import { createDiagram } from './helpers/diagram';

const regionId = 'r1';

function initialize() {
  const model = createDiagram();
  if (new URLSearchParams(location.search).has('collapsed')) {
    model.view.collapsedRegionIds = [regionId];
  }
  return { snapshot: { diagramId: model.id, revision: 0, model }, error: '' };
}

function applyEdit(
  state: { snapshot: DiagramSnapshot; error: string },
  transaction: DiagramTransaction,
) {
  const result = applyDiagramTransaction(state.snapshot, transaction);
  if (result.status === 'applied') return { snapshot: result.snapshot, error: '' };
  return {
    snapshot: state.snapshot,
    error: result.status === 'conflict' ? 'The diagram changed before this edit could be applied.' : result.errors.join(' '),
  };
}

function CanvasPreview() {
  const [{ snapshot, error }, dispatch] = useReducer(applyEdit, undefined, initialize);
  const result = useMemo(() => projectDiagram(snapshot), [snapshot]);
  const collapsed = snapshot.model.view.collapsedRegionIds.includes(regionId);

  return (
    <div style={{ display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)', height: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: 8 }}>
        <button type="button" onClick={() => dispatch({
          diagramId: snapshot.diagramId,
          baseRevision: snapshot.revision,
          operations: [{ type: 'set-region-collapsed', regionId, collapsed: !collapsed }],
        })}>
          {collapsed ? 'Expand' : 'Collapse'} Outer
        </button>
        <output>
          {collapsed ? 'Collapsed' : 'Expanded'} · Nodes {snapshot.model.graph.nodes.length} · Transitions {snapshot.model.graph.edges.length} · Revision {snapshot.revision}
        </output>
        <span>Double-click a transition to add a waypoint. Drag a waypoint to move it.</span>
        {error && <p role="alert">{error}</p>}
      </div>
      {result.ok
        ? <DiagramEditor snapshot={snapshot} projection={result.projection} onTransaction={dispatch} />
        : <p role="alert">{result.errors.join(' ')}</p>}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<CanvasPreview />);
