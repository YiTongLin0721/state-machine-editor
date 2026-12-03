import { spawnSync } from 'node:child_process';
import { cpus } from 'node:os';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const vitestCli = resolve('node_modules/vitest/vitest.mjs');
if (!existsSync(vitestCli)) {
  console.error('Vitest is missing; run npm ci before the benchmark.');
  process.exitCode = 1;
} else {
  const cpu = cpus()[0]?.model ?? 'unknown';
  const result = spawnSync(
    process.execPath,
    [
      vitestCli,
      'run',
      'tests/layout-quality.test.ts',
      '--testNamePattern',
      'writes reproducible benchmark measurements',
    ],
    {
      env: {
        ...process.env,
        LAYOUT_BENCHMARK_CPU: cpu,
        RUN_LAYOUT_QUALITY_BENCHMARK: '1',
      },
      stdio: 'inherit',
    },
  );

  if (result.error) {
    console.error(`Unable to launch the benchmark: ${result.error.message}`);
    process.exitCode = 1;
  } else {
    process.exitCode = result.status ?? 1;
    if (result.status === 0) {
      console.log('Benchmark report written to docs/layout-quality-benchmark.md.');
    }
  }
}