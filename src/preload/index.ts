import { agentAPI } from './agent-api';
import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS, ElectronAPI } from '../../types/ipc';
import type {
  CreateTaskDto,
  CreateTaskAttachmentDto,
  UpdateTaskDto,
  CreateListDto,
  CreateProjectGroupDto,
  CreateSubtaskDto,
  CreateReminderDto,
  List,
  ProjectGroup,
  Tag,
  Subtask,
} from '../../types/models';
import type { TaskFilter } from '../../types/ipc';

const electronAPI: ElectronAPI = {
  features: {
    reports:{
      preview:request=>ipcRenderer.invoke(IPC_CHANNELS.REPORT_PREVIEW,request),
      generate:(token,jobId,model,reportId)=>ipcRenderer.invoke(IPC_CHANNELS.REPORT_GENERATE,token,jobId,model,reportId),
      cancel:jobId=>ipcRenderer.invoke(IPC_CHANNELS.REPORT_CANCEL,jobId),
      list:()=>ipcRenderer.invoke(IPC_CHANNELS.REPORT_LIST),get:(id,version)=>ipcRenderer.invoke(IPC_CHANNELS.REPORT_GET,id,version),
      versions:id=>ipcRenderer.invoke(IPC_CHANNELS.REPORT_VERSIONS,id),edit:(id,version,narrative)=>ipcRenderer.invoke(IPC_CHANNELS.REPORT_EDIT,id,version,narrative),
      remove:id=>ipcRenderer.invoke(IPC_CHANNELS.REPORT_DELETE,id),export:(id,version,format)=>ipcRenderer.invoke(IPC_CHANNELS.REPORT_EXPORT,id,version,format),
      onProgress:callback=>{const listener=(_:unknown,event:any)=>callback(event);ipcRenderer.on(IPC_CHANNELS.REPORT_PROGRESS,listener);return()=>ipcRenderer.removeListener(IPC_CHANNELS.REPORT_PROGRESS,listener);},
    },
    statistics: query => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_STATISTICS, query),
    statisticsRefresh: query => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_STATISTICS_REFRESH, query),
    flowRename: (taskId, name) => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_FLOW_RENAME, taskId, name),
    flow: scope => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_FLOW, scope),
    boardMove: (id,column,beforeId,confirmation) => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_BOARD_MOVE, id,column,beforeId,confirmation),
    dependencyRisk: (ids,update) => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_DEPENDENCY_RISK, ids,update),
    reviewClaim: zone => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_REVIEW_CLAIM, zone),
    reviewMark: (token,read) => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_REVIEW_MARK, token,read),
    exportPreview: request => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_EXPORT_PREVIEW, request),
    exportSave: token => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_EXPORT_SAVE, token),
    exportCancel: () => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_EXPORT_CANCEL),
    exportOpenFolder: () => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_EXPORT_OPEN_FOLDER),
    focus: command => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_FOCUS, command),
    reminderSoundGet: () => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_REMINDER_SOUND_GET),
    reminderSoundSet: enabled => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_REMINDER_SOUND_SET, enabled),
    soundSettings: () => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_SOUND_SETTINGS),
    soundPick: () => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_SOUND_PICK),
    soundVolume: volume => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_SOUND_VOLUME, volume),
    soundMode: mode => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_SOUND_MODE, mode),
    soundPreview: () => ipcRenderer.invoke(IPC_CHANNELS.FEATURE_SOUND_PREVIEW),
  },
  backup: {
    cancel: () => ipcRenderer.invoke(IPC_CHANNELS.BACKUP_CANCEL),
    getProgress: () => ipcRenderer.invoke(IPC_CHANNELS.BACKUP_GET_PROGRESS),
    onProgress: callback => {
      const listener = (_event: Electron.IpcRendererEvent, progress: import('../../types/backup').BackupProgress | null) => callback(progress);
      ipcRenderer.on(IPC_CHANNELS.BACKUP_PROGRESS, listener);
      return () => { ipcRenderer.removeListener(IPC_CHANNELS.BACKUP_PROGRESS, listener); };
    },
    export: () => ipcRenderer.invoke(IPC_CHANNELS.BACKUP_EXPORT),
    preview: () => ipcRenderer.invoke(IPC_CHANNELS.BACKUP_PREVIEW),
    restore: token => ipcRenderer.invoke(IPC_CHANNELS.BACKUP_RESTORE, token),
  },
  tasks: {
    list: (filter?: TaskFilter) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_LIST, filter),
    get: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_GET, id),
    copyId: id => ipcRenderer.invoke(IPC_CHANNELS.TASKS_COPY_ID, id),
    create: (data: CreateTaskDto) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_CREATE, data),
    update: (id: string, data: UpdateTaskDto) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_UPDATE, id, data),
    undo: token => ipcRenderer.invoke(IPC_CHANNELS.TASKS_UNDO, token),
    delete: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_DELETE, id),
    search: (query: string) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_SEARCH, query),
    reorder: (ids: string[]) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_REORDER, ids),
    trashList: () => ipcRenderer.invoke(IPC_CHANNELS.TASKS_TRASH_LIST),
    trash: ids => ipcRenderer.invoke(IPC_CHANNELS.TASKS_TRASH, ids),
    restore: ids => ipcRenderer.invoke(IPC_CHANNELS.TASKS_RESTORE, ids),
    purge: ids => ipcRenderer.invoke(IPC_CHANNELS.TASKS_PURGE, ids),
    bulkUpdate: (ids, data) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_BULK_UPDATE, ids, data),
    pickAttachments: () => ipcRenderer.invoke(IPC_CHANNELS.TASKS_PICK_ATTACHMENTS),
    pasteClipboardImage: () => ipcRenderer.invoke(IPC_CHANNELS.TASKS_PASTE_CLIPBOARD_IMAGE),
    getAttachmentPreviewUrl: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_GET_ATTACHMENT_PREVIEW_URL, filePath),
    addAttachment: (taskId: string, data: CreateTaskAttachmentDto) =>
      ipcRenderer.invoke(IPC_CHANNELS.TASKS_ADD_ATTACHMENT, taskId, data),
    removeAttachment: (attachmentId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.TASKS_REMOVE_ATTACHMENT, attachmentId),
    openAttachment: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_OPEN_ATTACHMENT, filePath),
  },

  lists: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.LISTS_LIST),
    get: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.LISTS_GET, id),
    create: (data: CreateListDto) => ipcRenderer.invoke(IPC_CHANNELS.LISTS_CREATE, data),
    update: (id: string, data: Partial<List>) => ipcRenderer.invoke(IPC_CHANNELS.LISTS_UPDATE, id, data),
    delete: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.LISTS_DELETE, id),
    reorder: (ids: string[]) => ipcRenderer.invoke(IPC_CHANNELS.LISTS_REORDER, ids),
  },

  projectGroups: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.PROJECT_GROUPS_LIST),
    get: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.PROJECT_GROUPS_GET, id),
    create: (data: CreateProjectGroupDto) => ipcRenderer.invoke(IPC_CHANNELS.PROJECT_GROUPS_CREATE, data),
    update: (id: string, data: Partial<ProjectGroup>) => ipcRenderer.invoke(IPC_CHANNELS.PROJECT_GROUPS_UPDATE, id, data),
    delete: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.PROJECT_GROUPS_DELETE, id),
    reorder: (ids: string[]) => ipcRenderer.invoke(IPC_CHANNELS.PROJECT_GROUPS_REORDER, ids),
  },

  tags: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.TAGS_LIST),
    create: (name: string, color?: string) => ipcRenderer.invoke(IPC_CHANNELS.TAGS_CREATE, name, color),
    update: (id: string, data: Partial<Tag>) => ipcRenderer.invoke(IPC_CHANNELS.TAGS_UPDATE, id, data),
    delete: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.TAGS_DELETE, id),
  },

  subtasks: {
    create: (data: CreateSubtaskDto) => ipcRenderer.invoke(IPC_CHANNELS.SUBTASKS_CREATE, data),
    update: (id: string, data: Partial<Subtask>) => ipcRenderer.invoke(IPC_CHANNELS.SUBTASKS_UPDATE, id, data),
    delete: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SUBTASKS_DELETE, id),
    toggle: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SUBTASKS_TOGGLE, id),
    reorder: (taskId: string, ids: string[]) => ipcRenderer.invoke(IPC_CHANNELS.SUBTASKS_REORDER, taskId, ids),
  },

  reminders: {
    pomodoro: (job, cancelId) => ipcRenderer.invoke('reminders:pomodoro', job, cancelId),
    onPomodoroDue: callback => {
      const listener = () => callback();
      ipcRenderer.on('app:pomodoroDue', listener);
      return () => ipcRenderer.removeListener('app:pomodoroDue', listener);
    },
    create: (data: CreateReminderDto) => ipcRenderer.invoke(IPC_CHANNELS.REMINDERS_CREATE, data),
    delete: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.REMINDERS_DELETE, id),
  },

  app: {
    onOpenTask: callback => { const listener = (_event: Electron.IpcRendererEvent, id: string) => callback(id); ipcRenderer.on('app:openTask', listener); return () => ipcRenderer.removeListener('app:openTask', listener); },
    scanAttachments: () => ipcRenderer.invoke('app:scanAttachments'),
    cleanupAttachments: () => ipcRenderer.invoke('app:cleanupAttachments'),
    getSaveStatus: () => ipcRenderer.invoke(IPC_CHANNELS.APP_SAVE_STATUS),
    flushDatabase: () => ipcRenderer.invoke(IPC_CHANNELS.APP_FLUSH_DATABASE),
    onSaveStatus: callback => {
      const listener = (_event: Electron.IpcRendererEvent, status: import('../../types/ipc').SaveStatus) => callback(status);
      ipcRenderer.on(IPC_CHANNELS.APP_SAVE_STATUS_CHANGED, listener);
      return () => { ipcRenderer.removeListener(IPC_CHANNELS.APP_SAVE_STATUS_CHANGED, listener); };
    },
    getVersion: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_VERSION),
    getTheme: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_THEME),
    setTheme: (theme: 'light' | 'dark' | 'system') => ipcRenderer.invoke(IPC_CHANNELS.APP_SET_THEME, theme),
    minimizeWindow: () => ipcRenderer.invoke(IPC_CHANNELS.APP_WINDOW_MINIMIZE),
    toggleMaximizeWindow: () => ipcRenderer.invoke(IPC_CHANNELS.APP_WINDOW_TOGGLE_MAXIMIZE),
    closeWindow: () => ipcRenderer.invoke(IPC_CHANNELS.APP_WINDOW_CLOSE),
    minimizeToTray: () => ipcRenderer.invoke(IPC_CHANNELS.APP_MINIMIZE_TO_TRAY),
    quit: () => ipcRenderer.invoke(IPC_CHANNELS.APP_QUIT),
    openExternal: (url: string) => ipcRenderer.invoke(IPC_CHANNELS.APP_OPEN_EXTERNAL, url),
    onResume: callback => {
      const listener = () => callback();
      ipcRenderer.on('app:resume', listener);
      return () => { ipcRenderer.removeListener('app:resume', listener); };
    },
    onQuickAdd: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on(IPC_CHANNELS.APP_QUICK_ADD, listener);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.APP_QUICK_ADD, listener);
      };
    },
  },
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);

contextBridge.exposeInMainWorld('agentAPI', agentAPI);
