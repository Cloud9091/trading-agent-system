"""Speak MCP over a separate stdio process, with no model, credentials or browser."""

import json
import subprocess
import sys


def run():
    proc = subprocess.Popen(
        [
            sys.executable,
            "-B",
            "mcp_server.py",
            "--start",
            "2025-01-16",
            "--at",
            "2025-01-29T13:59:59-05:00",
            "--track",
            "dated",
        ],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )

    def send(method, params, notify=False):
        data = {"jsonrpc": "2.0", "method": method, "params": params}
        if not notify:
            data["id"] = 1
        print(json.dumps(data), file=proc.stdin, flush=True)
        if not notify:
            return json.loads(proc.stdout.readline())

    def ask(op, **args):
        response = send("tools/call", {"name": "archive_" + op, "arguments": args})
        return json.loads(response["result"]["content"][0]["text"])

    try:
        assert (
            send(
                "initialize",
                {
                    "protocolVersion": "2025-06-18",
                    "capabilities": {},
                    "clientInfo": {"name": "offline-test", "version": "1"},
                },
            )["result"]["protocolVersion"]
            == "2025-06-18"
        )
        send("notifications/initialized", {}, True)
        assert len(send("tools/list", {})["result"]["tools"]) == 7
        assert ask("scan")["hits"]
        hits = ask("search", q="deepseek")["hits"]
        assert hits and ask("latest", source="gkg")["hits"]
        assert ask("read", id=hits[0]["id"])["document"]["headline"] == hits[0]["headline"]
        assert "same_path" in ask("follow", id=hits[0]["id"])
        assert not ask("timeline", q="FOMC statement", source="fed")["hits"]
        assert ask("agenda")["tentative"][0]["statement"].startswith("2025-01-29T14:00")
        for name, args in [
            ("advance", {}),
            ("read", {"id": "x", "track": "leads"}),
            ("search", {"q": "event", "op": "advance"}),
            ("search", {"q": "a", "at": "2027-01-01"}),
            ("read", {"url": "https://example.org"}),
        ]:
            assert "error" in send("tools/call", {"name": "archive_" + name, "arguments": args})
        print("MCP stdio: initialize, 7 tools, fixed time, 5 rejected operations OK")
    finally:
        proc.stdin.close()
        assert proc.wait(timeout=20) == 0


if __name__ == "__main__":
    run()
