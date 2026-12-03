import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');

export async function startAnalyticsTestServer(port = 18100): Promise<ChildProcess> {
  const pythonExe = path.join(REPO_ROOT, 'services', 'analytics', '.venv', 'Scripts', 'python.exe');
  const proc = spawn(pythonExe, ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(port)], {
    cwd: path.join(REPO_ROOT, 'services', 'analytics'),
    stdio: 'ignore',
  });

  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) return proc;
    } catch {
      // Wait for uvicorn startup
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  proc.kill();
  throw new Error('Failed to start FastAPI analytics test subprocess.');
}
