import { useEffect, useState } from 'react';
import type { List } from '../../../../../types/models';
import { useListStore } from '../../navigation/listStore';
export function ProjectOptions({ currentId }: { currentId: string }) {
 const lists = useListStore(s => s.lists), groups = useListStore(s => s.projectGroups);
 const [current,setCurrent]=useState<List|null>(null);
 useEffect(()=>{let live=true;setCurrent(null);if(currentId!=='inbox'&&!lists.some(l=>l.id===currentId))void window.electronAPI.lists.get(currentId).then(list=>{if(live)setCurrent(list);}).catch(()=>{});return()=>{live=false;};},[currentId,lists]);
 const visible = [...lists,...(current&&!lists.some(l=>l.id===current.id)?[current]:[])].filter(l => l.id !== 'inbox' && (!l.isArchived || l.id === currentId));
 const sorted = [...groups].sort((a,b) => a.sortOrder-b.sortOrder || a.id.localeCompare(b.id));
 return <><option value="inbox">无项目</option>{[...sorted, {id:'__ungrouped__',name:'未分组'}].map(group => {
  const children = visible.filter(l => group.id === '__ungrouped__' ? !l.groupId || !groups.some(g => g.id === l.groupId) : l.groupId === group.id).sort((a,b) => a.sortOrder-b.sortOrder || a.id.localeCompare(b.id));
  return children.length ? <optgroup key={group.id} label={group.name}>{children.map(l => <option key={l.id} value={l.id} disabled={l.isArchived}>{l.name}{l.isArchived ? '（已归档）' : ''}</option>)}</optgroup> : null;
 })}</>;
}
