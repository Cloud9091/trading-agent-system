import csv,statistics as st,collections as co
def read(p):return list(csv.DictReader(open(p+'.csv',encoding='utf-8-sig')))
a=read('stress');s={(r['scenario'],r['part'],r['mode'],r['phase']):r for r in a}
def num(arm,scenario='base',part='full',phase='blend',key='net'):
 r=s.get((scenario,part,arm,str(phase)))
 return float(r[key]) if r else float('nan')
def phases(arm,scenario='base',part='full',key='net'):return [num(arm,scenario,part,i,key)for i in range(5)]
if __name__=='__main__':
 for arm in dict.fromkeys(r['mode']for r in a if r['scenario']=='base'):
  nets=phases(arm)
  def show(*nums):return ' '.join(str(round(v,1))for v in nums)
  print(arm,show(min(nets),st.median(nets),max(nets)),'avg',show(num(arm),num(arm,key='mdd'),num(arm,part='y1'),num(arm,part='y2'),num(arm,part='y2',key='mdd')),'fee late no3 stale20',show(num(arm,'fee50'),num(arm,'daylate'),num(arm,'no_top3'),num(arm,'stale20')))
 for arm in ['early','momentum','confirm','pull']:
  print(arm,'risk',show(num(arm,'risk'),num(arm,'risk',key='mdd'),num(arm,'risk','y2'),num(arm,'risk','y2',key='mdd')),'time',show(*(num(arm,'life'+str(n))for n in (5,10,21,42,126))))
 for part in ['full','y2']:
  r=sorted(float(row['net']) for row in a if row['scenario'].startswith('seed') and row['part']==part)
  print(part,'random top5',r[4],r[49],r[94])
