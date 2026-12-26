"""Separate documentary contributions, eligibility choice and publication lag."""
from audit import *
def test():
 a=[json.loads(s)for s in open('packets.jsonl')]
 saved=read('nav')
 table=[];events=[]
 for key in ('raw','noClaim','noUser','strict','lag','noWarnings','noBudget','noReports','doubleCost'):
  drop={'noWarnings':{'warning'},'noBudget':{'budget'}}.get(key,set())
  altered=[json.dumps(dict(z,docs=[x for x in z['docs']if x[2]not in drop],file=[]if key=='noReports'else z['file']))+'\n'for z in a]
  dec=[json.loads(l) for l in replay(altered,key).splitlines()]
  modes=['balance','story','blend','pulse','slow','freshProbe','hold']
  nav,changes,missing=compute(dec,.004 if key=='doubleCost'else .002,modes)
  assert not missing
  for r in changes:
   if '2025-01-27'<r['open']<='2025-06-06':
    events.append(dict(variant=key,**r))
  if key=='raw':assert all(r['sector_blend']==float(t['sector_blend'])for r,t in zip(nav,saved))
  for r in stats(nav,[s+'_'+k for s in ('sector','weekly','swing')for k in modes]):
   if r['period']in ('episode','full'):
    table.append(dict(variant=key,**r))
 save('counterfactual',table);save('counter_orders',events)
 for k in ('story','balance','blend','pulse','freshProbe'):
  print(k,[(r['variant'],round(r['net']*100,2)) for r in table if r['port']=='sector'and r['period']=='episode'and r['rule']==k])
if __name__=='__main__':test()
