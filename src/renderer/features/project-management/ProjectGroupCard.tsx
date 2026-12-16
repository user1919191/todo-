import { RenameDialog } from '../../components/RenameDialog';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, MoreHorizontal, Trash2 } from 'lucide-react';
import ColorSwatches from './ColorSwatches';
import type { GroupCard, PortfolioMetric } from './portfolioDerive';

interface GroupOption {
  id: string;
  name: string;
}

interface ProjectGroupCardProps {
  card: GroupCard;
  groups: GroupOption[];
  periodLabel: string;
  statsAvailable: boolean;
  focusMetric: PortfolioMetric | null;
  busy: boolean;
  onFocusMetric: (metric: PortfolioMetric) => void;
  onRename: (id: string, name: string) => void;
  onRecolor: (id: string, color: string) => void;
  onMoveGroup: (id: string, direction: -1 | 1) => void;
  onRequestDelete: (card: GroupCard) => void;
  onRenameList: (id:string,name:string)=>Promise<unknown>;
  onMoveList: (listId: string, groupId: string | null) => void;
  onAddList: (groupId: string | null, name: string) => Promise<boolean>;
  onOpenList: (listId: string) => void;
  onJump: (card: GroupCard) => void;
}

function sparkPoints(values: number[]): string {
  const max = Math.max(1, ...values);
  const last = Math.max(1, values.length - 1);
  return values.map((value, index) => `${((index / last) * 104).toFixed(1)},${(30 - (value / max) * 26).toFixed(1)}`).join(' ');
}

export default function ProjectGroupCard(props: ProjectGroupCardProps) {
  const { card, groups, periodLabel, statsAvailable, focusMetric, busy, onFocusMetric, onRename, onRecolor, onMoveGroup, onRequestDelete, onRenameList, onMoveList, onAddList, onOpenList, onJump } = props;
  const [renamingProject,setRenamingProject]=useState<{id:string;name:string}|null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(card.name);
  const [menuOpen, setMenuOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const [moveFor, setMoveFor] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addName, setAddName] = useState('');
  const cardRef = useRef<HTMLElement>(null);
  const addingRef=useRef(false);
  const submitProject=async()=>{
    const value=addName.trim();
    if(!value||busy||addingRef.current)return;
    addingRef.current=true;
    try{
      if(await onAddList(card.isUngrouped?null:card.id,value)){
        setAddName('');setAdding(false);
      }
    }finally{addingRef.current=false;}
  };

  useEffect(() => {
    setDraft(card.name);
  }, [card.name]);

  useEffect(() => {
    if (!menuOpen && !moveFor) return;
    const onMouseDown = (event: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
        setColorOpen(false);
        setMoveFor(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      setColorOpen(false);
      setMoveFor(null);
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen, moveFor]);

  const commitName = () => {
    setEditing(false);
    const value = draft.trim();
    if (value && value !== card.name) onRename(card.id, value);
    else setDraft(card.name);
  };

  const rate = card.completionRate;
  const level = rate === null ? undefined : rate >= 0.8 ? 'high' : rate >= 0.4 ? 'mid' : 'low';
  const sparkTotal = card.sparkline.reduce((sum, value) => sum + value, 0);


  return (
    <article
      ref={cardRef}
      className={`pset-card${card.isUngrouped ? ' is-ungrouped' : ''}`}
      data-state={card.isUngrouped ? 'ungrouped' : 'default'}
    >
      {renamingProject&&<RenameDialog title="重命名项目" name={renamingProject.name} maxLength={1000} onClose={()=>setRenamingProject(null)} onSave={name=>onRenameList(renamingProject.id,name)}/>}
      <header
        className="pset-card-head"
      >
        <span className="pset-dot" style={card.isUngrouped ? undefined : { background: card.color ?? 'hsl(var(--muted-foreground))' }} />
        {editing ? (
          <input
            className="pset-group-input"
            aria-label={`项目组名称：${card.name}`}
            value={draft}
            maxLength={1000}
            autoFocus
            disabled={busy}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commitName}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Enter') {
                event.preventDefault();
                commitName();
              }
              if (event.key === 'Escape') {
                setDraft(card.name);
                setEditing(false);
              }
            }}
          />
        ) : (
          <button type="button" className="pset-group-name" title={card.name} disabled={busy || card.isUngrouped} onClick={() => setEditing(true)}>
            {card.name}
          </button>
        )}
        <span className="pset-card-meta">
          {card.projects.length} 个项目 · 待办 {card.todoCount}
        </span>
        {!card.isUngrouped && (
          <button type="button" className="pset-card-menu" aria-label={`管理项目组：${card.name}`} aria-expanded={menuOpen} disabled={busy} onClick={() => setMenuOpen((open) => !open)}>
            <MoreHorizontal size={14} />
          </button>
        )}
        {!card.isUngrouped && menuOpen && (
          <div className="pset-menu is-head" role="menu">
            <button type="button" className="pset-menu-item" role="menuitem" onClick={() => { setMenuOpen(false); setEditing(true); }}>
              重命名
            </button>
            <button type="button" className="pset-menu-item" role="menuitem" aria-expanded={colorOpen} onClick={() => setColorOpen((open) => !open)}>
              改色
            </button>
            {colorOpen && <ColorSwatches value={card.color} label={`项目组颜色：${card.name}`} onPick={(color) => { setMenuOpen(false); setColorOpen(false); onRecolor(card.id, color); }} />}
            <button type="button" className="pset-menu-item" role="menuitem" onClick={() => { setMenuOpen(false); onMoveGroup(card.id, -1); }}>
              <ChevronUp size={12} /> 上移
            </button>
            <button type="button" className="pset-menu-item" role="menuitem" onClick={() => { setMenuOpen(false); onMoveGroup(card.id, 1); }}>
              <ChevronDown size={12} /> 下移
            </button>
            {!card.isDefault && (
              <>
                <span className="pset-menu-sep" />
                <button type="button" className="pset-menu-item is-destructive" role="menuitem" onClick={() => { setMenuOpen(false); onRequestDelete(card); }}>
                  <Trash2 size={12} /> 删除
                </button>
              </>
            )}
          </div>
        )}
      </header>

      {card.isUngrouped ? (
        <p className="pset-health">
          <span>尚未归入任何项目组，暂无完成率</span>
        </p>
      ) : (
        <div className={`pset-health${rate === null ? ' is-unknown' : ''}`} data-level={level}>
          <span>{periodLabel}完成率</span>
          <div className="pset-health-bar">{rate !== null && <i style={{ width: `${Math.round(rate * 100)}%` }} />}</div>
          <strong>{rate === null ? (statsAvailable ? '未记录' : '—') : `${Math.round(rate * 100)}%`}</strong>
        </div>
      )}

      <div className="pset-metrics">
        <button type="button" className="pset-metric" aria-pressed={focusMetric === 'todo'} disabled={busy} onClick={() => onFocusMetric('todo')}>
          <strong>{card.todoCount}</strong>
          <span>待办</span>
        </button>
        <button type="button" className="pset-metric" aria-pressed={focusMetric === 'completed'} disabled={busy || !statsAvailable} onClick={() => onFocusMetric('completed')}>
          <strong>{statsAvailable ? card.completedWeek : '—'}</strong>
          <span>{periodLabel}完成</span>
        </button>
        <button
          type="button"
          className={`pset-metric${card.overdueCount > 0 ? ' is-warning' : ' is-zero'}`}
          aria-pressed={focusMetric === 'overdue'}
          disabled={busy}
          onClick={() => onFocusMetric('overdue')}
        >
          <strong>{card.overdueCount}</strong>
          <span>逾期未完成</span>
        </button>
        {statsAvailable && !card.isUngrouped && (
          <svg className="pset-spark" role="img" aria-label={`近 7 天完成 ${sparkTotal} 件`}>
            <polyline points={sparkPoints(card.sparkline)} />
          </svg>
        )}
      </div>

      {card.projects.length ? (
        <ul className="pset-projects">
          {card.projects.map((project) => (
            <li
              className="pset-project"
              key={project.id}
            >
              <span className="pset-dot is-project" style={{ background: project.color ?? card.color ?? 'hsl(var(--muted-foreground))' }} />
              <button type="button" className="pset-project-main" title={project.name} disabled={busy} onClick={() => onOpenList(project.id)}>
                {project.name}
              </button>
              <button type="button" className="pset-project-rename" aria-label={'重命名项目：'+project.name} disabled={busy} onClick={()=>setRenamingProject({id:project.id,name:project.name})}>改名</button>
              <span className="pset-project-meta">待办 {project.todoCount}</span>
              <div className="pset-project-bar" aria-hidden="true">
                <i style={{ width: `${project.totalCount ? ((project.totalCount - project.todoCount) / project.totalCount) * 100 : 0}%` }} />
              </div>
              <button type="button" className="pset-project-move" aria-label={`移动项目：${project.name}`} aria-expanded={moveFor === project.id} disabled={busy} onClick={() => setMoveFor((current) => (current === project.id ? null : project.id))}>
                移动到 ▾
              </button>
              {moveFor === project.id && (
                <div className="pset-menu is-row" role="menu">
                  {groups.map((group) => (
                    <button
                      key={group.id}
                      type="button"
                      className="pset-menu-item"
                      role="menuitem"
                      onClick={() => {
                        setMoveFor(null);
                        onMoveList(project.id, group.id);
                      }}
                    >
                      {group.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="pset-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setMoveFor(null);
                      onMoveList(project.id, null);
                    }}
                  >
                    未分组
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <button type="button" className="pset-empty-drop" disabled={busy} onClick={() => setAdding(true)}>点击添加项目</button>
      )}

      {adding && (
        <div className="pset-add-row">
          <input
            aria-label="新项目名称"
            placeholder="项目名称"
            value={addName}
            maxLength={1000}
            autoFocus
            disabled={busy}
            onChange={(event) => setAddName(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Enter') {
                event.preventDefault();
                void submitProject();
              }
              if (event.key === 'Escape') {
                setAddName('');
                setAdding(false);
              }
            }}
          />
          <button
            type="button"
            disabled={busy || !addName.trim()}
            onClick={() => void submitProject()}
          >
            添加
          </button>
          <button
            type="button"
            onClick={() => {
              setAddName('');
              setAdding(false);
            }}
          >
            取消
          </button>
        </div>
      )}

      <footer className="pset-card-foot">
        <button type="button" className="pset-add" disabled={busy} onClick={() => setAdding(true)}>＋ 添加项目</button>
        {!card.isUngrouped && (
          <button type="button" className="pset-jump" disabled={busy} onClick={() => onJump(card)}>
            在事件统计中查看 ›
          </button>
        )}
      </footer>
    </article>
  );
}
