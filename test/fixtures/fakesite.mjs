// A fake archive site for adapter tests: one local server; adapters reach it through AGENTREE_TEST_BASE.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// route(url, { method, body, cookie }) -> { status, body, type, headers } or undefined (404). body may be an
// object (sent as JSON). The request body comes as text.
export async function serve(route) {
  const seen = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const ask = { method: req.method, body, cookie: req.headers.cookie ?? '' };
    seen.push({ url: req.url, ua: req.headers['user-agent'], ...ask });
    const r = route(req.url, ask);
    if (!r) { res.writeHead(404); return res.end(); }
    const json = typeof r.body === 'object';
    res.writeHead(r.status ?? 200, { 'Content-Type': r.type ?? (json ? 'application/json' : 'text/html; charset=utf-8'), ...r.headers });
    res.end(json ? JSON.stringify(r.body) : r.body ?? '');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${server.address().port}`, seen, close: () => server.close() };
}

// A temp project with an agentree.json; returns its folder.
export function project(archives = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  writeFileSync(join(dir, 'agentree.json'), JSON.stringify({ archives }));
  return dir;
}

export const stateDir = () => realpathSync(mkdtempSync(join(tmpdir(), 'agentree-state-')));

// Runs bin/<name>.mjs in dir against the fake site.
export function cli(name, { dir, base, state }, ...args) {
  const bin = fileURLToPath(new URL(`../../bin/${name}.mjs`, import.meta.url));
  return new Promise(res => {
    const p = spawn('node', [bin, ...args], { cwd: dir, env: { ...process.env, AGENTREE_TEST_BASE: base, AGENTREE_STATE: state } });
    let stdout = '', stderr = '';
    p.stdout.on('data', d => (stdout += d));
    p.stderr.on('data', d => (stderr += d));
    p.on('close', status => res({ status, stdout, stderr }));
    p.stdin.end();
  });
}
