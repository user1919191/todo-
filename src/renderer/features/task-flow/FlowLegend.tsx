import { Lock } from 'lucide-react';
import { flowStateLabels, type FlowState } from './flowGraph';

export function FlowLegend() {
  return <div className="flow-legend" aria-label="任务流程图例">
    {(['todo', 'doing', 'review', 'done', 'canceled'] as FlowState[]).map(state => <span key={state}><i className="flow-legend-dot" data-state={state} aria-hidden="true" />{flowStateLabels[state]}</span>)}
    <span><i className="flow-legend-line" aria-hidden="true" />前置已满足</span>
    <span><i className="flow-legend-line is-blocked" aria-hidden="true" />前置未满足</span>
    <span className="flow-node-badge is-blocked"><Lock size={12} aria-hidden="true" />阻塞</span>
  </div>;
}
