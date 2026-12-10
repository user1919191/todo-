import { useState } from 'react';
import ColorSwatches, { GROUP_COLORS } from './ColorSwatches';

interface GroupCreateCardProps {
  busy: boolean;
  onCreate: (name: string, color: string) => Promise<void>;
  onCancel: () => void;
}

export default function GroupCreateCard({ busy, onCreate, onCancel }: GroupCreateCardProps) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(GROUP_COLORS[0]);

  const submit = () => {
    const value = name.trim();
    if (!value||busy) return;
    void onCreate(value, color);
  };

  return (
    <article className="pset-card" data-state="creating">
      <header className="pset-card-head">
        <span className="pset-dot" style={{ background: color }} />
        <input
          className="pset-group-input"
          aria-label="新项目组名称"
          placeholder="项目组名称"
          value={name}
          maxLength={1000}
          autoFocus
          disabled={busy}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              submit();
            }
            if (event.key === 'Escape') onCancel();
          }}
        />
      </header>
      <ColorSwatches value={color} label="新项目组颜色" disabled={busy} onPick={setColor} />
      <footer className="pset-card-foot">
        <button type="button" className="pset-add" disabled={busy || !name.trim()} onClick={submit}>
          {busy?'正在创建…':'确认创建'}
        </button>
        <button type="button" className="pset-jump" disabled={busy} onClick={onCancel}>
          取消
        </button>
      </footer>
    </article>
  );
}
