// Reusable line protocol. Drivers can issue any number of point-in-time queries.
import {createInterface} from 'node:readline';
export async function serve(decide) {
  const lines=createInterface({input:process.stdin,crlfDelay:Infinity})[Symbol.asyncIterator]();
  const emit=x=>process.stdout.write(JSON.stringify(x)+'\n');
  async function ask(request){
    emit({type:'ask',request});
    const {value}=await lines.next();
    const reply=JSON.parse(value);
    if(reply.type!=='answer')throw Error('protocol');
    return reply.result;
  }
  const memory=new Map();
  for await(const line of lines){
    const step=JSON.parse(line);
    if(step.type!=='step')throw Error('expected step');
    emit({type:'decision',result:await decide(step,ask,memory)});
  }
}
