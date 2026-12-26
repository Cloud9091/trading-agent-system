#!/bin/sh
set -eu
cd "$(dirname "$0")"
shasum -a 256 -c inputs.sha256
python3 sample.py
python3 build.py
python3 -I decision.py < packets.jsonl >decisions.jsonl
python3 testbook.py >checks.log
python3 audit.py >audit.log
python3 resilience.py >resilience.log
python3 company.py
python3 render.py
shasum -a 256 -c final.sha256
