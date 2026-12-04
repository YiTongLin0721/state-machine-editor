import { render, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../src/App';

describe('application shell', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders the editor heading and diagram canvas', async () => {
    const { findByRole, getByRole } = render(<App />);

    expect(
      await findByRole('heading', { name: 'State Machine Editor' }),
    ).toBeInTheDocument();

    expect(
      getByRole('region', { name: 'Diagram canvas' }),
    ).toBeInTheDocument();

    expect(
      getByRole('region', { name: 'Diagram editor' }),
    ).toBeInTheDocument();
  });

  it('renders the diagram editing actions', async () => {
    const { findByRole } = render(<App />);

    const actions = within(
      await findByRole('group', { name: 'Diagram actions' }),
    );

    expect(
      actions.getByRole('button', { name: 'Add State' }),
    ).toBeInTheDocument();

    expect(
      actions.getByRole('button', { name: 'Delete selected' }),
    ).toBeInTheDocument();

    expect(
      actions.getByRole('button', { name: 'Delete Waypoint' }),
    ).toBeInTheDocument();
  });
});
