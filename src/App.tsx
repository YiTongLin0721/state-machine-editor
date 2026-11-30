import { ReactFlow } from '@xyflow/react';

export default function App() {
  return (
    <main className="app-shell">
      <header className="app-header">
        <p className="eyebrow">Group O · shared foundation</p>
        <h1>State Machine Editor</h1>
        <p className="intro">
          The shared diagram model and module contracts are drafts for team review.
        </p>
      </header>
      <section className="diagram-canvas" aria-label="Diagram canvas">
        <ReactFlow nodes={[]} edges={[]} fitView />
      </section>
    </main>
  );
}
