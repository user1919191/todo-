import type { StatisticsQuery, StatisticsResult, FlowResult, ExportRequest, ExportPreview, FocusCommand } from './features';
import type { WorkflowStage } from './models';
import type { ReportsAPI } from './reports';
import type { TaskUpdateResult, TaskBulkResult } from './task-mutations';
import type { BackupPreview, BackupResult, BackupProgress } from './backup';
import type {
  Task,
  List,
  Tag,
  Subtask,
  Reminder,
  ProjectGroup,
  CreateTaskDto,
  UpdateTaskDto,
  BulkTaskUpdateDto,
  CreateTaskAttachmentDto,
  TaskAttachment,
  CreateListDto,
  CreateProjectGroupDto,
  CreateSubtaskDto,
  CreateReminderDto,
} from './models';

export interface SaveStatus { pending: boolean; error: string | null }

// IPC Channel names
export const IPC_CHANNELS = {
  BACKUP_CANCEL: 'backup:cancel',
  BACKUP_PROGRESS: 'backup:progress',
  BACKUP_GET_PROGRESS: 'backup:getProgress',
  BACKUP_EXPORT: 'backup:export',
  BACKUP_PREVIEW: 'backup:preview',
  BACKUP_RESTORE: 'backup:restore',
  FEATURE_STATISTICS: 'feature:statistics',
  FEATURE_STATISTICS_REFRESH: 'feature:statisticsRefresh',
  REPORT_PREVIEW:'feature:reportPreview',REPORT_GENERATE:'feature:reportGenerate',REPORT_CANCEL:'feature:reportCancel',
  REPORT_LIST:'feature:reportList',REPORT_GET:'feature:reportGet',REPORT_VERSIONS:'feature:reportVersions',
  REPORT_EDIT:'feature:reportEdit',REPORT_DELETE:'feature:reportDelete',REPORT_EXPORT:'feature:reportExport',REPORT_PROGRESS:'feature:reportProgress',
  FEATURE_FLOW: 'feature:flow',
  FEATURE_FLOW_RENAME: 'feature:flowRename',
  FEATURE_BOARD_MOVE: 'feature:boardMove',
  FEATURE_DEPENDENCY_RISK: 'feature:dependencyRisk',
  FEATURE_REVIEW_CLAIM: 'feature:reviewClaim',
  FEATURE_REVIEW_MARK: 'feature:reviewMark',
  FEATURE_EXPORT_PREVIEW: 'feature:exportPreview',
  FEATURE_EXPORT_SAVE: 'feature:exportSave',
  FEATURE_EXPORT_CANCEL: 'feature:exportCancel',
  FEATURE_EXPORT_OPEN_FOLDER: 'feature:exportOpenFolder',
  FEATURE_FOCUS: 'feature:focus',
  FEATURE_REMINDER_SOUND_GET: 'feature:reminderSoundGet',
  FEATURE_REMINDER_SOUND_SET: 'feature:reminderSoundSet',
  FEATURE_SOUND_SETTINGS: 'feature:soundSettings',
  FEATURE_SOUND_PICK: 'feature:soundPick',
  FEATURE_SOUND_VOLUME: 'feature:soundVolume',
  FEATURE_SOUND_MODE: 'feature:soundMode',
  FEATURE_SOUND_PREVIEW: 'feature:soundPreview',
  // Tasks
  TASKS_LIST: 'tasks:list',
  TASKS_GET: 'tasks:get',
  TASKS_COPY_ID: 'tasks:copyId',
  TASKS_CREATE: 'tasks:create',
  TASKS_UPDATE: 'tasks:update',
  TASKS_UNDO: 'tasks:undo',
  TASKS_DELETE: 'tasks:delete',
  TASKS_TRASH_LIST: 'tasks:trashList',
  TASKS_TRASH: 'tasks:trash',
  TASKS_RESTORE: 'tasks:restore',
  TASKS_PURGE: 'tasks:purge',
  TASKS_BULK_UPDATE: 'tasks:bulkUpdate',
  TASKS_SEARCH: 'tasks:search',
  TASKS_REORDER: 'tasks:reorder',
  TASKS_PICK_ATTACHMENTS: 'tasks:pickAttachments',
  TASKS_PASTE_CLIPBOARD_IMAGE: 'tasks:pasteClipboardImage',
  TASKS_GET_ATTACHMENT_PREVIEW_URL: 'tasks:getAttachmentPreviewUrl',
  TASKS_ADD_ATTACHMENT: 'tasks:addAttachment',
  TASKS_REMOVE_ATTACHMENT: 'tasks:removeAttachment',
  TASKS_OPEN_ATTACHMENT: 'tasks:openAttachment',

  // Lists
  LISTS_LIST: 'lists:list',
  LISTS_GET: 'lists:get',
  LISTS_CREATE: 'lists:create',
  LISTS_UPDATE: 'lists:update',
  LISTS_DELETE: 'lists:delete',
  LISTS_REORDER: 'lists:reorder',

  // Project groups
  PROJECT_GROUPS_LIST: 'projectGroups:list',
  PROJECT_GROUPS_GET: 'projectGroups:get',
  PROJECT_GROUPS_CREATE: 'projectGroups:create',
  PROJECT_GROUPS_UPDATE: 'projectGroups:update',
  PROJECT_GROUPS_DELETE: 'projectGroups:delete',
  PROJECT_GROUPS_REORDER: 'projectGroups:reorder',

  // Tags
  TAGS_LIST: 'tags:list',
  TAGS_CREATE: 'tags:create',
  TAGS_UPDATE: 'tags:update',
  TAGS_DELETE: 'tags:delete',

  // Subtasks
  SUBTASKS_CREATE: 'subtasks:create',
  SUBTASKS_UPDATE: 'subtasks:update',
  SUBTASKS_DELETE: 'subtasks:delete',
  SUBTASKS_TOGGLE: 'subtasks:toggle',
  SUBTASKS_REORDER: 'subtasks:reorder',

  // Reminders
  REMINDERS_CREATE: 'reminders:create',
  REMINDERS_DELETE: 'reminders:delete',

  // App
  APP_SAVE_STATUS: 'app:saveStatus',
  APP_FLUSH_DATABASE: 'app:flushDatabase',
  APP_SAVE_STATUS_CHANGED: 'app:saveStatusChanged',
  APP_GET_VERSION: 'app:getVersion',
  APP_GET_THEME: 'app:getTheme',
  APP_SET_THEME: 'app:setTheme',
  APP_WINDOW_MINIMIZE: 'app:windowMinimize',
  APP_WINDOW_TOGGLE_MAXIMIZE: 'app:windowToggleMaximize',
  APP_WINDOW_CLOSE: 'app:windowClose',
  APP_MINIMIZE_TO_TRAY: 'app:minimizeToTray',
  APP_QUIT: 'app:quit',
  APP_OPEN_EXTERNAL: 'app:openExternal',
  APP_QUICK_ADD: 'app:quickAdd',
} as const;

// IPC API interface exposed to renderer
export interface ElectronAPI {
  features: {
    statistics: (query: StatisticsQuery) => Promise<StatisticsResult>;
    statisticsRefresh: (query: StatisticsQuery) => Promise<StatisticsResult>;
    reports: ReportsAPI;
    flowRename: (taskId: string, name: string) => Promise<void>;
    flow: (scope: { rootId?: string; listId?: string; groupId?: string }) => Promise<FlowResult>;
    boardMove: (id: string, column: WorkflowStage | 'done' | 'canceled', beforeId?: string | null, confirmation?: string) => Promise<TaskBulkResult>;
    dependencyRisk: (ids: string[], update: UpdateTaskDto) => Promise<{ warnings: string[]; token: string }>;
    reviewClaim: (zone: string) => Promise<{ token: string; day: string; date: string } | null>;
    reviewMark: (token: string, read: boolean) => Promise<void>;
    exportPreview: (request: ExportRequest) => Promise<ExportPreview>;
    exportSave: (token: string) => Promise<{ path: string } | null>;
    exportCancel: () => Promise<void>;
    exportOpenFolder: () => Promise<void>;
    focus: (command: FocusCommand) => Promise<void>;
    reminderSoundGet: () => Promise<boolean>;
    reminderSoundSet: (enabled: boolean) => Promise<void>;
    soundSettings: () => Promise<import('../src/main/reminders/sound').SoundSettings>;
    soundPick: () => Promise<import('../src/main/reminders/sound').SoundSettings | null>;
    soundVolume: (volume: number) => Promise<import('../src/main/reminders/sound').SoundSettings>;
    soundMode: (mode: import('../src/main/reminders/sound').SoundMode) => Promise<import('../src/main/reminders/sound').SoundSettings>;
    soundPreview: () => Promise<import('../src/main/reminders/sound').SoundData | null>
  };
  backup: { cancel: () => Promise<void>; getProgress: () => Promise<BackupProgress | null>; onProgress: (callback: (progress: BackupProgress | null) => void) => () => void; export: () => Promise<BackupResult | null>; preview: () => Promise<BackupPreview | null>; restore: (token: string) => Promise<{ safetyBackupPath: string }> };
  // Tasks
  tasks: {
    list: (filter?: TaskFilter) => Promise<Task[]>;
    get: (id: string) => Promise<Task | null>;
    copyId: (id: string) => Promise<void>;
    create: (data: CreateTaskDto) => Promise<Task>;
    update: (id: string, data: UpdateTaskDto) => Promise<TaskUpdateResult>;
    undo: (token: string) => Promise<Task[]>;
    delete: (id: string) => Promise<void>;
    trashList: () => Promise<Task[]>;
    trash: (ids: string[]) => Promise<void>;
    restore: (ids: string[]) => Promise<Task[]>;
    purge: (ids: string[]) => Promise<void>;
    bulkUpdate: (ids: string[], data: BulkTaskUpdateDto) => Promise<TaskBulkResult>;
    search: (query: string) => Promise<Task[]>;
    reorder: (ids: string[]) => Promise<void>;
    pickAttachments: () => Promise<CreateTaskAttachmentDto[]>;
    pasteClipboardImage: () => Promise<CreateTaskAttachmentDto | null>;
    getAttachmentPreviewUrl: (filePath: string) => Promise<string | null>;
    addAttachment: (taskId: string, data: CreateTaskAttachmentDto) => Promise<TaskAttachment>;
    removeAttachment: (attachmentId: string) => Promise<void>;
    openAttachment: (filePath: string) => Promise<void>;
  };

  // Lists
  lists: {
    list: () => Promise<List[]>;
    get: (id: string) => Promise<List | null>;
    create: (data: CreateListDto) => Promise<List>;
    update: (id: string, data: Partial<List>) => Promise<List>;
    delete: (id: string) => Promise<void>;
    reorder: (ids: string[]) => Promise<void>;
  };

  projectGroups: {
    list: () => Promise<ProjectGroup[]>;
    get: (id: string) => Promise<ProjectGroup | null>;
    create: (data: CreateProjectGroupDto) => Promise<ProjectGroup>;
    update: (id: string, data: Partial<ProjectGroup>) => Promise<ProjectGroup>;
    delete: (id: string) => Promise<void>;
    reorder: (ids: string[]) => Promise<void>;
  };

  // Tags
  tags: {
    list: () => Promise<Tag[]>;
    create: (name: string, color?: string) => Promise<Tag>;
    update: (id: string, data: Partial<Tag>) => Promise<Tag>;
    delete: (id: string) => Promise<void>;
  };

  // Subtasks
  subtasks: {
    create: (data: CreateSubtaskDto) => Promise<Subtask>;
    update: (id: string, data: Partial<Subtask>) => Promise<Subtask>;
    delete: (id: string) => Promise<void>;
    toggle: (id: string) => Promise<Subtask>;
    reorder: (taskId: string, ids: string[]) => Promise<void>;
  };

  // Reminders
  reminders: {
    pomodoro: (job: import('./scheduled-reminder').PomodoroReminder | null, cancelId?: string) => Promise<void>;
    onPomodoroDue: (callback: () => void) => () => void;
    create: (data: CreateReminderDto) => Promise<Reminder>;
    delete: (id: string) => Promise<void>;
  };

  // App
  app: {
    scanAttachments: () => Promise<{ files: number; bytes: number; failed: number; skipped: number }>;
    cleanupAttachments: () => Promise<{ files: number; bytes: number; failed: number; skipped: number }>;
    getSaveStatus: () => Promise<SaveStatus>;
    flushDatabase: () => Promise<void>;
    onSaveStatus: (callback: (status: SaveStatus) => void) => () => void;
    getVersion: () => Promise<string>;
    getTheme: () => Promise<'light' | 'dark' | 'system'>;
    setTheme: (theme: 'light' | 'dark' | 'system') => Promise<void>;
    minimizeWindow: () => Promise<void>;
    toggleMaximizeWindow: () => Promise<void>;
    closeWindow: () => Promise<void>;
    minimizeToTray: () => Promise<void>;
    quit: () => Promise<void>;
    openExternal: (url: string) => Promise<void>;
    onResume: (callback: () => void) => () => void;
    onQuickAdd: (callback: () => void) => () => void;
    onOpenTask: (callback: (id: string) => void) => () => void;
  };
}

// Task filter options
export interface TaskFilter {
  listId?: string;
  status?: 'todo' | 'done' | 'all';
  priority?: number;
  tagId?: string;
  dueDate?: 'today' | 'week' | 'month' | 'overdue';
  search?: string;
}

// Extend Window interface
declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
