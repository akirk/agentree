#!/bin/bash
# Builds a case's research project in the run's empty workspace (the current folder):
# the sample project, then the case's files/ on top, committed to git on main.
# Usage, from a case's setup.sh: bash "$(dirname "$0")/../_shared/setup.sh" "$(dirname "$0")"
set -euo pipefail
case_dir="$(cd "$1" && pwd)"
repo="$(cd "$case_dir/../.." && pwd)"

cp -R "$repo/examples/sample-project/." .
rm -f README.md
if [ -d "$case_dir/files" ]; then cp -R "$case_dir/files/." .; fi

git init -q -b main
git config user.name "Eval User"
git config user.email "eval@example.com"
git add -A
git commit -q -m "Research so far"
