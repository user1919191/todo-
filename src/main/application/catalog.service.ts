import { dbAll } from '../db/client';
import { listRepo } from '../db/repositories/lists.repo';
import { tagRepo } from '../db/repositories/tags.repo';
import { projectGroupRepo } from '../db/repositories/project-groups.repo';
import { validateIpcArgs } from '../ipc/validated-ipc';
export function manageCatalog(input:{domain:'lists'|'tags'|'projectGroups';action:'query'|'create'|'update';id?:string;name?:string;color?:string;cursor?:number}) {
  const {domain,action,id,name,color}=input;
  if(!['lists','tags','projectGroups'].includes(domain)||!['query','create','update'].includes(action))throw new Error('项目或标签操作无效');
  if(action==='query'){
    const cursor=input.cursor??0;if(!Number.isSafeInteger(cursor)||cursor<0)throw new Error('分页无效');
    const table=domain==='projectGroups'?'project_groups':domain;
    const items=dbAll(`SELECT id,name,color FROM ${table} ORDER BY id LIMIT 50 OFFSET ?`,[cursor]);
    return{items,nextCursor:items.length===50?cursor+50:null};
  }
  const data={...(name===undefined?{}:{name}),...(color===undefined?{}:{color})};
  validateIpcArgs(domain+':'+action,domain==='tags'&&action==='create'?[name,color]:action==='create'?[data]:[id,data]);
  const repo=domain==='lists'?listRepo:domain==='tags'?tagRepo:projectGroupRepo;
  if(action==='create')return domain==='tags'?tagRepo.create(name!,color):(repo as typeof listRepo).create(data as any);
  if(!id||!repo.findById(id))throw new Error('项目或标签不存在');
  return repo.update(id,data);
}
