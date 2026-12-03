import { BrowserWindow, ipcMain, screen, Menu, globalShortcut, shell } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getAgentSettings, saveAgentSettings, getWebhook, saveWebhook, secret } from '../agent/settings';
import { activeModel, getAgentState, onAgentState, runAgent, stopAgent, clearAgent, undoAgent, confirmAgent, retryHistorySave } from '../agent/runtime';
import { getConversations, getConversationEntries, deleteConversation, recoverConversationHistory } from '../agent/history';
import { authHeaders, endpoint, requestModel, modelFetch } from '../agent/providers';
import { sendFeishu } from '../notifications/feishu-webhook';
import { deliveryRecords, invalidateDeliveries } from '../notifications/dispatcher';
import { onApplicationChange } from '../application/events';
import { pomodoroCommand, pomodoroState, initPomodoro } from '../services/pomodoro';
import { dbGet, dbRun } from '../db/client';
let float:BrowserWindow|null=null,chat:BrowserWindow|null=null,desktop:BrowserWindow;
const origins=new Map<number,string>();
function check(event:Electron.IpcMainInvokeEvent,windows:(BrowserWindow|null)[]){
  if(!windows.some(w=>w&&!w.isDestroyed()&&w.webContents===event.sender)||event.senderFrame!==event.sender.mainFrame||event.senderFrame.url!==origins.get(event.sender.id))throw new Error('此窗口无权调用 Agent 接口');
}
function create(mode:'float'|'chat'){
  const work=screen.getPrimaryDisplay().workArea,small=mode==='float';
  const saved=small?dbGet("SELECT value FROM app_metadata WHERE key='agentFloatPosition'"):null;
  const pos=saved?JSON.parse(saved.value):{x:work.x+work.width-64,y:work.y+Math.round(work.height*.6)};
  const window=new BrowserWindow({width:small?56:420,height:small?56:600,minWidth:small?56:340,minHeight:small?56:420,frame:false,transparent:small,resizable:!small,skipTaskbar:small,alwaysOnTop:getAgentSettings().alwaysOnTop,show:false,backgroundColor:small?'#00000000':'#f7f8fa',x:small?pos.x:work.x+work.width-440,y:small?pos.y:work.y+Math.max(0,work.height-630),webPreferences:{preload:path.join(__dirname,'../preload/agent.js'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  const url=process.env.ELECTRON_RENDERER_URL?process.env.ELECTRON_RENDERER_URL.replace(/\/$/,'')+'/agent.html?mode='+mode:pathToFileURL(path.join(__dirname,'../renderer/agent.html')).href+'?mode='+mode;
  origins.set(window.webContents.id,url);
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));window.webContents.on('will-navigate',event=>event.preventDefault());
  if(small)window.webContents.on('context-menu',()=>Menu.buildFromTemplate([{label:'展开或收起对话',click:()=>toggleAgent()},{label:'隐藏悬浮按钮（可从托盘恢复）',click:()=>window.hide()},{label:'关闭对话窗口',click:()=>chat?.destroy()}]).popup({window}));
  window.once('ready-to-show',()=>{clamp(window);small?window.showInactive():window.show();});
  const webContentsId=window.webContents.id;
  window.on('closed',()=>{origins.delete(webContentsId);if(small)float=null;else chat=null;});
  void window.loadURL(url).catch(()=>{if(!window.isDestroyed())window.destroy();});return window;
}
function clamp(window:BrowserWindow){const bounds=window.getBounds(),work=screen.getDisplayMatching(bounds).workArea;window.setBounds({x:Math.round(Math.max(work.x,Math.min(bounds.x,work.x+work.width-bounds.width))),y:Math.round(Math.max(work.y,Math.min(bounds.y,work.y+work.height-bounds.height)))});}
export function showAgent(){if(!getAgentSettings().enabled)return;if(!float)float=create('float');else float.showInactive();}
export function toggleAgent(){if(!getAgentSettings().enabled)throw new Error('请先在设置中启用 TodoAgent');if(chat){chat.destroy();return;}chat=create('chat');}
export function stopAgentWindows(){stopAgent();float?.destroy();chat?.destroy();}
export function registerAgent(main:BrowserWindow){
  recoverConversationHistory();
  let shortcut='',shortcutError='';
  const saved=getAgentSettings();if(saved.enabled&&saved.shortcut){try{if(globalShortcut.isRegistered(saved.shortcut)||!globalShortcut.register(saved.shortcut,()=>toggleAgent()))shortcutError='Agent 快捷键注册失败，请在设置中修改';else shortcut=saved.shortcut;}catch{shortcutError='Agent 快捷键无效，请在设置中修改';}}
  desktop=main;origins.set(main.webContents.id,process.env.ELECTRON_RENDERER_URL??pathToFileURL(path.join(__dirname,'../renderer/index.html')).href);
  // The main window may already be loading; use its committed URL for an exact origin check.
  main.webContents.on('did-finish-load',()=>origins.set(main.webContents.id,main.webContents.getURL()));
  function handle(name:string,scope:'settings'|'chat'|'all'|'float',handler:(...args:any[])=>any){ipcMain.handle('agent:'+name,(event,...args)=>{check(event,scope==='settings'?[desktop]:scope==='chat'?[chat]:scope==='float'?[float]:[desktop,float,chat]);if(JSON.stringify(args).length>100000)throw new Error('请求过大');return handler(...args);});}
  handle('settings','settings',()=>({...getAgentSettings(),shortcutError}));
  handle('saveSettings','settings',value=>{
    const candidate=value?.enabled?value.shortcut??'':'';let registered=false;
    if(candidate&&candidate!==shortcut){try{if(typeof candidate!=='string'||globalShortcut.isRegistered(candidate)||!globalShortcut.register(candidate,()=>toggleAgent()))throw new Error();registered=true;}catch{throw new Error('快捷键无效或已被占用，请选择其他组合');}}
    let result;try{result=saveAgentSettings(value);}catch(error){if(registered)globalShortcut.unregister(candidate);throw error;}
    if(shortcut&&shortcut!==candidate)globalShortcut.unregister(shortcut);shortcut=candidate;shortcutError='';
    if(!result.enabled)stopAgentWindows();else{showAgent();float?.setAlwaysOnTop(result.alwaysOnTop);chat?.setAlwaysOnTop(result.alwaysOnTop);}return result;
  });
  handle('testModel','settings',async()=>{const{provider,model,key}=activeModel();const result=await requestModel(provider,model,key,[{role:'user',content:'Call connection_check with value ok. Do not access any tasks.'}],[{name:'connection_check',description:'A harmless connection test.',parameters:{type:'object',properties:{value:{type:'string',enum:['ok']}},required:['value'],additionalProperties:false}}],AbortSignal.timeout(model.timeoutSeconds*1000));return result.calls.some(c=>c.name==='connection_check'&&JSON.parse(c.arguments).value==='ok')?'认证、流式响应及工具调用可用':'仅文本可用；未通过 Agent 工具调用测试';});
  handle('models','settings',async(id)=>{const config=getAgentSettings(),provider=config.providers.find(p=>p.id===id);if(!provider)throw new Error('供应商不存在');try{const response=await modelFetch(endpoint(provider,'/models'),{redirect:'error',signal:AbortSignal.timeout(10000),headers:authHeaders(provider,secret('provider:'+provider.id+':key'))});if(!response.ok)throw 0;const reader=response.body!.getReader();let bytes=0,body='';const decoder=new TextDecoder();try{while(true){const{done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>262144)throw 0;body+=decoder.decode(value,{stream:true});}}finally{await reader.cancel();}return(JSON.parse(body+decoder.decode()).data??[]).slice(0,200).map((m:any)=>String(m.id));}catch{throw new Error('无法获取模型列表，仍可手动填写 Model');}});
  handle('webhook','settings',()=>getWebhook());
  handle('saveWebhook','settings',value=>{const result=saveWebhook(value);invalidateDeliveries();return result;});
  handle('testWebhook','settings',async()=>{if(!getWebhook().configured)throw new Error('请先保存 URL 和签名密钥');const result=await sendFeishu(secret('feishu-url'),secret('feishu-secret'),'DoList 测试提醒：连接验证，不包含真实任务。');return result.state==='accepted'?'飞书已受理测试消息（不代表已读）':result.error??'投递失败';});
  handle('deliveries','settings',()=>deliveryRecords());
  handle('history','settings',page=>getConversations(page));
  handle('historyEntries','settings',(id,page)=>getConversationEntries(id,page));
  handle('deleteConversation','settings',id=>{if(id===getAgentState().conversationId)clearAgent();deleteConversation(id);});
  handle('newConversation','chat',()=>clearAgent());
  handle('retryHistorySave','chat',()=>retryHistorySave());
  handle('openLink','all',async value=>{if(typeof value!=='string'||value.length>4096)throw new Error('链接无效');const url=new URL(value);if(!['https:','http:'].includes(url.protocol)||url.username||url.password)throw new Error('仅支持 HTTP/HTTPS 链接');await shell.openExternal(url.href);});
  handle('openDesktop','chat',(target,taskId)=>{
    if(!['task','today-board','projects','statistics','trash','overview','backup','export','maintenance','appearance','sound','agent','agent-history','feishu','pomodoro'].includes(target))throw new Error('桌面入口无效');
    if(target==='task'&&(typeof taskId!=='string'||!dbGet('SELECT id FROM tasks WHERE id=? AND deleted_at IS NULL',[taskId])))throw new Error('任务不存在');
    desktop.show();desktop.focus();desktop.webContents.send('agent:desktop',{target,taskId:target==='task'?taskId:undefined});
  });
  handle('confirm','chat',(token,accept)=>confirmAgent(token,accept));
  handle('state','chat',()=>getAgentState());handle('send','chat',(text,id)=>runAgent(text,id));handle('stop','chat',()=>stopAgent());handle('clear','chat',()=>clearAgent());handle('undo','chat',(token,id)=>undoAgent(token,id));
  handle('toggle','all',()=>toggleAgent());handle('close','all',()=>{chat?.destroy();});
  handle('move','float',(x,y,end)=>{if(!float||![x,y].every(n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<100000)||typeof end!=='boolean')throw new Error('窗口位置无效');float.setPosition(Math.round(x),Math.round(y));clamp(float);if(end){const bounds=float.getBounds(),work=screen.getDisplayMatching(bounds).workArea;float.setPosition(bounds.x<work.x+work.width/2?work.x+4:work.x+work.width-bounds.width-4,bounds.y);dbRun("INSERT OR REPLACE INTO app_metadata VALUES ('agentFloatPosition',?)",[JSON.stringify(float.getPosition().reduce((p,n,i)=>({...p,[i?'y':'x']:n}),{}))]);}});
  handle('pomodoro','all',(action,input)=>pomodoroCommand(action,input));
  handle('pomodoroMigrate','settings',input=>pomodoroCommand('migrate',input));
  onAgentState(state=>{if(chat&&!chat.isDestroyed())chat.webContents.send('agent:state',state);});
  let changeTimer:NodeJS.Timeout|undefined,pendingChange:any;
  main.on('closed',()=>{if(changeTimer)clearTimeout(changeTimer);});
  onApplicationChange(event=>{
    if(event.topic==='database.restored')initPomodoro();
    if(event.topic!=='pomodoro.changed'){
      pendingChange=event;
      if(!changeTimer)changeTimer=setTimeout(()=>{changeTimer=undefined;for(const w of [desktop,chat])if(w&&!w.isDestroyed())w.webContents.send('agent:changed',pendingChange);},16);
    }
    if(event.topic==='pomodoro.changed'||event.topic==='database.restored')for(const w of [desktop,chat])if(w&&!w.isDestroyed())w.webContents.send('agent:pomodoro',pomodoroState());
  });
  screen.on('display-removed',()=>{for(const w of [float,chat])if(w)clamp(w);});screen.on('display-metrics-changed',()=>{for(const w of [float,chat])if(w)clamp(w);});
  showAgent();
}
