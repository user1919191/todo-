import type { Tag } from '../../../../../types/models';
export function TaskTags({tags}: {tags?: Tag[]}) {
  if(!tags?.length)return null;
  return <span className="task-tags">{tags.map(tag=><span className="task-tag" key={tag.id}><i aria-hidden="true" style={{backgroundColor:tag.color??'hsl(var(--primary))'}}/> {tag.name}</span>)}</span>;
}
