---
type: regex
pattern: '^(?=.*"id":\s*"L005")(?=.*"status":\s*"confirmed)(?=.*"on_tree":\s*true).*$'
flags: m
target: {source: file, path: research/ledger.jsonl}
---
