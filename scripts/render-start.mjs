import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const analyticsDir = path.join(rootDir, 'services', 'analytics');

const venvUnix = '/opt/analytics-venv/bin/uvicorn';
const venvWin = path.join(analyticsDir, '.venv', 'Scripts', 'uvicorn.exe');
const uvicornBin = process.env.UVICORN_BIN || (fs.existsSync(venvUnix) ? venvUnix : venvWin);

let shuttingDown = false;
let apiProc = null;

const analyticsPort = process.env.ANALYTICS_PORT || '8000';
const analyticsUrl = `http://127.0.0.1:${analyticsPort}`;

const analyticsProc = spawn(
  uvicornBin,
  ['app.main:app', '--host', '127.0.0.1', '--port', analyticsPort, '--workers', '1'],
  {
    cwd: analyticsDir,
    env: {
      ...process.env,
      PYTHONPATH: analyticsDir,
      ANALYTICS_PORT: analyticsPort,
    },
    stdio: 'inherit',
  }
);

async function waitForAnalytics(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && !shuttingDown) {
    try {
      const res = await fetch(`${analyticsUrl}/health`, { signal: AbortSignal.timeout(1000) });
      if (res.ok) return;
    } catch {
      // retry until timeout
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (apiProc && !apiProc.killed) apiProc.kill(signal);
  if (!analyticsProc.killed) analyticsProc.kill(signal);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

analyticsProc.on('exit', (code) => {
  if (!shuttingDown) {
    console.error(`[render-start] analytics exited unexpectedly with code ${code ?? 1}`);
    shuttingDown = true;
    if (apiProc && !apiProc.killed) apiProc.kill('SIGTERM');
    process.exit(code ?? 1);
  }
});

await waitForAnalytics();
if (shuttingDown) process.exit(0);

apiProc = spawn(process.execPath, [path.join(rootDir, 'apps', 'api', 'dist', 'server.js')], {
  cwd: rootDir,
  env: {
    ...process.env,
    ANALYTICS_SERVICE_URL: process.env.ANALYTICS_SERVICE_URL || analyticsUrl,
  },
  stdio: 'inherit',
});

apiProc.on('exit', (code) => {
  if (!shuttingDown) {
    shuttingDown = true;
    if (!analyticsProc.killed) analyticsProc.kill('SIGTERM');
    process.exit(code ?? 0);
  }
});
