import { useEffect, useState } from 'react';

export function usePagination(total: number, defaultSize: number, resetKey: string) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultSize);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(page, pages);
  useEffect(() => { setPage(1); }, [resetKey, pageSize]);
  useEffect(() => { setPage(value => Math.min(value, pages)); }, [pages]);
  return { page: current, pages, pageSize, setPage, setPageSize };
}

export function Pagination({ label, total, sizes, pagination }: {
  label: string; total: number; sizes: number[]; pagination: ReturnType<typeof usePagination>;
}) {
  const { page, pages, pageSize, setPage, setPageSize } = pagination;
  return <nav className="collection-pagination" aria-label={label + '分页'}>
    <label>每页 <select aria-label={label + '每页数量'} value={pageSize} onChange={event => setPageSize(Number(event.target.value))}>
      {sizes.map(size => <option key={size} value={size}>{size}</option>)}
    </select> 条</label>
    <span role="status">第 {page} / {pages} 页 · 共 {total} 条</span>
    <button type="button" aria-label={label + '上一页'} disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button>
    <button type="button" aria-label={label + '下一页'} disabled={page === pages} onClick={() => setPage(page + 1)}>下一页</button>
  </nav>;
}
