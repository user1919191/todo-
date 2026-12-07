import { heatLevel, WEEKDAY_LABEL, type HeatCell } from './statisticsDerive';

interface HourHeatmapProps {
  cells: HeatCell[];
  selected: { weekday: number; hour: number } | null;
  busy: boolean;
  onPick: (weekday: number, hour: number) => void;
}

export default function HourHeatmap({ cells, selected, busy, onPick }: HourHeatmapProps) {
  const max = Math.max(1, ...cells.map((cell) => cell.count));
  return (
    <section className="stat-card">
      <div className="stat-card-head">
        <span>完成时段（周 × 小时）</span>
        <span className="stat-heat-legend" aria-hidden="true">
          少
          <i data-level="1" />
          <i data-level="2" />
          <i data-level="3" />
          <i data-level="4" />
          <i data-level="5" />
          多
        </span>
      </div>
      <p className="stat-card-desc">颜色越深表示该时段完成任务越多；点击单元格按该时段过滤明细</p>
      <div className="stat-heat-wrap">
        <div className="stat-heat" role="group" aria-label="按星期与小时统计的完成量">
          {WEEKDAY_LABEL.map((label, weekday) => (
            <div key={label} style={{ display: 'contents' }}>
              <span className="stat-heat-day">{label}</span>
              {Array.from({ length: 24 }, (_, hour) => {
                const cell = cells[weekday * 24 + hour];
                const count = cell?.count ?? 0;
                const pressed = selected?.weekday === weekday && selected?.hour === hour;
                return (
                  <button
                    key={`${weekday}-${hour}`}
                    type="button"
                    className="stat-heat-cell"
                    data-level={heatLevel(count, max)}
                    aria-pressed={pressed}
                    disabled={busy}
                    aria-label={`${label} ${hour} 时 · 完成 ${count} 件`}
                    onClick={() => onPick(weekday, hour)}
                  />
                );
              })}
            </div>
          ))}
        </div>
        <div className="stat-heat-hours" aria-hidden="true">
          <span />
          {Array.from({ length: 24 }, (_, hour) => (
            <span key={hour}>{hour % 3 === 0 ? hour : ''}</span>
          ))}
        </div>
      </div>
    </section>
  );
}
