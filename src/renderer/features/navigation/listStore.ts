import { create } from 'zustand';
import type { CreateListDto, CreateProjectGroupDto, List, ProjectGroup } from '../../../../types/models';

interface ListState {
  lists: List[];
  projectGroups: ProjectGroup[];
  activeListId: string | null;
  activeProjectGroupId: string | null;
  isLoading: boolean;
  error: string | null;

  fetchLists: () => Promise<void>;
  fetchProjectGroups: () => Promise<void>;
  createList: (data: CreateListDto) => Promise<List>;
  updateList: (id: string, data: Partial<List>) => Promise<List>;
  deleteList: (id: string) => Promise<void>;
  createProjectGroup: (data: CreateProjectGroupDto) => Promise<ProjectGroup>;
  updateProjectGroup: (id: string, data: Partial<ProjectGroup>) => Promise<ProjectGroup>;
  deleteProjectGroup: (id: string) => Promise<void>;
  setActiveList: (id: string | null) => void;
  setActiveProjectGroup: (id: string | null) => void;
}
let listFetchSequence=0,groupFetchSequence=0,catalogRevision=0;

export const useListStore = create<ListState>((set, get) => ({
  lists: [],
  projectGroups: [],
  activeListId: null,
  activeProjectGroupId: 'default-group',
  isLoading: false,
  error: null,

  fetchLists: async () => {
    const sequence=++listFetchSequence,revision=catalogRevision,groupSequence=++groupFetchSequence;
    set({ isLoading: true, error: null });
    try {
      const [lists, projectGroups] = await Promise.all([
        window.electronAPI.lists.list(),
        window.electronAPI.projectGroups.list(),
      ]);
      if(sequence!==listFetchSequence)return;
      if(revision!==catalogRevision)return get().fetchLists();
      set((state) => {
        const groups=groupSequence===groupFetchSequence?projectGroups:state.projectGroups;
        return {
          lists,
          projectGroups:groups,
          isLoading: false,
          activeProjectGroupId:
            state.activeProjectGroupId && groups.some((group) => group.id === state.activeProjectGroupId)
              ? state.activeProjectGroupId
              : groups[0]?.id ?? null,
        };
      });
    } catch (error) {
      if(sequence===listFetchSequence)set({ isLoading: false, error: '项目列表加载失败，请重试。' });
    }
  },

  fetchProjectGroups: async () => {
    const sequence=++groupFetchSequence,revision=catalogRevision;
    try {
      const projectGroups = await window.electronAPI.projectGroups.list();
      if(sequence!==groupFetchSequence)return;
      if(revision!==catalogRevision)return get().fetchProjectGroups();
      set((state) => ({
        projectGroups,
        activeProjectGroupId:
          state.activeProjectGroupId && projectGroups.some((group) => group.id === state.activeProjectGroupId)
            ? state.activeProjectGroupId
            : projectGroups[0]?.id ?? null,
      }));
    } catch (error) {
      if(sequence===groupFetchSequence)set({ error: '项目组加载失败，请重试。' });
    }
  },

  createList: async (data: CreateListDto) => {
    const list = await window.electronAPI.lists.create(data);
    catalogRevision++;
    set((state) => ({
      lists: [...state.lists.filter(entry=>entry.id!==list.id), list],
      error:null,
      activeProjectGroupId: list.groupId ?? state.activeProjectGroupId,
    }));
    return list;
  },

  updateList: async (id: string, data: Partial<List>) => {
    const list = await window.electronAPI.lists.update(id, data);
    catalogRevision++;
    set((state) => ({
      lists: state.lists.map((entry) => (entry.id === id ? list : entry)),
    }));
    return list;
  },

  deleteList: async (id: string) => {
    await window.electronAPI.lists.delete(id);
    catalogRevision++;
    set((state) => ({
      lists: state.lists.filter((entry) => entry.id !== id),
      activeListId: state.activeListId === id ? null : state.activeListId,
    }));
  },

  createProjectGroup: async (data: CreateProjectGroupDto) => {
    const projectGroup = await window.electronAPI.projectGroups.create(data);
    catalogRevision++;
    set((state) => ({
      projectGroups: [...state.projectGroups.filter(entry=>entry.id!==projectGroup.id), projectGroup],
      error:null,
      activeProjectGroupId: projectGroup.id,
    }));
    return projectGroup;
  },

  updateProjectGroup: async (id: string, data: Partial<ProjectGroup>) => {
    const projectGroup = await window.electronAPI.projectGroups.update(id, data);
    catalogRevision++;
    set((state) => ({
      projectGroups: state.projectGroups.map((entry) => (entry.id === id ? projectGroup : entry)),
    }));
    return projectGroup;
  },

  deleteProjectGroup: async (id: string) => {
    await window.electronAPI.projectGroups.delete(id);
    catalogRevision++;
    await get().fetchLists();
    set((state) => ({
      activeProjectGroupId:
        state.activeProjectGroupId === id
          ? get().projectGroups[0]?.id ?? null
          : state.activeProjectGroupId,
    }));
  },

  setActiveList: (id: string | null) => {
    const list = id ? get().lists.find((entry) => entry.id === id) : null;
    set({
      activeListId: id,
      activeProjectGroupId: list?.groupId ?? get().activeProjectGroupId,
    });
  },

  setActiveProjectGroup: (id: string | null) => {
    set({ activeProjectGroupId: id });
  },
}));
