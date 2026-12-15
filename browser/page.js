// agentree in-page helpers. Paste this whole file as ONE evaluate-JavaScript call in a tab on the
// archive's own site (signed in if the site needs it). Site adapters (browser/<site>.js) build on it.
// Re-paste after the tab navigates or reloads: page globals don't survive.
//
// window.agentree:
//   save(name, blob)            hand a blob to the browser as a download named `name`
//   fetchT(url, opts, ms)       fetch with a timeout (default 90 s)
//   get(name, url, opts)        fetch url and save it as name; returns "name:ok" or "name:<error>"
//   start(tasks, pauseMs)       run async tasks one at a time in the background; each returns a status string
//   wait(ms)                    wait (default 20 s) then report progress; call again until it says DONE
//   progress()                  the same report, without waiting
// Keep the tab ACTIVE while a batch runs (Safari stalls loops in a background tab), and keep each
// evaluate call short (about 25 s): start() returns at once, then call wait() repeatedly.
(() => {
  const A = {};
  A.save = (name, blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  A.fetchT = async (url, opts = {}, ms = 90000) => {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), ms);
    try { return await fetch(url, { ...opts, signal: ac.signal }); } finally { clearTimeout(t); }
  };
  A.get = async (name, url, opts = {}) => {
    try {
      const r = await A.fetchT(url, opts);
      if (!r.ok) return `${name}:${r.status}`;
      A.save(name, await r.blob());
      return `${name}:ok`;
    } catch (e) {
      return `${name}:${e.name === 'AbortError' ? 'timeout' : e.name}`;
    }
  };
  A.prog = [];
  A.running = false;
  A.start = (tasks, pauseMs = 0) => {
    if (A.running) return 'busy: a batch is still running (call wait())';
    A.prog = [];
    A.running = true;
    (async () => {
      try {
        for (let i = 0; i < tasks.length; i++) {
          let s;
          try { s = await tasks[i](); } catch (e) { s = `task ${i + 1}:${e.name}`; }
          A.prog.push(String(s));
          if (/:429$/.test(s)) { A.prog.push('STOPPED: 429 (too many requests)'); break; }
          if (pauseMs && i < tasks.length - 1) await new Promise(r => setTimeout(r, pauseMs));
        }
      } finally {
        A.prog.push('DONE');
        A.running = false;
      }
    })();
    return `started ${tasks.length}`;
  };
  A.progress = () => {
    const bad = A.prog.filter(x => !/:ok$/.test(x) && x !== 'DONE');
    const n = A.prog.filter(x => x !== 'DONE' && !x.startsWith('STOPPED')).length;
    return `${n} done${A.prog.includes('DONE') ? ' DONE' : ''}${bad.length ? ` | problems: ${bad.join(' ')}` : ''}`;
  };
  A.wait = async (ms = 20000) => {
    const end = Date.now() + ms;
    while (Date.now() < end && A.running) await new Promise(r => setTimeout(r, 500));
    return A.progress();
  };
  window.agentree = A;
})();
return 'agentree page helpers ready'; // the browser tool runs this file as a function body
