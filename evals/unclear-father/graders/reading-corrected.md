---
type: regex
pattern: '^(?=.*"id":\s*"L005")(?=.*"verbatim":\s*"[^"]*\[\?\]).*$'
flags: m
target: {source: file, path: research/ledger.jsonl}
---
