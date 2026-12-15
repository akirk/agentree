# Security and privacy

## Reporting a problem

Please report security problems privately via GitHub's "Report a vulnerability" (Security tab), not in a public issue.

## What agentree stores, and where

| What | Where | Notes |
|---|---|---|
| FamilySearch session token | `~/.agentree/familysearch-token` (or `archives.familysearch.tokenFile`) | Copied from your own signed-in browser. Never your password. Delete the file to remove it |
| FamilySearch rate-limit block and download lock | `~/.agentree/` | Set `AGENTREE_STATE` to move this folder |
| Claude API key (batch reader only) | `ANTHROPIC_API_KEY`, or a file holding only the key (`~/.anthropic-key`, or `ANTHROPIC_API_KEY_FILE`) | The file keeps the key out of the shell environment, where the agent would see it |
| Research files and record images | Your project folder (`agentree.json` paths) | Nothing is sent anywhere except to the archives you use and, for the batch reader, the Claude API |

agentree never asks for or stores archive passwords. Sign in in your own browser.

## Living people

Family trees name living people. The tree file marks anyone born in the last 100 years with no death as living, and GEDCOM output gives them only a name, sex and family links: no dates, places or records (`skills/research-method/tree.md`). Check this before publishing a tree. Keep your research folder private if it holds living people's records.
