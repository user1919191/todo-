import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import './markdown.css';
export function MarkdownMessage({text}:{text:string}){
  return <div className="agent-markdown"><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{
    a:({href,children})=>href&&/^https?:\/\//i.test(href)?<a href={href} onClick={event=>{event.preventDefault();void window.agentAPI.openLink(href).catch(()=>{});}}>{children}</a>:<span>{children}</span>,
    img:({alt})=><span className="markdown-image-label">[图片{alt?'：'+alt:''}]</span>,
    table:({children})=><div className="markdown-table-scroll"><table>{children}</table></div>,
  }}>{text}</ReactMarkdown></div>;
}
