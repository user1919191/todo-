import { X } from 'lucide-react';
import type { PortfolioMetric } from './portfolioDerive';
import { METRIC_LABEL, METRIC_SHORT_LABEL } from './portfolioDerive';

export interface PanelRow {
  id: string;
  title: string;
  meta: string;
  status: 'todo' | 'done';
  overdueDays: number;
}

interface GroupDetailPanelProps {
  groupName: string;
  metric: PortfolioMetric;
  rows: PanelRow[];
  existingIds: Set<string>;
  busy: boolean;
  onOpenTask: (id: string) => void;
  onJump: () => void;
  onClear: () => void;
}

export default function GroupDetailPanel({ groupName, metric, rows, existingIds, busy, onOpenTask, onJump, onClear }: GroupDetailPanelProps) {
  return (
    <aside className="pset-panel" aria-label="项目集明细">
      <div className="pset-panel-head">
        <div>
          <strong>
            {groupName} · {METRIC_LABEL[metric]}
          </strong>
          <span>
            焦点：{METRIC_SHORT_LABEL[metric]} · 项目组：{groupName} · {rows.length} 条
          </span>
        </div>
        <button type="button" className="pset-panel-close" aria-label="清除焦点" disabled={busy} onClick={onClear}>
          <X size={14} />
        </button>
      </div>
      {rows.length ? (
        <ul className="pset-panel-list">
          {rows.map((row) => {
            const blocked = !existingIds.has(row.id);
            return (
              <li key={row.id}>
                <button
                  type="button"
                  className="pset-panel-row"
                  disabled={busy || blocked}
                  title={blocked ? '该任务已归档或删除，暂时无法打开详情。' : row.title}
                  onClick={() => onOpenTask(row.id)}
                >
                  <span>
                    <strong>{row.title}</strong>
                    <span>{row.meta}</span>
                  </span>
                  <span className={`pset-badge${blocked ? '' : row.status === 'done' ? ' is-done' : ' is-warning'}`}>
                    {blocked ? '不可打开' : row.status === 'done' ? '已完成' : '待办'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="pset-panel-note">该周期没有对应任务</p>
      )}
      <div className="pset-panel-foot">
        <button type="button" onClick={onJump}>
          在事件统计中查看 ›
        </button>
        <button type="button" onClick={onClear}>
          清除焦点
        </button>
      </div>
      <p className="pset-panel-note">
        单一焦点：点击其他指标或项目，本面板内容整体替换，不叠加筛选。
        <br />
        点击任务行打开任务详情。
      </p>
    </aside>
  );
}
