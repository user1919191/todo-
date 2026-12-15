import type { AgentModel, ProviderProfile } from '../../../types/agent';
import { net } from 'electron';

// Use Chromium's networking so model requests follow the system proxy settings.
export const modelFetch: typeof fetch = (input, init) => net.fetch(input instanceof URL ? input.href : input, init);
export interface ToolCall { id: string; name: string; arguments: string }
export interface Message { role: 'system'|'user'|'assistant'|'tool'; content: string; calls?: ToolCall[]; callId?: string }
export interface Tool { name: string; description: string; parameters: any }
export interface ModelReply { text: string; calls: ToolCall[]; usage?: { input: number; output: number } }
export class ModelOutputLimitError extends Error {
  constructor(public usage?: ModelReply['usage']) {
    super('模型输出达到上限，未执行不完整工具调用');
    this.name='ModelOutputLimitError';
  }
}
function responseUsage(protocol:ProviderProfile['protocol'],data:any):ModelReply['usage'] {
 const input=protocol==='openai-chat-completions'?data?.usage?.prompt_tokens:data?.usage?.input_tokens;
 const output=protocol==='openai-chat-completions'?data?.usage?.completion_tokens:data?.usage?.output_tokens;
 return Number.isFinite(input)&&input>=0&&Number.isFinite(output)&&output>=0?{input,output}:undefined;
}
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
  if(data.stop_reason==='max_tokens'||data.choices?.[0]?.finish_reason==='length'||(data.status==='incomplete'&&data.incomplete_details?.reason==='max_output_tokens'))throw new ModelOutputLimitError(responseUsage(protocol,data));
  if(data.status==='incomplete')throw new Error('模型响应未完成，未执行不完整工具调用');
  if (protocol==='openai-chat-completions') { const m=data.choices?.[0]?.message; if(!m)throw new Error('模型响应无效'); return {text:m.content??'',calls:(m.tool_calls??[]).map((c:any)=>({id:c.id,name:c.function.name,arguments:c.function.arguments})),usage:data.usage?{input:data.usage.prompt_tokens,output:data.usage.completion_tokens}:undefined}; }
  if (protocol==='openai-responses') return {text:(data.output??[]).flatMap((x:any)=>x.content??[]).filter((x:any)=>x.type==='output_text').map((x:any)=>x.text).join(''),calls:(data.output??[]).filter((x:any)=>x.type==='function_call').map((c:any)=>({id:c.call_id,name:c.name,arguments:c.arguments})),usage:data.usage?{input:data.usage.input_tokens,output:data.usage.output_tokens}:undefined};
  return {text:(data.content??[]).filter((x:any)=>x.type==='text').map((x:any)=>x.text).join(''),calls:(data.content??[]).filter((x:any)=>x.type==='tool_use').map((c:any)=>({id:c.id,name:c.name,arguments:JSON.stringify(c.input)})),usage:data.usage?{input:data.usage.input_tokens,output:data.usage.output_tokens}:undefined};
}
export async function readResponse(response: Response, protocol: ProviderProfile['protocol'], onText: (text:string)=>void): Promise<ModelReply> {
  if (!response.ok) {
    await response.body?.cancel().catch(()=>{});
    if (response.status === 401) throw new Error('模型认证失败（HTTP 401）：请确认 API Key 属于当前接口供应商、完整且有效，并先保存设置；测试只使用当前已保存模型和凭据');
    if (response.status === 403) throw new Error('模型访问被拒绝（HTTP 403）：请检查当前接口的账号、模型权限或地区/IP 访问限制');
    if (response.status === 402) throw new Error('模型服务余额不足或需要开通付费权限（HTTP 402），请检查供应商控制台');
    if (response.status === 429) throw new Error('模型服务限流或额度不足（HTTP 429），请稍后重试并检查供应商配额');
    throw new Error(`模型服务拒绝请求（${response.status}）`);
  }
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
      const choice=d.choices?.[0];if(choice?.finish_reason==='length')throw new ModelOutputLimitError(responseUsage(protocol,d)??usage); delta=choice?.delta?.content??''; if(choice?.finish_reason)completed=true;
      for(const c of choice?.delta?.tool_calls??[]) { const old=calls.get(c.index)??{id:'',name:'',arguments:''};old.id+=c.id??'';old.name+=c.function?.name??'';old.arguments+=c.function?.arguments??'';calls.set(c.index,old); }
      if(d.usage)usage={input:d.usage.prompt_tokens,output:d.usage.completion_tokens};
    } else if(protocol==='openai-responses') {
      if(d.type==='response.incomplete')parseReply(protocol,{...d.response,status:'incomplete'});
      if(d.type==='response.output_text.delta')delta=d.delta;
      if(d.type==='response.completed') {completed=true;const parsed=parseReply(protocol,d.response); if(parsed.calls.length){calls.clear();parsed.calls.forEach((c,i)=>calls.set(i,c));}usage=parsed.usage;}
    } else {
      if(d.type==='content_block_start' && d.content_block.type==='tool_use')calls.set(d.index,{id:d.content_block.id,name:d.content_block.name,arguments:''});
      if(d.type==='content_block_delta') { if(d.delta.type==='text_delta')delta=d.delta.text;else if(d.delta.type==='input_json_delta'){ const c=calls.get(d.index);if(c)c.arguments+=d.delta.partial_json;} }
      if(d.type==='message_start' && d.message.usage)usage={input:d.message.usage.input_tokens,output:0};
      if(d.type==='message_delta' && d.usage)usage={input:usage?.input??0,output:d.usage.output_tokens};
      if(d.type==='message_delta'&&d.delta?.stop_reason==='max_tokens')throw new ModelOutputLimitError(usage);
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
  const timeout = AbortSignal.timeout(model.timeoutSeconds*1000);
  try {
    const response=await modelFetch(endpoint(provider),{method:'POST',redirect:'error',signal:AbortSignal.any([signal,timeout]),headers:authHeaders(provider,key),body:JSON.stringify(modelBody(provider,model,messages,tools,model.stream??true))});
    return await readResponse(response,provider.protocol,onText);
  } catch(error) {
    if(signal.aborted)throw new Error(signal.reason?.name==='TimeoutError'?'模型请求超过本轮时间限制；已提交操作保留':'已停止生成；已提交操作保留');
    if(timeout.aborted)throw new Error(`模型请求超时（${model.timeoutSeconds} 秒），请检查网络或在模型设置中增加超时时间`);
    if(error instanceof Error && /^(模型|已停止)/.test(error.message))throw error;
    if(error instanceof SyntaxError)throw new Error('模型响应格式无效，请检查接口协议或关闭流式响应后重试');
    const detail=error as {message?:string;cause?:{code?:string}};
    const code=detail.cause?.code??detail.message??'';
    if(/NAME_NOT_RESOLVED|ENOTFOUND|EAI_AGAIN/.test(code))throw new Error('模型地址无法解析，请检查 Base URL、DNS 和系统代理');
    if(/CERT_|SSL_|TLS_/.test(code))throw new Error('模型 HTTPS 证书验证失败，请检查系统时间、证书和代理配置');
    if(/CONNECTION_REFUSED|ECONNREFUSED|PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED/.test(code))throw new Error('模型连接被拒绝，请检查接口地址、系统代理及代理服务是否运行');
    if(/TIMED_OUT|ETIMEDOUT|CONNECT_TIMEOUT/.test(code))throw new Error('模型网络连接超时，请检查系统代理和网络连通性');
    throw new Error('模型网络连接失败或响应中断，请检查系统代理和网络后重试');
  }
}
