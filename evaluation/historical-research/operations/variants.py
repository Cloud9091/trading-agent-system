"""Full trial variants. Never pass episode labels, scores, symbols or events to the model."""
import hashlib,json,sys,shutil,os,subprocess,sqlite3
from sample import HERE,schedule
from run import run
from snapshot import digest
BASE=HERE/'data'
V=BASE/'v2'
ARMS={'discovery','budget','source','joint','replicate'}
def copy(src,dst):
    if sys.platform=='darwin':
        subprocess.run(['cp','-c',str(src),str(dst)],check=True)
    else:shutil.copy2(src,dst)
def change(p,old,new):
    s=p.read_text()
    if s.count(old)!=1:raise RuntimeError((p,old))
    p.write_text(s.replace(old,new))
def prepend(p,text):
    p.write_text(text+'\n'+p.read_text())
def discovery(base):
    shutil.copy(HERE/'discovery-stage.mjs',base)
    q=base/'search.mjs'
    prepend(q,'import {propose} from "./discovery-stage.mjs";')
    change(q,'const request = prompt(x, cut, prior);','const request = propose(prompt(x, cut, prior), prior);')
    p=base/'research.mjs'
    prepend(p,'import {context} from "./memory/journal.mjs";\nimport {register,recordReview} from "./discovery-stage.mjs";')
    change(p,'    const [companies, proofs]', '''    register(context.getStore()?.db,event,newFirms,round,new Date(Sim.now()).toISOString(),i+1);
    const [companies, proofs]''')
    change(p,'  return data;','  recordReview(context.getStore()?.db,data,new Date(Sim.now()).toISOString());\n  return data;')
    change(base/'report.mjs','기업 후보와 전사 실적','관찰 후보와 전사 실적 · 제품 수혜는 별도 확인')
def budget(base):
    shutil.copy(HERE/'allocate.mjs',base)
    p=base/'memory/journal.mjs'
    prepend(p,'import {envelope,guide} from "../allocate.mjs";')
    change(p,'  return { get, all, run, tx, queue, claim, finish, charge, settle, close:', '''  function allocation(kind) {
    const e=envelope({all},day(),kind,profile.tokenCap);
    Sim.log("allocation.jsonl",e);
    return guide(e);
  }
  return { get, all, run, tx, queue, claim, finish, charge, settle, allocation, close:''')
    change(base/'market/scan.mjs','      : "");\n  const task = hash(["market"', '      : "") + (db.allocation?.("market") ?? "");\n  const task = hash(["market"')
    p=base/'search.mjs'
    prepend(p,'import {context} from "./memory/journal.mjs";')
    change(p,'  const result = await memo(["search", request,','  const allocated=request+(context.getStore()?.db?.allocation?.("search")??"");\n  const result = await memo(["search", allocated,')
    change(p,'invoke(request, findings','invoke(allocated, findings')
    change(base/'experts/analysis.mjs','  const promptHash = hash(question);','  question=(db.allocation?.("insight")??"")+String.fromCharCode(10)+question;\n  const promptHash = hash(question);')
def prepare(arm,k):
    assert arm in ARMS and k in ('A','B')
    src=BASE/k
    folder=V/arm/k
    folder.mkdir(parents=True,exist_ok=False)
    manifest=json.loads((src/'manifest.json').read_text())
    assert manifest['grid']==schedule(k)
    assert digest(src/'inputs.db')==manifest['inputs']
    for name in ['inputs.db','schedule.json']:copy(src/name,folder/name)
    copy(V/(k+'.db'),folder/'prefix.db')
    shutil.copytree(src/'exports',folder/'exports')
    root=folder/'runtime'
    shutil.copytree(src/'runtime',root,ignore=shutil.ignore_patterns('evaluation','__pycache__'))
    for name,h in {**manifest['code'],**manifest['changes']}.items():
        if digest(root/name)!=h:raise ValueError('frozen engine differs '+name)
    dest=root/'evaluation/g13/experts'
    dest.mkdir(parents=True)
    cfg=json.loads((src/'runtime/evaluation/g13/experts/config.json').read_text())
    cfg['exports']=str(folder/'exports')
    (dest/'config.json').write_text(json.dumps(cfg))
    base=root/'discovery/hybrid'
    if arm in ('discovery','joint'):discovery(base)
    if arm in ('budget','joint'):budget(base)
    if arm in ('source','joint'):
        from supplement import attach
        attach(folder,k)
        manifest['effectiveInputs']=digest(folder/'inputs.db')
        manifest['shards']=digest(V/'shards/summary.json')
    manifest['arm']=arm
    manifest['baseline']=digest(src/'manifest.json')
    manifest['variant']={str(p.relative_to(root)):digest(p) for p in root.rglob('*') if p.is_file() and 'evaluation' not in p.relative_to(root).parts}
    (folder/'manifest.json').write_text(json.dumps(manifest))
    print(arm,k,'ready',flush=True)
def execute(arm,k):
    assert arm in ARMS and k in ('A','B')
    folder=V/arm/k
    if not folder.exists():prepare(arm,k)
    m=json.loads((folder/'manifest.json').read_text())
    assert m['arm']==arm and all(digest(folder/'runtime'/p)==h for p,h in m['variant'].items())
    server=HERE/('enriched.py' if arm in ('joint','source') else 'history.py')
    run(k,workspace=folder.parent,server=server)
    (folder/'done').touch()
if __name__=='__main__':
    for k in sys.argv[3:]:{'prepare':prepare,'run':execute}[sys.argv[1]](sys.argv[2],k)
