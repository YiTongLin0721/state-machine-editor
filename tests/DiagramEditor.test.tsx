import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiagramEditor } from '../src/editor/DiagramEditor';
import { projectDiagram } from '../src/region/contracts';
import { createDiagram } from './helpers/diagram';

afterEach(cleanup);

describe('controlled Diagram Editor', () => {
  it('renders actual React Flow nodes and edges, then replaces them with the supplied projection', () => {
    const model = createDiagram();
    const snapshot = { diagramId: model.id, revision: 1, model };
    const expanded = projectDiagram(snapshot);
    if (!expanded.ok) throw new Error(expanded.errors.join(' '));
    const onTransaction = vi.fn();
    const view = render(<DiagramEditor snapshot={snapshot} projection={expanded.projection} onTransaction={onTransaction} />);

    expect(screen.getByRole('region', { name: 'Diagram editor' })).toBeInTheDocument();
    expect(screen.getByText('One')).toBeVisible();
    expect(screen.getByText('Two')).toBeVisible();
    expect(screen.getByText('Three')).toBeVisible();
    expect(view.container.querySelectorAll('.react-flow__node')).toHaveLength(3);
    expect(view.container.querySelectorAll('.react-flow__edge-path')).toHaveLength(5);
    expect(view.container.querySelector('[data-id="edge:e3"] .react-flow__edge-path')).toHaveAttribute('d', expect.stringContaining(' L 240 120 L '));

    const next = { ...snapshot, revision: 2, model: { ...model, view: { collapsedRegionIds: ['r1'] } } };
    const collapsed = projectDiagram(next);
    if (!collapsed.ok) throw new Error(collapsed.errors.join(' '));
    view.rerender(<DiagramEditor snapshot={next} projection={collapsed.projection} onTransaction={onTransaction} />);
    expect(screen.queryByText('One')).not.toBeInTheDocument();
    expect(screen.getByText('Outer')).toBeVisible();
    expect(view.container.querySelectorAll('.react-flow__node')).toHaveLength(2);
    expect(view.container.querySelectorAll('.react-flow__edge-path')).toHaveLength(4);
    expect(onTransaction).not.toHaveBeenCalled();

    view.rerender(<DiagramEditor snapshot={next} projection={expanded.projection} onTransaction={onTransaction} />);
    expect(screen.getByRole('alert')).toHaveTextContent('does not match');
    expect(screen.queryByRole('region', { name: 'Diagram editor' })).not.toBeInTheDocument();
  });

  it('selects and deletes an edge through the rendered SVG and editor toolbar', () => {
    const model = createDiagram();
    const snapshot = { diagramId: model.id, revision: 1, model };
    const result = projectDiagram(snapshot);
    if (!result.ok) throw new Error(result.errors.join(' '));
    const onTransaction = vi.fn();
    const view = render(<DiagramEditor snapshot={snapshot} projection={result.projection} onTransaction={onTransaction} />);
    const edge = view.container.querySelector('[data-id="edge:e3"] .react-flow__edge-interaction');
    if (!edge) throw new Error('Missing edge hit area');

    fireEvent.click(edge);
    expect(screen.getByRole('button', { name: 'Waypoint 1' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Delete selected' }));
    expect(onTransaction).toHaveBeenCalledExactlyOnceWith({
      diagramId: model.id, baseRevision: 1, operations: [{ type: 'delete-edge', edgeId: 'e3' }],
    });
    expect(view.container.querySelector('[data-id="edge:e3"]')).toBeInTheDocument();
  });
});
