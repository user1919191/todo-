import { randomUUID } from 'node:crypto';
import { dbGet, dbRun, dbTransaction } from '../db/client';
import { dayInZone, addLocalDays } from './local-time';
export function claimReview(zone:string) {
 const today=dayInZone(Date.now(),zone),yesterday=addLocalDays(today,-1),now=new Date().toISOString();
 let result:{token:string;day:string;date:string}|null=null;
 dbTransaction(()=>{
  const row=dbGet('SELECT * FROM daily_review_receipts WHERE local_day=?',[today]);
  if(row?.auto_shown_at || (row?.claim_expires_at&&row.claim_expires_at>now))return;
  const token=randomUUID();
  dbRun('INSERT OR REPLACE INTO daily_review_receipts(local_day,reviewed_day,time_zone,claim_token,claim_expires_at,auto_shown_at,read_at) VALUES (?,?,?,?,?,NULL,?)',[today,yesterday,zone,token,new Date(Date.now()+60000).toISOString(),row?.read_at??null]);
  result={token,day:today,date:yesterday};
 });
 return result;
}
export function markReview(token:string,read:boolean) {
 const row=dbGet('SELECT * FROM daily_review_receipts WHERE claim_token=?',[token]);
 if(!row)throw new Error('小结凭据已过期');
 dbRun('UPDATE daily_review_receipts SET auto_shown_at=COALESCE(auto_shown_at,?),read_at=CASE WHEN ? THEN COALESCE(read_at,?) ELSE read_at END WHERE claim_token=?',[new Date().toISOString(),read?1:0,new Date().toISOString(),token]);
}
