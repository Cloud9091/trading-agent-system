"""Collect limited public announcement metadata. No credentials, model or prices."""
from pathlib import Path
import datetime as dt
import hashlib
import html
import json
import os
import re
import subprocess
import time
from urllib.parse import urljoin, urlsplit
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1] / "evaluation/g1"
START = "2025-11-01"
TZ = ZoneInfo("America/New_York")
TODAY = dt.datetime.now(TZ).date()
END = (TODAY - dt.timedelta(days=1)).isoformat()
HOSTS = {"nvidianews.nvidia.com", "www.nasa.gov", "www.microsoft.com", "www.federalreserve.gov"}
rows, gaps = {}, []
def text(s):
    return " ".join(html.unescape(re.sub(r"<[^>]*>", " ", s)).split())

def get(url):
    if urlsplit(url).hostname not in HOSTS or urlsplit(url).scheme != "https":
        raise ValueError("unapproved public feed")
    time.sleep(0.4)
    raw = subprocess.run(["curl","-q","--proto","=https","--max-time","18","--retry","1","--fail","-sS",url],capture_output=True)
    if raw.returncode or not raw.stdout:
        raise ValueError("HTTP "+str(raw.returncode))
    return raw.stdout.decode("utf-8-sig")

def add(source,day,url,title,body,instant=None,modified=None):
    if not START <= day <= END or not title or not url.startswith("https://"):
        return
    summary=" ".join(text(body).split()[:22])
    title=text(title)
    key=hashlib.sha256(url.encode()).hexdigest()[:24]
    rows.setdefault(key,dict(id=key,source=source,day=day,url=url,title=title,availableDay=max(day,modified or day),summary=summary,instant=instant,
        digest=hashlib.sha256((title+" "+text(body)).encode()).hexdigest(),observed=dt.datetime.now(dt.timezone.utc).isoformat()))
def nvidia():
    seen=set()
    for page in range(1,81):
        url=f"https://nvidianews.nvidia.com/news?page={page}"
        page_html=get(url)
        items=re.findall(r'index-item-text-info-date">([^<]+)</span>.*?index-item-text-title">\s*<a href="([^"]+)"[^>]*>(.*?)</a>.*?index-item-text-description">(.*?)</div>',page_html,re.S)
        if len(items)!=page_html.count('index-item-text-info-date"'):gaps.append("archive excerpts incomplete "+str(page))
        if not items or items[0][1] in seen:
            raise ValueError(f"page {page} invalid or duplicate")
        seen.add(items[0][1])
        for date,link,title,desc in items:
            day=dt.datetime.strptime(text(date),"%B %d, %Y").date().isoformat()
            if link.startswith('/news/') or link.startswith('https://nvidianews.nvidia.com/news/'):
                add("nvidia",day,urljoin(url,link),title,desc)
        if page%10==0: print("NVIDIA", page,day,len(rows),flush=True)
        if day<START:return
    raise ValueError("page limit")
def nasa():
    for page in range(1,20):
        url=f"https://www.nasa.gov/wp-json/wp/v2/press-release?per_page=50&page={page}&after={START}T00:00:00&_fields=date_gmt,modified_gmt,link,title,excerpt"
        items=json.loads(get(url))
        for x in items:
            ts=dt.datetime.fromisoformat(x["date_gmt"]+"+00:00")
            add("nasa",ts.astimezone(TZ).date().isoformat(),x["link"],x["title"]["rendered"],x["excerpt"]["rendered"],ts.isoformat(),dt.datetime.fromisoformat(x["modified_gmt"]+"+00:00").astimezone(TZ).date().isoformat())
        if len(items)<50:return
    raise ValueError("page limit")
def fed():
    cal=get("https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm")
    for date in sorted(set(re.findall(r'/newsevents/pressreleases/monetary(\d{8})a\.htm',cal))):
        day=dt.datetime.strptime(date,"%Y%m%d").date().isoformat()
        if not START<=day<=END: continue
        url=f"https://www.federalreserve.gov/newsevents/pressreleases/monetary{date}a.htm"
        line=re.search(r'Committee decided to [^.]+target range for the federal funds rate[^.]+',text(get(url)),re.I)
        if not line:gaps.append("fed "+day)
        else:add("fed",day,url,"FOMC statement "+day,line.group())
def microsoft():
    for y,q in [(y,q) for y in range(2026,TODAY.year+2) for q in range(1,5) if START <= dt.date(y-1 if q==1 else y, (10,1,4,7)[q-1], 1).isoformat() <= END]:
        url=f"https://www.microsoft.com/en-us/investor/earnings/fy-{y}-q{q}/press-release-webcast"
        body=text(get(url))
        date=re.search(r'REDMOND, Wash. . (\w+ \d{1,2}, 20\d\d)',body,re.I)
        line=re.search(r'Azure and other cloud services revenue (?:increased|decreased) [\d.]+%',body,re.I)
        if not line:line=re.search(r"(?:Microsoft Cloud|Azure|Intelligent Cloud)[^.%]{0,65}?(?:grew|increased|decreased|up) [\d.]+%",body,re.I)
        if not date or not line:gaps.append("microsoft "+url)
        else:add("microsoft",dt.datetime.strptime(date[1],"%B %d, %Y").date().isoformat(),url,f"Microsoft earnings FY{y} Q{q}",line.group())
if __name__=="__main__":
    os.umask(0o077)
    ROOT.mkdir(parents=True,exist_ok=True)
    if os.getenv("G1_REFRESH")=="nasa":
        existing=json.loads((ROOT/"sources.json").read_text())
        rows.update({r["id"]:r for r in existing["rows"] if r["source"] not in {"nasa","microsoft"}})
        gaps.extend(g for g in existing["gaps"] if not g.startswith(("nasa","microsoft")))
        feeds=[nasa,microsoft]
    else:feeds=[nasa,microsoft,fed,nvidia]
    for fetch in feeds:
        try:fetch()
        except (ValueError,KeyError,IndexError) as e:gaps.append(fetch.__name__+" "+str(e)[:150])
        print(fetch.__name__,len(rows),gaps,flush=True)
    if not rows:raise ValueError("no input")
    out=dict(start=START,end=END,gaps=gaps,rows=sorted(rows.values(),key=lambda r:(r["day"],r["id"])))
    target=ROOT/"sources.json"
    tmp=target.with_suffix(".tmp")
    tmp.write_text(json.dumps(out,ensure_ascii=False))
    tmp.replace(target)
