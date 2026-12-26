"""Optional close +45 sensitivity only. A previously inspected example is in this window."""

from pathlib import Path

from windows import choose, fetch, g

if __name__ == "__main__":
    g.ROOT = Path("data/after")
    g.ROOT.mkdir(parents=True, exist_ok=True)
    for stamp in choose([(16, 45)]):
        print(*fetch(stamp), flush=True)
