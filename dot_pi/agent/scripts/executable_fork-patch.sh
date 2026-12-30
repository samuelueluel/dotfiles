#!/usr/bin/env bash
# Rewrite LOCAL-PATCH.diff of a local fork: the changes from the upstream npm
# release to the live fork. Changes nothing else.
#   fork-patch.sh pi-math @monotykamary/pi-math@0.5.18
# To move a fork to a new release: unpack the new release, apply the old
# LOCAL-PATCH.diff to it with `git apply -3` or `git apply --reject`, fix what
# fails, copy the result over the fork, then run this script and the tests.
set -euo pipefail
[[ $# -eq 2 ]] || { sed -n '2,8p' "$0"; exit 2; }
fork=$HOME/.pi/agent/local-packages/$1
[[ -f $fork/package.json ]] || { echo "No fork at $fork" >&2; exit 1; }
work=$(mktemp -d)
cd "$work"
npm pack "$2" --silent --ignore-scripts >/dev/null
tar -xzf ./*.tgz
mv package upstream
cp -r "$fork" local
diff -ruN -x docs -x assets -x node_modules -x LOCAL-PATCH.diff upstream local >raw.diff || [[ $? -eq 1 ]]
sed -E '/^diff -ruN/d; s/^(---|\+\+\+) ([^\t]+)\t.*/\1 \2/' raw.diff >"$fork/LOCAL-PATCH.diff"
echo "$fork/LOCAL-PATCH.diff: $(grep -c '^@@' "$fork/LOCAL-PATCH.diff") changed sections against $2"
