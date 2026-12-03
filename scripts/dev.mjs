import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const concurrentlyPackage = require.resolve('concurrently/package.json');
const concurrentlyBin = path.join(path.dirname(concurrentlyPackage), 'dist', 'bin', 'index.js');
const token = randomBytes(32).toString('hex');

const child = spawn(
  process.execPath,
  [
    concurrentlyBin,
    '-k',
    '-n',
    'server,web,electron',
    '-c',
    'cyan,green,magenta',
    'npm run dev:server',
    'npm run dev:web',
    'npm run dev:electron',
  ],
  {
    cwd: process.cwd(),
    env: { ...process.env, IMAGE_PROCESSOR_TOKEN: token },
    stdio: 'inherit',
    windowsHide: false,
  },
);

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
