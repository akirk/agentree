import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODELS, addUsage, buildRequest, costOf, emptyUsage, mediaType, parseList, textOf, withLanguages } from '../lib/batchread.mjs';

test('parseList reads "ID: path" lines and skips the rest', () => {
  const text = 'READER TEST. Transcribe...\nWrite each to /x/<ID>.txt\n\nL001: /crops/review-a.jpg\nL002: sub/b.png\nnot: an image.txt\n';
  assert.deepEqual(parseList(text, '/work/brief.txt'), [
    { id: 'L001', image: '/crops/review-a.jpg' },
    { id: 'L002', image: resolve('/work/sub/b.png') },
  ]);
  assert.throws(() => parseList('A: /a.jpg\nA: /b.jpg'), /listed twice/);
});

test('mediaType', () => {
  assert.equal(mediaType('x.JPG'), 'image/jpeg');
  assert.throws(() => mediaType('x.tif'), /not a jpg/);
});

test('buildRequest: cached prompt, base64 image, optional effort', () => {
  const r = buildRequest({ id: 'L001', image: '/a.jpg' }, { model: MODELS.sonnet, effort: 'low', readImage: () => Buffer.from('img') });
  assert.equal(r.custom_id, 'L001');
  assert.equal(r.params.model, 'claude-sonnet-5-5');
  assert.deepEqual(r.params.output_config, { effort: 'low' });
  assert.deepEqual(r.params.system[0].cache_control, { type: 'ephemeral' });
  const img = r.params.messages[0].content[0];
  assert.equal(img.source.media_type, 'image/jpeg');
  assert.equal(img.source.data, Buffer.from('img').toString('base64'));
  assert.equal(buildRequest({ id: 'x', image: '/a.png' }, { model: 'm', readImage: () => Buffer.from('') }).params.output_config, undefined);
});

test('withLanguages appends the language blocks', () => {
  const briefs = fileURLToPath(new URL('../skills/research-method/briefs/', import.meta.url));
  const p = withLanguages('Read it.', ['latin', 'italian'], briefs);
  assert.match(p, /^Read it\.\n\nLANGUAGE: Latin[\s\S]*\n\nLANGUAGE: Italian/);
  assert.throws(() => withLanguages('x', ['klingon'], briefs), /--lang klingon/);
});

test('textOf joins text blocks and skips thinking', () => {
  assert.equal(textOf({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Die 3 ' }, { type: 'text', text: 'Martii' }] }), 'Die 3 \nMartii');
});

test('usage and cost', () => {
  const u = addUsage(addUsage(emptyUsage(), { input_tokens: 1e6, output_tokens: 2e5 }), { input_tokens: 0, cache_read_input_tokens: 1e6 });
  assert.deepEqual(u, { input: 1e6, output: 2e5, cacheRead: 1e6, cacheWrite: 0 });
  assert.equal(costOf('claude-sonnet-5-5', u), 1 + 1 + 0.1);
  assert.equal(costOf('unknown', u), null);
});

test('CLI checks its input before calling the API', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentree-')));
  const cli = fileURLToPath(new URL('../bin/batchread.mjs', import.meta.url));
  const run = (...a) => spawnSync('node', [cli, ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, ANTHROPIC_API_KEY: '' } });
  assert.equal(run().status, 1);
  writeFileSync(join(dir, 'list.txt'), 'L001: missing.jpg\n');
  assert.match(run('submit', 'list.txt', 'out').stderr, /L001: .*missing.jpg not found/);
  writeFileSync(join(dir, 'empty.txt'), 'nothing\n');
  assert.match(run('submit', 'empty.txt', 'out').stderr, /no "ID: image" lines/);
  assert.match(run('status', 'nowhere').stderr, /batch.json: not found/);
});
