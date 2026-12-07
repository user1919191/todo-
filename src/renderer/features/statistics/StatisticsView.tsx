import { useCallback, useEffect, useMemo, useState } from 'react';
import { addDays, addMonths, addWeeks, format, parseISO } from 'date-fns';
import { AlertTriangle } from 'lucide-react';
import { useListStore } from '../navigation/listStore';
import { useTaskStore } from '../tasks/store';
import { useUIStore } from '../settings/uiStore';
import type { MetricBucket, MetricTask, StatisticsQuery, StatisticsResult } from '../../../../types/features';
import StatFilterBar from './StatFilterBar';
import StatFocusBar, { type FocusChip } from './StatFocusBar';
import StatKpiRow from './StatKpiRow';
import TrendChart from './TrendChart';
import OverdueBarChart from './OverdueBarChart';
import DistributionCard from './DistributionCard';
import HourHeatmap from './HourHeatmap';
import StatTaskTable, { type TableSegment } from './StatTaskTable';
import StatSkeleton from './StatSkeleton';
import {
  applyGroupFilter,
  bucketLabel,
  buildGroupDistribution,
  buildHeatmap,
  buildOverdueSnapshot,
  buildTrendView,
  dailyAverage,
  dayFilterUnsupported,
  EMPTY_FOCUS,
  METRIC_LABEL,
  normalizeGroupName,
  overdueMax,
  recordedOverdueInfo,
  selectTasks,
  trendMax,
  UNGROUPED_KEY,
  UNGROUPED_LABEL,
  WEEKDAY_LABEL,
  type StatFocus,
  type StatMetric,
} from './statisticsDerive';

type Mode = StatisticsQuery['mode'];

const PRIORITY_LABEL = ['无优先级', '低', '中', '高'];

function hasDims(focus: StatFocus): boolean {
  return (
    focus.groupName !== null ||
    focus.listId !== null ||
    focus.priority !== null ||
    focus.day !== null ||
    focus.weekday !== null ||
    focus.hour !== null
  );
}

export default function StatisticsView() {
  const [mode, setMode] = useState<Mode>('week');
  const [date, setDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [result, setResult] = useState<StatisticsResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [groupName, setGroupName] = useState('');
  const [listId, setListId] = useState('');
  const [priority, setPriority] = useState('');
  const [focus, setFocus] = useState<StatFocus | null>(null);

  const lists = useListStore((state) => state.lists);
  const projectGroups = useListStore((state) => state.projectGroups);
  const tasks = useTaskStore((state) => state.tasks);

  const query = useMemo(
    () => ({
      mode,
      date,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      ...(listId ? { listId } : {}),
      ...(priority !== '' ? { priority: Number(priority) } : {}),
    }),
    [mode, date, listId, priority]
  );

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      setResult(await window.electronAPI.features.statistics(query));
    } catch {
      setError('统计暂时无法加载，请重试。');
    } finally {
      setBusy(false);
    }
  }, [query]);


  useEffect(() => {
    void load();
  }, [JSON.stringify(query)]);

  // 跨页跳转：项目集页写入 statisticsFocus，这里读取后立即清空，避免下次进入残留。
  useEffect(() => {
    const incoming = useUIStore.getState().statisticsFocus;
    if (!incoming) return;
    setFocus(incoming);
    if (incoming.listId) setListId(incoming.listId);
    useUIStore.getState().setStatisticsFocus(null);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFocus(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const shift = (delta: number) =>
    setDate((current) => {
      const base = new Date(`${current}T12:00:00`);
      return format(mode === 'day' ? addDays(base, delta) : mode === 'week' ? addWeeks(base, delta) : addMonths(base, delta), 'yyyy-MM-dd');
    });

  const groupKey = groupName ? normalizeGroupName(groupName) : null;
  const view = useMemo(() => {
    const base = result ? applyGroupFilter(result, groupKey) : null;
    if (!base) return null;
    // partial 时服务层不给逾期 / 完成率，这里从趋势的已记录桶与任务快照还原（口径与服务层一致）。
    const info = recordedOverdueInfo(buildTrendView(base));
    const snapshot =
      base.tasks.overdue.length || !info.day
        ? []
        : buildOverdueSnapshot(tasks, lists, projectGroups, {
            listId: query.listId,
            priority: query.priority,
            asOfDay: info.day,
          }).filter((task) => !groupKey || normalizeGroupName(task.groupName) === groupKey);
    const overdueRows = base.tasks.overdue.length ? base.tasks.overdue : snapshot;
    const overdueTotal = base.overdue ?? info.value;
    const rate =
      base.rate ?? (overdueTotal === null || base.completed + overdueTotal === 0 ? null : base.completed / (base.completed + overdueTotal));
    return {
      ...base,
      overdue: overdueTotal,
      rate,
      tasks: { ...base.tasks, overdue: overdueRows },
      coverageFromDay: info.from,
      overdueFromSnapshot: overdueRows !== base.tasks.overdue,
    };
  }, [result, groupKey, tasks, lists, projectGroups, query]);
  const points = useMemo(() => (view ? buildTrendView(view) : []), [view]);
  const groupBuckets = useMemo(() => (view ? buildGroupDistribution(view) : []), [view]);
  const heatCells = useMemo(() => (view ? buildHeatmap(view) : []), [view]);

  const effectiveFocus = focus;

  const detail = useMemo(() => (view && effectiveFocus ? selectTasks(view, effectiveFocus) : null), [view, effectiveFocus]);

  const segments = useMemo<TableSegment[]>(() => {
    if (!detail || !effectiveFocus) return [];
    if (effectiveFocus.metric === 'rate') {
      return [
        { key: 'completed', label: METRIC_LABEL.completed, rows: detail.completed },
        { key: 'overdue', label: METRIC_LABEL.overdue, rows: detail.overdue },
      ];
    }
    return [{ key: effectiveFocus.metric, label: METRIC_LABEL[effectiveFocus.metric], rows: detail[effectiveFocus.metric] }];
  }, [detail, effectiveFocus]);

  const count = segments.reduce((sum, segment) => sum + segment.rows.length, 0);

  const pickMetric = (metric: StatMetric) =>
    setFocus((current) => {
      if (current && current.metric === metric && !hasDims(current)) return null;
      return { ...(current ?? EMPTY_FOCUS), metric };
    });

  const pickDay = (key: string, metricOverride?: StatMetric) =>
    setFocus((current) => {
      const base = current ?? EMPTY_FOCUS;
      const metric = metricOverride ?? base.metric;
      const same = base.day === key && base.metric === metric;
      return { ...base, metric, day: same ? null : key };
    });

  const pickBucket = (dimension: 'groupName' | 'listId' | 'priority', value: string | number) =>
    setFocus((current) => {
      const base = { ...(current ?? EMPTY_FOCUS), metric: 'completed' as StatMetric };
      if (dimension === 'groupName') return { ...base, groupName: base.groupName === value ? null : (value as string) };
      if (dimension === 'listId') return { ...base, listId: base.listId === value ? null : (value as string) };
      return { ...base, priority: base.priority === value ? null : (value as number) };
    });

  const pickHeat = (weekday: number, hour: number) =>
    setFocus((current) => {
      const base = current ?? EMPTY_FOCUS;
      const same = base.weekday === weekday && base.hour === hour;
      return { ...base, metric: 'completed', weekday: same ? null : weekday, hour: same ? null : hour };
    });

  const removeDim = (dimension: 'metric' | 'groupName' | 'listId' | 'priority' | 'day' | 'time') =>
    setFocus((current) => {
      if (!current) return null;
      if (dimension === 'metric') return hasDims(current) ? { ...current, metric: 'completed' } : null;
      if (dimension === 'time') return { ...current, weekday: null, hour: null };
      if (dimension === 'groupName') return { ...current, groupName: null };
      if (dimension === 'listId') return { ...current, listId: null };
      if (dimension === 'priority') return { ...current, priority: null };
      return { ...current, day: null };
    });

  const chips: FocusChip[] = [];
  if (effectiveFocus) {
    chips.push({ key: 'metric', label: `指标：${METRIC_LABEL[effectiveFocus.metric]}`, onRemove: () => removeDim('metric') });
    if (effectiveFocus.groupName) {
      chips.push({
        key: 'groupName',
        label: `项目组：${effectiveFocus.groupName === UNGROUPED_KEY ? UNGROUPED_LABEL : effectiveFocus.groupName}`,
        onRemove: () => removeDim('groupName'),
      });
    }
    if (effectiveFocus.listId) {
      chips.push({
        key: 'listId',
        label: `项目：${lists.find((list) => list.id === effectiveFocus.listId)?.name ?? '无项目'}`,
        onRemove: () => removeDim('listId'),
      });
    }

    if (effectiveFocus.priority !== null) {
      chips.push({
        key: 'priority',
        label: `优先级：${PRIORITY_LABEL[effectiveFocus.priority] ?? '无优先级'}`,
        onRemove: () => removeDim('priority'),
      });
    }
    if (effectiveFocus.day) {
      chips.push({ key: 'day', label: `日期：${bucketLabel(effectiveFocus.day, effectiveFocus.day)}`, onRemove: () => removeDim('day') });
    }
    if (effectiveFocus.weekday !== null && effectiveFocus.hour !== null) {
      chips.push({
        key: 'time',
        label: `时段：${WEEKDAY_LABEL[effectiveFocus.weekday]} ${effectiveFocus.hour} 时`,
        onRemove: () => removeDim('time'),
      });
    }
  }

  const overdueSnapshotHint =
    view?.overdueFromSnapshot && (effectiveFocus?.metric === 'overdue' || effectiveFocus?.metric === 'rate')
      ? '历史记录不完整：逾期明细取自当前任务快照'
      : null;
  const detailHint = effectiveFocus && dayFilterUnsupported(effectiveFocus) ? '该指标不支持按日期下钻' : overdueSnapshotHint;
  const emptyText = !effectiveFocus ? '选择上方任意指标查看明细' : view?.partial ? '该时段的历史记录尚不完整' : '该周期没有对应任务';

  const openTask = (item: MetricTask) => {
    const task = tasks.find((entry) => entry.id === item.id);
    if (task) useUIStore.getState().selectTask(item.id);
    else setNotice('该任务已归档或删除，暂时无法打开详情。');
  };

  const peak = points.reduce<{ label: string; value: number }>(
    (best, point) => {
      const value = Math.max(point.created ?? 0, point.completed ?? 0);
      return value > best.value ? { label: point.label, value } : best;
    },
    { label: '—', value: 0 }
  );

  // 服务层的 `to` 是区间结束（开区间），展示时回退一天，避免出现「12-07 至 12-14」这种越界读数。
  const displayTo = view ? format(addDays(parseISO(view.to), -1), 'yyyy-MM-dd') : date;

  return (
    <div className="feature-page stat-page">
      <header className="feature-heading">
        <div>
          <h2>事件统计</h2>
          <p>
            {view ? `${view.from} 至 ${displayTo}` : date} · {query.timeZone}
          </p>
        </div>
        {view?.partial && (
          <span className="stat-partial-chip">
            <AlertTriangle size={12} />
            历史记录部分可用
          </span>
        )}
      </header>

      <div className="stat-sticky">
        <StatFilterBar
          mode={mode}
          onMode={setMode}
          rangeLabel={view ? `${view.from} – ${displayTo}` : date}
          onShift={shift}
          onToday={() => setDate(format(new Date(), 'yyyy-MM-dd'))}
          groupName={groupName}
          onGroupName={setGroupName}
          listId={listId}
          onListId={setListId}
          priority={priority}
          onPriority={setPriority}
          groups={projectGroups}
          lists={lists}
          busy={busy}
        />

        <StatFocusBar chips={chips} count={count} note={null} onClear={() => setFocus(null)} />
      </div>

      {error ? (
        <div className="stat-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => void load()}>
            重试
          </button>
        </div>
      ) : !view ? (
        <StatSkeleton />
      ) : (
        <>
          <StatKpiRow
            created={view.created}
            completed={view.completed}
            overdue={view.overdue}
            rate={view.rate}
            partial={view.partial}
            coverageFrom={view.coverageFromDay}
            focusMetric={effectiveFocus?.metric ?? null}
            averageCreated={dailyAverage(view.created, points)}
            averageCompleted={dailyAverage(view.completed, points)}
            sparkCreated={points.map((point) => (point.state === 'value' ? point.created : null))}
            sparkCompleted={points.map((point) => (point.state === 'value' ? point.completed : null))}
            sparkOverdue={points.map((point) => (point.overdueState === 'value' ? point.overdue : null))}
            busy={busy}
            onPick={pickMetric}
          />

          <section className="stat-charts">
            <TrendChart
              points={points}
              max={trendMax(points, ['created', 'completed'])}
              selectedDay={effectiveFocus?.day ?? null}
              hint={groupKey ? '趋势：全部项目' : null}
              busy={busy}
              summary={`区间 ${view.from} 至 ${displayTo}；新增 ${view.created} 件，完成 ${view.completed} 件；峰值 ${peak.label} 共 ${peak.value} 件`}
              onPickDay={(key) => pickDay(key)}
            />
            <OverdueBarChart
              points={points}
              max={overdueMax(points)}
              selectedDay={effectiveFocus?.day ?? null}
              busy={busy}
              summary={`区间 ${view.from} 至 ${displayTo}；逾期未完成 ${view.overdue ?? '未记录'} 件`}
              onPickDay={(key) => pickDay(key, 'overdue')}
            />
          </section>

          <section className="stat-distributions">
            <DistributionCard
              title="按项目组完成"
              items={groupBuckets}
              selectedKey={effectiveFocus?.groupName ?? null}
              busy={busy}
              footer="点击条形 → 焦点加入该维度，明细表同步过滤"
              onPick={(bucket: MetricBucket) => pickBucket('groupName', bucket.key)}
            />
            <DistributionCard
              title="按项目完成"
              items={view.lists}
              selectedKey={effectiveFocus?.listId ?? null}
              busy={busy}
              footer="点击条形 → 焦点加入该项目"
              onPick={(bucket: MetricBucket) => pickBucket('listId', bucket.key)}
            />
          </section>

          <section className="stat-heatrow">
            <HourHeatmap
              cells={heatCells}
              selected={effectiveFocus && effectiveFocus.weekday !== null && effectiveFocus.hour !== null ? { weekday: effectiveFocus.weekday, hour: effectiveFocus.hour } : null}
              busy={busy}
              onPick={pickHeat}
            />
            <DistributionCard
              title="按优先级完成"
              items={view.priorities}
              selectedKey={effectiveFocus?.priority === null || effectiveFocus?.priority === undefined ? null : String(effectiveFocus.priority)}
              busy={busy}
              variant="priority"
              footer="圆点沿用任务列表的优先级语义色 · 点击条形 → 焦点加入该优先级"
              onPick={(bucket: MetricBucket) => pickBucket('priority', Number(bucket.key))}
            />
          </section>

          {notice && <p role="status">{notice}</p>}

          <section className="stat-detail">
            <StatTaskTable
              title={`明细 · ${effectiveFocus ? METRIC_LABEL[effectiveFocus.metric] : '未选择'}`}
              segments={segments}
              hint={detailHint}
              emptyText={emptyText}
              busy={busy}
              onOpenTask={openTask}
            />
          </section>
        </>
      )}
    </div>
  );
}
