---
name: run-unattended
description: (Unfinished, off by default.) Set up and start an unattended genealogy research run that goes round after round with nobody watching, until a time or money limit. Use when the user wants to let the research run overnight or on its own, "set it loose", or run until done.
---

# Start an unattended run

The run uses `bin/autorun.mjs`. Each round is a fresh session that follows `research-method` ("Unattended runs"): same standard of proof, nothing asked, every question parked for later, every tree addition marked for review. `<plugin>` is the agentree plugin folder, two levels above this file.

Unattended runs work with Claude Code only for now. In Codex, say so and stop.

Unattended runs are unfinished: built and tested, but never used for real. They are off unless `agentree.json` has `"unfinished": { "unattended": true }`. If it doesn't, tell the user this in one line and ask whether to turn it on. Turn it on only if they say yes. Otherwise stop.

1. **Check the project.** It must be a git repository, and `git status --short` must show no uncommitted research files. If there are, follow `save-research` first.
2. **Check there's work to do.** Read the Status block. If the frontier is finished and only judgement calls are left, say so and offer `review-queue` instead.
3. **Ask, briefly:**
   - How are sessions paid for: a Claude plan (Pro, Max, Team) or an API key? This is `--billing plan` or `--billing api`.
   - When should it stop? An end time (`07:00`, `8h`, or a date and time). Required on a plan.
   - With an API key: a dollar budget. Required. The cost is Claude Code's own estimate, not the bill.
4. **Refresh every sign-in the run needs, now, even ones that still work.** Each then lasts as long as possible. For each turned-on archive:
   - **FamilySearch:** ask the user to sign in again at familysearch.org, save the token (`familysearch.md`, "Sign-in"), then test it with one `familysearch.mjs info ARK` on an image from the register maps. Sessions last a few hours. On a Mac, suggest the Safari setup: the run can then refresh the token from Safari by itself while Safari stays signed in.
   - **Antenati, Ancestry and other browser archives:** the run skips them. Say so in one line.
5. **Tell the user what to expect,** in a few lines: when it stops; that it keeps going on other work when a sign-in expires; that judgement calls and unclear readings wait for them; that everything it adds to the tree is marked for review.
6. **Give the command** to paste into a terminal where Claude Code is signed in:

   ```
   node "<plugin>/bin/autorun.mjs" --billing plan --until 07:00 --project "<project folder>"
   ```

   or `--billing api --budget 20` (add `--until` too if they want an end time). Fill in the real paths and their limits. Leave the terminal open and the computer plugged in; on a Mac the run keeps it awake. Ctrl-C stops it once the current round has saved its work; Ctrl-C twice stops it at once (then run `save-research` in a normal session).
7. **Afterwards:** each round's line and the stop reason are in `research/runs/` (next to the research log). Start a normal session and use `review-queue` to go through what waits.
