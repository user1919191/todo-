import { useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';
import { Button } from './ui/button';

export function RenameDialog({title,name,maxLength=200,onSave,onClose}:{title:string;name:string;maxLength?:number;onSave:(name:string)=>Promise<unknown>;onClose:()=>void}) {
  const [draft,setDraft]=useState(name),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const saving=useRef(false);
  return <Dialog open onOpenChange={open=>{if(!open&&!saving.current)onClose();}}><DialogContent className="rename-dialog max-w-md" onEscapeKeyDown={e=>{if(saving.current)e.preventDefault();}} onPointerDownOutside={e=>{if(saving.current)e.preventDefault();}}>
    <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>保存名称后，相关页面会同步更新。</DialogDescription></DialogHeader>
    <form aria-busy={busy} onSubmit={async e=>{e.preventDefault();if(saving.current||!draft.trim())return;saving.current=true;setBusy(true);setError('');try{await onSave(draft.trim());onClose();}catch(err){setError(err instanceof Error?err.message:'名称未能保存，请重试。');}finally{saving.current=false;setBusy(false);}}}>
      <label className="rename-field">名称<input autoFocus required maxLength={maxLength} disabled={busy} value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&e.nativeEvent.isComposing)e.preventDefault();}}/></label>
      {error&&<p role="alert" className="inline-error">{error}</p>}
      <div className="rename-actions"><Button type="button" variant="ghost" disabled={busy} onClick={onClose}>取消</Button><Button type="submit" disabled={busy||!draft.trim()}>{busy?'正在保存…':'保存名称'}</Button></div>
    </form>
  </DialogContent></Dialog>;
}
