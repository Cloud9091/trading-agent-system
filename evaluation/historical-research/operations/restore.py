"""Clock-balanced news captures and hash-sampled company announcements. No outcomes."""
from sample import HERE,schedule
import os,datetime as dt,gzip,re,hashlib,json,sys,csv,zlib
os.chdir(HERE.parent)
import warc,primary
from stage import ET
base=HERE/'data/v2/sources'
base.mkdir(exist_ok=True,parents=True)
days=set()
for k in 'AB':
    s=schedule(k)
    days.update(s['mid'])
    days.update(str(dt.date.fromisoformat(s['sessions'][0])-dt.timedelta(days=i)) for i in range(1,8))
def captures():
    selected={}
    for f in warc.ROOT.glob('*.list.gz'):
        for url in gzip.open(f,'rt'):
            url=url.strip()
            m=re.fullmatch(r'crawl-data/CC-NEWS/\d+/\d+/CC-NEWS-(\d{14})-\d+\.warc\.gz',url)
            if not m:continue
            d=dt.datetime.strptime(m[1],'%Y%m%d%H%M%S').replace(tzinfo=dt.UTC).astimezone(ET)
            day=str(d.date())
            if day in days:selected.setdefault(day,[]).append((d.hour*60+d.minute,url))
    for day in sorted(selected):
        seen=set()
        for h in [3,8,14,20]:
            out=base/f'cc-{day}-{h}.gz'
            path=min((abs(t-h*60),url) for t,url in selected[day] if url not in seen)[1]
            seen.add(path)
            if out.exists():continue
            try:
                rows=list(warc.records(warc.get(path,8*2**20)))
                out.write_bytes(gzip.compress(json.dumps([path,rows]).encode()))
                print(day,h,len(rows),flush=True)
            except (ValueError,zlib.error) as e:
                print(day,h,'miss',str(e)[:45],flush=True)
def releases():
    grouped={d:{} for d in days}
    for f in sorted((primary.AUD/'pr').glob('*.csv.gz')):
        for url,mod,_ in csv.reader(gzip.open(f,'rt')):
            if not mod or not re.fullmatch(r'https://www\.prnewswire\.com/news-releases/[a-zA-Z0-9_-]+\.html',url):continue
            day=str(dt.datetime.fromisoformat(mod).astimezone(ET).date())
            if day in grouped:grouped[day][url]=mod
    primary.ROOT=base
    for d,items in sorted(grouped.items()):
        for i,url in enumerate(sorted(items,key=lambda x:hashlib.sha256(('ab2'+x).encode()).digest())[:6]):
            print(d,i,primary.get('wire-'+d+'-'+str(i),url,items[url],''),flush=True)
if __name__=='__main__':{'news':captures,'release':releases}[sys.argv[1]]()
