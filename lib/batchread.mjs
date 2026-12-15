// Batch reader: send page images to the Claude Message Batches API (half price, results within 24 hours).
// Format and use: skills/research-method/batch-reader.md
import { existsSync, readFileSync } from 'node:fs';
import { extname, isAbsolute, join, resolve, dirname } from 'node:path';

// Short names for the models a reader would use.
export const MODELS = {
  sonnet: 'claude-sonnet-5-5',
  haiku: 'claude-haiku-5-5',
  opus: 'claude-opus-5-5',
};

// Batch prices, US$ per million tokens (half the standard rate). Checked 2026-11-01; used only to estimate cost.
// Thinking tokens are billed as output.
export const BATCH_PRICES = {
  'claude-sonnet-5-5': { in: 1.0, out: 5.0, cacheRead: 0.1 },
  'claude-haiku-5-5': { in: 0.05, out: 0.25, cacheRead: 0.005 },
  'claude-opus-5-5': { in: 2.0, out: 10.0, cacheRead: 0.1 },
};

// Tested 2026-11-01 on 30 checked crops (Sonnet 5.5): asking for "no expansion of abbreviations" made the reader copy
// letter shapes instead of reading words (57% of key words); this wording plus --lang latin,italian scored 61%.
export const DEFAULT_PROMPT =
  'Transcribe the image exactly as written: every word you can read, in the original language and spelling, ' +
  'no translation, [?] for unclear letters. Read the words as the scribe meant them; ' +
  "don't copy letter shapes you can't make into words. Reply with the transcription only.";

// The prompt plus language blocks (briefs/lang-<name>.txt, e.g. "latin", "italian").
export function withLanguages(prompt, langs, briefsDir) {
  const blocks = langs.map(l => {
    const f = join(briefsDir, `lang-${l}.txt`);
    if (!existsSync(f)) throw new Error(`--lang ${l}: no ${f}`);
    return readFileSync(f, 'utf8').trim();
  });
  return [prompt.trim(), ...blocks].join('\n\n');
}

const MEDIA = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };

// Items from a list file: one "ID: path" per line (readertest.mjs brief writes this shape); other lines are skipped.
// Relative paths are taken from the list file's folder.
export function parseList(text, listFile = '.') {
  const items = [];
  const seen = new Set();
  for (const line of text.split('\n')) {
    const m = line.match(/^([A-Za-z0-9_.-]+):\s+(\S.*\.(?:jpe?g|png|webp|gif))\s*$/i);
    if (!m) continue;
    const [, id, p] = m;
    if (seen.has(id)) throw new Error(`${id}: listed twice`);
    seen.add(id);
    items.push({ id, image: isAbsolute(p) ? p : resolve(dirname(listFile), p) });
  }
  return items;
}

export function mediaType(file) {
  const t = MEDIA[extname(file).toLowerCase()];
  if (!t) throw new Error(`${file}: not a jpg, png, webp or gif`);
  return t;
}

// One batch request. The prompt is a cached system block so repeated pages pay for it once where caching applies.
export function buildRequest(item, { model, prompt = DEFAULT_PROMPT, effort, maxTokens = 16000, readImage = readFileSync }) {
  const params = {
    model,
    max_tokens: maxTokens,
    system: [{ type: 'text', text: prompt, cache_control: { type: 'ephemeral' } }],
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType(item.image), data: readImage(item.image).toString('base64') } },
        { type: 'text', text: `Image ${item.id}.` },
      ],
    }],
  };
  if (effort) params.output_config = { effort };
  return { custom_id: item.id, params };
}

// The reading: all text blocks of a finished message, joined (thinking blocks skipped).
export function textOf(message) {
  return (message.content ?? []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
}

// Add one message's usage to a running total.
export function addUsage(total, usage = {}) {
  total.input += usage.input_tokens ?? 0;
  total.output += usage.output_tokens ?? 0;
  total.cacheRead += usage.cache_read_input_tokens ?? 0;
  total.cacheWrite += usage.cache_creation_input_tokens ?? 0;
  return total;
}

export const emptyUsage = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

// Estimated US$ for a usage total at batch prices. Cache writes are billed at 1.25x input.
export function costOf(model, u) {
  const p = BATCH_PRICES[model];
  if (!p) return null;
  return (u.input * p.in + u.cacheWrite * p.in * 1.25 + u.cacheRead * p.cacheRead + u.output * p.out) / 1e6;
}
