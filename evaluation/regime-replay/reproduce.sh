#!/bin/sh
set -eu
cd "$(dirname "$0")"
export LC_ALL=C
export PYTHONUTF8=1
export PYTHONDONTWRITEBYTECODE=1
shasum -a 256 -c pre.sha256
shasum -a 256 -c extension.sha256
sed 's@  risk_score.py@  initial/risk_score.py@' first_rules.sha256 | shasum -a 256 -c -
shasum -a 256 -c inputs.sha256 >input_check.log
shasum -a 256 -c rules.sha256
python3 market.py
python3 signals.py
shasum -a 256 -c decisions.sha256
python3 risk_score.py
shasum -a 256 -c initial/episodes.sha256
python3 score.py >score.log
python3 accounts.py >accounts.log
python3 history.py
python3 diagnose.py
python3 joint.py
python3 audit.py >audit.log
python3 build_page.py
shasum -a 256 -c results.sha256
cat audit.log
