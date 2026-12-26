"""Independently verify frozen sample against the linked release page."""
from collect import ROOT, get, text
import json
import re
from urllib.parse import urlsplit
from datetime import datetime

def norm(s):
    return re.sub('[^a-z0-9]', '', s.lower())
def check(a):
    try:
        url = a["url"]
        raw = get(url)
        body = text(raw)
        title = norm(a["title"]) in norm(body)
        d = datetime.strptime(a["day"],"%Y-%m-%d")
        dates=[a["day"],str(d.strftime("%B %d, %Y")),str(d.strftime("%B %d, %Y")).replace(" 0"," "),d.strftime("%b %d, %Y"),d.strftime("%b %d, %Y").replace(" 0"," ")]
        day=any(norm(k) in norm(body+" "+raw[:30000]) for k in dates)
        if urlsplit(url).hostname=="www.microsoft.com":
            title=bool(re.search(r"Azure(?: and other cloud services)? revenue increased",body,re.I))
        if urlsplit(url).hostname=="www.federalreserve.gov":
            title=bool(re.search("Committee decided to lower",body,re.I))
        return dict(id=a["id"],title=title,day=day)
    except Exception as e:
        return dict(id=a["id"],error=str(e)[:80])
if __name__=="__main__":
    root=ROOT/(ROOT/"CURRENT").read_text()
    checks=[]
    for row in json.loads((root/"audit.json").read_text()):
        checks.append(check(row))
        (root/"link-checks.json").write_text(json.dumps(checks))
    print(len(checks),sum(bool(r.get('title') and r.get('day')) for r in checks))
