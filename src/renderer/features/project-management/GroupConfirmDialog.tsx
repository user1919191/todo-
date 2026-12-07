import { useEffect, useRef } from 'react';

interface GroupConfirmDialogProps {
  name: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function GroupConfirmDialog({ name, busy, onCancel, onConfirm }: GroupConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  return (
    <div className="pset-dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onCancel()}>
      <div className="pset-dialog" role="dialog" aria-modal="true" aria-label="删除项目组">
        <p>删除项目组“{name}”？其中项目将移到默认项目组。</p>
        <div className="pset-dialog-actions">
          <button type="button" ref={cancelRef} disabled={busy} onClick={onCancel}>
            取消
          </button>
          <button type="button" className="is-destructive" disabled={busy} onClick={onConfirm}>
            删除
          </button>
        </div>
      </div>
    </div>
  );
}
