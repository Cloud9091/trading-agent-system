import json,gzip,hashlib,re,csv,sys
from collections import Counter,defaultdict
from forum import stamp,root,day
def records():
 seen=set();end=stamp('2025-01-01')
 for p in sorted(root.glob('deepseek*.gz')):
  a,b=map(int,p.stem.split('-')[-2:]);assert a==end;end=b
  for d,t,i,s,u,x in sorted(map(json.loads,gzip.open(p,'rt')),key=lambda r:(r[1],r[2])):
   assert d==day(t) and a<=t<b
   key=re.sub(r'[^a-z0-9]','',x.lower())
   if not key or key in seen:continue
   seen.add(key);yield d,t,i,s,u,x
 assert end==stamp('2026-12-25')
def matches(x):
 def has(q):return re.search(q,x,re.I)
 return (has(r'\b(deepseek|r1|deepseekr1)\b') and has(r'\b(claude\w*|gpt[- .]?\d*o?|sonnet|o1|o3|chatgpt|chat-gpt)\b')and
 has(r"\b(i|i’m|i've|my|mine|we|me|tried|using|our)\b")and
 has(r"better|worse|weaker|as good|prefer|switch|faster|fail|poorer|on par|inferior|cannot|outperform|stronger|best|sucks|poor|waste|useless|smart|amazing|impress|disappoint|stump|superior|replac|behind|compared|matches|comparable|bad|excellent|equal|wrong|struggle|beat|comparing|mistake|frustrat|good as|similar|advantage|unusable|reasonably|winning|won't work|success|great|blown away|flawless|fantastic|accurate|hallucinat|correct|capable|quality"))
def load():return list(csv.DictReader(open('reviews.csv')))
if __name__=='__main__':
 pool=defaultdict(list);n=scope=0
 for d,t,i,s,u,x in records():
  n+=1
  if not '2025-01-20'<=d<='2025-02-28':continue
  scope+=1
  if matches(x):pool[d].append([d,t,i,s,u,x])
 print(n,scope,sum(map(len,pool.values())))
 with open('reviews.csv','w')as h:
  w=csv.writer(h);w.writerow('idx day time id thread user text'.split());i=0
  for d,z in pool.items():
   for r in z:
    i+=1;w.writerow([i,*r])
 print('rows',i,'median chars',sorted(len(r['text']) for r in load())[i//2]);print({d[5:]:len(v) for d,v in pool.items()})
