/** Absolute minute keys avoid collisions across days and catch up after sleep. */
export class MinuteWheel<T extends { id: string; dueAt: number }> {
  private slots = new Map<number, Map<string, T>>();
  private locations = new Map<string, number>();
  private nextMinute = Infinity;

  put(job: T) {
    if (!Number.isFinite(job.dueAt)) return;
    this.remove(job.id);
    const minute = Math.ceil(job.dueAt / 60000);
    let slot = this.slots.get(minute);
    if (!slot) this.slots.set(minute, slot = new Map());
    slot.set(job.id, job);
    this.locations.set(job.id, minute);
    this.nextMinute = Math.min(this.nextMinute, minute);
  }

  remove(id: string) {
    const minute = this.locations.get(id);
    if (minute === undefined) return;
    const slot = this.slots.get(minute)!;
    slot.delete(id);
    if (!slot.size) this.slots.delete(minute);
    this.locations.delete(id);
  }

  drain(now: number): T[] {
    if (this.nextMinute > Math.floor(now / 60000)) return [];
    const due: T[] = [];
    this.nextMinute = Infinity;
    for (const [minute, slot] of this.slots) {
      if (minute > Math.floor(now / 60000)) { this.nextMinute = Math.min(this.nextMinute, minute); continue; }
      for (const job of slot.values()) {
        due.push(job);
        this.locations.delete(job.id);
      }
      this.slots.delete(minute);
    }
    return due.sort((a, b) => a.dueAt - b.dueAt);
  }

  clear() { this.slots.clear(); this.locations.clear(); this.nextMinute = Infinity; }
}
