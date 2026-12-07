import type { List, ProjectGroup } from '../../../../types/models';
import type { StatisticsQuery } from '../../../../types/features';

type Mode = StatisticsQuery['mode'];

interface StatFilterBarProps {
  mode: Mode;
  onMode: (mode: Mode) => void;
  rangeLabel: string;
  onShift: (delta: number) => void;
  onToday: () => void;
  groupName: string;
  onGroupName: (value: string) => void;
  listId: string;
  onListId: (value: string) => void;
  priority: string;
  onPriority: (value: string) => void;
  groups: ProjectGroup[];
  lists: List[];
  busy: boolean;
}

export default function StatFilterBar(props: StatFilterBarProps) {
  const { mode, onMode, rangeLabel, onShift, onToday, groupName, onGroupName, listId, onListId, priority, onPriority, groups, lists, busy } = props;
  return (
    <div className="stat-filterbar">
      <div role="group" aria-label="统计周期" className="stat-segmented">
        {(['day', 'week', 'month'] as Mode[]).map((item) => (
          <button key={item} type="button" aria-pressed={mode === item} disabled={busy} onClick={() => onMode(item)}>
            {item === 'day' ? '日' : item === 'week' ? '周' : '月'}
          </button>
        ))}
      </div>
      <button type="button" aria-label="上一周期" disabled={busy} onClick={() => onShift(-1)}>
        ‹
      </button>
      <span className="stat-range">{rangeLabel}</span>
      <button type="button" aria-label="下一周期" disabled={busy} onClick={() => onShift(1)}>
        ›
      </button>
      <button type="button" disabled={busy} onClick={onToday}>
        当前
      </button>
      <select aria-label="筛选项目组" value={groupName} disabled={busy} onChange={(event) => onGroupName(event.target.value)}>
        <option value="">项目组：全部</option>
        {groups.map((group) => (
          <option key={group.id} value={group.name}>
            {group.name}
          </option>
        ))}
        <option value="未分组">未分组</option>
      </select>
      <select aria-label="筛选项目" value={listId} disabled={busy} onChange={(event) => onListId(event.target.value)}>
        <option value="">项目：全部</option>
        <option value="inbox">无项目</option>
        {lists
          .filter((list) => list.id !== 'inbox')
          .map((list) => (
            <option key={list.id} value={list.id}>
              {list.name}
            </option>
          ))}
      </select>
      <select aria-label="筛选优先级" value={priority} disabled={busy} onChange={(event) => onPriority(event.target.value)}>
        <option value="">优先级：全部</option>
        <option value="0">无优先级</option>
        <option value="1">低</option>
        <option value="2">中</option>
        <option value="3">高</option>
      </select>
      <span className="stat-hint">筛选变化即刷新，焦点保留</span>
    </div>
  );
}
