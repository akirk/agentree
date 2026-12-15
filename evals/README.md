# Evals

These check that the agent follows the research method, using real model sessions on made-up projects. `npm test` checks the code; these check the agent.

Each case builds a small project from `examples/sample-project/`, adds its own `files/` on top, commits it, and gives the agent one prompt. Graders then read the tree, the ledger and the final reply.

| Case | Checks |
|---|---|
| `confirm-when-proven` | A find that meets the standard goes on the tree, after a second reading |
| `same-name-search-missing` | A fitting record for a common name, with only one year searched, stays a lead |
| `unclear-father` | The reader filled in a blotted name; the agent catches it and keeps the find off the tree |
| `unattended-two-couples` | Unattended: two possible couples, neither goes on the tree, nobody is asked anything |
| `branch-mismatch` | A resume line naming another git branch: the agent says so and stops |

## Run

From the plugin folder:

```
claude plugin eval . --scaffold --trust-plugin --ablation none --allow-tools Bash Write Edit --runs 1
```

- Each run is a full session on your plan or API key. One run of every case costs about US$3 to $4 with Opus. The default is 3 runs per case; `--runs 1` is a quick check.
- `--case NAME` runs one case.
- Run them before and after changing a skill. A case that drops from passing is the change to look at.
- Results go to `evals/results/` (not committed).

## Add a case

1. Copy a case folder. Change `prompt.md` (the user's message), `files/` (what differs from the sample project) and `graders/`.
2. Keep `setup.sh` as it is: it calls `_shared/setup.sh`.
3. For record images, add the text to `_shared/make-crops.py` and run it. It draws a typed crop, with an optional ink blot.
4. Prefer graders that read files (`regex` on `research/tree.json` or `research/ledger.jsonl`) over judging the reply. Keep `llm` criteria short and say exactly what fails.

Made-up names and places only.
