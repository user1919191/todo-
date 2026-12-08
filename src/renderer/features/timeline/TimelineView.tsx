import { PagedCollection } from '@/features/tasks/components/PagedCollection';
import { useLocalDay, useWorkspaceTasks } from '@/features/tasks/use-workspace-tasks';
import { useEffect, useMemo, useState } from 'react';
import {
  addDays,
  addMonths,
  addWeeks,
  differenceInDays,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isToday,
  isTomorrow,
  isYesterday,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
  subWeeks,
} from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import type { DateRange } from 'react-day-picker';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useUIStore } from '@/features/settings/uiStore';
import { TaskContextMenu } from '@/features/tasks/components/TaskContextMenu';
import { useTaskStore } from '@/features/tasks/store';
import { localDay } from '@/features/tasks/task-selectors';
import { cn } from '@/lib/utils';
import type { Task } from '../../../../types/models';
import { TaskTags } from '../tasks/components/TaskTags';
import { taskTimelineTime } from '../../../../types/task-time';

type TimelineViewType = 'week' | 'month' | 'custom' | 'all';
export type TimelineEventType = 'completed' | 'planned' | 'due' | 'start';

export interface TimelineEntry {
  task: Task;
  date: Date;
  type: TimelineEventType;
  sortTime: number;
}

export function toTimelineDate(dateString: string | null): Date | null {
  if (!dateString) return null;

  const parsed = parseISO(dateString);
  if (Number.isNaN(parsed.getTime())) return null;

  return parsed;
}

function formatDateLabel(date: Date): string {
  if (isToday(date)) return '今天';
  if (isTomorrow(date)) return '明天';
  if (isYesterday(date)) return '昨天';
  return format(date, 'M月d日', { locale: zhCN });
}

function getPriorityColor(priority: number): string {
  switch (priority) {
    case 3:
      return 'bg-red-500';
    case 2:
      return 'bg-yellow-500';
    case 1:
      return 'bg-blue-500';
    default:
      return 'bg-primary';
  }
}

function getPriorityBorderColor(priority: number): string {
  switch (priority) {
    case 3:
      return 'border-red-500';
    case 2:
      return 'border-yellow-500';
    case 1:
      return 'border-blue-500';
    default:
      return 'border-primary/30';
  }
}

function getEventBadgeClasses(type: TimelineEventType): string {
  if (type === 'completed') {
    return 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
  }

  if (type === 'start' || type === 'planned') {
    return 'border-blue-500/20 bg-blue-500/10 text-blue-700 dark:text-blue-300';
  }

  return 'border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300';
}

export function getEventLabel(type: TimelineEventType): string {
  if (type === 'completed') return '已完成';
  if (type === 'start') return '开始';
  if (type === 'planned') return '计划';
  return '截止';
}

export function getEventWeight(type: TimelineEventType): number {
  if (type === 'completed') return 0;
  if (type === 'due') return 1;
  return 2;
}

export function getTimelineEntry(task: Task): TimelineEntry | null {
  if (task.status !== 'done') return null;

  // 与小结和看板共用：终止时间、截止时间、点击完成时间。
  const due = toTimelineDate(task.dueDate);
  const anchor = toTimelineDate(taskTimelineTime(task));
  if (!anchor) return null;

  return {
    task,
    date: startOfDay(anchor),
    type: due && due.getTime() === anchor.getTime() ? 'due' : 'completed',
    sortTime: anchor.getTime(),
  };
}

export function TimelineView({todayOnly=false}:{todayOnly?:boolean}) {
  const today=useLocalDay();
  const tasks = useWorkspaceTasks();
  const { selectTask } = useUIStore();

  const [viewType, setViewType] = useState<TimelineViewType>('week');
  const [dateRange, setDateRange] = useState<{ from: Date; to: Date }>(() => ({
    from: todayOnly ? startOfDay(new Date()) : startOfWeek(new Date(), { weekStartsOn: 1 }),
    to: todayOnly ? startOfDay(new Date()) : endOfWeek(new Date(), { weekStartsOn: 1 }),
  }));

  useEffect(()=>{if(todayOnly)setDateRange({from:new Date(today+'T00:00:00'),to:new Date(today+'T00:00:00')});},[today,todayOnly]);
  const days = useMemo(
    () => viewType === 'all' ? [] :
      eachDayOfInterval({
        start: dateRange.from,
        end: dateRange.to,
      }),
    [dateRange, viewType]
  );

  const entriesByDate = useMemo(() => {
    const map = new Map<string, TimelineEntry[]>();
    // 非"全部"视图只需保留范围内的日期，范围外的任务直接跳过，减少分桶与排序量。
    const ranged = viewType !== 'all';
    const from = dateRange.from.getTime();
    const to = dateRange.to.getTime();

    tasks.forEach((task) => {
      const entry = getTimelineEntry(task);
      if (!entry) return;
      if (ranged && (entry.date.getTime() < from || entry.date.getTime() > to)) return;

      const key = localDay(entry.date);
      const existing = map.get(key);
      if (existing) existing.push(entry);
      else map.set(key, [entry]);
    });

    map.forEach((entries) => {
      entries.sort((left, right) => {
        if (left.sortTime !== right.sortTime) return left.sortTime - right.sortTime;
        if (left.task.priority !== right.task.priority) return right.task.priority - left.task.priority;

        return right.task.updatedAt.localeCompare(left.task.updatedAt);
      });
    });

    return map;
  }, [tasks, viewType, dateRange]);

  const visibleEntries = useMemo(() => viewType === 'all'
    ? [...entriesByDate.values()].flat().sort((a, b) => a.sortTime - b.sortTime)
    : days.flatMap(day => entriesByDate.get(localDay(day)) ?? []), [viewType, entriesByDate, days]);

  const navigatePrev = () => {
    if (viewType === 'week') {
      setDateRange((previous) => ({
        from: subWeeks(previous.from, 1),
        to: subWeeks(previous.to, 1),
      }));
      return;
    }

    if (viewType === 'month') {
      const newStart = subMonths(dateRange.from, 1);
      setDateRange({
        from: startOfMonth(newStart),
        to: endOfMonth(newStart),
      });
      return;
    }

    const duration = differenceInDays(dateRange.to, dateRange.from) + 1;
    setDateRange((previous) => ({
      from: subDays(previous.from, duration),
      to: subDays(previous.to, duration),
    }));
  };

  const navigateNext = () => {
    if (viewType === 'week') {
      setDateRange((previous) => ({
        from: addWeeks(previous.from, 1),
        to: addWeeks(previous.to, 1),
      }));
      return;
    }

    if (viewType === 'month') {
      const newStart = addMonths(dateRange.from, 1);
      setDateRange({
        from: startOfMonth(newStart),
        to: endOfMonth(newStart),
      });
      return;
    }

    const duration = differenceInDays(dateRange.to, dateRange.from) + 1;
    setDateRange((previous) => ({
      from: addDays(previous.from, duration),
      to: addDays(previous.to, duration),
    }));
  };

  const handleSelectWeek = () => {
    setViewType('week');
    const today = new Date();
    setDateRange({
      from: startOfWeek(today, { weekStartsOn: 1 }),
      to: endOfWeek(today, { weekStartsOn: 1 }),
    });
  };

  const handleSelectMonth = () => {
    setViewType('month');
    const today = new Date();
    setDateRange({
      from: startOfMonth(today),
      to: endOfMonth(today),
    });
  };

  const handleCalendarSelect = (range: DateRange | undefined) => {
    if (!range?.from) return;

    setViewType('custom');
    setDateRange({
      from: range.from,
      to: range.to && differenceInDays(range.to, range.from) <= 365 ? range.to : addDays(range.from, Math.min(365, differenceInDays(range.to ?? range.from, range.from))),
    });
  };

  const formatDateRange = () => {
    if (viewType === 'week') {
      return `${format(dateRange.from, 'yyyy.M.d')} - ${format(dateRange.to, 'M.d')}`;
    }

    if (viewType === 'month') {
      return format(dateRange.from, 'yyyy年M月', { locale: zhCN });
    }

    return `${format(dateRange.from, 'M.d')} - ${format(dateRange.to, 'M.d')}`;
  };

  return (
    <div className="flex h-full w-full flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-6 py-4">
        <div>
          <h2 className="text-lg font-semibold">{todayOnly?'今天时间线':'时间线'}</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {todayOnly?'已完成任务依次按终止、截止、点击完成时间归属今天，按时间从早到晚排列。':'已完成任务按时间从早到晚串联：优先按终止时间，其次截止时间，最后点击完成时间。未完成的任务不显示；自定义范围最多一年。'}
          </p>
        </div>

        {!todayOnly&&<div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="时间线范围" className="flex gap-1">
            <Button size="sm" variant={viewType === 'week' ? 'default' : 'outline'} aria-pressed={viewType === 'week'} onClick={handleSelectWeek}>按周</Button>
            <Button size="sm" variant={viewType === 'month' ? 'default' : 'outline'} aria-pressed={viewType === 'month'} onClick={handleSelectMonth}>按月</Button>
            <Button size="sm" variant={viewType === 'all' ? 'default' : 'outline'} aria-pressed={viewType === 'all'} onClick={() => setViewType('all')}>全部</Button>
          </div>
          <Button variant="ghost" size="icon" disabled={viewType === 'all'} aria-label="上一时间段" onClick={navigatePrev}>
            <ChevronLeft className="h-4 w-4" />
          </Button>

          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="min-w-[160px]">
                <CalendarIcon className="mr-2 h-4 w-4" />
                {viewType === 'all' ? '全部数据' : formatDateRange()}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="end">
              <div className="flex gap-2 border-b p-3">
                <Button
                  variant={viewType === 'week' ? 'default' : 'outline'}
                  size="sm"
                  onClick={handleSelectWeek}
                  className="flex-1"
                >
                  本周
                </Button>
                <Button
                  variant={viewType === 'month' ? 'default' : 'outline'}
                  size="sm"
                  onClick={handleSelectMonth}
                  className="flex-1"
                >
                  本月
                </Button>
              </div>

              <div className="p-3">
                <Calendar
                  mode="range"
                  selected={dateRange}
                  onSelect={handleCalendarSelect}
                  numberOfMonths={2}
                  defaultMonth={dateRange.from}
                  initialFocus
                />
              </div>
            </PopoverContent>
          </Popover>

          <Button variant="ghost" size="icon" disabled={viewType === 'all'} aria-label="下一时间段" onClick={navigateNext}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>}
      </div>

      <PagedCollection key={viewType + dateRange.from.toISOString() + dateRange.to.toISOString()} label="时间线" items={visibleEntries} renderItem={entry => (
        <TaskContextMenu task={entry.task}>
          <button className="timeline-entry completion-entry" onClick={() => selectTask(entry.task.id)}>
            <time className="completion-time" dateTime={new Date(entry.sortTime).toISOString()}>{format(new Date(entry.sortTime), 'yyyy/MM/dd HH:mm')}</time>
            <span className="completion-node" aria-hidden="true"/>
            <span className="completion-content"><span className="block break-words text-sm font-medium">{entry.task.title}</span>
              {entry.task.notes && <span className="mt-1 line-clamp-2 break-words text-xs text-muted-foreground">{entry.task.notes}</span>}
              <TaskTags tags={entry.task.tags}/>
            </span>
            <span className={cn('shrink-0 rounded-full border px-2 py-0.5 text-xs', getEventBadgeClasses(entry.type))}>{getEventLabel(entry.type)}</span>
          </button>
        </TaskContextMenu>
      )} />
    </div>
  );
}
