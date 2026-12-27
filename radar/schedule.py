"""Install the local, per-user macOS job. No credentials go into the plist."""
import os
import plistlib
import shutil
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parent
label = "local.tradingagents.radar"
domain = f"gui/{os.getuid()}"
path = Path.home() / "Library" / "LaunchAgents" / f"{label}.plist"
mode = sys.argv[1] if len(sys.argv) == 2 else ""
if mode != "preview":
    sys.exit("Development preview only")
if mode not in {"daily", "daily-pages", "weekly-ai", "off", "preview"}:
    sys.exit("daily | daily-pages | weekly-ai | off | preview")
node = shutil.which("node")
if not node:
    sys.exit("node missing")
args = [node, "--no-warnings", str(root / "run.mjs"), "scheduled", "rotation"]
if mode == "daily-pages":
    args.append("--pages")
if mode == "weekly-ai":
    args.append("--ai")
job = dict(Label=label, ProgramArguments=args, WorkingDirectory=str(root.parent),
           StartCalendarInterval=[dict(Weekday=i, Hour=8, Minute=15) for i in range(2, 7)],
           StandardOutPath=str(root / "state" / "schedule.log"),
           StandardErrorPath=str(root / "state" / "schedule-error.log"),
           ProcessType="Background")
if mode == "preview":
    sys.stdout.buffer.write(plistlib.dumps(job))
    sys.exit()
if path.exists() and str(root / "run.mjs") not in plistlib.loads(path.read_bytes())["ProgramArguments"]:
    sys.exit("Label already owned by another job")
def ctl(*parts, **kw):
    return subprocess.run(["/bin/launchctl", *parts], **kw)
if ctl("print", f"{domain}/{label}", capture_output=True).returncode == 0:
    if not path.exists():
        sys.exit("Unknown existing job")
    ctl("bootout", domain, str(path), check=True)
if mode == "off":
    path.unlink(missing_ok=True)
else:
    path.parent.mkdir(parents=True, exist_ok=True)
    (root / "state").mkdir(exist_ok=True)
    path.write_bytes(plistlib.dumps(job))
    ctl("bootstrap", domain, str(path), check=True)
    ctl("print", f"{domain}/{label}", check=True, capture_output=True)
print(mode, path)
