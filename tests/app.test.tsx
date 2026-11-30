import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from '../src/App';

describe('application shell', () => {
  it('renders the editor heading and diagram canvas', () => {
    render(<App />);

    expect(
      screen.getByRole('heading', { name: 'State Machine Editor' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Diagram canvas' }),
    ).toBeInTheDocument();
  });
});
