"""Install one independent, user-level Pages publisher. One short summary call per finished round, no credentials in the job."""
from pathlib import Path
import os
import plistlib
import subprocess
import sys

root = Path(__file__).resolve().parent.parent
folder = root / 'evaluation/research-dashboard'
label = 'local.tradingagents.research.pages'
domain = f'gui/{os.getuid()}'
target = f'{domain}/{label}'
plist = Path.home() / 'Library/LaunchAgents' / (label + '.plist')
entry = str(root / 'research-dashboard/main.mjs')
job = dict(Label=label, WorkingDirectory=str(root),
           ProgramArguments=['/opt/homebrew/bin/node', '--no-warnings', entry, 'sync'],
           EnvironmentVariables={'PATH':'/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin','RESEARCH_JOB':'pages'},
           RunAtLoad=True, StartInterval=300, ProcessType='Background', LowPriorityIO=True,
           StandardOutPath=str(folder/'sync.log'), StandardErrorPath=str(folder/'sync.log'))
def ctl(*args,check=True):
    return subprocess.run(['/bin/launchctl',*args],check=check,capture_output=True,text=True)

if __name__ == '__main__':
    os.umask(0o077)
    action = sys.argv[1] if len(sys.argv)==2 else 'status'
    if action=='status':
        print('installed',plist.exists(),'loaded',ctl('print',target,check=False).returncode==0)
    elif action in ('install','remove'):
        if plist.is_symlink() or (plist.exists() and entry not in plistlib.loads(plist.read_bytes()).get('ProgramArguments',[])):
            sys.exit('Unexpected job file')
        if action=='install':
            folder.mkdir(parents=True,exist_ok=True)
            if not (folder/'published').exists(): sys.exit('Publish and verify the first build before enabling automatic publication')
            if not (root/'research-dashboard/main.mjs').is_file(): sys.exit('Missing publisher')
            if not plist.exists():
                with plist.open('xb') as f: plistlib.dump(job,f)
            elif plistlib.loads(plist.read_bytes())!=job: sys.exit('Existing setup differs')
            if ctl('print',target,check=False).returncode: ctl('bootstrap',domain,str(plist))
            print('scheduled',label,'300 seconds')
        elif plist.exists():
            if ctl('print',target,check=False).returncode==0: ctl('bootout',target)
            plist.unlink()
    else:
        sys.exit('install | status | remove')
