import { createHmac } from 'node:crypto';
export function validateWebhookUrl(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.hostname !== 'open.feishu.cn' || (url.port && url.port !== '443') || !/^\/open-apis\/bot\/v2\/hook\/[a-zA-Z0-9-]+$/.test(url.pathname) || url.username || url.password || url.search || url.hash) throw new Error('仅支持飞书官方 HTTPS 机器人 Webhook');
  return url.href;
}
export function feishuSign(timestamp: string, secret: string) { return createHmac('sha256', `${timestamp}\n${secret}`).update('').digest('base64'); }
export function truncateUtf8(text: string, bytes = 12000) {
  if (Buffer.byteLength(text) <= bytes) return text;
  const marker=bytes>=Buffer.byteLength('…（截断）')?'…（截断）':'';
  let result = '',used=0; for (const char of text) { const size=Buffer.byteLength(char);if(used+size>bytes-Buffer.byteLength(marker))break;result+=char;used+=size; } return result + marker;
}
export type SendResult = { state: 'accepted' | 'failed' | 'rate_limited' | 'unknown'; error?: string; retryAfter?: number };
export async function sendFeishu(url: string, secret: string, text: string, fetcher: typeof fetch = fetch): Promise<SendResult> {
  validateWebhookUrl(url);
  const timestamp = String(Math.floor(Date.now() / 1000));
  let content=truncateUtf8(text);
  const encode=()=>JSON.stringify({ timestamp,sign:feishuSign(timestamp,secret),msg_type:'text',content:{text:content} });
  let body=encode();while(Buffer.byteLength(body)>19000){content=truncateUtf8(content,Math.floor(Buffer.byteLength(content)*.8));body=encode();}
  try {
    const response = await fetcher(url, { method:'POST', redirect:'manual', signal:AbortSignal.timeout(10000), headers:{'Content-Type':'application/json'}, body });
    if (response.status === 429) { const header=response.headers.get('retry-after'),seconds=Number(header),delay=Number.isFinite(seconds)&&seconds>0?seconds*1000:header?Date.parse(header)-Date.now():NaN;return { state:'rate_limited',error:'平台限流',retryAfter:Number.isFinite(delay) && delay>0?Math.min(delay,300000):5000 }; }
    if (response.status >= 500) return { state:'unknown',error:'平台服务异常，受理状态未知' };
    if (!response.ok) return { state:'failed',error:'HTTP 请求被拒绝（' + response.status + '）' };
    const reader = response.body?.getReader(); if (!reader) return {state:'unknown',error:'平台响应为空'};
    let responseText = ''; const decoder = new TextDecoder(); let size=0;
    while (true) { const {done,value} = await reader.read(); if (done) break; size += value.byteLength; if (size > 32768) { await reader.cancel(); return {state:'unknown',error:'平台响应过大'}; } responseText += decoder.decode(value,{stream:true}); }
    const data = JSON.parse(responseText + decoder.decode()); const code = data.code ?? data.StatusCode;
    if (code === 0) return {state:'accepted'};
    if (code === 11232 || code === 9499) return {state:'rate_limited',error:'平台限流',retryAfter:5000};
    return {state:'failed',error:'平台业务拒绝，请检查签名、关键词和机器人配置'};
  } catch { return {state:'unknown',error:'网络中断、响应无效或超时，受理状态未知'}; }
}
