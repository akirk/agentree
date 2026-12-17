# agentree

Agent harness for genealogy research, shipped as a Claude Code and Codex plugin. Start with `README.md`; the method the agent follows is `skills/research-method/SKILL.md`.

## Rules
- No real family data anywhere: no names, places, record ids or images from anyone's research in code, docs, tests or commit messages. Use made-up names (Rossi, Town X) or `examples/sample-project/`. The one exception is `examples/demo-tree/`: the Roosevelts, public historical figures, from Wikidata.
- Tests run without the network: fake `fetch` and the page, as the existing tests do. `npm test` must pass.
- Archive adapters fetch in small batches with pauses and stop on a 429 (`docs/adding-an-archive.md`).
- Keep the version in `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json` the same.
- Skills under `skills/` are read by the agent: short, plain sentences that say exactly what to do.
- Add a line to `CHANGELOG.md` under "Unreleased" for each user-facing change.
