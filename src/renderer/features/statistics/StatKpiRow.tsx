import { lineSegments, METRIC_LABEL, type StatMetric } from './statisticsDerive';

interface StatKpiRowProps {
  planMode?: boolean;
  created: number;
  completed: number;
  overdue: number | null;
  rate: number | null;
  partial: boolean;
  coverageFrom: string | null;
  focusMetric: StatMetric | null;
  averageCreated: number;
  averageCompleted: number;
  sparkCreated: (number | null)[];
  sparkCompleted: (number | null)[];
  sparkOverdue: (number | null)[];
  busy: boolean;
  onPick: (metric: StatMetric) => void;
}

function Sparkline({ values, kind }: { values: (number | null)[]; kind: 'created' | 'completed' | 'overdue' }) {
  const max = Math.max(1, ...values.map((value) => value ?? 0));
  const last = values.length - 1;
  const segments = lineSegments(
    values,
    (index) => (last <= 0 ? 47 : (index / last) * 94),
    (value) => 32 - (value / max) * 28
  );
  return (
    <svg className={`stat-kpi-spark is-${kind}`} aria-hidden="true">
      {segments.map((points, index) => (
        <polyline key={index} points={points} />
      ))}
    </svg>
  );
}

export default function StatKpiRow(props: StatKpiRowProps) {
  const {
    created,
    completed,
    overdue,
    rate,
    partial,
    coverageFrom,
    focusMetric,
    averageCreated,
    averageCompleted,
    sparkCreated,
    sparkCompleted,
    sparkOverdue,
    busy,
    onPick,
  } = props;
  const overdueUnknown = overdue === null;
  const cards: {
    metric: StatMetric;
    value: string;
    sub: string;
    warning?: boolean;
    disabled?: boolean;
    spark?: (number | null)[];
    bar?: number | null;
  }[] = [
    { metric: 'created', value: String(created), sub: `日均 ${averageCreated.toFixed(1)} 件`, spark: sparkCreated },
    { metric: 'completed', value: String(completed), sub: `日均 ${averageCompleted.toFixed(1)} 件`, spark: sparkCompleted },
    {
      metric: 'overdue',
      value: overdueUnknown ? '未记录' : String(overdue),
      sub: overdueUnknown
        ? '历史记录不完整'
        : partial
          ? `期末逾期 · 历史记录仅覆盖 ${coverageFrom ?? '近期'} 起`
          : '已过期且未完成',
      warning: !overdueUnknown && overdue !== null && overdue > 0,
      disabled: overdueUnknown,
      spark: sparkOverdue,
    },
    {
      metric: 'rate',
      value: rate === null ? (partial ? '未记录' : '—') : `${(rate * 100).toFixed(1)}%`,
      sub:
        rate === null
          ? partial
            ? '历史记录不完整'
            : '暂无完成或逾期'
          : partial
            ? `仅统计 ${coverageFrom ?? '近期'} 起 · 完成 ÷（完成 + 逾期）`
            : props.planMode ? '完成 ÷（计划任务 − 已取消）' : '完成 ÷（完成 + 逾期）',
      disabled: rate === null,
      bar: rate,
    },
  ];
  return (
    <section className="stat-kpis" aria-label="关键指标">
      {cards.map((card) => {
        const selected = focusMetric === card.metric;
        return (
          <button
            key={card.metric}
            type="button"
            className="stat-kpi"
            aria-pressed={selected}
            aria-disabled={card.disabled ? 'true' : undefined}
            disabled={busy || card.disabled}
            aria-label={`${card.metric==='created'?(props.planMode?'计划任务':'创建'):METRIC_LABEL[card.metric]}：${card.value}`}
            onClick={() => onPick(card.metric)}
          >
            {selected && <span className="stat-kpi-badge">当前焦点</span>}
            <span className="stat-kpi-label">{card.metric==='created'?(props.planMode?'计划任务':'创建'):METRIC_LABEL[card.metric]}</span>
            <strong className={`stat-kpi-value${card.warning ? ' is-warning' : ''}`}>{card.value}</strong>
            <span className="stat-kpi-sub">{card.sub}</span>
            {card.spark && <Sparkline values={card.spark} kind={card.metric === 'created' ? 'created' : card.metric === 'completed' ? 'completed' : 'overdue'} />}
            {card.bar !== undefined && (
              <span className="stat-kpi-bar" aria-hidden="true">
                <i style={{ width: `${card.bar === null ? 0 : Math.round(card.bar * 100)}%` }} />
              </span>
            )}
          </button>
        );
      })}
    </section>
  );
}
