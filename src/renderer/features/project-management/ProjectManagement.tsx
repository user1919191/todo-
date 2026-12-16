import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { Folder, Plus } from 'lucide-react';
import { useListStore } from '../navigation/listStore';
import { useTaskStore } from '../tasks/store';
import { useUIStore } from '../settings/uiStore';
import type { StatisticsResult } from '../../../../types/features';
import ProjectGroupCard from './ProjectGroupCard';
import GroupDetailPanel from './GroupDetailPanel';
import GroupCreateCard from './GroupCreateCard';
import GroupConfirmDialog from './GroupConfirmDialog';
import {
  buildPortfolio,
  collectGroupTasks,
  periodDayRange,
  UNGROUPED_ID,
  type GroupCard,
  type PortfolioMetric,
  type PortfolioPeriod,
} from './portfolioDerive';

export default function ProjectManagement() {
  const lists = useListStore((state) => state.lists);
  const projectGroups = useListStore((state) => state.projectGroups);
  const listError = useListStore((state) => state.error);
  const tasks = useTaskStore((state) => state.tasks);

  const [period, setPeriod] = useState<PortfolioPeriod>('week');
  const [stats, setStats] = useState<StatisticsResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [statsError, setStatsError] = useState('');
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyRef=useRef(false);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [focus, setFocus] = useState<{ groupId: string; metric: PortfolioMetric } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<GroupCard | null>(null);

  const today = format(new Date(), 'yyyy-MM-dd');
  const periodLabel = period === 'week' ? '本周' : '本月';
  const weekDays = useMemo(() => periodDayRange(period, today), [period, today]);

  // 每个周期只发起一次 statistics 调用；失败后通过 reload 手动重试。
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setStatsError('');
    window.electronAPI.features
      .statistics({ mode: period, date: format(new Date(), 'yyyy-MM-dd'), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
      .then((result) => {
        if (!alive) return;
        setStats(result);
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setStats(null);
        setStatsError('统计暂时无法加载，请重试。');
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [period, reload]);

  useEffect(() => {
    if (!lists.length && !projectGroups.length) void useListStore.getState().fetchLists();
  }, []);

  const run = useCallback(async (action: () => Promise<unknown>) => {
    if(busyRef.current)return false;
    busyRef.current=true;
    setBusy(true);
    setError('');
    try {
      await action();
      return true;
    } catch (cause) {
      setError(String((cause as Error).message ?? '操作未完成'));
      return false;
    } finally {
      busyRef.current=false;
      setBusy(false);
    }
  }, []);

  const { cards, summary } = useMemo(
    () => buildPortfolio({ groups: projectGroups, lists, tasks, stats, today, weekDays }),
    [projectGroups, lists, tasks, stats, today, weekDays]
  );

  const listNames = useMemo(() => new Map(lists.map((list) => [list.id, list.name])), [lists]);
  const existingIds = useMemo(() => new Set(tasks.map((task) => task.id)), [tasks]);
  const orderedIds = useMemo(() => [...projectGroups].sort((a, b) => a.sortOrder - b.sortOrder).map((group) => group.id), [projectGroups]);

  const focusCard = focus ? cards.find((card) => card.id === focus.groupId) ?? null : null;
  const panelRows = useMemo(() => {
    if (!focus || !focusCard) return [];
    return collectGroupTasks(
      focus.metric,
      focusCard.projects.map((project) => project.id),
      tasks,
      stats,
      today,
      listNames
    );
  }, [focus, focusCard, tasks, stats, today, listNames]);

  const focusMetric = (groupId: string, metric: PortfolioMetric) =>
    setFocus((current) => (current && current.groupId === groupId && current.metric === metric ? null : { groupId, metric }));

  const reorder = (ids: string[]) =>
    run(async () => {
      await window.electronAPI.projectGroups.reorder(ids);
      await useListStore.getState().fetchProjectGroups();
    });

  const moveGroup = (id: string, direction: -1 | 1) => {
    const ids = [...orderedIds];
    const index = ids.indexOf(id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    void reorder(ids);
  };


  const moveList = (listId: string, groupId: string | null) => {
    const list = lists.find((entry) => entry.id === listId);
    if (!list || (list.groupId ?? null) === groupId) return;
    void run(() => useListStore.getState().updateList(listId, { groupId }));
  };

  const jumpToStatistics = (card: GroupCard) => {
    const metric = focus && focus.groupId === card.id && focus.metric === 'overdue' ? 'overdue' : focus && focus.groupId === card.id && focus.metric === 'todo' ? 'created' : 'completed';
    useUIStore.getState().setStatisticsFocus({
      metric,
      groupName: card.isUngrouped ? UNGROUPED_ID : card.name,
      listId: null,
      tagId: null,
      priority: null,
      day: null,
      weekday: null,
      hour: null,
    });
    useUIStore.getState().setCurrentView('statistics');
  };

  const statsAvailable = stats !== null;

  return (
    <section className="feature-page">
      <header className="feature-heading">
        <div>
          <h2>项目集</h2>
          <p>
            {summary.groupCount} 个项目组 · {summary.projectCount} 个项目 · 待办 {summary.todoCount} · 逾期 {summary.overdueCount}
          </p>
        </div>
        <button type="button" className="pset-btn-primary" disabled={busy} onClick={() => setCreating(true)}>
          <Plus size={14} />
          新建项目组
        </button>
      </header>

      {(error || listError) && (
        <p role="alert" className="inline-error">
          {error || listError}
        </p>
      )}
      {statsError && (
        <p role="alert" className="inline-error">
          {statsError}
          <button type="button" onClick={() => setReload((value) => value + 1)}>
            重试
          </button>
        </p>
      )}

      <div className="pset-summary">
        <div className="pset-summary-item">
          <span>待办任务</span>
          <strong>{summary.todoCount}</strong>
        </div>
        <div className="pset-summary-item">
          <span>{periodLabel}完成</span>
          <strong>{statsAvailable ? summary.completedWeek : '—'}</strong>
        </div>
        <div className={`pset-summary-item${summary.overdueCount > 0 ? ' is-warning' : ''}`}>
          <span>逾期未完成</span>
          <strong>{summary.overdueCount}</strong>
        </div>
        <div className="pset-summary-item">
          <span>{periodLabel}完成率</span>
          <strong>{summary.completionRate === null ? (statsAvailable ? '未记录' : '—') : `${Math.round(summary.completionRate * 100)}%`}</strong>
        </div>
        <span className="pset-summary-hint">组顺序：使用卡片菜单 ↑↓ 调整</span>
        <div className="pset-summary-period" role="group" aria-label="统计周期">
          {(['week', 'month'] as PortfolioPeriod[]).map((item) => (
            <button key={item} type="button" aria-pressed={period === item} disabled={busy} onClick={() => setPeriod(item)}>
              {item === 'week' ? '本周' : '本月'}
            </button>
          ))}
        </div>
      </div>

      {projectGroups.length === 0 && !creating ? (
        <div className="pset-empty">
          <Folder size={28} />
          <p>还没有项目组</p>
          <button type="button" className="pset-btn-primary" disabled={busy} onClick={() => setCreating(true)}>
            <Plus size={14} />
            创建第一个项目组
          </button>
        </div>
      ) : (
        <div className={`pset-body${focusCard ? ' has-focus' : ''}`}>
          <div className="pset-grid">
            {creating && (
              <GroupCreateCard
                busy={busy}
                onCancel={() => setCreating(false)}
                onCreate={async (name, color) => {
                  const saved=await run(() => useListStore.getState().createProjectGroup({ name, color }));
                  if(saved)setCreating(false);
                }}
              />
            )}
            {loading && !stats && !cards.length &&
              [0, 1].map((index) => (
                <div className="pset-skeleton" key={index} aria-hidden="true">
                  <i style={{ width: '40%' }} />
                  <i style={{ width: '100%' }} />
                  <i style={{ width: '70%' }} />
                  <i style={{ width: '90%' }} />
                  <i style={{ width: '60%' }} />
                </div>
              ))}
            {cards.map((card) => (
              <ProjectGroupCard
                key={card.id}
                card={card}
                groups={projectGroups.map((group) => ({ id: group.id, name: group.name }))}
                periodLabel={periodLabel}
                statsAvailable={statsAvailable}
                focusMetric={focus && focus.groupId === card.id ? focus.metric : null}
                busy={busy}
                onFocusMetric={(metric) => focusMetric(card.id, metric)}
                onRename={(id, name) => void run(() => useListStore.getState().updateProjectGroup(id, { name }))}
                onRecolor={(id, color) => void run(() => useListStore.getState().updateProjectGroup(id, { color }))}
                onMoveGroup={moveGroup}
                onRequestDelete={setPendingDelete}
                onRenameList={(id,name)=>useListStore.getState().updateList(id,{name})}
                onMoveList={moveList}
                onAddList={(groupId, name) => run(() => useListStore.getState().createList({ name, groupId }))}
                onOpenList={(listId) => {
                  useListStore.getState().setActiveList(listId);
                  useUIStore.getState().setCurrentView('list');
                }}
                onJump={jumpToStatistics}
              />
            ))}
          </div>
          {focus && focusCard && (
            <GroupDetailPanel
              groupName={focusCard.name}
              metric={focus.metric}
              rows={panelRows}
              existingIds={existingIds}
              busy={busy}
              onOpenTask={(id) => useUIStore.getState().selectTask(id)}
              onJump={() => jumpToStatistics(focusCard)}
              onClear={() => setFocus(null)}
            />
          )}
        </div>
      )}

      {pendingDelete && (
        <GroupConfirmDialog
          name={pendingDelete.name}
          busy={busy}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            const target = pendingDelete;
            setPendingDelete(null);
            setFocus((current) => (current?.groupId === target.id ? null : current));
            void run(() => useListStore.getState().deleteProjectGroup(target.id));
          }}
        />
      )}
    </section>
  );
}
