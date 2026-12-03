import { createHash, randomUUID } from 'node:crypto';
import { getAgentSettings, secret } from './settings';
import { requestModel, type Message } from './providers';
import { tools, executeTool } from './tools';
import { dbAll, dbGet, dbRun, composeTransaction } from '../db/client';
import { onApplicationChange } from '../application/events';
import type { AgentState, ToolResult } from '../../../types/agent';
import { applyPending, cancelPending, clearPending } from './policy';
import { todoSystemPrompt } from './prompt';
import { beginHistoryEntry, updateHistoryEntry, addHistoryOperation, entryConversation, estimateCost } from './history';
let controller:AbortController|undefined;
let state:AgentState={messages:[],running:false,model:'',conversationId:randomUUID()};
let known=new Set<string>(),undo=new Set<string>();
let generation=0;
const listeners=new Set<(state:AgentState)=>void>();
export const getAgentState=()=>structuredClone(state);
export function onAgentState(listener:(state:AgentState)=>void){listeners.add(listener);return()=>{listeners.delete(listener);};}
function publish(){for(const listener of listeners)listener(getAgentState());}
export function stopAgent(){controller?.abort();}
export function clearAgent(){if(state.running)throw new Error('请先停止当前请求');retryHistorySave();clearPending();state={messages:[],running:false,model:'',conversationId:randomUUID()};known.clear();undo.clear();publish();}
onApplicationChange(event=>{if(event.topic==='database.restored'){generation++;stopAgent();pendingHistory=undefined;known.clear();undo.clear();state.messages=[];state.conversationId=randomUUID();publish();}});
export function activeModel(){
  const config=getAgentSettings(),model=config.models.find(m=>m.id===config.activeModelId),provider=config.providers.find(p=>p.id===model?.providerId);
  if(!model||!provider||!provider.enabled)throw new Error('当前模型不可用，请在设置中选择已启用供应商');
  const key=provider.auth==='none'?'':secret('provider:'+provider.id+':key');if(provider.auth!=='none'&&!key)throw new Error('请先在设置中填写模型凭据');
  const headers=secret('provider:'+provider.id+':headers');
  return{model,provider:{...provider,headers:headers?JSON.parse(headers):undefined},key};
}
export async function runAgent(text:string,requestId:string){
  if(state.running)throw new Error('已有请求正在运行');
  retryHistorySave();
  if(typeof text!=='string'||!text.trim()||text.length>10000||typeof requestId!=='string'||!/^[a-zA-Z0-9-]{1,100}$/.test(requestId))throw new Error('消息或请求编号无效');
  if(!getAgentSettings().enabled)throw new Error('请先启用 TodoAgent');
  const snapshot=activeModel();
  const hash=createHash('sha256').update(text).digest('hex'),runGeneration=generation;
  const previous=dbGet('SELECT * FROM agent_runs WHERE request_id=?',[requestId]);
  if(previous&&previous.request_hash!==hash)throw new Error('请求编号已用于其他消息，请发送新消息');
  if(entryConversation(requestId)&&entryConversation(requestId)!==state.conversationId)throw new Error('这条请求属于另一段对话，请重新发送');
  state.usage={input:0,output:0};
  const old=dbAll('SELECT result_json FROM agent_operations WHERE operation_id LIKE ? ORDER BY operation_id',[requestId+':%']);
  if(old.length){state.messages.push({role:'assistant',text:'这条请求已执行，结果见下方。',results:old.map(r=>JSON.parse(r.result_json))});publish();return;}
  if(previous?.state==='completed'){state.messages.push({role:'assistant',text:'这条请求已处理，可在设置的「对话记录」中查看。'});publish();return;}
  dbRun("INSERT OR REPLACE INTO agent_runs(request_id,request_hash,state,started_at,completed_at) VALUES (?,?,'running',?,NULL)",[requestId,hash,new Date().toISOString()]);
  beginHistoryEntry(state.conversationId!,requestId,text,snapshot.provider.name,snapshot.model.model);
  state.messages.push({role:'user',text});
  // Only the active conversation's last 20 user turns become model context.
  while(state.messages.filter(m=>m.role==='user').length>20){state.messages.shift();while(state.messages.length&&state.messages[0].role!=='user')state.messages.shift();}
  const output={role:'assistant' as const,text:'',results:[] as ToolResult[]};state.messages.push(output);state.running=true;state.requestId=requestId;state.model=snapshot.provider.name+' / '+snapshot.model.model;
  controller=new AbortController();const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(60000)]);publish();
  let outcome='completed';
  const turnUsage=state.usage!;
  const record=(complete=false)=>{if(runGeneration===generation)updateHistoryEntry(requestId,output.text,output.results,turnUsage,outcome!=='completed'&&turnUsage.input===0?null:estimateCost(snapshot.model,turnUsage),complete?outcome:'running',complete);};
  try{
    const system=todoSystemPrompt();
    const history=state.messages.slice(0,-1).map(m=>({role:m.role,content:m.text+(m.results?.length?'\n工具结果数据：'+JSON.stringify(m.results):'')} as Message));
    let chars=0;const retained:Message[]=[];for(const m of history.reverse()){if(chars+m.content.length>snapshot.model.contextBudget*2)break;retained.unshift(m);chars+=m.content.length;}
    const messages:Message[]=[{role:'system',content:system},...retained];
    let count=0,created=false;const changedTasks=new Set<string>();
    for(let step=0;step<9;step++){
      signal.throwIfAborted();
      const usageKey='agentUsage:'+snapshot.provider.id+':'+snapshot.model.id+':'+new Date().toISOString().slice(0,7);
      const monthly=JSON.parse(dbGet('SELECT value FROM app_metadata WHERE key=?',[usageKey])?.value??'{"input":0,"output":0}');
      const cost=(monthly.input*(snapshot.model.inputPricePerMillion??0)+monthly.output*(snapshot.model.outputPricePerMillion??0))/1e6;
      if(snapshot.model.monthlyTokenBudget!==undefined&&monthly.input+monthly.output>=snapshot.model.monthlyTokenBudget)throw new Error('当前模型已达到本月 token 预算，已停止新请求');
      if(snapshot.model.monthlyCostBudget!==undefined&&cost>=snapshot.model.monthlyCostBudget)throw new Error('当前模型已达到本月费用预算，已停止新请求');
      const reply=await requestModel(snapshot.provider,snapshot.model,snapshot.key,messages,tools,signal,partial=>{output.text=partial;publish();});
      signal.throwIfAborted();
      const usage=reply.usage??{input:Math.ceil(JSON.stringify(messages).length/2),output:Math.ceil((reply.text.length+JSON.stringify(reply.calls).length)/2)};
      const estimated=!reply.usage || monthly.estimated;
      dbRun('INSERT OR REPLACE INTO app_metadata VALUES (?,?)',[usageKey,JSON.stringify({input:monthly.input+(usage.input??0),output:monthly.output+(usage.output??0),estimated})]);
      state.usage!.input+=usage.input??0;state.usage!.output+=usage.output??0;state.usage!.estimated ||= !reply.usage;
      state.usage!.cost=estimateCost(snapshot.model,state.usage!);
      output.text=reply.text;record();publish();
      if(!reply.calls.length){if(!output.text)output.text='模型未返回文本，请检查模型兼容性。';break;}
      messages.push({role:'assistant',content:reply.text,calls:reply.calls});
      for(const call of reply.calls){
        signal.throwIfAborted();if(++count>8)throw new Error('本轮已达到 8 次工具调用上限');
        const operationId=requestId+':'+count;let result:ToolResult;
        try{
          const args=JSON.parse(call.arguments);
          if(call.name==='tasks_update'&&!changedTasks.has(args.id)&&changedTasks.size)throw new Error('多任务修改须先生成批量预览并在本机确认');
          if(call.name==='tasks_create'&&created)throw new Error('本轮仅允许新建一个任务；更多任务请另发消息或前往桌面');
          result=composeTransaction(()=>{
            const value=executeTool(call.name,args,operationId,known,undo);
            updateHistoryEntry(requestId,output.text,[...output.results,value],turnUsage,estimateCost(snapshot.model,turnUsage),'running');
            return value;
          });
          if(call.name==='tasks_create')created=true;if(call.name==='tasks_update')changedTasks.add(args.id);
        }
        catch(error){result={name:call.name,operationId,error:error instanceof Error?error.message:'工具执行失败'};}
        output.results.push(result);record();publish();messages.push({role:'tool',content:JSON.stringify(result),callId:call.id});
      }
    }
  }catch(error){outcome=signal.aborted?'canceled':'failed';output.text=(signal.aborted?'生成已停止或超时。':error instanceof Error?error.message:'模型不可用。')+(output.results.length?' 已执行结果见下方操作卡片。':'');}
  finally{if(runGeneration===generation){try{dbRun('UPDATE agent_runs SET state=?,completed_at=? WHERE request_id=?',[outcome,new Date().toISOString(),requestId]);record(true);}catch{state.historyError='对话记录尚未完整保存，请在备份结束后重试保存。';pendingHistory=()=>record(true);}}state.running=false;controller=undefined;publish();}
}
export function undoAgent(token:string,requestId:string){
  if(state.running)throw new Error('请等待当前请求完成');
  const result=composeTransaction(()=>{const value=executeTool('tasks_undo',{token},requestId+':undo',known,undo);addHistoryOperation(state.conversationId!,requestId+':undo',value,'已撤销。');return value;});
  state.messages.push({role:'assistant',text:'已撤销。',results:[result]});publish();
}
export function confirmAgent(token:string,accept:boolean){
  if(state.running)throw new Error('请等待当前请求完成');
  if(typeof accept!=='boolean')throw new Error('确认参数无效');
  if(!accept){composeTransaction(()=>{cancelPending(token);addHistoryOperation(state.conversationId!,'cancel:'+token,{name:'tasks_cancelBatch',operationId:'cancel:'+token,data:{canceled:true}},'已取消批量操作。');});state.messages.push({role:'assistant',text:'已取消批量操作。'});publish();return;}
  const result=composeTransaction(()=>{const value=applyPending(token);addHistoryOperation(state.conversationId!,'confirm:'+token,value,'已按预览执行批量操作。');return value;});if(result.undoToken)undo.add(result.undoToken);
  state.messages.push({role:'assistant',text:'已按预览执行批量操作。',results:[result]});publish();
}
let pendingHistory:(()=>void)|undefined;
export function retryHistorySave(){if(pendingHistory){pendingHistory();pendingHistory=undefined;delete state.historyError;publish();}}
