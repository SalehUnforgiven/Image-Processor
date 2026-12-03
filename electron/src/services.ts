import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { API_HOST, API_PORT, WEB_HOST, WEB_PORT } from '../../shared/constants';
import { waitForPort } from './wait-for-port';

const nodeRequire = createRequire(__filename);
const children: ChildProcess[] = [];

function track(child: ChildProcess, name: string): void {
  children.push(child);
  child.on('error', (error: Error) => {
    console.error(`[image-processor] Failed to start ${name}.`);
    console.error(error);
  });
  child.on('exit', (code, signal) => {
    if (signal !== null || code === 0 || code === null) return;
    console.error(`[image-processor] ${name} exited with code ${code}.`);
  });
}

function spawnNode(args: string[], name: string, env: NodeJS.ProcessEnv = process.env): void {
  track(
    spawn(process.execPath, args, {
      cwd: process.cwd(),
      env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: 'inherit',
      windowsHide: true,
    }),
    name,
  );
}

export async function startProductionServices(apiToken: string): Promise<void> {
  const serverEntry = path.join(__dirname, '../../server/src/index.js');
  const webBuild = path.join(process.cwd(), '.next');

  if (!existsSync(serverEntry)) {
    throw new Error('The compiled API was not found. Run npm run build and try again.');
  }
  if (!existsSync(webBuild)) {
    throw new Error('The Next.js build was not found. Run npm run build and try again.');
  }

  const nextBin: string = nodeRequire.resolve('next/dist/bin/next');
  spawnNode([serverEntry], 'API', { ...process.env, IMAGE_PROCESSOR_TOKEN: apiToken });
  spawnNode([nextBin, 'start', '--hostname', WEB_HOST, '--port', String(WEB_PORT)], 'UI');

  await Promise.all([
    waitForPort(API_HOST, API_PORT, 30000),
    waitForPort(WEB_HOST, WEB_PORT, 30000),
  ]);
}

export function stopProductionServices(): void {
  for (const child of children.splice(0)) {
    if (!child.pid || child.killed) continue;
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
        windowsHide: true,
        stdio: 'ignore',
      });
      continue;
    }
    child.kill();
  }
}
