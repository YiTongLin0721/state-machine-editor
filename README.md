# State Machine Diagram Editor

React, TypeScript, Vite, and React Flow foundation for Group O's state machine
diagram editor. The shared model and module interfaces are drafts pending review
by P01, P02, and P03; see [docs/diagram-model.md](docs/diagram-model.md).
Diagram : https://yitonglin0721.github.io/state-machine-editor/

## Requirements

- Node.js `^22.22.2 || ^24.15.0 || >=26.0.0`
- npm

## Development

```sh
npm ci
npm run dev
```

## Validation

```sh
npm run build
npm test
```

The build runs the TypeScript checker before the Vite production build. Vitest
uses jsdom for component tests.

Groupctl's isolated-worktree validation runs `npm ci`, the build, and tests via
`scripts/run-validation.mjs`; ensure Node.js is available on `PATH` when
invoking groupctl.
