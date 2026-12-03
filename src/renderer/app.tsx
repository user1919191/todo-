import { useEffect } from 'react';
import { useTaskStore } from './features/tasks/store';
import { useUIStore } from './features/settings/uiStore';
import { useListStore } from './features/navigation/listStore';
import { useTagStore } from './features/tags/tagStore';
import { MainLayout } from './layouts/MainLayout';
import './styles/globals.css';

export default function App() {
  useEffect(() => window.agentAPI?.onChanged(() => { void useTaskStore.getState().fetchTasks();void useListStore.getState().fetchLists();void useTagStore.getState().fetchTags(); }), []);
  useEffect(()=>window.agentAPI?.onDesktop(({target,taskId})=>{
    const store=useUIStore.getState();
    if(target==='task'){store.selectTask(taskId!);return;}
    if(target==='pomodoro'){useUIStore.setState({isPomodoroOpen:true});return;}
    if(target==='today-board'){store.setCurrentView('kanban');return;}
    if(['backup','export','maintenance','appearance','sound','agent','agent-history','feishu'].includes(target)){useUIStore.setState({isSettingsOpen:true,requestedSettingsPage:target});return;}
    store.setCurrentView(target==='projects'?'project-management':target as 'statistics'|'trash'|'overview');
  }),[]);
  return <MainLayout />;
}
