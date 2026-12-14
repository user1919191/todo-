import { useEffect, useRef, useState } from 'react';
import type { Task } from '../../../../../types/models';
import { useListStore } from '../../navigation/listStore';

export function PredecessorEditor({ ids, taskId, disabled, onChange }: {
 ids: string[]; taskId?: string; disabled?: boolean; onChange: (ids: string[]) => void;
}) {
 const [input, setInput] = useState(''), [error, setError] = useState('');
 const [candidate, setCandidate] = useState<Task | null>(null), [looking, setLooking] = useState(false);
 const [summaries, setSummaries] = useState<Record<string, Task | null>>({});
 const sequence = useRef(0), previousIds=useRef(ids.join('|'));
 const lists = useListStore(s => s.lists), groups = useListStore(s => s.projectGroups);
 useEffect(() => {
  let live = true;
  void Promise.all(ids.map(async id => [id, await window.electronAPI.tasks.get(id).catch(() => null)] as const))
   .then(rows => { if (live) setSummaries(Object.fromEntries(rows)); });
  return () => { live = false; };
 }, [ids.join('|')]);
 useEffect(()=>{const next=ids.join('|');if(previousIds.current!==next){previousIds.current=next;sequence.current++;setCandidate(null);setLooking(false);}},[ids.join('|')]);
 useEffect(() => () => { sequence.current++; }, []);
 const location = (task: Task) => {
  const list = lists.find(l => l.id === task.listId);
  return task.listId === 'inbox' ? '无项目' : `${groups.find(g => g.id === list?.groupId)?.name ?? '未分组'} / ${list?.name ?? '未知项目'}`;
 };
 async function lookup() {
  const id = input.trim(), request = ++sequence.current;
  setCandidate(null); setError('');
  if (!id || id.length > 200) { setError('请输入完整任务 ID。'); return; }
  if (id === taskId) { setError('任务不能成为自己的前置任务。'); return; }
  if (ids.includes(id)) { setError('已添加该前置任务。'); return; }
  setLooking(true);
  try {
   const found = await window.electronAPI.tasks.get(id);
   if (request !== sequence.current) return;
   if (!found) setError('未找到任务，或任务已移入回收站。');
   else if (found.isArchived || found.listArchived || found.status === 'canceled' || lists.find(l => l.id === found.listId)?.isArchived) setError('已取消或归档的任务不能作为新的前置任务。');
   else setCandidate(found);
  } catch { if (request === sequence.current) setError('查询失败，请重试。'); }
  finally { if (request === sequence.current) setLooking(false); }
 }
 return <section className="predecessor-field" aria-label="前置任务">
  <div className="predecessor-heading"><strong>前置任务（{ids.length}）</strong></div>
  <div className="predecessor-search"><input aria-label="前置任务 ID" placeholder="粘贴完整任务 ID" value={input} disabled={disabled}
   onChange={e => { sequence.current++; setInput(e.target.value); setCandidate(null); setError(''); setLooking(false); }}
   onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void lookup(); } }} />
   <button type="button" disabled={disabled || looking || !input.trim()} onClick={() => void lookup()}>{looking ? '查找中…' : '查找'}</button></div>
  {error && <p role="alert" className="predecessor-error">{error}</p>}
  {candidate && <div className="predecessor-result"><div><strong>{candidate.title}</strong><span>{location(candidate)} · {candidate.status === 'done' ? '已完成' : '未完成'}</span><code>{candidate.id}</code></div>
   <button type="button" disabled={disabled || ids.includes(candidate.id)} onClick={() => { onChange([...ids, candidate.id]); setCandidate(null); setInput(''); }}>添加前置</button></div>}
  {!ids.length && <p className="quick-field-hint">未设置，可随时开始</p>}
  <ul className="dependency-list">{ids.map(id => <li key={id}><div><button type="button" disabled={!taskId || !summaries[id]} onClick={() => { if (taskId) import('../../settings/uiStore').then(m => m.useUIStore.getState().selectTask(id)); }}>{summaries[id]?.title ?? id}</button><small>{summaries[id] ? `${location(summaries[id]!)} · ${summaries[id]!.status === 'done' ? '已完成' : '未完成'}` : '不可用或正在读取'} </small></div><button type="button" disabled={disabled} aria-label={`移除前置 ${summaries[id]?.title ?? id}`} onClick={() => onChange(ids.filter(value => value !== id))}>移除</button></li>)}</ul>
 </section>;
}
