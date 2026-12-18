import { useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Button } from '../../components/ui/button';
import type { FlowChain } from './flowGraph';
import { exportFlowchart, flowchartFilename } from './flowExport';

export function FlowExportDialog({ chain, onClose }: { chain: FlowChain; onClose: () => void }) {
  const code = useMemo(() => exportFlowchart(chain), [chain]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function copy() {
    setBusy(true); setError(''); setMessage('');
    try { await navigator.clipboard.writeText(code); setMessage('flowchart 代码已复制。'); }
    catch { setError('复制失败，请选择代码后手动复制，或下载文件。'); }
    finally { setBusy(false); }
  }
  function download() {
    setError(''); setMessage('');
    const url = URL.createObjectURL(new Blob([code], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url; link.download = flowchartFilename(chain.name ?? chain.root.task.title);
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="flow-export-dialog max-w-2xl">
      <DialogHeader><DialogTitle>导出 flowchart</DialogTitle><DialogDescription>复制 Mermaid flowchart 代码，或下载 .mmd 文件。包含此流程的全部任务与前置依赖关系。</DialogDescription></DialogHeader>
      <textarea className="flow-export-code" aria-label="flowchart 代码" readOnly value={code} spellCheck={false} onFocus={event => event.currentTarget.select()} />
      {message && <p role="status">{message}</p>}{error && <p role="alert" className="inline-error">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2"><Button variant="ghost" onClick={onClose}>关闭</Button><Button variant="outline" onClick={download}>下载 .mmd</Button><Button disabled={busy} onClick={() => void copy()}>{busy ? '正在复制…' : '复制代码'}</Button></div>
    </DialogContent>
  </Dialog>;
}
