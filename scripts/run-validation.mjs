import { spawnSync } from 'node:child_process';

const commands = {
  install: ['ci'],
  build: ['run', 'build'],
  test: ['test'],
};

const action = process.argv[2];
if (!Object.hasOwn(commands, action)) {
  console.error(`Expected one of: ${Object.keys(commands).join(', ')}`);
  process.exitCode = 2;
} else {
  const isWindows = process.platform === 'win32';
  const command = isWindows ? process.env.ComSpec ?? 'cmd.exe' : 'npm';
  const args = isWindows
    ? ['/d', '/c', 'npm.cmd', ...commands[action]]
    : commands[action];
  const result = spawnSync(command, args, { stdio: 'inherit' });

  if (result.error) {
    console.error(result.error.message);
    process.exitCode = 1;
  } else {
    process.exitCode = result.status ?? 1;
  }
}
