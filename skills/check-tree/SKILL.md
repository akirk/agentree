---
name: check-tree
description: Check the family tree file and re-test its recent additions against the standard of proof. Use when the user asks to check, audit or verify the tree, before exporting or publishing GEDCOM, or after a round that added several people.
---

# Check the tree

The standard of proof and the skeptic pass are in the `research-method` skill; the tree format is in its `tree.md`. Read both first. `<plugin>` is the agentree plugin folder, two levels above this file.

1. **Run the checkers:** `node <plugin>/bin/tree.mjs check`, `node <plugin>/bin/checkledger.mjs`, `node <plugin>/bin/checklog.mjs`. Fix what they report.
2. **Match the tree to the ledger.** `tree.mjs check` matches sources to ledger lines by id (`tree.md`). If it says sources have no ledger ids, add them. Then check people: every person on the tree needs at least one source with a ledger id. List any that don't match.
3. **Pick what to re-test.** Ask the user how far back, if they didn't say (in an unattended run, use the default). The default: ledger lines with `on_tree: true` logged since the last check (look for "check-tree" in the log's dated entries).
4. **Skeptic pass on each,** on its crop, as in `research-method`, step 3: birth years from every age, trades, places, parents' names, a same-name search in coverage. Write the result in the line's `skeptic`, with the date.
5. **Decide each:**
   - still passes → leave it;
   - a clear error (wrong date copied, wrong person id) → fix the tree and the ledger line;
   - it no longer meets the standard → a judgement call for the user. Don't take anyone off the tree without asking. In an unattended run, set `needs_user: "judgement"` on the line instead.
6. **Log** a dated entry that starts "check-tree": what was checked, what changed, what waits on the user. Commit.
