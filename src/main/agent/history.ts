import { dbAll, dbGet, dbRun, composeTransaction } from '../db/client';
import type { AgentModel, ConversationEntry, ConversationPage, ToolResult } from '../../../types/agent';
const pageSize=30 as const;
function pageNumber(page:number){if(!Number.isSafeInteger(page)||page<1||page>1000000)throw new Error('页码无效');return page;}
export function redactHistory(text:string){
  // Keep redacting retired webhook URLs in existing conversation history.
  return text.replace(/https:\/\/open\.feishu\.cn\/open-apis\/bot\/v2\/hook\/[^\s"'<>]+/gi,'[Webhook 地址已隐藏]')
    .replace(/\bBearer\s+[^\s"'<>]+/gi,'Bearer [已隐藏]')
    .replace(/\bsk-[a-zA-Z0-9_-]{8,}/g,'[API Key 已隐藏]')
    .replace(/((?:api[_ -]?key|secret|authorization|access[_-]?token|签名密钥)\s*["']?\s*[:=：]\s*["']?)[^\s"',}\n]+/gi,'$1[已隐藏]');
}
export function historyResults(results:ToolResult[]):ToolResult[]{
  function clean(value:any,depth=0):any{
    if(depth>20)return '[内容层级过深]';
    if(typeof value==='string')return redactHistory(value);
    if(Array.isArray(value))return value.map(item=>clean(item,depth+1));
    if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>key!=='undoToken'&&key!=='token').map(([key,item])=>[key,/^(apiKey|secret|authorization|accessToken)$/i.test(key)?'[已隐藏]':clean(item,depth+1)]));
    return value;
  }
  return clean(results);
}
export function beginHistoryEntry(conversationId:string,requestId:string,text:string,providerName:string,model:string){
  composeTransaction(()=>{
    const now=new Date().toISOString();
    dbRun('INSERT OR IGNORE INTO agent_conversations VALUES (?,?,?,?)',[conversationId,redactHistory(text).replace(/\s+/g,' ').slice(0,80),now,now]);
    dbRun(`INSERT INTO agent_conversation_entries(conversation_id,request_id,user_text,provider_name,model,state,started_at) VALUES (?,?,?,?,?,'running',?) ON CONFLICT(request_id) DO UPDATE SET state='running',completed_at=NULL`,[conversationId,requestId,redactHistory(text),providerName,model,now]);
    dbRun('UPDATE agent_conversations SET updated_at=? WHERE id=?',[now,conversationId]);
  });
}
export function updateHistoryEntry(requestId:string,assistantText:string,results:ToolResult[],usage:{input:number;output:number;estimated?:boolean},cost:number|null,state:string,complete=false){
  composeTransaction(()=>{
    const now=new Date().toISOString();
    dbRun('UPDATE agent_conversation_entries SET assistant_text=?,results_json=?,operation_count=?,input_tokens=?,output_tokens=?,usage_estimated=?,cost=?,cost_estimated=?,state=?,completed_at=? WHERE request_id=?',
      [redactHistory(assistantText).slice(0,200000),JSON.stringify(historyResults(results)),results.length,usage.input,usage.output,usage.estimated?1:0,cost,usage.estimated?1:0,state,complete?now:null,requestId]);
    dbRun('UPDATE agent_conversations SET updated_at=? WHERE id=(SELECT conversation_id FROM agent_conversation_entries WHERE request_id=?)',[now,requestId]);
  });
}
export function addHistoryOperation(conversationId:string,requestId:string,result:ToolResult,text:string){
  beginHistoryEntry(conversationId,requestId,'本机操作', '本机','无需模型');
  updateHistoryEntry(requestId,text,[result],{input:0,output:0},0,result.error?'failed':'completed',true);
}
export function entryConversation(requestId:string):string|undefined{return dbGet('SELECT conversation_id FROM agent_conversation_entries WHERE request_id=?',[requestId])?.conversation_id;}
export function getConversations(page:number):ConversationPage{
  pageNumber(page);
  const total=dbGet('SELECT COUNT(*) AS n FROM agent_conversations').n;
  const items=dbAll(`SELECT c.id,c.title,c.created_at AS createdAt,c.updated_at AS updatedAt,
    COUNT(e.id) AS turns,COALESCE(SUM(e.input_tokens),0) AS inputTokens,COALESCE(SUM(e.output_tokens),0) AS outputTokens,COALESCE(SUM(e.operation_count),0) AS operations,
    CASE WHEN COUNT(e.id)=COUNT(e.cost) THEN COALESCE(SUM(e.cost),0) ELSE NULL END AS cost,
    MAX(CASE WHEN e.cost IS NULL THEN 1 ELSE 0 END) AS costIncomplete,MAX(e.usage_estimated) AS estimated
    FROM (SELECT * FROM agent_conversations ORDER BY updated_at DESC,id DESC LIMIT 30 OFFSET ?) c
    LEFT JOIN agent_conversation_entries e ON e.conversation_id=c.id GROUP BY c.id ORDER BY c.updated_at DESC,c.id DESC`,[(page-1)*pageSize]);
  return{items:items.map(item=>({...item,costIncomplete:!!item.costIncomplete,estimated:!!item.estimated})),total,page,pageSize};
}
export function getConversationEntries(id:string,page:number){
  pageNumber(page);if(typeof id!=='string'||id.length>100||!dbGet('SELECT id FROM agent_conversations WHERE id=?',[id]))throw new Error('对话记录不存在');
  const total=dbGet('SELECT COUNT(*) AS n FROM agent_conversation_entries WHERE conversation_id=?',[id]).n;
  const items:ConversationEntry[]=dbAll(`SELECT id,request_id AS requestId,user_text AS userText,assistant_text AS assistantText,provider_name AS providerName,model,state,started_at AS startedAt,completed_at AS completedAt,input_tokens AS inputTokens,output_tokens AS outputTokens,usage_estimated AS usageEstimated,cost,cost_estimated AS costEstimated,results_json FROM agent_conversation_entries WHERE conversation_id=? ORDER BY id LIMIT 30 OFFSET ?`,[id,(page-1)*pageSize]).map(({results_json,...row})=>({...row,usageEstimated:!!row.usageEstimated,costEstimated:!!row.costEstimated,results:JSON.parse(results_json)} as ConversationEntry));
  return{items,total,page,pageSize};
}
export function deleteConversation(id:string){if(typeof id!=='string'||id.length>100)throw new Error('对话编号无效');dbRun('DELETE FROM agent_conversations WHERE id=?',[id]);}
export function estimateCost(model:AgentModel,usage:{input:number;output:number}):number|null{
  if(model.inputPricePerMillion===undefined||model.outputPricePerMillion===undefined)return null;
  return(usage.input*model.inputPricePerMillion+usage.output*model.outputPricePerMillion)/1e6;
}
export function recoverConversationHistory(){
  const entries=dbAll("SELECT request_id,results_json FROM agent_conversation_entries WHERE state='running'");
  if(!entries.length)return;
  composeTransaction(()=>{
    for(const entry of entries){
      const results:ToolResult[]=JSON.parse(entry.results_json),ids=new Set(results.map(r=>r.operationId));
      for(const row of dbAll('SELECT result_json FROM agent_operations WHERE operation_id LIKE ?',[entry.request_id+':%'])){
        const result:ToolResult=JSON.parse(row.result_json);if(!ids.has(result.operationId))results.push(result);
      }
      dbRun("UPDATE agent_conversation_entries SET state='interrupted',results_json=?,operation_count=? WHERE request_id=?",[JSON.stringify(historyResults(results)),results.length,entry.request_id]);
    }
  });
}
