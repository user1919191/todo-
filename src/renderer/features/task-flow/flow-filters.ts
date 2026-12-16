import type { FlowChain } from './flowGraph';
import { dateDay } from '../tasks/task-selectors';
export function matchesFlow(chain:FlowChain,search:string,from:string,to:string) {
  const name=chain.name??chain.root.task.title;
  if(!name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))return false;
  if(from&&to&&from>to)return false;
  if(!from&&!to)return true;
  return (chain.nodes??[chain.root]).some(node=>{
    const day=dateDay(node.task.plannedDate);
    return !!day&&(!from||day>=from)&&(!to||day<=to);
  });
}
