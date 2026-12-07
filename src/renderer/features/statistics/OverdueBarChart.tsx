import { useEffect, useRef, useState } from 'react';
import { bucketLabel, type TrendPointView } from './statisticsDerive';

interface OverdueBarChartProps {
  points: TrendPointView[];
  max: number;
  selectedDay: string | null;
  busy: boolean;
  summary: string;
  onPickDay: (key: string) => void;
}

const HEIGHT = 180;
const PLOT_LEFT = 26;
const PLOT_RIGHT_GAP = 8;
const PLOT_TOP = 22;
const PLOT_BOTTOM = 150;
const LABEL_Y = 166;

export default function OverdueBarChart({ points, max, selectedDay, busy, summary, onPickDay }: OverdueBarChartProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);

  useEffect(() => {
    const node = wrapRef.current;
    if (!node) return;
    const update = () => setWidth(Math.max(200, Math.round(node.clientWidth)));
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const count = Math.max(1, points.length);
  const plotWidth = Math.max(1, width - PLOT_LEFT - PLOT_RIGHT_GAP);
  const slot = plotWidth / count;
  const barWidth = Math.max(4, slot * 0.62);
  const centerOf = (index: number) => PLOT_LEFT + (index + 0.5) * slot;
  const yOf = (value: number) => PLOT_BOTTOM - (value / max) * (PLOT_BOTTOM - PLOT_TOP);
  const labelEvery = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(plotWidth / 46))));

  return (
    <section className="stat-card">
      <div className="stat-card-head">
        <span>逾期未完成</span>
        <span className="stat-legend">
          <span>
            <i className="is-overdue" />
            已记录
          </span>
          <span>
            <i className="is-unrecorded" />
            未记录
          </span>
          <span>
            <i className="is-future" />
            未到
          </span>
        </span>
      </div>
      <p className="stat-sr-only">{summary}</p>
      <div className="stat-plot" ref={wrapRef}>
        <svg viewBox={`0 0 ${width} ${HEIGHT}`} role="img" aria-label="逾期未完成任务柱状图">
          {[0, max].map((tick) => (
            <g key={tick}>
              <line className="stat-grid-line" x1={PLOT_LEFT} x2={width - PLOT_RIGHT_GAP} y1={yOf(tick)} y2={yOf(tick)} />
              <text className="stat-axis-label" x={PLOT_LEFT - 6} y={yOf(tick) + 3} textAnchor="end">
                {tick}
              </text>
            </g>
          ))}
          {points.map((point, index) => {
            const center = centerOf(index);
            const value = point.overdue ?? 0;
            const top = point.overdueState === 'value' ? yOf(value) : PLOT_BOTTOM - 26;
            const height = Math.max(1, PLOT_BOTTOM - top);
            const selectable = point.overdueState === 'value';
            const stateClass = point.overdueState === 'unrecorded' ? ' is-unrecorded' : point.overdueState === 'future' ? ' is-future' : '';
            return (
              <g key={point.key}>
                <rect
                  className={`stat-bar${stateClass}${selectedDay === point.key ? ' is-selected' : ''}`}
                  x={center - barWidth / 2}
                  y={top}
                  width={barWidth}
                  height={height}
                />
                <text className="stat-bar-label" x={center} y={top - 4}>
                  {point.overdueState === 'value' ? value : point.overdueState === 'unrecorded' ? '未记录' : '未到'}
                </text>
                <rect
                  className="stat-hit"
                  x={PLOT_LEFT + index * slot}
                  y={PLOT_TOP}
                  width={slot}
                  height={PLOT_BOTTOM - PLOT_TOP}
                  role="button"
                  tabIndex={0}
                  aria-label={`${bucketLabel(point.key, point.label)}：逾期 ${point.overdue ?? '未记录'}`}
                  aria-disabled={!selectable || busy ? 'true' : undefined}
                  onClick={() => selectable && !busy && onPickDay(point.key)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    if (selectable && !busy) onPickDay(point.key);
                  }}
                />
                {index % labelEvery === 0 && (
                  <text className={`stat-axis-label${selectedDay === point.key ? ' is-selected' : ''}`} x={center} y={LABEL_Y} textAnchor="middle">
                    {point.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}
