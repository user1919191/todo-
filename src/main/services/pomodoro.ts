import { randomUUID } from 'node:crypto';
import { dbGet, dbRun, composeTransaction, afterDatabaseCommit } from '../db/client';
import { taskRepo } from '../db/repositories/tasks.repo';
import { focusCommand } from './focus';
import { schedulePomodoro } from '../scheduler';
import { cancelPomodoroDelivery } from '../notifications/dispatcher';
import { publishChange,onApplicationChange } from '../application/events';

const defaults = { workDuration:25,shortBreakDuration:5,longBreakDuration:15,longBreakInterval:4,autoStartBreaks:false,autoStartWork:false };
let state:any;
let sessionId:string|null=null, jobId:string|undefined;
onApplicationChange(event=>{
  if(event.topic!=='tasks.changed'||!state?.currentTaskId||state.status==='idle')return;
  const task=taskRepo.findById(state.currentTaskId);
  if(!task||task.status!=='todo'){pomodoroCommand('reset');pomodoroCommand('setTaskId',null);}
});
function initial() { return {status:'idle',phase:'work',timeRemaining:1500,sessionDuration:1500,deadline:null,currentTaskId:null,showPauseConfirm:false,completedPomodoros:0,totalWorkTime:0,todayPomodoros:0,todayWorkTime:0,lastResetDate:new Date().toDateString(),settings:{...defaults}}; }
export function initPomodoro() {
  if(jobId)schedulePomodoro(null,jobId);
  const saved=dbGet("SELECT value FROM app_metadata WHERE key='pomodoroState'");state=saved?JSON.parse(saved.value):initial();
  // An interrupted process does not count unattended time or silently restart a focus session.
  if(state.status==='running'){state.timeRemaining=Math.max(1,Math.ceil((state.deadline-Date.now())/1000));state.status='paused';state.deadline=null;save();}
  sessionId=null;jobId=undefined;
}
function seconds(phase:string) { return (phase==='work'?state.settings.workDuration:phase==='shortBreak'?state.settings.shortBreakDuration:state.settings.longBreakDuration)*60; }
function save() { dbRun("INSERT OR REPLACE INTO app_metadata(key,value) VALUES ('pomodoroState',?)",[JSON.stringify(state)]);afterDatabaseCommit(()=>publishChange('pomodoro.changed')); }
function remaining() { return state.status==='running'?Math.max(0,Math.ceil((state.deadline-Date.now())/1000)):state.timeRemaining; }
export function pomodoroState() { if(!state)initPomodoro();return {...structuredClone(state),timeRemaining:remaining()}; }
function stopSession(cancel=true,finishAt?:string) {
  if(sessionId){focusCommand({action:'finish',sessionId},finishAt);sessionId=null;}
  if(cancel && jobId){const id=jobId;afterDatabaseCommit(()=>{schedulePomodoro(null,id);cancelPomodoroDelivery(id);});jobId=undefined;}
}
function start() {
  if(state.status==='running')return;
  if(state.phase==='work'){
    if(sessionId)focusCommand({action:'resume',sessionId});
    else{sessionId=randomUUID();focusCommand({action:'start',sessionId,taskId:state.currentTaskId,targetSeconds:state.sessionDuration});}
  }
  state.status='running';state.deadline=Date.now()+state.timeRemaining*1000;state.showPauseConfirm=false;
  jobId='pomodoro:'+randomUUID();const job={id:jobId,dueAt:state.deadline,taskId:state.currentTaskId,phase:state.phase,durationMinutes:Math.ceil(state.sessionDuration/60)};afterDatabaseCommit(()=>schedulePomodoro(job));
}
export function pomodoroDue() {
  if(!state || state.status!=='running' || state.deadline>Date.now())return;
  const before=structuredClone(state),previousSession=sessionId,previousJob=jobId;
  try { composeTransaction(()=>finishDue()); } catch(error) { state=before;sessionId=previousSession;jobId=previousJob;throw error; }
}
function finishDue() {
  const today=new Date().toDateString();if(state.lastResetDate!==today){state.lastResetDate=today;state.todayPomodoros=0;state.todayWorkTime=0;}
  stopSession(false,new Date(state.deadline).toISOString());jobId=undefined;
  const work=state.phase==='work';if(work){state.completedPomodoros++;state.todayPomodoros++;state.totalWorkTime+=state.sessionDuration;state.todayWorkTime+=state.sessionDuration;}
  state.phase=!work?'work':state.completedPomodoros%state.settings.longBreakInterval===0?'longBreak':'shortBreak';
  state.timeRemaining=state.sessionDuration=seconds(state.phase);state.status='idle';state.deadline=null;
  if(state.phase==='work'?state.settings.autoStartWork:state.settings.autoStartBreaks)start();save();
}
export function pomodoroCommand(action:string,input?:any):any {
  if(action==='status')return pomodoroState();
  if(action==='migrate'&&dbGet("SELECT value FROM app_metadata WHERE key='pomodoroState'"))return pomodoroState();
  // Validate and commit authority state and focus intervals together. If a write lock
  // rejects the operation, the in-memory projection must also remain unchanged.
  if(!state)initPomodoro();
  const before=structuredClone(state),previousSession=sessionId,previousJob=jobId;
  try{return composeTransaction(()=>command(action,input));}
  catch(error){state=before;sessionId=previousSession;jobId=previousJob;throw error;}
}
function command(action:string,input?:any) {
  if(!state)initPomodoro();
  const today=new Date().toDateString();if(state.lastResetDate!==today){state.lastResetDate=today;state.todayPomodoros=0;state.todayWorkTime=0;}
  if(action==='status')return pomodoroState();
  if(action==='migrate'){
    if(!input||typeof input!=='object')throw new Error('旧番茄钟设置无效');
    if(input.settings)command('updateSettings',input.settings);
    for(const key of ['completedPomodoros','totalWorkTime','todayPomodoros','todayWorkTime']){
      const value=input[key];if(value!==undefined){if(!Number.isSafeInteger(value)||value<0||value>1e12)throw new Error('旧番茄钟统计无效');state[key]=value;}
    }
    if(input.lastResetDate!==new Date().toDateString()){state.todayPomodoros=0;state.todayWorkTime=0;}
    save();return pomodoroState();
  }
  if(action==='start'){if(input?.minutes!==undefined){if(!Number.isInteger(input.minutes)||input.minutes<1||input.minutes>150)throw new Error('专注时长须为 1–150 分钟');if(state.status!=='idle')throw new Error('请先停止当前番茄钟');state.timeRemaining=state.sessionDuration=input.minutes*60;state.phase='work';}if(input?.taskId!==undefined){if(input.taskId!==null&&!taskRepo.findById(input.taskId))throw new Error('任务不存在');if(state.status!=='idle')throw new Error('计时中不能更换任务');state.currentTaskId=input.taskId;}start();}
  else if(action==='resume')start();
  else if(action==='pause'){if(state.status==='running'){state.timeRemaining=remaining();if(sessionId)focusCommand({action:'pause',sessionId});if(jobId){const id=jobId;afterDatabaseCommit(()=>{schedulePomodoro(null,id);cancelPomodoroDelivery(id);});}state.status='paused';state.deadline=null;state.showPauseConfirm=!!state.currentTaskId;}}
  else if(action==='reset'||action==='stop'){stopSession();state.status='idle';state.phase='work';state.deadline=null;state.timeRemaining=state.sessionDuration=seconds('work');state.showPauseConfirm=false;}
  else if(action==='skip'){stopSession();state.phase=state.phase==='work'?'shortBreak':'work';state.status='idle';state.deadline=null;state.timeRemaining=state.sessionDuration=seconds(state.phase);}
  else if(action==='setTaskId'){if(state.status!=='idle')throw new Error('计时中不能更换任务');if(input!==null&&!taskRepo.findById(input))throw new Error('任务不存在');state.currentTaskId=input;}
  else if(action==='updateSettings'){
    if(!input||typeof input!=='object'||Object.keys(input).some(k=>!Object.hasOwn(defaults,k)))throw new Error('番茄钟设置无效');
    for(const [key,value] of Object.entries(input)){if(key.startsWith('auto')){if(typeof value!=='boolean')throw new Error('自动开始设置无效');}else if(!Number.isInteger(value)||Number(value)<1||Number(value)>(key==='longBreakInterval'?12:150))throw new Error('番茄钟时长无效');}
    state.settings={...state.settings,...input};if(state.status==='idle')state.timeRemaining=state.sessionDuration=seconds(state.phase);
  }
  else if(action==='confirmPause'||action==='dismissPauseConfirm')state.showPauseConfirm=false;
  else throw new Error('未知番茄钟操作');
  save();return pomodoroState();
}
