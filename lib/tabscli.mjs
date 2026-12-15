// The command line shared by bin/safari.mjs and bin/chrome.mjs. `b` is safari() or chrome().
import { readFileSync } from 'node:fs';
import { SITE_HOSTS, SITES, TabError, hostOf, show } from './tabs.mjs';

const ago = ms => ms < 3600000 ? `${Math.round(ms / 60000)} min` : ms < 172800000 ? `${Math.round(ms / 3600000)} h` : `${Math.round(ms / 86400000)} days`;

export function cli(b, argv = process.argv.slice(2)) {
  const me = b.cli;
  const usage = `Usage: ${me} open URL [--timeout S] | run SITE CODE|-|--file F [--host H] [--timeout S] | wait SITE ID [--timeout S] | tabs | close | cleanup [--idle HOURS]`;
  function fail(msg, code = 1) {
    console.error(msg);
    process.exit(code);
  }

  const args = [...argv];
  const opt = {};
  for (let i = 0; i < args.length;) {
    if (!args[i].startsWith('--')) { i++; continue; }
    if (args[i + 1] === undefined) fail(`${args[i]} needs a value\n${usage}`);
    opt[args[i].slice(2)] = args[i + 1];
    args.splice(i, 2);
  }
  const [cmd, site, arg] = args;
  const timeout = opt.timeout === undefined ? 60 : Number(opt.timeout);
  if (!(timeout > 0)) fail(`--timeout must be seconds above 0\n${usage}`);

  async function main() {
    if (cmd === 'tabs') {
      for (const t of b.tabs().tabs) console.log(`window ${t.window}${t.own ? ' (this session)' : t.other ? ' (another session)' : ''} tab ${t.tab}: ${hostOf(t.url) || '(not a website)'}`);
      return;
    }
    if (cmd === 'close') {
      const r = b.close();
      console.log(r ? `closed ${r.closed} tab${r.closed === 1 ? '' : 's'}${r.left ? `; left ${r.left} the user opened` : ''}` : 'no window to close');
      return;
    }
    if (cmd === 'cleanup') {
      const idle = opt.idle === undefined ? undefined : Number(opt.idle);
      if (idle !== undefined && !(idle >= 0)) fail(`--idle must be hours, 0 or more\n${usage}`);
      const rows = b.cleanup({ idleHours: idle });
      if (!rows.length) console.log(`no agentree windows in ${b.name}`);
      for (const r of rows) {
        const who = `${r.project || 'a session'}${r.own ? ' (this session)' : ''}`;
        const when = r.used ? `last used ${ago(Date.now() - r.used)} ago` : 'last use unknown';
        console.log(r.state === 'closed' ? `closed: ${who}, ${when}, ${r.closed} tab${r.closed === 1 ? '' : 's'}${r.left ? ` (left ${r.left} the user opened)` : ''}`
          : r.state === 'gone' ? `forgot: ${who} (${b.name} restarted since)`
          : `kept: ${who}, session still running, ${when}`);
      }
      return;
    }
    if (cmd === 'open') {
      if (!site) fail(usage);
      const r = await b.open(site, { timeout: opt.timeout === undefined ? 30 : timeout });
      const asked = hostOf(site);
      if (!r.loaded) fail(`still loading after ${opt.timeout ?? 30} s: ${r.url}`, 4);
      console.log(r.host === asked || r.host.endsWith('.' + asked) || asked.endsWith('.' + r.host)
        ? `opened ${r.url}`
        : `opened, but landed on ${r.host} (${r.url}). If that's a sign-in page, ask the user to sign in in the agent's ${b.name} window.`);
      return;
    }
    if (!SITES.includes(site ?? '')) fail(usage);
    const host = opt.host ?? SITE_HOSTS[site];
    if (!host) fail(`${site} needs --host\n${usage}`);
    let r;
    if (cmd === 'run') {
      const code = opt.file ? readFileSync(opt.file, 'utf8') : arg === '-' ? readFileSync(0, 'utf8') : arg;
      if (!code) fail(usage);
      r = await b.run(host, site, code, { timeout });
    } else if (cmd === 'wait' && arg) {
      r = await b.wait(host, arg, timeout);
    } else fail(usage);
    if (!r.done) fail(`still running after ${timeout} s; check again with: ${me} wait ${site} ${r.id}${opt.host ? ` --host ${opt.host}` : ''}`, 4);
    console.log(show(r.value));
  }

  return main().catch(e => fail(e instanceof TabError ? e.message : e.stack || String(e)));
}
