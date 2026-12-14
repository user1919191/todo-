import { useId } from 'react';
import type { FlowLayout } from './flowLayout';

export function FlowConnector({ layout, vertical }: { layout: FlowLayout; vertical: boolean }) {
  const id = useId().replace(/:/g, '');
  const byId = new Map(layout.positions.map(position => [position.node.task.id, position]));
  const edges = layout.edges.map(edge => ({ ...edge, source: byId.get(edge.from)!, target: byId.get(edge.to)! }));
  if (layout.placeholder) edges.unshift({ from: 'placeholder', to: layout.positions[0].node.task.id, blocked: true,
    source: { ...layout.placeholder, node: layout.positions[0].node }, target: layout.positions[0] });
  return <svg className="flow-connectors" width={layout.width} height={layout.height} aria-hidden="true">
    <defs>{[false, true].map(blocked => <marker key={String(blocked)} id={`${id}-${blocked}`} viewBox="0 0 8 8" refX="8" refY="4" markerWidth="8" markerHeight="8" orient="auto" markerUnits="userSpaceOnUse">
      <path d="M0 0 L8 4 L0 8 Z" className={'flow-connector-arrow' + (blocked ? ' is-blocked' : '')} />
    </marker>)}</defs>
    {edges.map(({ from, to, blocked, source, target, points }) => {
      let path: string, labelX: number, labelY: number;
      if (vertical) {
        const startX = source.x + source.width / 2, startY = source.y + source.height;
        const endX = target.x + target.width / 2, endY = target.y;
        // Branch edges run in the left gutter, away from intervening cards.
        if (endY - startY > 60) path = `M${source.x + 16} ${startY} v16 Q${source.x + 16} ${startY + 24} ${source.x + 8} ${startY + 24} H1 V${endY - 24} H${endX - 8} Q${endX} ${endY - 24} ${endX} ${endY - 16} V${endY}`;
        else path = `M${startX} ${startY} V${endY}`;
        labelX = endX + 32; labelY = endY - 20;
      } else {
        const startX = source.x + source.width, startY = source.y + source.height / 2;
        const endX = target.x, endY = target.y + target.height / 2;
        const middle = (startX + endX) / 2, delta = endY - startY;
        const radius = Math.min(8, Math.abs(delta) / 2), sign = Math.sign(delta);
        path = !delta ? `M${startX} ${startY} H${endX}`
          : `M${startX} ${startY} H${middle - radius} Q${middle} ${startY} ${middle} ${startY + radius * sign} V${endY - radius * sign} Q${middle} ${endY} ${middle + radius} ${endY} H${endX}`;
        labelX = middle; labelY = endY - 10;
      }
      if (points?.length) { path = points.map((point,index)=>`${index?'L':'M'}${point.x} ${point.y}`).join(' '); labelX=points[points.length-1].x-28; labelY=points[points.length-1].y-10; }
      return <g key={from + ':' + to}><path d={path} className={'flow-connector' + (blocked ? ' is-blocked' : '')} markerEnd={`url(#${id}-${blocked})`} />
        {blocked && from !== 'placeholder' && <text x={labelX} y={labelY} textAnchor="middle" className="flow-connector-label">等待前置</text>}</g>;
    })}
  </svg>;
}
