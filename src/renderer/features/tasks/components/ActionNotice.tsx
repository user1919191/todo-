import { useEffect, useRef, useState } from 'react';
import { useTaskStore } from '../store';
export function ActionNotice() {
  const ids = useTaskStore(s => s.lastTrashedIds);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const pending = useRef(false);
  useEffect(() => { setError(''); }, [ids]);
  if (!ids.length) return null;
  const undo = async () => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError('');
    try { await useTaskStore.getState().restoreTasks(ids); }
    catch { setError('未能撤销：任务可能已再次修改。新内容已保留，可重试或打开详情调整。'); }
    finally { pending.current = false; setBusy(false); }
  };
  return <div className="action-notice trash-notice" role="status">
    <span>{error || ids.length + ' 项任务已移入回收站'}</span>
    <button disabled={busy} onClick={() => void undo()}>{busy ? '正在恢复…' : '撤销移入'}</button>
    <button disabled={busy} aria-label="关闭操作提示" onClick={() => useTaskStore.getState().dismissTrashNotice()}>关闭提示</button>
  </div>;
}
