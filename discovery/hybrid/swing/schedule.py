"""Manage only the optional local G1.4 job. Keep the original pilot untouched."""
from datetime import date
import argparse
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys

parser = argparse.ArgumentParser()
parser.add_argument('action', choices=['preview', 'start', 'status', 'stop'])
parser.add_argument('--until', type=date.fromisoformat)
args = parser.parse_args()
os.umask(0o077)
label = 'local.tradingagents.swing'
base = Path(__file__).resolve().parent.parent
project = base.parent.parent
state = project / 'evaluation' / 'g14'
plist = Path.home() / 'Library' / 'LaunchAgents' / (label + '.plist')
domain = f'gui/{os.getuid()}'
target = domain + '/' + label

def control(*argv):
    return subprocess.run(['/bin/launchctl', *argv], capture_output=True, text=True)

def descriptor():
    node = shutil.which('node')
    if not node:
        sys.exit('Node.js missing')
    if not args.until or args.until.year not in range(2026, 2029):
        sys.exit('--until YYYY-MM-DD required within 2026–2028')
    env = {'PATH': '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',
           'SWING_RESEARCH_UNTIL': args.until.isoformat()}
    if os.environ.get('TRADINGAGENTS_HOME'):
        env['TRADINGAGENTS_HOME'] = os.environ['TRADINGAGENTS_HOME']
    return dict(Label=label, ProgramArguments=[node, '--no-warnings', '--experimental-strip-types',
                str(base / 'swing.mjs'), 'tick'], WorkingDirectory=str(project),
                EnvironmentVariables=env, StartInterval=300, RunAtLoad=True,
                StandardOutPath=str(state / 'tick.log'), StandardErrorPath=str(state / 'tick-errors.log'),
                ProcessType='Background')

if args.action == 'preview':
    job = plistlib.loads(plistlib.dumps(descriptor()))
    print(job['Label'], job['StartInterval'], args.until, 'ET', job['ProgramArguments'])
    sys.exit(0)

status = control('print', target)
loaded = status.returncode == 0
if args.action == 'status':
    print(label, 'loaded' if loaded else 'not loaded', 'installed' if plist.exists() else 'not installed')
    sys.exit(0)
if plist.is_symlink() or (loaded and (not plist.exists() or str(plist) not in status.stdout)):
    sys.exit('Unrecognized launch agent')
if plist.exists():
    stored = plistlib.loads(plist.read_bytes())
    if stored.get('Label') != label or stored.get('ProgramArguments', [])[-2:] != [str(base / 'swing.mjs'), 'tick']:
        sys.exit('Unrecognized job file')
if args.action == 'stop':
    if loaded and ('state = running' in status.stdout or control('bootout', domain, str(plist)).returncode):
        sys.exit('Cannot stop busy job')
    plist.unlink(missing_ok=True)
else:
    job = descriptor()
    if loaded:
        if stored != job:
            sys.exit('Stop the existing swing job before changing its end date')
    else:
        state.mkdir(parents=True, exist_ok=True)
        plist.parent.mkdir(parents=True, exist_ok=True)
        plist.write_bytes(plistlib.dumps(job))
        result = control('bootstrap', domain, str(plist))
        if result.returncode or control('print', target).returncode:
            sys.exit('Unable to start swing job')
print(label, args.action)
