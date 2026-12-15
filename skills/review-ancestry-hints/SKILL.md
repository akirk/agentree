---
name: review-ancestry-hints
description: Work through Ancestry hints (records, photos, other members' trees) for one person or across the whole tree, and log each one as a lead. Use when the user asks to review, go through, sweep or clear Ancestry hints.
---

# Review Ancestry hints

The rules are in the `research-method` skill; the hint steps are in its `ancestry.md`, section "Hints". Read both first. This skill only sets the scope and the end point. `<plugin>` is the agentree plugin folder, two levels above this file.

1. **Check access.** `ancestry` must be turned on in `agentree.json`, and the user signed in to Ancestry: on a Mac in their own Safari, reached with `safari.mjs` (`browser.md`); elsewhere in the browser tab. If not, say what's missing and stop. Unattended runs skip this skill: it needs a browser tab.
2. **Ask the scope, if the user didn't say:**
   - one person (the default: the person the current question is about), or a sweep of the whole tree;
   - which kind: `all`, `record`, `photo`, `tree` or `story`. For a sweep, one kind at a time.
3. **Show the queue.** `hintCounts(tree)`, and how many are already in the ledger (`node <plugin>/bin/ledger.mjs hints`). Tell the user the numbers in one line.
4. **Work the hints** as `ancestry.md` says: skip logged ones, readers read the images, check each hit on its crop, log every hint you look at, score new leads.
5. **Don't save or ignore hints on the site** unless the user asks. Then follow "Saving and ignoring hints" in `ancestry.md`.
6. **Stop** when every hint in scope is logged, or at the session's budget (`research-method`, "Working cheaply"). For a sweep, update the coverage row for that kind.
7. **Report:** hints logged, new leads with their scores, anything confirmed and added to the tree, judgement calls for the user. Then follow the `save-research` skill.
