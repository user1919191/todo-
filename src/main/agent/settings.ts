import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { syncFile } from '../db/journal';
import type { AgentSettings, WebhookSettings } from '../../../types/agent';
import { validateWebhookUrl } from '../notifications/feishu-webhook';
import { presetProfile } from '../../../types/model-presets';

const defaults: AgentSettings = {
  enabled: false, alwaysOnTop: false, activeModelId: 'deepseek-chat-default',
  providers: [{...presetProfile('deepseek').provider,id:'deepseek-default',name:'DeepSeek 官方'}],
  models: [{...presetProfile('deepseek').model,id:'deepseek-chat-default',providerId:'deepseek-default'}],
};
interface Stored { agent: AgentSettings; webhook: WebhookSettings; secrets: Record<string, string> }
let stored: Stored | undefined;
const file = () => path.join(app.getPath('userData'), 'agent-settings.json');
function read(): Stored {
  if (stored) return stored;
  if (fs.existsSync(file())) {
    try { stored = JSON.parse(fs.readFileSync(file(), 'utf8')); }
    catch { throw new Error('Agent 设置文件无法读取，请检查配置文件'); }
  }
  return stored ??= { agent: structuredClone(defaults), webhook: { enabled: false, stagger: false, version: randomUUID() }, secrets: {} };
}
function write(value: Stored) { syncFile(file() + '.tmp', JSON.stringify(value)); fs.renameSync(file() + '.tmp', file()); stored = value; }
function encrypt(value: string) {
  if (!safeStorage.isEncryptionAvailable() || safeStorage.getSelectedStorageBackend?.() === 'basic_text') throw new Error('系统凭据加密不可用，未保存秘密');
  return safeStorage.encryptString(value).toString('base64');
}
export function secret(key: string) {
  const encrypted = read().secrets[key];
  if (!encrypted) return '';
  try { return safeStorage.decryptString(Buffer.from(encrypted, 'base64')); }
  catch { throw new Error('凭据无法解密，请在设置中重新保存'); }
}
export function getAgentSettings(): AgentSettings {
  const value = structuredClone(read().agent);
  value.providers.forEach(p => { delete p.apiKey; delete p.headers; p.configured = !!read().secrets['provider:'+p.id+':key']; p.headersConfigured=!!read().secrets['provider:'+p.id+':headers']; });
  return value;
}
function text(value: unknown, max = 200) { if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error('设置文本无效'); }
export function modelEndpoint(value: string, allowHttp: boolean) {
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash || !['https:', ...(allowHttp ? ['http:'] : [])].includes(url.protocol)) throw new Error('模型地址无效；HTTP 需要显式授权');
  return url.href.replace(/\/$/, '');
}
export function saveAgentSettings(input: AgentSettings) {
  if (!input || typeof input.enabled !== 'boolean' || typeof input.alwaysOnTop !== 'boolean' || !Array.isArray(input.providers) || input.providers.length > 16 || !Array.isArray(input.models) || input.models.length > 64) throw new Error('Agent 设置无效');
  const next = structuredClone(read()), ids = new Set<string>();
  if(input.shortcut!==undefined&&(typeof input.shortcut!=='string'||input.shortcut.length>100||(input.shortcut!==''&&!/(Control|Ctrl|Alt|Command|Cmd|Meta).*\+/i.test(input.shortcut))))throw new Error('Agent 快捷键需要 Ctrl、Alt 或 Command 等修饰键');
  const providers = input.providers.map(p => {
    text(p.id); text(p.name); if (ids.has(p.id)) throw new Error('供应商编号重复'); ids.add(p.id);
    if (!['openai-chat-completions','openai-responses','anthropic-messages'].includes(p.protocol) || !['bearer','api-key','none'].includes(p.auth) || typeof p.enabled !== 'boolean' || typeof p.allowHttp !== 'boolean') throw new Error('供应商协议或认证无效');
    if(p.authHeader!==undefined&&!['x-api-key','api-key'].includes(p.authHeader))throw new Error('认证请求头无效');
    if (p.apiKey !== undefined) {
      if (typeof p.apiKey !== 'string' || p.apiKey.length > 8192) throw new Error('密钥无效');
      const key = p.apiKey.trim();
      if (p.apiKey && !key) throw new Error('密钥不能为空白字符');
      if (/^Bearer\s/i.test(key)) throw new Error('API Key 只需填写密钥本身，不要包含 Bearer 前缀');
      if (/[\r\n]/.test(key)) throw new Error('API Key 不能包含换行，请重新复制完整密钥');
      if (key) next.secrets['provider:'+p.id+':key'] = encrypt(key); else delete next.secrets['provider:'+p.id+':key'];
    }
    if(p.headers!==undefined){
      if(!p.headers||typeof p.headers!=='object'||Array.isArray(p.headers)||Object.keys(p.headers).length>16)throw new Error('自定义请求头无效');
      for(const [key,value] of Object.entries(p.headers))if(!/^[a-zA-Z0-9_-]{1,80}$/.test(key)||['host','content-length','connection','transfer-encoding','content-type'].includes(key.toLowerCase())||typeof value!=='string'||value.length>8192||/[\r\n]/.test(value))throw new Error('自定义请求头包含禁止的名称或内容');
      if(Object.keys(p.headers).length)next.secrets['provider:'+p.id+':headers']=encrypt(JSON.stringify(p.headers));else delete next.secrets['provider:'+p.id+':headers'];
    }
    return { id:p.id,name:p.name,protocol:p.protocol,baseUrl:modelEndpoint(p.baseUrl,p.allowHttp),auth:p.auth,authHeader:p.authHeader,enabled:p.enabled,allowHttp:p.allowHttp };
  });
  const modelIds = new Set<string>();
  const models = input.models.map(m => {
    text(m.id); text(m.model); text(m.label); if (!ids.has(m.providerId) || modelIds.has(m.id)) throw new Error('模型供应商不存在或编号重复'); modelIds.add(m.id);
    if (!Number.isInteger(m.contextBudget) || m.contextBudget < 2000 || m.contextBudget > 200000 || !Number.isInteger(m.timeoutSeconds) || m.timeoutSeconds < 1 || m.timeoutSeconds > 60 || (m.temperature !== undefined && (!Number.isFinite(m.temperature) || m.temperature < 0 || m.temperature > 2)) || (m.maxTokens !== undefined && (!Number.isInteger(m.maxTokens) || m.maxTokens < 1 || m.maxTokens > 64000))) throw new Error('模型参数无效');
    if(m.stream!==undefined&&typeof m.stream!=='boolean')throw new Error('流式开关无效');
    const optionalNumbers:Record<string,number>={};
    for(const key of ['monthlyTokenBudget','inputPricePerMillion','outputPricePerMillion','monthlyCostBudget'] as const){const value=m[key];if(value!==undefined){if(!Number.isFinite(value)||value<0||value>1e12)throw new Error('模型预算或价格无效');optionalNumbers[key]=value;}}
    if(m.monthlyCostBudget!==undefined&&(m.inputPricePerMillion===undefined||m.outputPricePerMillion===undefined))throw new Error('设置费用预算前须填写输入和输出单价');
    const parameters:Record<string,string|number>={};
    if(m.parameters!==undefined){if(!m.parameters||typeof m.parameters!=='object'||Array.isArray(m.parameters))throw new Error('模型附加参数无效');for(const [key,value]of Object.entries(m.parameters)){
      if(key==='reasoning_effort'){if(!['none','minimal','low','medium','high','xhigh'].includes(String(value)))throw new Error('推理参数无效');}
      else if(!['top_p','top_k','frequency_penalty','presence_penalty','seed'].includes(key)||typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>2147483647||(key==='top_p'&&(value<0||value>1))||(['frequency_penalty','presence_penalty'].includes(key)&&Math.abs(value)>2))throw new Error('模型附加参数不受支持');
      parameters[key]=value;
    }}
    return { id:m.id, providerId:m.providerId, model:m.model, label:m.label, contextBudget:m.contextBudget, timeoutSeconds:m.timeoutSeconds,stream:m.stream??true,parameters,...optionalNumbers, ...(m.temperature === undefined ? {} : {temperature:m.temperature}), ...(m.maxTokens === undefined ? {} : {maxTokens:m.maxTokens}) };
  });
  if (!modelIds.has(input.activeModelId)) throw new Error('请选择有效的当前模型');
  for (const old of next.agent.providers) if (!ids.has(old.id)) {delete next.secrets['provider:'+old.id+':key'];delete next.secrets['provider:'+old.id+':headers'];}
  next.agent = { enabled:input.enabled,alwaysOnTop:input.alwaysOnTop,activeModelId:input.activeModelId,shortcut:input.shortcut??'',providers,models }; write(next); return getAgentSettings();
}
export function getWebhook(): WebhookSettings { const { enabled,stagger,version } = read().webhook; return { enabled,stagger,version,configured:!!read().secrets['feishu-url'] && !!read().secrets['feishu-secret'] }; }
export function saveWebhook(input: WebhookSettings) {
  if (!input || typeof input.enabled !== 'boolean' || typeof input.stagger !== 'boolean') throw new Error('推送设置无效');
  const next = structuredClone(read()); let changed = false;
  for (const [field,key] of [['url','feishu-url'],['secret','feishu-secret']] as const) {
    const value = input[field]; if (value === undefined) continue;
    if (typeof value !== 'string' || value.length > 4096) throw new Error('推送凭据无效');
    if (field === 'url' && value) validateWebhookUrl(value);
    if (value) next.secrets[key] = encrypt(value); else delete next.secrets[key]; changed = true;
  }
  if (input.enabled && (!next.secrets['feishu-url'] || !next.secrets['feishu-secret'])) throw new Error('启用推送需要 URL 和签名密钥');
  next.webhook = { enabled:input.enabled, stagger:input.stagger, version:changed || input.enabled !== next.webhook.enabled ? randomUUID() : next.webhook.version };
  write(next); return getWebhook();
}
