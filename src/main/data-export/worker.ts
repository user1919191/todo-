import { parentPort,workerData } from 'node:worker_threads';
import { initSnapshotDatabase } from '../db/client';
import { buildTaskExport } from './service';
(async()=>{await initSnapshotDatabase(workerData.snapshot,workerData.directory);parentPort!.postMessage({result:await buildTaskExport(workerData.request,workerData.version,workerData.timeZone)});})().catch(error=>parentPort!.postMessage({error:String(error.message??error)}));
