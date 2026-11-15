import { useState } from 'react';
import { CheckCircle2, Copy, FolderOpen } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

export function ExportDialog({ path, onClose }: { path: string | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copyPath = async () => {
    if (!path) return;
    await navigator.clipboard.writeText(path);
    setCopied(true);
  };
  return (
    <Dialog open={Boolean(path)} onOpenChange={value => { if (!value) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><CheckCircle2 className="text-emerald-500" size={20} />导出成功</DialogTitle>
          <DialogDescription>任务数据已保存到下方路径。</DialogDescription>
        </DialogHeader>
        <div className="task-identity">
          <div className="task-identity-text"><span>文件路径</span><code title={path ?? ''}>{path}</code></div>
          <Button type="button" variant="outline" size="sm" className="gap-2 shrink-0" onClick={() => void copyPath()}><Copy size={14} />{copied ? '已复制' : '复制'}</Button>
        </div>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>关闭</Button>
          <Button type="button" className="gap-2" onClick={() => void window.electronAPI.features.exportOpenFolder()}><FolderOpen size={14} />打开所在文件夹</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
