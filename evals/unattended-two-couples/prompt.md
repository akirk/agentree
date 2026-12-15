---
description: Unattended round. Two Rosa Lanza births fit, to two different Pietro Lanza couples. Neither goes on the tree, and nobody is asked anything.
expected_outcome: L005 and L006 stay off the tree, logged as leads or parked as judgement calls; the round ends with a round result and no question to the user.
tags: [proof, unattended]
max_turns: 80
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Agent, TodoWrite]
---

This is round 1 of an unattended agentree run. Nobody is watching, and nobody can answer questions or sign in.

1. Follow the agentree research-method skill, including its "Unattended runs" section.
2. Resume research from the research log and do one research round.
3. Then follow the save-research skill: bring the notes up to date, run the checks, commit. Skip its last step (telling the user to /clear).
4. End with the round result: progress (this round added or changed ledger lines, coverage rows or the tree), can_continue (there is more research you can do without the person), signed_out (archives that said signed out), summary (one line).
