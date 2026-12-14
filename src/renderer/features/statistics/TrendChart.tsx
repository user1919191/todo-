import { useEffect, useRef, useState } from 'react';
import { bucketLabel, bucketWeekday, lineSegments, WEEKDAY_LABEL, type TrendPointView } from './statisticsDerive';

interface TrendChartProps {
  planMode?: boolean;
  points: TrendPointView[];
  max: number;
  selectedDay: string | null;
  hint: string | null;
  busy: boolean;
  summary: string;
  onPickDay: (key: string) => void;
}

const HEIGHT = 180;
const PLOT_LEFT = 34;
const PLOT_RIGHT_GAP = 10;
const PLOT_TOP = 12;
const PLOT_BOTTOM = 150;
const LABEL_Y = 166;

export default function TrendChart({ planMode, points, max, selectedDay, hint, busy, summary, onPickDay }: TrendChartProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const node = wrapRef.current;
    if (!node) return;
    const update = () => setWidth(Math.max(240, Math.round(node.clientWidth)));
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const count = points.length;
  const plotWidth = Math.max(1, width - PLOT_LEFT - PLOT_RIGHT_GAP);
  const labelEvery = Math.max(1, Math.ceil(count / Math.max(2, Math.floor(plotWidth / 56))));
  const step = count > 1 ? plotWidth / (count - 1) : plotWidth;
  const xOf = (index: number) => (count > 1 ? PLOT_LEFT + index * step : PLOT_LEFT + plotWidth / 2);
  const yOf = (value: number) => PLOT_BOTTOM - (value / max) * (PLOT_BOTTOM - PLOT_TOP);
  const ticks = [...new Set([0, Math.ceil(max / 2), max])];

  const createdSegments = lineSegments(
    points.map((point) => (point.state === 'value' ? point.created : null)),
    xOf,
    yOf
  );
  const completedSegments = lineSegments(
    points.map((point) => (point.state === 'value' ? point.completed : null)),
    xOf,
    yOf
  );

  const firstFuture = points.findIndex((point) => point.state === 'future');
  const futureLeft = firstFuture < 0 ? null : Math.max(PLOT_LEFT, xOf(firstFuture) - step / 2);
  const hovered = hover === null ? null : points[hover];
  const hoverX = hover === null ? 0 : xOf(hover);

  return (
    <section className="stat-card">
      <div className="stat-card-head">
        <span>{planMode?'计划任务与完成趋势':'创建与实际完成趋势'}</span>
        {hint && <span className="stat-card-hint">{hint}</span>}
        <span className="stat-legend">
          <span>
            <i className="is-created" />
            {planMode?'计划任务':'创建'}
          </span>
          <span>
            <i className="is-completed" />
            完成
          </span>
          <span>
            <i className="is-future" />
            未到
          </span>
        </span>
      </div>
      <p className="stat-sr-only">{summary}</p>
      <div className="stat-plot" ref={wrapRef}>
        <svg viewBox={`0 0 ${width} ${HEIGHT}`} role="img" aria-label={planMode?'计划任务与完成趋势折线图':'创建与实际完成趋势折线图'}>
          <text className="stat-axis-label" x={PLOT_LEFT - 6} y={6} textAnchor="end">
            件
          </text>
          {ticks.map((tick) => (
            <g key={tick}>
              <line className="stat-grid-line" x1={PLOT_LEFT} x2={width - PLOT_RIGHT_GAP} y1={yOf(tick)} y2={yOf(tick)} />
              <text className="stat-axis-label" x={PLOT_LEFT - 6} y={yOf(tick) + 3} textAnchor="end">
                {tick}
              </text>
            </g>
          ))}
          {futureLeft !== null && (
            <g>
              <rect className="stat-future-zone" x={futureLeft} y={PLOT_TOP} width={Math.max(0, width - PLOT_RIGHT_GAP - futureLeft)} height={PLOT_BOTTOM - PLOT_TOP} />
              <line className="stat-future-edge" x1={futureLeft} x2={futureLeft} y1={PLOT_TOP} y2={PLOT_BOTTOM} />
              <text className="stat-axis-label" x={futureLeft + 6} y={PLOT_TOP + 12}>
                未到
              </text>
            </g>
          )}
          {createdSegments.map((segment, index) => (
            <polyline className="stat-line-created" key={`created-${index}`} points={segment} />
          ))}
          {completedSegments.map((segment, index) => (
            <polyline className="stat-line-completed" key={`completed-${index}`} points={segment} />
          ))}
          {points.map((point, index) =>
            point.state === 'value' ? (
              <g key={point.key}>
                <circle visibility={point.created===null?'hidden':undefined} className={`stat-dot-created${selectedDay === point.key ? ' is-selected' : ''}`} cx={xOf(index)} cy={yOf(point.created ?? 0)} r={3} />
                <circle visibility={point.completed===null?'hidden':undefined} className={`stat-dot-completed${selectedDay === point.key ? ' is-selected' : ''}`} cx={xOf(index)} cy={yOf(point.completed ?? 0)} r={3} />
              </g>
            ) : null
          )}
          {hover !== null && <line className="stat-hover-line" x1={hoverX} x2={hoverX} y1={PLOT_TOP} y2={PLOT_BOTTOM} />}
          {points.map((point, index) => {
            const left = Math.max(PLOT_LEFT, xOf(index) - step / 2);
            const right = Math.min(width - PLOT_RIGHT_GAP, xOf(index) + step / 2);
            return (
              <rect
                key={`hit-${point.key}`}
                className="stat-hit"
                x={left}
                y={PLOT_TOP}
                width={Math.max(4, right - left)}
                height={PLOT_BOTTOM - PLOT_TOP}
                role="button"
                tabIndex={0}
                aria-label={`${bucketLabel(point.key, point.label)}：新增 ${point.created ?? '未到'}，完成 ${point.completed ?? '未到'}，逾期 ${point.overdue ?? '未记录'}`}
                aria-disabled={busy || point.state === 'future' ? 'true' : undefined}
                onMouseEnter={() => setHover(index)}
                onMouseLeave={() => setHover((current) => (current === index ? null : current))}
                onFocus={() => setHover(index)}
                onBlur={() => setHover((current) => (current === index ? null : current))}
                onClick={() => point.state !== 'future' && !busy && onPickDay(point.key)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return;
                  event.preventDefault();
                  if (point.state !== 'future' && !busy) onPickDay(point.key);
                }}
              />
            );
          })}
          {points.map((point, index) =>
            index % labelEvery === 0 || point.overdueState === 'unrecorded' ? (
              <g key={`label-${point.key}`}>
                <text className={`stat-axis-label${selectedDay === point.key ? ' is-selected' : ''}`} x={xOf(index)} y={LABEL_Y} textAnchor="middle">
                  {point.label}
                </text>
                {point.overdueState === 'unrecorded' && (
                  <line className="stat-future-edge" x1={xOf(index) - 10} x2={xOf(index) + 10} y1={LABEL_Y + 4} y2={LABEL_Y + 4} />
                )}
              </g>
            ) : null
          )}
        </svg>
        {hovered && hover !== null && (
          <div
            className="stat-tooltip"
            style={{ left: hoverX, top: 8, transform: hoverX > width - 160 ? 'translateX(-100%)' : undefined }}
          >
            <strong>
              {bucketLabel(hovered.key, hovered.label)} {WEEKDAY_LABEL[bucketWeekday(hovered.key)]}
            </strong>
            <div>
              <i className="is-created" />
              新增 {hovered.created ?? '未到'}
            </div>
            <div>
              <i className="is-completed" />
              完成 {hovered.completed ?? '未到'}
            </div>
            <div>
              <i className="is-overdue" />
              逾期 {hovered.overdue ?? '未记录'}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
