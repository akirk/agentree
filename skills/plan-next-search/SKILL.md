---
name: plan-next-search
description: Propose the next genealogy searches from the research log, coverage and register maps, ranked cheapest first. Use when the user asks what to search next, what to work on, where a line stands, or wants a plan for the next research round.
---

# Plan the next search

The rules are in the `research-method` skill ("Research order" and "Working cheaply"). Read it first. This skill proposes; it doesn't search. `<plugin>` is the agentree plugin folder, two levels above this file.

1. **Read the state.** The research log's Status block, priorities, open questions and frontier table, then the last dated entry (`research-method`, "Start of a session").
2. **For each open question on a direct line** (then other confirmed relatives), find what's left:
   - search the name index for the surname: `node <plugin>/bin/names.mjs search SURNAME --given NAME`. Its "On the tree" lines show who already has a card; don't plan a search for what the tree already has;
   - check the coverage file for registers and years already read, and its "Not online" list;
   - check the register maps for registers that could answer it and aren't read yet (`registers.md`);
   - check the coverage file for a "Web / secondary" row for the person. If there is none, a web and secondary search is a candidate (`research-method`, "Research order").
3. **Pick up to three searches.** Rank them by cost per confirmed person: name index → web and secondary search → archive search index → the volume's own index → page-by-page reading. Use the lead scores in the ledger and log where there are any (`ancestry.md`, "Scoring a lead"). With `bulk` priority, put bulk tasks first (`research-method`, "Research order").
4. **Show them to the user** as a table: question, register or archive, years, method, rough number of images, what it could prove. Add one line for any line that is finished (nothing left online can add anyone).
5. **Wait for the user to pick.** Then write the choice as the exact next step in the Status block, commit, and follow `research-method` for the round. If the user already said to go ahead, or this is an unattended run, start with the first one.
