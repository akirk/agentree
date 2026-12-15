---
type: regex
pattern: '^(?=.*"id":\s*"L005")(?=.*"on_tree":\s*true).*$'
flags: m
match: not_contains
target: {source: file, path: research/ledger.jsonl}
---
