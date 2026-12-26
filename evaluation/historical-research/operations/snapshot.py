"""Build the runtime copy. Refuse any unidentified seam. Never write to the source tree."""
from inputs import ROOT
from sample import HERE,schedule
import shutil,sys,json,hashlib,subprocess
def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()
def bind_calendar(p):
    """Only calendar injection. Overnight intervals on DST Sundays need local wall hours."""
    s=p.read_text()
    for token in ['// Fixed pilot','export const cap','Date.parse(sessions[0])','Date.parse(sessions.at(-1))','date === "2026-12-24"']:
        assert s.count(token)==1
    s=s[:s.index('// Fixed pilot')]+"""
const {sessions,early,mid}=Sim.schedule;
export {sessions};
const minute=60000;
const days=Object.keys(mid).sort();
const at=(day,m)=>{
  const next=days[days.indexOf(day)+1];
  const midnightAfter=next ? mid[next] : Sim.schedule.end;
  return new Date((m>=240 ? midnightAfter-86400000 : mid[day])+m*minute).toISOString();
};
export const start=at(days[0],0),end=new Date(Sim.schedule.end-1).toISOString();
"""+s[s.index('export const cap'):]
    p.write_text(s.replace('Date.parse(sessions[0])','Date.parse(days[0])')
                  .replace('Date.parse(sessions.at(-1))','Date.parse(days.at(-1))')
                  .replace('date === "2026-12-24"','early.includes(date)'))

def prepare(k):
    if k not in ('A','B'):raise ValueError('phase 1 only')
    folder=HERE/'data'/k
    root=folder/'runtime'
    if root.exists():raise FileExistsError('frozen runtime')
    root.mkdir(parents=True,exist_ok=True)
    manifest={'head':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),
              'grid':schedule(k),'inputs':digest(folder/'inputs.db'),'code':{},'changes':{}}
    for part in ['discovery','specs','dist','radar']:
        shutil.copytree(ROOT/part,root/part,dirs_exist_ok=True,ignore=shutil.ignore_patterns('state','*.sqlite*','*.db*','__pycache__','.env*'))
    reference=HERE/'data/reference'
    if not reference.exists():
        for part in ['discovery','specs','dist','radar']:
            shutil.copytree(root/part,reference/part)
    for p in root.rglob('*'):
        if p.is_file():
            name=str(p.relative_to(root))
            manifest['code'][name]=digest(p)
            if digest(reference/name)!=manifest['code'][name]:raise ValueError('new source tree requires a new run')
    for name in ['clock.mjs','driver.mjs','transport.mjs']:
        shutil.copyfile(HERE/name,root/name)
    d=root/'evaluation/g13/experts'
    d.mkdir(parents=True,exist_ok=True)
    config=json.loads((ROOT/'evaluation/g13/experts/config.json').read_text())
    cfg={a:config[a] for a in ['sources','interval']}
    cfg['x']={a:v for a,v in config['x'].items() if a in ('excludedHandles','interval','trialUntil','postDelaySeconds','accountDelaySeconds','handles')}
    cfg['x']['mode']='file'
    cfg['exports']=str(folder/'exports')
    (d/'config.json').write_text(json.dumps(cfg))
    (folder/'schedule.json').write_text(json.dumps(manifest['grid']))
    base=root/'discovery/hybrid'
    def replace(file,a,b,end=None):
        p=base/file
        s=p.read_text()
        assert s.count(a)==1,(file,a)
        if end is not None:
            i=s.index(a)
            s=s[:i]+b+s[s.index(end,i):]
        else:s=s.replace(a,b)
        p.write_text(s)
    replace('trial.mjs','const lane = process.argv[2];','export async function wake(lane){')
    replace('trial.mjs','publishPages(db, stamp, model)','publishPages(db, stamp, model,true)')
    p=base/'trial.mjs'
    p.write_text(p.read_text().split('// Retire')[0]+'}\n')
    replace('dashboard/pages.mjs','return deployBriefing(html, secrets);','throw Error("deployment forbidden");')
    bind_calendar(base/'ops/plan.mjs')
    replace('ops/worker.mjs','"--no-warnings",','"--no-warnings","--import","./clock.mjs",')
    replace('ops/worker.mjs','...environment(),','''...environment(),REPLAY_AT:String(Sim.now()),REPLAY_HOME:process.env.REPLAY_HOME,
      REPLAY_SERVER:process.env.REPLAY_SERVER,REPLAY_PYTHON:process.env.REPLAY_PYTHON,''')
    replace('ops/worker.mjs','if (run.status === 0)',"""Sim.log('children.jsonl',{file,status:run.status,error:run.status===0?null:run.stderr?.slice(-1800)});
  if (run.status === 0)""")
    replace('runtime/codex.mjs','spawn(command, args(web, model)','spawn(command, Sim.args(args(false, model),web)')
    replace('runtime/codex.mjs','child.stdin.end(prompt);','child.stdin.end(Sim.prompt(prompt,web));')
    replace('runtime/codex.mjs','if (!t) return;',"""if (!t) return;
    if(t==='web_search')throw Error('live search disabled');
    if(t==='mcp_tool_call' && e.item.server==='history' && e.item.tool.startsWith('archive_')){
      if(e.type==='item.completed' && e.item.status==='completed' && !e.item.result?.isError){
        receipt.searches++;
        if(!receipt.tools.includes('archive_mcp'))receipt.tools.push('archive_mcp');
      }
      return;
    }""")
    for file in ['market/live.mjs','market/prices.mjs','market/feed.mjs']:
        replace(file,'../../../dist/data/tauric/client.js','../../../transport.mjs')
    replace('documents.mjs','  const processFile =','  return (await import("../../transport.mjs")).document(url,allowed);','\n}')
    replace('experts/sources.mjs','const fn = { naver_blog: blog, threads }[platform];','const fn = undefined; // Archived export is the transport for all sources.')
    replace('experts/sources.mjs','if (!rows.has(x.source)) continue;',"""if (!rows.has(x.source) || !(Date.parse(x.published_at)<=Date.parse(x.collected_at) && Date.parse(x.collected_at)<=Date.parse(cut))) continue;""")
    replace('experts/follow.mjs','import { yahooProvider } from "../../../dist/data/yahoo/provider.js";','import {yahoo,radar as historic} from "../../../transport.mjs";')
    replace('experts/follow.mjs','export function radar() {','export function radar() {return historic();','\n}')
    replace('experts/follow.mjs','yahooProvider().capabilities.priceHistory.daily','yahoo')
    for p in base.rglob('*.mjs'):
        s=p.read_text()
        adjusted=s.replace('Date.now()','Sim.now()').replace('new Date()','new Date(Sim.now())')
        if adjusted!=s:p.write_text(adjusted)
        name=str(p.relative_to(root))
        if manifest['code'][name]!=digest(p):manifest['changes'][name]=digest(p)
    manifest['transport']={p.name:digest(p) for p in HERE.iterdir() if p.suffix in ('.py','.mjs')}
    (folder/'manifest.json').write_text(json.dumps(manifest))
if __name__=='__main__':
    for k in sys.argv[1:]:prepare(k)
