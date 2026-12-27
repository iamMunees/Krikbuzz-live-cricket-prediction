import { spawn } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const BACKEND_ROOT = path.resolve(__dirname, '../..');
const SERVER_ENTRY = path.join(BACKEND_ROOT, 'src', 'server.ts');

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close();
        reject(new Error('Could not allocate free port'));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

describe('Server startup resilience (Stage 1 Tests 1, 5, 6)', () => {
  it('fails fast with exit code 1 when JWT_SECRET is missing (Test 6)', async () => {
    const tsxCli = require.resolve('tsx/cli');
    const cleanEnv: NodeJS.ProcessEnv = {
      ...process.env,
      PORT: '5099',
      DATABASE_URL: 'postgresql://postgres:test@127.0.0.1:5432/livecricket',
    };
    delete cleanEnv.JWT_SECRET;

    const result = await new Promise<{ code: number | null; output: string }>((resolve) => {
      const child = spawn(process.execPath, [tsxCli, SERVER_ENTRY], {
        cwd: os.tmpdir(),
        env: cleanEnv,
      });

      let output = '';
      child.stdout.on('data', (d) => {
        output += d.toString();
      });
      child.stderr.on('data', (d) => {
        output += d.toString();
      });
      child.on('exit', (code) => resolve({ code, output }));
    });

    expect(result.code).toBe(1);
    expect(result.output).toMatch(/JWT_SECRET is required/);
  }, 15000);

  it('starts HTTP server and logs Connection Error without crashing when PostgreSQL is unreachable (Tests 1 & 5)', async () => {
    const tsxCli = require.resolve('tsx/cli');
    const port = await getFreePort();
    const closedDbPort = await getFreePort();

    const child = spawn(process.execPath, [tsxCli, SERVER_ENTRY], {
      cwd: os.tmpdir(),
      env: {
        ...process.env,
        PORT: String(port),
        DATABASE_URL: `postgresql://postgres:test@127.0.0.1:${closedDbPort}/livecricket`,
        JWT_SECRET: 'test-jwt-secret',
        DB_CONNECTION_TIMEOUT_MS: '1000',
      },
    });

    let logs = '';
    child.stdout.on('data', (d) => {
      logs += d.toString();
    });
    child.stderr.on('data', (d) => {
      logs += d.toString();
    });

    try {
      const start = Date.now();
      let ready = false;
      while (Date.now() - start < 10000) {
        if (logs.includes('Connection Error')) {
          ready = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 150));
      }

      expect(ready).toBe(true);
      expect(logs).toContain(`Server running on port ${port}`);
      expect(child.exitCode).toBeNull();

      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: 'ok' });
    } finally {
      child.kill('SIGTERM');
    }
  }, 15000);
});
