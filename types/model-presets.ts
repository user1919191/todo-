import type { AgentModel, ProviderProfile } from './agent';
export const MODEL_PRESETS = [
  {id:'deepseek',name:'DeepSeek',baseUrl:'https://api.deepseek.com',model:'deepseek-flash',auth:'bearer'},
  {id:'qwen',name:'千问（百炼中国内地）',baseUrl:'https://dashscope.aliyuncs.com/compatible-mode/v1',model:'qwen-plus',auth:'bearer'},
  {id:'hunyuan',name:'腾讯混元',baseUrl:'https://api.hunyuan.cloud.tencent.com/v1',model:'hunyuan-turbos-latest',auth:'bearer'},
  {id:'glm',name:'智谱 GLM',baseUrl:'https://open.bigmodel.cn/api/paas/v4',model:'glm-5.4',auth:'bearer'},
  {id:'kimi',name:'Kimi（月之暗面）',baseUrl:'https://api.moonshot.cn/v1',model:'kimi-k3.1-pro',auth:'bearer'},
  {id:'xiaomi',name:'小米 MiMo',baseUrl:'https://api.xiaomimimo.com/v1',model:'mimo-v2.6-pro',auth:'api-key',authHeader:'api-key'},
] as const;
export function presetProfile(presetId:string):{provider:ProviderProfile;model:AgentModel}{
  const preset=MODEL_PRESETS.find(p=>p.id===presetId);if(!preset)throw new Error('模型预设不存在');
  return {provider:{id:'preset-'+preset.id,name:preset.name,protocol:'openai-chat-completions',baseUrl:preset.baseUrl,auth:preset.auth,...('authHeader' in preset?{authHeader:preset.authHeader}:{}),enabled:true,allowHttp:false},
    model:{id:'preset-'+preset.id+'-model',providerId:'preset-'+preset.id,model:preset.model,label:preset.name,contextBudget:12000,timeoutSeconds:30,stream:true}};
}
