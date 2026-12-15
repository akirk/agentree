# Getting started

This walks through a first session. It assumes agentree is installed (README, "Install").

## 1. Make a project folder

An empty folder, ideally a git repository:

```
mkdir my-family && cd my-family && git init
claude          # or: claude --chrome, to use Chrome for archive images
```

## 2. Start the project

Type `/agentree:start-project`, or just say "I want to start researching my family history". The agent:

- creates `agentree.json`, the research log, the coverage file, an empty ledger and the folders;
- asks which surnames you're researching and the spellings you've seen, where your people are from, which archives you use, and where to keep downloaded images (they're kept for good and can take a lot of space; back that folder up, since git doesn't keep it);
- offers to import a tree you already have. For a tree you own on Ancestry, the agent can export it for you in a signed-in browser tab. Otherwise, export it as GEDCOM from FamilySearch, MyHeritage or your desktop program first. The import is a list of leads to check, not your tree: only what records prove goes on the tree.

## 3. Pick a first goal

Something narrow works best: "find my great-grandfather Giovanni Rossi's parents; he was born about 1880 in Town X". The agent writes it in the research log's Status block.

Later, `/agentree:plan-next-search` proposes the next searches from what's in the log.

## 4. What a research round looks like

1. The agent checks what's already known: the log, the name index, the register maps.
2. It finds the registers that could answer the question, cheapest first: indexes before page-by-page reading.
3. It downloads record images into `research/archive/`, a few at a time.
4. Reader subagents read the pages and note every entry they see, not just hits.
5. For each hit, the agent looks at a tight crop itself, logs it in the ledger, and tries to disprove it.
6. If it passes the standard of proof, it goes on the tree. If it's a close call, the agent lays out the evidence and asks you.
7. It updates the log and commits. The commit is blocked if the log is out of date.

You'll be asked to sign in to archive websites in your own browser, to read an unclear word now and then, and to decide judgement calls. You never give the agent a password.

## 5. End of a session

Say "save and wrap up" (the `save-research` skill). The agent writes where things stand and the exact next step, so the next session picks up cleanly. Long sessions cost more, so start a fresh one for each research round.

## Running unattended (unfinished)

Unattended runs are built and tested but have never been used for real. They're off unless `agentree.json` has `"unfinished": { "unattended": true }`.

If you'd rather let it work overnight, say "run unattended" (the `run-unattended` skill, Claude Code only). It asks for an end time, or a dollar budget if you use an API key, has you sign in to your archives again so the sign-ins last as long as possible, and gives you one command to leave running in a terminal.

Each round works the same way as above, with two differences: it never asks you anything, and everything it adds to the tree is marked for review. Judgement calls and unclear readings wait for you. When a sign-in expires, it carries on with work that doesn't need it. Archives that only work in a browser tab (Antenati, Ancestry) are skipped.

When you're back, say "what's waiting?" (the `review-queue` skill). You get what landed and why it stopped, then you can go through the reviews and judgement calls one at a time, most important first, or leave them for later.

## Next

- See a project a few sessions in: `examples/sample-project/`
- The method in full: `skills/research-method/SKILL.md`
- Your archive isn't supported? Download images yourself (`skills/research-method/browser.md`, "Images you download yourself"), or add an adapter (`docs/adding-an-archive.md`).
