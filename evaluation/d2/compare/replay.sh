#!/bin/bash
set -eu -o pipefail
cd "$(dirname "$0")"
umask 077
export PYTHONDONTWRITEBYTECODE=1
python3 stream.py | node --no-warnings --experimental-strip-types run.mjs
node --no-warnings --experimental-strip-types pairs.mjs
python3 score.py
python3 usage.py
