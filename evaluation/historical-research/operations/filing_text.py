"""Same deterministic sampling rate per day for immutable accession-specific issuer documents."""
from restore import days,base
from stage import rows
import re,hashlib,html,subprocess,sys,time,json,gzip
def collect():
    for d in sorted(days):
        choices=[r for r in rows(d,level=2) if r[2]=='sec' and r[3].startswith(('8-K ','10-Q ','10-K ','6-K '))
                 and re.fullmatch(r"https://www\.sec\.gov/Archives/edgar/data/\d+/\d{18}/[\w.-]+\.html?",r[4])]
        for i,r in enumerate(sorted(choices,key=lambda row:hashlib.sha256(('original'+row[4]).encode()).digest())[:12]):
            path=base/f'sec-{d}-{i}.gz'
            if path.exists():continue
            t,lev,src,title,url,_,acc,pub=r
            time.sleep(1.25)
            x=subprocess.run(['curl','-sS','--compressed','--max-filesize','6000000','--max-time','22',
                '-A','TradingAgents public historical filing research','-w','%{http_code}',url],capture_output=True)
            code=x.stdout[-3:]
            if code in (b'403',b'429'):raise SystemExit('source pause '+str(code))
            if x.returncode or code!=b'200':
                print(d,i,'miss',code,flush=True)
                continue
            raw=x.stdout[:-3]
            doc=raw.decode('utf8','replace')
            doc=re.sub(r'(?is)<(script|style|ix:header|ix:hidden|head)\b.*?</\1>',' ',doc)
            body=' '.join(html.unescape(re.sub('<[^>]*>',' ',doc)).split())
            if len(body)<500 or 'undeclared automated' in body.lower():continue
            path.write_bytes(gzip.compress(json.dumps([t,lev,src,title,url,body[:28000],acc,pub]).encode()))
            print(d,i,'ok',len(body),flush=True)
if __name__=='__main__':collect()
