import { useState } from 'react';
import type { MetricBucket } from '../../../../types/features';

interface DistributionCardProps {
  title: string;
  items: MetricBucket[];
  selectedKey: string | null;
  busy: boolean;
  variant?: 'default' | 'priority';
  hint?: string | null;
  footer?: string | null;
  onPick: (bucket: MetricBucket) => void;
}

const TOP_N = 5;

export default function DistributionCard({ title, items, selectedKey, busy, variant = 'default', hint, footer, onPick }: DistributionCardProps) {
  const [expanded, setExpanded] = useState(false);
  const maxCount = Math.max(1, ...items.map((item) => item.count));
  const total = items.reduce((sum, item) => sum + item.count, 0);
  const visible = expanded ? items : items.slice(0, TOP_N);
  const hidden = items.length - visible.length;
  const meta = items.length > TOP_N ? `Top ${TOP_N} / 共 ${items.length} 项` : `共 ${total} 件`;

  return (
    <section className="stat-dist">
      <div className="stat-card-head">
        <span>{title}</span>
        {hint && <span className="stat-card-hint">{hint}</span>}
        <span className="stat-dist-meta">{meta}</span>
      </div>
      {items.length ? (
        <>
          {visible.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`stat-dist-row${item.count === 0 ? ' is-zero' : ''}`}
              aria-pressed={selectedKey === item.key}
              disabled={busy}
              aria-label={`${item.label}：${item.count} 件，占 ${total ? ((item.count / total) * 100).toFixed(0) : 0}%`}
              onClick={() => onPick(item)}
            >
              <span className="stat-dist-name">
                {variant === 'priority' && <i className="stat-prio-dot" data-priority={item.key} />}
                <span title={item.label}>{item.label}</span>
              </span>
              <span className="stat-dist-track">
                <i style={{ width: `${(item.count / maxCount) * 100}%` }} />
              </span>
              <span className="stat-dist-count">{item.count}</span>
              <span className="stat-dist-pct">{total ? `${((item.count / total) * 100).toFixed(0)}%` : '0%'}</span>
            </button>
          ))}
          {hidden > 0 && (
            <button type="button" className="stat-dist-more" onClick={() => setExpanded(true)}>
              展开其余 {hidden} 项
            </button>
          )}
          {expanded && items.length > TOP_N && (
            <button type="button" className="stat-dist-more" onClick={() => setExpanded(false)}>
              收起
            </button>
          )}
        </>
      ) : (
        <p className="stat-empty">暂无覆盖范围内的数据</p>
      )}
      {footer && <p className="stat-card-desc">{footer}</p>}
    </section>
  );
}
