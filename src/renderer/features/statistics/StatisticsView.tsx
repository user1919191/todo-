import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDays, addMonths, addWeeks, format, parseISO } from 'date-fns';
import { AlertTriangle } from 'lucide-react';
import { useListStore } from '../navigation/listStore';
import { useTaskStore } from '../tasks/store';
import { useUIStore } from '../settings/uiStore';
import { ReportDialog } from '../reports/ReportDialog';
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
  const [basis,setBasis]=useState<'plan'|'actual'>('plan');
  const [category,setCategory]=useState<string|null>(null);
  const [mode, setMode] = useState<Mode>('week');
  const [date, setDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [result, setResult] = useState<StatisticsResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [snapshotMessage, setSnapshotMessage] = useState('');
  const requestSequence = useRef(0);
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
      basis,
      ...(groupName?{groupId:groupName}:{}),
      date,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      ...(listId ? { listId } : {}),
      ...(priority !== '' ? { priority: Number(priority) } : {}),
    }),
    [mode, date, listId, priority, basis, groupName]
  );

  const load = useCallback(async (refreshSnapshots = false) => {
    const sequence = ++requestSequence.current;
    setBusy(true);
    setRefreshing(refreshSnapshots);
    setSnapshotMessage('');
    setError('');
    try {
      const next = await (refreshSnapshots
        ? window.electronAPI.features.statisticsRefresh(query)
        : window.electronAPI.features.statistics(query));
      if (sequence !== requestSequence.current) return;
      setResult(next);
      if (refreshSnapshots) setSnapshotMessage(next.plan ? '已按当前记录重算计划统计。' : next.snapshot?.frozenDays.length
        ? '本周期快照已按最新数据重新计算，所有项目及标签筛选同步更新。'
        : '本周期全部处于最近 7 天，已读取最新数据，无需保存快照。');
    } catch {
      if (sequence !== requestSequence.current) return;
      setError('统计暂时无法加载，请重试。');
    } finally {
      if (sequence === requestSequence.current) { setBusy(false); setRefreshing(false); }
    }
  }, [query]);


  useEffect(() => {
    void load();
    return () => { requestSequence.current++; };
  }, [JSON.stringify(query)]);

  useEffect(() => {
    return window.agentAPI?.onChanged(() => { void load(); });
  }, [load]);

  useEffect(() => {
    const refresh = () => { if (!document.hidden) void load(); };
    window.addEventListener('focus', refresh);
    // Re-evaluate the rolling boundary after midnight and calibrate live focus time.
    const timer = window.setInterval(refresh, 60000);
    return () => { window.removeEventListener('focus', refresh); window.clearInterval(timer); };
  }, [load]);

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

  const groupKey = null;
  const view = useMemo(() => {
    const base = result;
    if (!base) return null;
    if (base.plan) return {...base,overdueFromSnapshot:false,coverageFromDay:base.coverageFrom.slice(0,10)};
    // Frozen facts already contain complete task metrics; never mix current tasks
    // into their overdue details. Keep the fallback only for legacy responses.
    const info = recordedOverdueInfo(buildTrendView(base));
    const snapshot =
      base.snapshot || base.tasks.overdue.length || !info.day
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
    if (view?.plan && category) return [{key:'created',label:category==='unplanned'?'未安排任务':category==='unfinished'?'未完成':category,rows:category==='unplanned'?view.plan.unplanned:category==='unfinished'?view.daily.unfinished:view.plan.categories[category as keyof typeof view.plan.categories]??[]}];
    if (!detail || !effectiveFocus) return [];
    if (effectiveFocus.metric === 'rate') {
      return [
        { key: 'completed', label: METRIC_LABEL.completed, rows: detail.completed },
        { key: 'overdue', label: view?.plan?'未完成':METRIC_LABEL.overdue, rows: view?.plan?view.daily.unfinished:detail.overdue },
      ];
    }
    return [{ key: effectiveFocus.metric, label: view?.plan&&effectiveFocus.metric==='created'?'计划任务':METRIC_LABEL[effectiveFocus.metric], rows: detail[effectiveFocus.metric] }];
  }, [detail, effectiveFocus, category, view]);

  const count = segments.reduce((sum, segment) => sum + segment.rows.length, 0);

  const pickMetric = (metric: StatMetric) => { setCategory(null);
    setFocus((current) => {
      if (current && current.metric === metric && !hasDims(current)) return null;
      return { ...(current ?? EMPTY_FOCUS), metric };
    }); };

  const pickDay = (key: string, metricOverride?: StatMetric) => { setCategory(null);
    setFocus((current) => {
      const base = current ?? EMPTY_FOCUS;
      const metric = metricOverride ?? base.metric;
      const same = base.day === key && base.metric === metric;
      return { ...base, metric, day: same ? null : key };
    }); };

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
    chips.push({ key: 'metric', label: `指标：${view?.plan&&effectiveFocus.metric==='created'?'计划任务':METRIC_LABEL[effectiveFocus.metric]}`, onRemove: () => removeDim('metric') });
    if (effectiveFocus.groupName) {
      chips.push({
        key: 'groupName',
        label: `项目组：${effectiveFocus.groupName === UNGROUPED_KEY ? UNGROUPED_LABEL : projectGroups.find(g=>g.id===effectiveFocus.groupName)?.name??effectiveFocus.groupName}`,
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
  const detailHint = !view?.plan && effectiveFocus && dayFilterUnsupported(effectiveFocus) ? '该指标不支持按日期下钻' : overdueSnapshotHint;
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
        <div className="stat-filterbar">
          <span className="stat-hint">{basis==='plan'?'计划日期范围内的任务，按当前记录重算。':'按真实创建与完成时间统计，数据截至当前。'}</span>
          {mode !== 'day' && <button type="button" disabled={busy} onClick={() => void load(true)}
            title="按当前任务记录重新计算所选范围">
            {refreshing ? '正在重新计算…' : '重新计算'}
          </button>}
          {mode !== 'day' && <button type="button" disabled={busy} onClick={()=>setReportOpen(true)}>{mode==='week'?'生成周报':'生成月报'}</button>}
          {snapshotMessage && <span role="status">{snapshotMessage}</span>}
        </div>
      </div>
      {reportOpen&&<ReportDialog query={{mode:query.mode,date:query.date,timeZone:query.timeZone,...(query.listId?{listId:query.listId}:{}),...(query.priority!==undefined?{priority:query.priority}:{}),
        ...(effectiveFocus?.listId?{listId:effectiveFocus.listId}:{}),
        ...(effectiveFocus?.tagId?{tagId:effectiveFocus.tagId}:{}),
        ...(effectiveFocus?.priority!==null&&effectiveFocus?.priority!==undefined?{priority:effectiveFocus.priority}:{}),
      }} blockedGroup={!!groupName||!!effectiveFocus?.groupName} onClose={()=>setReportOpen(false)}/>}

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
          <div className="stat-definition"><button type="button" aria-pressed={basis==='plan'} onClick={()=>{setBasis('plan');setFocus(null);setCategory(null);}}>计划执行</button><button type="button" aria-pressed={basis==='actual'} onClick={()=>{setBasis('actual');setFocus(null);setCategory(null);}}>实际流量</button><span>{view.plan?'按计划日期归属，按当前记录重算；完成率不含取消任务。':'按创建时间与真实完成时间分别计数，两条曲线是独立流量。'} 更新于 {new Date(view.asOf).toLocaleString()}</span></div>
          {view.plan&&<div className="stat-plan-states">{([['done','已完成'],['canceled','已取消'],['overdue','逾期未完成'],['doing','进行中'],['review','待验收'],['todo','待办']] as const).map(([key,label])=><button type="button" key={key} aria-pressed={category===key} onClick={()=>{setCategory(category===key?null:key);setFocus({...EMPTY_FOCUS,metric:'created'});}}>{label} {view.plan!.categories[key].length}</button>)}<button type="button" onClick={()=>{setCategory('unfinished');setFocus({...EMPTY_FOCUS,metric:'created'});}}>未完成 {view.plan.unfinishedInPlan}</button><button type="button" onClick={()=>{setCategory('unplanned');setFocus({...EMPTY_FOCUS,metric:'created'});}}>未安排 {view.plan.unplanned.length}</button></div>}
          <StatKpiRow
            planMode={!!view.plan}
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
            <TrendChart planMode={!!view.plan}
              points={points}
              max={trendMax(points, ['created', 'completed'])}
              selectedDay={effectiveFocus?.day ?? null}
              hint={view.plan?'按计划日期；未来计划也计入':'截至当前时间'}
              busy={busy}
              summary={`区间 ${view.from} 至 ${displayTo}；新增 ${view.created} 件，完成 ${view.completed} 件；峰值 ${peak.label} 共 ${peak.value} 件`}
              onPickDay={(key) => {setCategory(null);pickDay(key,'created');}}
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
            {!view.plan && <HourHeatmap
              cells={heatCells}
              selected={effectiveFocus && effectiveFocus.weekday !== null && effectiveFocus.hour !== null ? { weekday: effectiveFocus.weekday, hour: effectiveFocus.hour } : null}
              busy={busy}
              onPick={pickHeat}
            />}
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
              title={`明细 · ${category ? ({done:'已完成',canceled:'已取消',overdue:'逾期未完成',doing:'进行中',review:'待验收',todo:'待办',unfinished:'未完成',unplanned:'未安排任务'} as Record<string,string>)[category] : effectiveFocus ? view.plan&&effectiveFocus.metric==='created'?'计划任务':METRIC_LABEL[effectiveFocus.metric] : '未选择'}`}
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
