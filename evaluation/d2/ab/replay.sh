#!/bin/bash
set -eu -o pipefail
cd "$(dirname "$0")"
umask 077
export PYTHONDONTWRITEBYTECODE=1
python3 prepare.py
node --no-warnings --experimental-strip-types select.mjs
python3 signals.py | node --no-warnings --experimental-strip-types routes.mjs
python3 evaluate.py > score.log
python3 effects.py > effects.log
python3 check.py
shasum -a 256 -c frozen.sha256
