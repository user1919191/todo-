import { createHash } from 'node:crypto';
import { composeTransaction, dbGet, dbRun } from '../db/client';
import { publishChange } from './events';
export function executeOperation<T>(operationId: string, command: unknown, action: () => T): T {
  if (!/^[a-zA-Z0-9:._-]{1,200}$/.test(operationId)) throw new Error('操作编号无效');
  const hash = createHash('sha256').update(JSON.stringify(command)).digest('hex');
  const old = dbGet('SELECT * FROM agent_operations WHERE operation_id=?', [operationId]);
  if (old) {
    if (old.request_hash !== hash) throw new Error('操作编号已用于其他请求');
    return JSON.parse(old.result_json);
  }
  const result = composeTransaction(() => {
    const value = action();
    dbRun('INSERT INTO agent_operations VALUES (?,?,?,?)', [operationId, hash, JSON.stringify(value), new Date().toISOString()]);
    return value;
  });
  return result;
}
