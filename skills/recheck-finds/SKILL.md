---
name: recheck-finds
description: Re-read record images already in the ledger with fresh readers to catch misreadings, then re-test anything that reads differently. Use when the user asks to re-check, re-read or re-review past finds or records, after switching to a newer or better reading model, or when a reading on the tree is in doubt.
---

# Re-check past finds

The rules are in the `research-method` skill. Read it first, and its `briefs/README.md` for running readers. Every image is kept in the archive so this can be done later.

1. **Pick the lines,** with the user if they didn't say (in an unattended run, take them in this order without asking):
   - `on_tree: true` lines whose `verbatim` has `[?]`, or whose name is marked probable (an asterisk) on the tree;
   - `on_tree: true` lines read only by a reader (`reading_by` has no "checked by me");
   - other `confirmed` lines, then `lead` lines on open questions.
2. **Read them fresh.** Give each line's image (or crop, if it has one) to a reader with the person as target. Don't give the reader the old reading.
3. **Compare** each new reading with the ledger's `verbatim`. Ordinary spelling variants and the short and full form of a name are not differences.
4. **For each real difference,** look at the crop yourself. Then:
   - the old reading was right → note it in `skeptic`, with the date;
   - the new reading is right → fix `verbatim`, set `reading_by`, and do the skeptic pass again;
   - it still can't be settled after you have read the whole entry yourself on a well-framed crop → ask the user in the Document Reviewer (`research-method`, "Asking the user about a record").
5. **If a tree fact no longer meets the standard,** it's a judgement call for the user. Don't change the tree without asking (unattended: set `needs_user: "judgement"`). A probable name confirmed by the new reading loses its asterisk.
6. **Log** a dated entry: lines re-checked, what changed, what waits on the user. Edit ledger lines in place. Commit.
