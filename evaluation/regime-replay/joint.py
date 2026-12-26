from common import *
def run():
 preds={(r['day'],r['sector']):r for r in read('scored_sectors')if r['span']=='21'}
 defs={r['day']:r for r in read('outcomes')if r['day']>=start}
 stats=[];inter=[]
 for group in ('all','bull','other','opportunity'):
  def include(d):
   phase=defs[d]['state']in ('bull','heat')
   return group=='all'or group=='bull'and phase or group=='other'and not phase or group=='opportunity'and defs[d]['upside']=='True'
  for m in ('previous','momentum','rotate'):
   a=[r for r in read('candidates')if r['policy']==m and include(r['day'])]
   for label in ('all','called','excluded','leading','unknown','not_leading','both'):
    def within(x):
     s=preds.get((x['day'],x['sector']))
     if label=='all':return True
     if label=='unknown':return s is None
     if not s:return False
     if label=='leading':return int(s['prior'])<=2
     if label=='both':return int(s['prior'])<=2 or int(s['call'])
     if label=='not_leading':return int(s['prior'])>2
     return s['call']==('1'if label=='called'else '0')
    b=list(filter(within,a))
    if b:stats.append(dict(group=group,method=m,rule=label,n=len(b),hits=sum(int(x['hit'])for x in b),early=sum(int(x['freshwin'])for x in b),lagged=sum(int(x['newlag'])for x in b),excess=avg([float(x['beat'])for x in b])))
  for rule in ('rotate','baseline','repeat','momentum'):
   a=[r for r in read('forecast')if include(r['day'])and r['span']=='21'and r['policy']==rule]
   z=[preds[x['day'],s]for x in a for s in x['sectors'].split()]
   hits=[x for x in z if int(x['hit'])]
   pos=[x for x in hits if int(x['positive'])]
   inter.append(dict(group=group,rule=rule,n=len(z),hits=len(hits),positive=len(pos),readership=sum(int(x['attention']) for x in hits),held=sum(int(x['attention'])for x in pos),
      posrate=len(pos)/len(z),strict=sum(int(x['attention'])for x in pos)/len(z)))
 write('overlap',stats);write('sensitivity',inter)
 # Each row begins at a signal close. Forward prices are strictly for evaluation.
 nav=defaultdict(dict)
 for r in read('nav'):
  if r['book']=='previous':nav[r['rule']][r['day']]=r
 days=list(nav['hold']);tab=[];recent=[];peak=[]
 for k in ('hold','market','hard','probe','hardLocal','trend','combined','hardFixed'):
  arr=nav[k]
  for i,d in enumerate(days[:-21]):
   y=defs[d]
   delta=float(arr[days[i+21]]['nav'])/float(arr[days[i+1]]['opening'])-1
   if y['upside']=='True'or y['drop']=='True':
    recent.append(dict(day=d,state=y['state'],rule=k,group='opportunity'if y['upside']=='True'else 'risk',weight=arr[days[i+1]]['weight'],net=delta))
  for g in ('opportunity','risk'):
   for phase in ('all','bull_heat','recover','defense','fragile','mixed'):
    rows=[r for r in recent if r['rule']==k and r['group']==g and (phase=='all'or r['state'] in phase.split('_'))]
    if rows:tab.append(dict(rule=k,window=g,phase=phase,n=len(rows),average=avg([r['net']for r in rows]),weight=avg([float(r['weight'])for r in rows])))
  vals=[float(x['nav'])for x in arr.values()];t=min(range(len(vals)),key=lambda i:vals[i]/max(vals[:i+1]));p=max(range(t+1),key=vals.__getitem__)
  peak.append(dict(rule=k,peak=days[p],bottom=days[t],dd=vals[t]/vals[p]-1,when=next((days[i]for i in range(t+1,len(vals))if vals[i]>=vals[p]),''),after_ramp_dd=mdd(vals[60:]),after_ramp_return=vals[-1]/vals[60]-1))
 write('attribution',tab);write('forward',recent);write('worst',peak)
if __name__=='__main__':run()
