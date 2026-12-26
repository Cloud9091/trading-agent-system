#!/bin/sh
set -eu
cd "$(dirname "$0")"
for file in plan.sha256 rules.sha256 secondary.sha256 extensions.sha256 inputs.sha256; do shasum -a 256 -c "$file"; done
python3 run.py
python3 run.py 2025-05-30
python3 semantic.py
python3 broker.py
python3 evaluate.py > scoring.log
python3 previous.py
python3 slow.py
python3 demand.py
python3 explain.py
python3 audit.py > audit.log
python3 page.py
shasum -a 256 -c outputs.sha256
