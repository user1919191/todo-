import { validDay } from '../../../types/validation';
const formats = new Map<string, Intl.DateTimeFormat>();
function formatter(zone: string) {
 let fmt = formats.get(zone);
 if (!fmt) { fmt = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23' }); formats.set(zone,fmt); }
 return fmt;
}
export function zonedParts(value: string | number, zone: string) {
 const parts = Object.fromEntries(formatter(zone).formatToParts(new Date(value)).map(p=>[p.type,p.value]));
 return { day: parts.year + '-' + parts.month + '-' + parts.day, hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second) };
}
export function dayInZone(value: string | number, zone: string) { return zonedParts(value,zone).day; }
export function addLocalDays(day: string, amount: number) {
 if (!validDay(day)) throw new Error('日期无效');
 const date = new Date(day + 'T12:00:00Z'); date.setUTCDate(date.getUTCDate()+amount); return date.toISOString().slice(0,10);
}
export function dayStart(day: string, zone: string): number {
 if (!validDay(day)) throw new Error('日期无效');
 const target = Date.parse(day + 'T00:00:00Z'); let guess = target;
 for (let n=0;n<6;n++) {
  const parts=zonedParts(guess,zone);
  const represented=Date.parse(parts.day+'T00:00:00Z')+(parts.hour*3600+parts.minute*60+parts.second)*1000;
  const delta=target-represented; if (!delta) return guess; guess+=delta;
 }
 // Some zones start a civil day at 01:00. Find its first represented instant.
 let lo=target-36*3600000, hi=target+36*3600000;
 while (hi-lo>1000) { const mid=Math.floor((lo+hi)/2000)*1000; if(dayInZone(mid,zone)<day) lo=mid+1000; else hi=mid; }
 if(dayInZone(hi,zone)!==day) throw new Error('该日期在所选时区不存在');
 return hi;
}
export function periodDays(mode: 'day'|'week'|'month', anchor: string) {
 if(!validDay(anchor)) throw new Error('日期无效');
 let from=anchor,to=addLocalDays(anchor,1);
 if(mode==='week') { const weekday=new Date(anchor+'T12:00:00Z').getUTCDay(); from=addLocalDays(anchor,-((weekday+6)%7)); to=addLocalDays(from,7); }
 if(mode==='month') { from=anchor.slice(0,7)+'-01'; const date=new Date(from+'T12:00:00Z'); date.setUTCMonth(date.getUTCMonth()+1); to=date.toISOString().slice(0,10); }
 return {from,to};
}
