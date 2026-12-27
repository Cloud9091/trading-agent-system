"""Manage the two per-user, private pilot jobs. No secrets or account settings in plists."""
from datetime import date, timedelta
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys

base = Path(__file__).resolve().parent
project = base.parent.parent
state = project / "evaluation" / "g15" / "compatible"
home = Path.home() / "Library" / "LaunchAgents"
domain = f"gui/{os.getuid()}"
node = shutil.which("node")
mode = sys.argv[1] if len(sys.argv) == 2 else None
if mode != "preview":
    sys.exit("Development preview only")
if mode not in ("preview", "start", "status", "stop"):
    sys.exit("preview | start | status | stop")
if not node and mode == "start":
    sys.exit("node missing")
os.umask(0o077)


def control(*args):
    return subprocess.run(["/bin/launchctl", *args], capture_output=True, text=True)


def calendar(step):
    # Local calendar wakeups during the pilot only. The worker enforces year and ET windows.
    first = date(2026, 12, 23)
    last = date(2027, 1, 8)
    dates = [first + timedelta(days=i) for i in range((last-first).days+1)]
    return [dict(Month=d.month, Day=d.day, Minute=m) for d in dates for m in range(0, 60, step)]


def manage(lane):
    label = "local.tradingagents.pilot." + lane
    path = home / (label + ".plist")
    args = [node, "--no-warnings", "--experimental-strip-types", str(base/"trial.mjs"), lane]
    job = dict(Label=label, ProgramArguments=args, WorkingDirectory=str(project),
               EnvironmentVariables={"TRADING_PILOT_JOB": label, "PATH": "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"},
               RunAtLoad=True, StartInterval=60, StartCalendarInterval=calendar(5 if lane=="pulse" else 15),
               StandardOutPath=str(state/(lane+".log")), StandardErrorPath=str(state/(lane+"-error.log")),
               ProcessType="Background")
    if mode == "preview":
        print(label, args, len(job["StartCalendarInterval"]))
        return
    target = domain + "/" + label
    status = control("print", target)
    loaded = status.returncode == 0
    if mode == "status":
        print(label, "loaded" if loaded else "not loaded", "installed" if path.exists() else "absent")
        for line in status.stdout.splitlines():
            if line.strip().startswith(("state =", "runs =", "last exit code =")):
                print(line.strip())
        return
    if path.exists() and plistlib.loads(path.read_bytes()).get("ProgramArguments", [])[1:] != args[1:]:
        sys.exit("Different job at " + str(path))
    if loaded and (not path.exists() or str(path) not in status.stdout):
        sys.exit("Unrecognized loaded job " + label)
    if mode == "start" and loaded and plistlib.loads(path.read_bytes()) != job:
        if "state = running" in status.stdout or control("bootout", domain, str(path)).returncode:
            sys.exit("Cannot refresh busy pilot " + label)
        loaded = False
    if mode=="stop":
        if loaded and control("bootout", domain, str(path)).returncode:
            sys.exit("Unable to stop " + label)
        path.unlink(missing_ok=True)
    elif not loaded:
        home.mkdir(parents=True, exist_ok=True)
        state.mkdir(parents=True, exist_ok=True)
        path.write_bytes(plistlib.dumps(job))
        result = control("bootstrap", domain, str(path))
        if result.returncode:
            sys.exit(result.stderr)
        if control("print",target).returncode:
            sys.exit("Cannot verify " + label)
    print(mode, label)


for name in ("pulse","research"):
    manage(name)
