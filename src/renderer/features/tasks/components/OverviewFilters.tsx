import { useState } from 'react';
import { useListStore } from '../../navigation/listStore';
import { emptyOverviewFilter, type OverviewFilter, type TimeField } from '../task-filters';

interface SavedFilter {name:string;filter:OverviewFilter}
const key='dolist-overview-filters-v1';
function readSaved():SavedFilter[] {
  try { const value=JSON.parse(localStorage.getItem(key)??'[]');return Array.isArray(value)?value.filter(v=>v&&typeof v.name==='string'&&v.filter&&Object.keys(emptyOverviewFilter).every(k=>typeof v.filter[k]==='string')&&['plannedDate','dueDate','completedAt','createdAt'].includes(v.filter.timeField)).slice(0,30):[]; } catch {return [];}
}
export function OverviewFilters({value,onChange,count}:{value:OverviewFilter;onChange:(filter:OverviewFilter)=>void;count:number}) {
  const lists=useListStore(s=>s.lists),groups=useListStore(s=>s.projectGroups);
  const [saved,setSaved]=useState(readSaved),[name,setName]=useState(''),[selected,setSelected]=useState(''),[error,setError]=useState('');
  const patch=(data:Partial<OverviewFilter>)=>{setSelected('');onChange({...value,...data});};
  const persist=(next:SavedFilter[])=>{try{localStorage.setItem(key,JSON.stringify(next));setSaved(next);setError('');return true;}catch{setError('筛选无法保存，请检查本机存储空间。');return false;}};
  return <section className="overview-filters" aria-label="任务总览筛选">
    <div className="filter-fields">
      <label>项目集<select value={value.groupId} onChange={e=>patch({groupId:e.target.value,listId:''})}><option value="">全部项目集</option><option value="__ungrouped__">未分组</option>{groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
      <label>项目<select value={value.listId} onChange={e=>patch({listId:e.target.value})}><option value="">全部项目</option>{lists.filter(l=>!l.isArchived&&(!value.groupId||(value.groupId==='__ungrouped__'?!l.groupId:l.groupId===value.groupId))).map(l=><option key={l.id} value={l.id}>{l.id==='inbox'?'无项目':l.name}</option>)}</select></label>
      <label>优先级<select value={value.priority} onChange={e=>patch({priority:e.target.value})}><option value="">全部优先级</option>{['无优先级','低优先级','中优先级','高优先级'].map((n,i)=><option key={i} value={i}>{n}</option>)}</select></label>
      <label>状态<select value={value.status} onChange={e=>patch({status:e.target.value})}><option value="">全部状态</option><option value="todo">未完成（含进行中）</option><option value="doing">进行中</option><option value="done">已完成</option><option value="canceled">已取消</option></select></label>
      <label>时间字段<select value={value.timeField} onChange={e=>patch({timeField:e.target.value as TimeField})}><option value="plannedDate">计划日期</option><option value="dueDate">截止日期</option><option value="completedAt">完成日期</option><option value="createdAt">创建日期</option></select></label>
      <label>开始日期<input type="date" value={value.from} max={value.to||undefined} onChange={e=>patch({from:e.target.value})}/></label>
      <label>结束日期<input type="date" value={value.to} min={value.from||undefined} onChange={e=>patch({to:e.target.value})}/></label>
      <label>关键词<input type="search" placeholder="搜索标题或备注" value={value.search} onChange={e=>patch({search:e.target.value})}/></label>
    </div>
    <div className="filter-presets">
      <label>自定义筛选<select value={selected} onChange={e=>{setSelected(e.target.value);const item=saved.find(s=>s.name===e.target.value);if(item)onChange({...emptyOverviewFilter,...item.filter});}}><option value="">选择已保存筛选</option>{saved.map(s=><option key={s.name} value={s.name}>{s.name}</option>)}</select></label>
      <label>筛选名称<input value={name} maxLength={50} placeholder="例如：本月重要任务" onChange={e=>setName(e.target.value)}/></label>
      <button type="button" disabled={!name.trim()||saved.length>=30&&!saved.some(s=>s.name===name.trim())} onClick={()=>{const n=name.trim();if(persist([...saved.filter(s=>s.name!==n),{name:n,filter:{...value}}])){setSelected(n);setName('');}}}>保存筛选</button>
      <button type="button" disabled={!selected} onClick={()=>{if(persist(saved.filter(s=>s.name!==selected)))setSelected('');}}>删除筛选</button>
      <button type="button" onClick={()=>{onChange({...emptyOverviewFilter});setSelected('');}}>清空条件</button>
      <span role="status">匹配 {count} 项</span>
    </div>
    {value.from&&value.to&&value.from>value.to&&<p role="alert">开始日期不能晚于结束日期。</p>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
