import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { ArrowUpDown } from 'lucide-react';
import type { MetricTask } from '../../../../types/features';
import { formatClock, formatMinutes, formatSeconds } from './statisticsDerive';

export interface TableSegment {
  key: string;
  label: string;
  rows: MetricTask[];
}

type SortKey = 'title' | 'plannedDate' | 'estimatedMinutes' | 'totalSeconds' | 'completedAt' | 'currentStatus';

interface StatTaskTableProps {
  title: string;
  segments: TableSegment[];
  hint: string | null;
  emptyText: string;
  busy: boolean;
  onOpenTask: (task: MetricTask) => void;
}

const PAGE_SIZE = 50;

function badgeOf(status: string): { label: string; className: string; blocked: boolean } {
  if (status === 'done') return { label: '已完成', className: 'stat-badge is-done', blocked: false };
  if (status === 'todo') return { label: '待办', className: 'stat-badge is-todo', blocked: false };
  if (status === 'canceled') return { label: '已取消', className: 'stat-badge is-muted', blocked: false };
  if (status === '已归档') return { label: '已归档', className: 'stat-badge is-muted', blocked: true };
  return { label: '已删除', className: 'stat-badge is-muted', blocked: true };
}

function compare(a: MetricTask, b: MetricTask, key: SortKey): number {
  if (key === 'title') return a.title.localeCompare(b.title);
  if (key === 'estimatedMinutes') return (a.estimatedMinutes ?? -1) - (b.estimatedMinutes ?? -1);
  if (key === 'totalSeconds') return a.totalSeconds - b.totalSeconds;
  return String(a[key] ?? '').localeCompare(String(b[key] ?? ''));
}

export default function StatTaskTable({ title, segments, hint, emptyText, busy, onOpenTask }: StatTaskTableProps) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' } | null>(null);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const total = segments.reduce((sum, segment) => sum + segment.rows.length, 0);

  useEffect(() => {
    setVisible(PAGE_SIZE);
  }, [total]);

  const ordered = useMemo(
    () =>
      segments.map((segment) => ({
        ...segment,
        rows: sort
          ? [...segment.rows].sort((a, b) => (sort.dir === 'asc' ? compare(a, b, sort.key) : -compare(a, b, sort.key)))
          : segment.rows,
      })),
    [segments, sort]
  );

  const toggleSort = (key: SortKey) =>
    setSort((current) => (current?.key === key ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' }));

  const head = (key: SortKey, label: string) => (
    <th scope="col">
      <button type="button" onClick={() => toggleSort(key)} aria-label={`按${label}排序`}>
        {label}
        <ArrowUpDown size={11} />
      </button>
    </th>
  );

  let budget = visible;
  const rows: ReactElement[] = [];
  for (const segment of ordered) {
    if (budget <= 0) break;
    const slice = segment.rows.slice(0, budget);
    budget -= slice.length;
    if (ordered.length > 1) {
      rows.push(
        <tr className="stat-table-group" key={`group-${segment.key}`}>
          <td colSpan={7}>
            {segment.label} · {segment.rows.length} 条
          </td>
        </tr>
      );
    }
    for (const task of slice) {
      const badge = task.category && ['overdue','doing','review'].includes(task.category) ? {label:({overdue:'逾期未完成',doing:'进行中',review:'待验收'} as Record<string,string>)[task.category],className:'stat-badge is-todo',blocked:false} : badgeOf(task.currentStatus);
      rows.push(
        <tr key={`${segment.key}-${task.id}`}>
          <td>
            <button
              type="button"
              className="stat-table-title"
              title={badge.blocked ? '该任务已归档或删除，暂时无法打开详情。' : task.title}
              disabled={busy || badge.blocked}
              onClick={() => onOpenTask(task)}
            >
              {task.title}
            </button>
          </td>
          <td>
            {task.groupName} · {task.listName}
          </td>
          <td>{task.plannedDate ?? '—'}</td>
          <td>{formatMinutes(task.estimatedMinutes)}</td>
          <td>{formatSeconds(task.totalSeconds)}</td>
          <td>{formatClock(task.completedAt)}</td>
          <td>
            <span className={badge.className}>{badge.label}</span>
          </td>
        </tr>
      );
    }
  }

  const shown = Math.min(visible, total);

  return (
    <section className={`stat-table-card${busy ? ' is-disabled' : ''}`}>
      <div className="stat-card-head">
        <span>{title}</span>
        <span className="stat-table-hint">点击行打开任务详情 · 表头可排序</span>
      </div>
      {hint && <p className="stat-card-desc">{hint}</p>}
      {total === 0 ? (
        <p className="stat-empty">{emptyText}</p>
      ) : (
        <>
          <div className="stat-table-scroll">
            <table className="stat-table">
              <colgroup>
                <col style={{ width: '34%' }} />
                <col style={{ width: '18%' }} />
                <col style={{ width: '9%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '9%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '8%' }} />
              </colgroup>
              <thead>
                <tr>
                  {head('title', '任务')}
                  <th scope="col">项目组 · 项目</th>
                  {head('plannedDate', '计划日期')}
                  {head('estimatedMinutes', '预计')}
                  {head('totalSeconds', '实际投入')}
                  {head('completedAt', '完成时间')}
                  {head('currentStatus', '状态')}
                </tr>
              </thead>
              <tbody>{rows}</tbody>
            </table>
          </div>
          <div className="stat-table-foot">
            <span>
              显示 {shown} / {total} 条
            </span>
            {shown < total && (
              <button type="button" onClick={() => setVisible((current) => current + PAGE_SIZE)}>
                加载更多
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
