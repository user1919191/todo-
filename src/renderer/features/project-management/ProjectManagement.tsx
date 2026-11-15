import { useState } from 'react';
import { useListStore } from '../navigation/listStore';
import { useUIStore } from '../settings/uiStore';
import { Plus,Trash2 } from 'lucide-react';
export default function ProjectManagement(){
 const {lists,projectGroups,createProjectGroup,updateProjectGroup,deleteProjectGroup,updateList}=useListStore();
 const [name,setName]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function run(action:()=>Promise<unknown>){setBusy(true);setError('');try{await action()}catch(e){setError(String((e as Error).message??'操作未完成'))}finally{setBusy(false)}}
 return <section className="feature-page"><header className="feature-heading"><div><h2>管理项目集</h2><p>按项目组整理清单。无项目任务保留在任务总览。</p></div></header>
 <form className="feature-toolbar" onSubmit={e=>{e.preventDefault();if(!name.trim())return;void run(async()=>{await createProjectGroup({name:name.trim()});setName('')})}}><input aria-label="新项目组名称" placeholder="项目组名称" value={name} onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.nativeEvent.isComposing&&e.key==='Enter')e.preventDefault()}} maxLength={1000} disabled={busy} className="detail-small-input"/><button type="submit" disabled={busy||!name.trim()}><Plus size={14}/>新建项目组</button></form>
 {error&&<p role="alert" className="inline-error">{error}</p>}
 {projectGroups.map(group=><section className="distribution" key={group.id}><div className="feature-toolbar"><input aria-label={'项目组名称：'+group.name} defaultValue={group.name} key={group.name} disabled={busy} maxLength={1000} onBlur={e=>{const value=e.target.value.trim();if(value&&value!==group.name)void run(()=>updateProjectGroup(group.id,{name:value}))}} className="detail-small-input"/><input aria-label={'项目组颜色：'+group.name} type="color" value={group.color??'#0f766e'} onChange={e=>void run(()=>updateProjectGroup(group.id,{color:e.target.value}))} disabled={busy}/>{group.id!=='default-group'&&<button type="button" title="删除项目组，项目迁至默认项目组" aria-label={'删除项目组：'+group.name} disabled={busy} onClick={()=>{if(window.confirm('删除项目组“'+group.name+'”？其中项目将移动到默认项目组。'))void run(()=>deleteProjectGroup(group.id))}}><Trash2 size={14}/></button>}</div>
 {lists.filter(l=>l.id!=='inbox'&&l.groupId===group.id).map(list=><div className="feature-toolbar" key={list.id}><button onClick={()=>{useListStore.getState().setActiveList(list.id);useUIStore.getState().setCurrentView('list')}}>{list.name}</button><select aria-label={'移动项目：'+list.name} value={group.id} disabled={busy} onChange={e=>void run(()=>updateList(list.id,{groupId:e.target.value||null}))}><option value="">未分组</option>{projectGroups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></div>)}
 </section>)}
 <section className="distribution"><h3>未分组项目</h3>{lists.filter(l=>l.id!=='inbox'&&!l.groupId).map(list=><div key={list.id} className="feature-toolbar"><span>{list.name}</span><select aria-label={'移动项目：'+list.name} value="" disabled={busy} onChange={e=>void run(()=>updateList(list.id,{groupId:e.target.value||null}))}><option value="">未分组</option>{projectGroups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></div>)}</section>
 </section>
}
