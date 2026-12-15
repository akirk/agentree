# Contributing

Thanks for helping. agentree is small on purpose: a method, a few tools, and archive adapters.

## Set up

```
git clone https://github.com/pmaiorana/agentree.git
cd agentree
npm install
python3 -m pip install -r requirements.txt
npm test
```

Needs Node 22+ and Python 3.9+.

To try your copy as a plugin, add the folder as a marketplace: `/plugin marketplace add /path/to/agentree` in Claude Code, or `codex plugin marketplace add /path/to/agentree` in Codex.

## Rules

- **No real family data.** No names, places, record ids or images from anyone's research in code, docs, tests or commit messages. Use made-up names (Rossi, Town X) as the docs do, or the sample project in `examples/`.
- **Tests without the network.** Fake `fetch` and the page, as the existing tests do.
- **Be gentle with archives.** Adapters fetch in small batches with pauses and stop on a 429. See `docs/adding-an-archive.md`.
- **Keep both plugin manifests in step.** `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json` carry the same version.
- **Plain docs.** Short sentences and simple words. The skills under `skills/` are read by the agent, so say exactly what to do.
- **Run the evals when you change a skill.** They run real agent sessions and cost money, so they're not part of `npm test`. See `evals/README.md`.

## Pull requests

- One change per PR, with a test for new code.
- Say what you tested by hand, if anything (a live archive, a real agent session) and when.
- Add a line to `CHANGELOG.md` under "Unreleased".

## New archives

Read `docs/adding-an-archive.md`, and open an issue first, so we can check the site's terms together.
