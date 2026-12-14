import { redactHistory } from '../agent/history';
/** Clean individual strings so replacing Windows paths cannot corrupt JSON. */
export function reportText(value:string):string {
 return redactHistory(value)
  .replace(/\b[A-Za-z]:[\\/](?:[^\s<>"'，。；]*)/g,'[本机路径已隐藏]')
  .replace(/file:\/\/[^\s<>"']+/gi,'[本机路径已隐藏]')
  .replace(/(?:\/Users\/|\/home\/|\/tmp\/)[^\s<>"']+/g,'[本机路径已隐藏]');
}
export function cleanReportValue<T>(value:T):T {
 if(typeof value==='string')return reportText(value) as T;
 if(Array.isArray(value))return value.map(cleanReportValue) as T;
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,cleanReportValue(v)])) as T;
 return value;
}
