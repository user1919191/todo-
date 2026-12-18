import { predecessorIds, type FlowChain } from './flowGraph';

// Encode label characters so titles cannot introduce Mermaid syntax or HTML.
function label(value: string): string {
  return Array.from(value, char => /[\p{L}\p{N} ,。！？、_-]/u.test(char) ? char : `#${char.codePointAt(0)};`).join('');
}

export function exportFlowchart(chain: FlowChain): string {
  const nodes = chain.nodes ?? [chain.root];
  const ids = new Map(nodes.map((node, index) => [node.task.id, `task${index + 1}`]));
  const lines = ['flowchart LR'];
  for (const node of nodes) lines.push(`  ${ids.get(node.task.id)}["${label(node.task.title)}"]`);
  for (const node of nodes) {
    for (const parent of predecessorIds(node.task)) {
      if (!ids.has(parent)) {
        const id = `external${ids.size + 1}`;
        ids.set(parent, id);
        lines.push(`  ${id}["${label('范围外前置任务：' + parent)}"]`);
      }
      lines.push(`  ${ids.get(parent)} --> ${ids.get(node.task.id)}`);
    }
  }
  return lines.join('\n') + '\n';
}

export function flowchartFilename(name: string): string {
  return (name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/g, '').slice(0, 100) || 'flowchart') + '.mmd';
}
