type Change = { revision: number; ids: string[]; topic: string };
const listeners = new Set<(event: Change) => void>();
let revision = 0;
export const dataRevision = () => revision;
export function onApplicationChange(listener: (event: Change) => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function publishChange(topic: string, ids: string[] = []) {
  const event = { topic, ids, revision: ++revision };
  for (const listener of listeners) { try { listener(event); } catch { /* observers cannot undo a commit */ } }
}
