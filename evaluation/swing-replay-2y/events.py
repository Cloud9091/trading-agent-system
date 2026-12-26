import datetime as dt,calendar,sqlite3,csv,json,re,html,sys,collections,os
from zoneinfo import ZoneInfo
from pathlib import Path
from urllib.parse import urljoin
et=ZoneInfo('America/New_York')
START='2024-12-25'; END='2026-12-24'
def clean(x):return ' '.join(html.unescape(re.sub(r'<[^>]*>',' ',x)).split())
def days():
 a=dt.date.fromisoformat(START)
 while a.isoformat()<=END:
  yield a.isoformat()
  a+=dt.timedelta(days=1)
def add(d,kind,sym,tag,title,ref,use=0):
 if '2024-08-01'<=d<=END:
  db.execute('insert or ignore into event values(?,?,?,?,?,?,?)',(d,kind,sym,tag,title[:320],ref,use))
def world():
 for p in sorted(Path('raw').glob('wiki-*')):
  txt=p.read_text()
  units=re.split(r'id="(\d{4}_[A-Za-z]+_\d{1,2})" class="current-events-main vevent"',txt)
  for label,unit in zip(units[1::2],units[2::2]):
   day=dt.datetime.strptime(label,'%Y_%B_%d').date().isoformat()
   if not START<=day<=END:continue
   url='https://en.wikipedia.org/wiki/Portal:Current_events/'+p.name[5:]+'#'+label
   if 'current-events-content description' not in unit:continue
   unit=unit.split('current-events-content description',1)[1].split('<!--',1)[0].split('<div class="navbox',1)[0].split('class="current-events-more')[0].split('</div>')[0]
   cat='World'
   for x in re.finditer(r'<p><b>(.*?)</b></p>|<li[^>]*>((?:(?!<li|</li>).)*)</li>',unit,re.S):
    if x[1]:cat=clean(x[1]);continue
    raw=x[2];s=clean(raw)
    ext=re.findall(r'href="(https?://[^"]+)"[^>]*class="external',raw)
    if len(s)<26 or not ext:continue
    # Only short topic descriptors and source links in the local replay database.
    title=' · '.join(dict.fromkeys(clean(z) for z in re.findall(r'<a [^>]*rel="mw:WikiLink"[^>]*>(.*?)</a>',raw,re.S)))[:110]
    add(day,'world','',cat,title or cat,html.unescape(ext[0])+' '+url)
def macro():
 for p in sorted(Path('raw').glob('cal-*')):
  tag=p.name[4:];date=dt.datetime.strptime(tag,'%b%y')
  txt=p.read_text()
  if date.strftime('%B %Y') not in txt:print('calendar missing',tag);continue
  for n,cell in re.findall(r'class="somatdR dirColL"[^>]*>\s*<div>(\d{1,2})\s*(.*?)</td>',txt,re.S):
   d=date.replace(day=int(n)).date().isoformat()
   for a in re.findall(r'<a [^>]*>(.*?)</a>',cell,re.S):
    name=clean(a)
    if name:add(d,'calendar','','scheduled',name,'https://www.newyorkfed.org/research/calendars/i-'+tag+'.html')
 for r in json.loads(Path('raw/fed').read_bytes()):
  if not r.get('d'):continue
  d=dt.datetime.strptime(r['d'].split()[0],'%m/%d/%Y').date().isoformat()
  add(d,'fed','',r['pt'],clean(r['t']),urljoin('https://www.federalreserve.gov/',r['l']))
 for p in sorted(Path('raw').glob('orders*')):
  for r in json.loads(p.read_bytes())['results']:
   add(r['publication_date'],'policy','','publication',r['title'],r['html_url'],1)
 for p in sorted(Path('raw').glob('rates*')):
  for r in csv.DictReader(p.open()):
   d=dt.datetime.strptime(r['Date'],'%m/%d/%Y').date().isoformat()
   if r.get('10 Yr') and r.get('2 Yr'):
    add(d,'rates','','yield',r['2 Yr']+' / '+r['10 Yr'],'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve',1)
def pr():
 for p in sorted(Path('raw').glob('nasa*')):
  for r in json.loads(p.read_bytes()):
   stamp=max(r['date_gmt'],r['modified_gmt'])
   d=dt.datetime.fromisoformat(stamp+'+00:00').astimezone(et).date().isoformat()
   add(d,'nasa','','press',clean(r['title']['rendered']),r['link'],1)
 for p in sorted(Path('raw').glob('nv[0-9]*')):
  for date,link,title in re.findall(r'index-item-text-info-date">([^<]+)</span>.*?index-item-text-title">\s*<a href="([^"]+)"[^>]*>(.*?)</a>',p.read_text(),re.S):
   d=dt.datetime.strptime(clean(date),'%B %d, %Y').date().isoformat()
   url=urljoin('https://nvidianews.nvidia.com/',link)
   if url.startswith('https://nvidianews.nvidia.com/news/'):add(d,'nvidia','NVDA','press',clean(title),url,1)
def sec():
 for r in csv.DictReader(open('sec.csv')):
  f=r['form'];items=set(r['items'].split(','));tag='other'
  if f=='8-K':
   tag=next((k for t,k in [('3.01','listing'),('1.02','termination'),('2.04','default'),('2.05','restructuring'),('3.02','issue'),('2.02','earnings'),('1.01','agreement'),('2.01','acquisition'),('7.01','disclosure'),('8.01','other-event')]if t in items),'other')
  elif f in ['10-K','10-Q','20-F','6-K']:tag='report'
  elif f in ['424B5','S-3','S-3ASR']:tag='supply'
  elif f in ('SCHEDULE 13D','SC 13D'):tag='owner'
  elif f in ('25-NSE','NT 10-Q','NT 10-K'):tag='listing'
  add(r['date'],'sec',r['symbol'],tag,(f+' '+r['items']).strip(),'https://www.sec.gov/Archives/edgar/data/'+r['cik']+'/'+r['accession'].replace('-','')+'/'+r['document'],int(tag!='other'))
def coverage(db):
 code=[z[0]for z in db.execute('select distinct kind from event order by kind')]
 dates=collections.defaultdict(dict)
 for d,k,n in db.execute("select day,kind,count(*) from event where day>=? group by day,kind",(START,)):dates[d][k]=n
 with open('calendar.csv','w')as f:
  w=csv.writer(f);w.writerow(['ET','weekday','session']+code)
  trading={dt.datetime.fromtimestamp(x,et).date().isoformat()for x in json.load(open('px/SPY.json'))['chart']['result'][0]['timestamp']}
  for d in days():w.writerow([d,dt.date.fromisoformat(d).strftime('%a'),int(d in trading)]+[dates[d].get(k,0)for k in code])
 print('days',len(dates),len(trading.intersection(days())))
 for r in db.execute('select kind,count(*),count(distinct day),min(day),max(day) from event where day>=? group by kind',(START,)):print(*r)
 print('missing world',[d for d in days()if not dates[d].get('world')][:8])
if __name__=='__main__':
 db=sqlite3.connect('history.sqlite')
 db.executescript('pragma cache_size=-8192;pragma temp_store=file;create table if not exists event(day text,kind text,symbol text,tag text,title text,ref text,usable integer,unique(day,kind,title,ref));')
 if 'news'in sys.argv:
  for r in csv.DictReader(open('news.csv')):add(r['day'],'rss','','seen',r['title'],r['ref'])
 else:
  db.execute("delete from event where kind!='rss'");world();macro();pr();sec()
 db.execute('create index if not exists bykind on event(kind,day)');db.commit();coverage(db);db.close()
