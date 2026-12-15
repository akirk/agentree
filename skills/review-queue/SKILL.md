---
name: review-queue
description: Have the user answer questions about genealogy records in the Document Reviewer - unclear readings, judgement calls, finds to check - and apply their answers to the ledger and tree. Use whenever the user needs to look at a record to answer something, in a live session or after an unattended run; when the user asks what's waiting; when `review.mjs wait` ends; or when they say they've answered.
---

# Review the queue

The standard of proof and the judgement-call format are in the `research-method` skill. Read it first. `<plugin>` is the agentree plugin folder, two levels above this file.

In a live session, when you've just parked a question (`research-method`, "Asking the user about a record"), skip steps 1 and 2 and go to step 3.

1. **Report** (after an unattended run). Read the newest file in `research/runs/` (next to the research log) and run `node <plugin>/bin/ledger.mjs queue`. Tell the user, briefly:
   - what landed: people and facts added to the tree, one line each, with the record;
   - why the run stopped, and what's left offline;
   - how many items wait: reviews, judgement calls, readings.
2. **Ask:** go through them now or later. If later, stop here. Judgement calls with no `ask` go in chat (steps 4 and 5); they don't need the image. The rest go in the Document Reviewer, unless the user asks for chat.
3. **Document Reviewer** (for lines with an `ask`, and readings):
   - First run `node <plugin>/bin/review.mjs missing`. The page shows only lines with a complete question. For each line it lists, write or finish its `ask` with `review.mjs ask` (`ledger.md`, "Writing a question"). Run `missing` again until it lists nothing. Commit.
   - Start it in the background: `node <plugin>/bin/review.mjs`. It opens the page in the browser and prints the link; give the user the link too. Start it once per session: if it's already running, tell the user new items are waiting instead. They appear when the user switches back to the page.
   - Then start `node <plugin>/bin/review.mjs wait` in the background, unless one is already running. It ends when the user presses Submit on the page and prints their answers, or when they ask for handwriting examples. Don't ask the user to tell you they've answered.
   - The page shows each item with its record image, the entry's box, a loupe, image adjustments and side-by-side comparison. The user answers there and presses Submit. Answers go to `review-answers.jsonl` next to the ledger.
   - When `wait` ends, apply what it printed. Then start `wait` again while items are left. If you can't run a command in the background, or the user says they've submitted, run `node <plugin>/bin/review.mjs answers` instead: it prints the same.
   - Apply each line as in step 6, in the order printed. Answers picked but not submitted aren't printed; leave them. Apply every review the user answered "no" first, then run `ledger.mjs queue --after ID` for it and tell the user which answers rest on it before applying those.
   - A `note` goes into `skeptic` with the answer. An `unsure` answer keeps `needs_user`; add the note.
   - `choice` answers a line's `ask`: `picked` is one of its choices, `typed` is the user's own words. For a reading, put it in `verbatim` in place of the `[?]` it answers. For a judgement call or a review, decide as the answer says. Then remove `ask` with `needs_user` (or when the review is done).
   - **Handwriting examples.** Each item without examples has a "Find handwriting examples" button. When `wait` prints `ID  handwriting examples wanted`, start `wait` again, then send one reader subagent with `briefs/examples.txt` (in `research-method`), filled from the line's `ask`, image and book. When it's done, check its file has 4 to 8 entries with boxes and run `node <plugin>/bin/review.mjs examples ID FILE`. The page shows them within seconds. If it found none, run `review.mjs examples ID --none`. Tell the user in one line. Don't view the examples in the main session.
   - **Talking it through.** The user often has the page open while chatting with you. When they say "this one", "line 4", "here", or ask about what they're looking at, run `node <plugin>/bin/review.mjs view` first: it says which item they're on, the lines they've lit, the part of the image on screen (`Zoomed to`, fractions), and their image settings. To see what they see, crop that part with `tools/box.py`. Don't ask them which item or where.
   - **Pointing.** To show the user something, run `node <plugin>/bin/review.mjs show [ID] [--lines 3,4] [--box x0,y0,x1,y1] [--examples | --compare | --page] [--say "short note"]`. It goes to the item, lights the lines, zooms to the box with a mark around it, and shows your note on the scan. Use it instead of describing where to look in chat.
   - The user may instead paste an item from the page ("Copy for agent"). Work it out with them, then log the answer as in step 6.
   - Leave the server running while the session goes on; stop it and `wait` at the end. Answers the user hasn't given stay in the queue.
   - Skip steps 4 and 5 for these lines.
4. **In chat, order:**
   1. reviews, oldest first (later finds may rest on earlier ones);
   2. judgement calls on direct ancestors;
   3. judgement calls that would open up the most further searching;
   4. other judgement calls;
   5. readings (quick).
5. **One at a time,** in the "Judgement calls" format: who says what, the test → pass/fail → evidence table, a one-line verdict, then the question. For a review, the question is "does this hold?".
6. **Log each answer** on the ledger line, with the date, in `skeptic`:
   - review holds → `review: "done YYYY-MM-DD"`;
   - review is wrong → take it off the tree, mark the line `rejected` with the reason, and set `review: "done YYYY-MM-DD"`. Then run `ledger.mjs queue --after ID` and move those lines to the front: they rest on it;
   - judgement call decided → remove `needs_user`, then follow "Decide" in `research-method` (confirmed → on the tree; otherwise `lead` or `rejected` with the reason);
   - reading settled → fix `verbatim`, set `reading_by` to include `user`, remove `needs_user`, and redo the skeptic pass if the reading changed anything.
7. **Stop whenever the user wants.** What's left stays in the queue.
8. **Save:** follow `save-research`.
