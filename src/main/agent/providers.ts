import type { AgentModel, ProviderProfile } from '../../../types/agent';
export interface ToolCall { id: string; name: string; arguments: string }
export interface Message { role: 'system'|'user'|'assistant'|'tool'; content: string; calls?: ToolCall[]; callId?: string }
export interface Tool { name: string; description: string; parameters: any }
export interface ModelReply { text: string; calls: ToolCall[]; usage?: { input: number; output: number } }
export function endpoint(provider: ProviderProfile, suffix?: string) {
  const base=provider.baseUrl.replace(/\/$/,'');
  return base + (suffix ?? (provider.protocol==='openai-chat-completions'?'/chat/completions':provider.protocol==='openai-responses'?'/responses':'/messages'));
}
export function authHeaders(provider: ProviderProfile, key: string): Record<string,string> {
  return { 'Content-Type':'application/json', ...(provider.protocol==='anthropic-messages'?{'anthropic-version':'2023-06-01'}:{}), ...(provider.auth==='none'?{}:provider.auth==='api-key'?{[provider.authHeader??'x-api-key']:key}:{Authorization:'Bearer '+key}),...provider.headers };
}
export function modelBody(provider: ProviderProfile, model: AgentModel, messages: Message[], tools: Tool[], stream=true): any {
  const params={...model.parameters};
  if(provider.protocol==='openai-responses'&&params.reasoning_effort){(params as any).reasoning={effort:params.reasoning_effort};delete params.reasoning_effort;}
  const base={...params,model:model.model,stream,...(model.temperature===undefined?{}:{temperature:model.temperature})};
  // Disable optional reasoning for the Todo tool loop; reasoning-only provider
  // fields must not be dropped between assistant tool calls and tool results.
  const host=new URL(provider.baseUrl).hostname;
  if(provider.protocol==='openai-chat-completions'&&['api.deepseek.com','open.bigmodel.cn','api.moonshot.cn'].includes(host))(base as any).thinking={type:'disabled'};
  if (provider.protocol==='openai-chat-completions') return {...base,...(model.maxTokens?{max_tokens:model.maxTokens}:{}),messages:messages.map(m=>m.role==='tool'?{role:'tool',tool_call_id:m.callId,content:m.content}:{role:m.role,content:m.content || null,...(m.calls?.length?{tool_calls:m.calls.map(c=>({id:c.id,type:'function',function:{name:c.name,arguments:c.arguments}}))}:{})}),...(tools.length?{tools:tools.map(t=>({type:'function',function:t}))}:{})};
  if (provider.protocol==='openai-responses') return {...base,...(model.maxTokens?{max_output_tokens:model.maxTokens}:{}),input:messages.flatMap((m):any[]=>m.role==='tool'?[{type:'function_call_output',call_id:m.callId,output:m.content}]:[...(m.content?[{role:m.role,content:m.content}]:[]),...(m.calls??[]).map(c=>({type:'function_call',call_id:c.id,name:c.name,arguments:c.arguments}))]),...(tools.length?{tools:tools.map(t=>({type:'function',...t}))}:{})};
  return {...base,max_tokens:model.maxTokens??2048,system:messages.filter(m=>m.role==='system').map(m=>m.content).join('\n'),messages:messages.filter(m=>m.role!=='system').map(m=>m.role==='tool'?{role:'user',content:[{type:'tool_result',tool_use_id:m.callId,content:m.content}]}:{role:m.role,content:[...(m.content?[{type:'text',text:m.content}]:[]),...(m.calls??[]).map(c=>({type:'tool_use',id:c.id,name:c.name,input:JSON.parse(c.arguments)}))]}),...(tools.length?{tools:tools.map(t=>({name:t.name,description:t.description,input_schema:t.parameters}))}:{})};
}
export function parseReply(protocol: ProviderProfile['protocol'], data: any): ModelReply {
  if(data.status==='incomplete'||data.stop_reason==='max_tokens'||data.choices?.[0]?.finish_reason==='length')throw new Error('模型输出达到上限，未执行不完整工具调用');
  if (protocol==='openai-chat-completions') { const m=data.choices?.[0]?.message; if(!m)throw new Error('模型响应无效'); return {text:m.content??'',calls:(m.tool_calls??[]).map((c:any)=>({id:c.id,name:c.function.name,arguments:c.function.arguments})),usage:data.usage?{input:data.usage.prompt_tokens,output:data.usage.completion_tokens}:undefined}; }
  if (protocol==='openai-responses') return {text:(data.output??[]).flatMap((x:any)=>x.content??[]).filter((x:any)=>x.type==='output_text').map((x:any)=>x.text).join(''),calls:(data.output??[]).filter((x:any)=>x.type==='function_call').map((c:any)=>({id:c.call_id,name:c.name,arguments:c.arguments})),usage:data.usage?{input:data.usage.input_tokens,output:data.usage.output_tokens}:undefined};
  return {text:(data.content??[]).filter((x:any)=>x.type==='text').map((x:any)=>x.text).join(''),calls:(data.content??[]).filter((x:any)=>x.type==='tool_use').map((c:any)=>({id:c.id,name:c.name,arguments:JSON.stringify(c.input)})),usage:data.usage?{input:data.usage.input_tokens,output:data.usage.output_tokens}:undefined};
}
export async function readResponse(response: Response, protocol: ProviderProfile['protocol'], onText: (text:string)=>void): Promise<ModelReply> {
  if (!response.ok) throw new Error(response.status===401||response.status===403?'模型认证失败，请检查凭据':`模型服务拒绝请求（${response.status}）`);
  const reader=response.body?.getReader(); if(!reader)throw new Error('模型响应为空');
  const decoder=new TextDecoder(); let size=0,buffer='',all='',text=''; const calls=new Map<number,ToolCall>(); let usage:ModelReply['usage'];
  const sse=response.headers.get('content-type')?.includes('text/event-stream');
  let completed=false;
  function event(raw:string) {
    const payload=raw.split('\n').filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n'); if(!payload)return;
    if(payload==='[DONE]'){completed=true;return;}
    const d=JSON.parse(payload); if(d.error || d.type==='error' || d.type==='response.failed')throw new Error('模型生成失败');
    let delta='';
    if(protocol==='openai-chat-completions') {
      const choice=d.choices?.[0];if(choice?.finish_reason==='length')throw new Error('模型输出达到上限，未执行不完整工具调用'); delta=choice?.delta?.content??''; if(choice?.finish_reason)completed=true;
      for(const c of choice?.delta?.tool_calls??[]) { const old=calls.get(c.index)??{id:'',name:'',arguments:''};old.id+=c.id??'';old.name+=c.function?.name??'';old.arguments+=c.function?.arguments??'';calls.set(c.index,old); }
      if(d.usage)usage={input:d.usage.prompt_tokens,output:d.usage.completion_tokens};
    } else if(protocol==='openai-responses') {
      if(d.type==='response.output_text.delta')delta=d.delta;
      if(d.type==='response.completed') {completed=true;const parsed=parseReply(protocol,d.response); if(parsed.calls.length){calls.clear();parsed.calls.forEach((c,i)=>calls.set(i,c));}usage=parsed.usage;}
    } else {
      if(d.type==='content_block_start' && d.content_block.type==='tool_use')calls.set(d.index,{id:d.content_block.id,name:d.content_block.name,arguments:''});
      if(d.type==='content_block_delta') { if(d.delta.type==='text_delta')delta=d.delta.text;else if(d.delta.type==='input_json_delta'){ const c=calls.get(d.index);if(c)c.arguments+=d.delta.partial_json;} }
      if(d.type==='message_start' && d.message.usage)usage={input:d.message.usage.input_tokens,output:0};
      if(d.type==='message_delta'&&d.delta?.stop_reason==='max_tokens')throw new Error('模型输出达到上限，未执行不完整工具调用');
      if(d.type==='message_delta' && d.usage)usage={input:usage?.input??0,output:d.usage.output_tokens};
      if(d.type==='message_stop')completed=true;
    }
    if(delta){text+=delta;onText(text);}
  }
  try {
    while(true){ const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2*1024*1024)throw new Error('模型响应超过大小限制');const part=decoder.decode(value,{stream:true});if(!sse){all+=part;continue;}buffer+=(part.replace(/\r/g,''));let idx;while((idx=buffer.indexOf('\n\n'))>=0){const raw=buffer.slice(0,idx);buffer=buffer.slice(idx+2);event(raw);} }
    if(!sse)return parseReply(protocol,JSON.parse(all+decoder.decode()));
    buffer+=decoder.decode();if(buffer.trim())event(buffer);
    if(!completed)throw new Error('模型流式响应中断，未执行未完成的工具调用');
    return {text,calls:[...calls.values()].map(c=>({...c,arguments:c.arguments||'{}'})),usage};
  } finally { await reader.cancel().catch(()=>{}); }
}
export async function requestModel(provider:ProviderProfile,model:AgentModel,key:string,messages:Message[],tools:Tool[],signal:AbortSignal,onText:(text:string)=>void=()=>{}) {
  try {
    const response=await fetch(endpoint(provider),{method:'POST',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(model.timeoutSeconds*1000)]),headers:authHeaders(provider,key),body:JSON.stringify(modelBody(provider,model,messages,tools,model.stream??true))});
    return await readResponse(response,provider.protocol,onText);
  } catch(error) { if(signal.aborted)throw new Error('已停止生成；已提交操作保留'); if(error instanceof Error && /^(模型|已停止)/.test(error.message))throw error;throw new Error('模型网络请求失败或超时，请检查端点和网络'); }
}
