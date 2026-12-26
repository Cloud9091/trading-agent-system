from sample import *
test=re.compile(r"better|worse|weaker|as good|prefer|on par|inferior|outperform|stronger|best |sucks|poor|useless|smart|amazing|disappoint|stump|superior|behind|compared|comparable|bad|excellent|equal|wrong|struggle|beat|mistake|frustrat|good as|similar|unusable|flawless|fantastic|accurate|hallucinat|blown away|correct|capable|quality|replac|fails?",re.I)
def snippets(x):
 a=[]
 for m in test.finditer(x):
  k=m.start();s=x[max(0,k-120):k+90]
  score=sum(bool(re.search(q,s,re.I))for q in (r'\b(I|me|my|we|our)\b',r'claude|sonnet|o1|gpt|o3',r'deepseek|\bR1\b',r'tried|us(ed|ing)|test|code|coding|task|problem|my |asked|prompt|work'))
  a.append((score,-k))
 k=-max(a,default=(0,-70))[1];start=max(0,k-112)
 return x[start:start+205]
if __name__=='__main__':
 a=load()
 if sys.argv[1]=='full':
  for i in sys.argv[2:]:print(i,a[int(i)-1]['text'][:2100])
 else:
  for r in a[int(sys.argv[1])-1:int(sys.argv[2])]:print(r['idx'],snippets(r['text']))
