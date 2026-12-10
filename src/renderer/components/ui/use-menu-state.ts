import { useLayoutEffect, useRef, useState } from 'react';
import { useUIStore } from '@/features/settings/uiStore';

/** Menus must yield when navigation or an application dialog takes focus. */
export function useMenuState({open,defaultOpen=false,onOpenChange}:{open?:boolean;defaultOpen?:boolean;onOpenChange?:(open:boolean)=>void}){
  const view=useUIStore(s=>s.currentView);
  const dialogOpen=useUIStore(s=>s.isQuickAddOpen||s.isSearchOpen||s.isSettingsOpen||s.isShortcutsHelpOpen||(s.isDetailPanelOpen&&window.innerWidth<1100));
  const [localOpen,setLocalOpen]=useState(defaultOpen);
  const previousView=useRef(view);
  const change=(value:boolean)=>{setLocalOpen(value);onOpenChange?.(value);};
  // Complete the handoff before paint. A passive effect could dismiss a menu
  // the user has already opened in the new view.
  useLayoutEffect(()=>{
    if(previousView.current!==view||dialogOpen){setLocalOpen(false);onOpenChange?.(false);}
    previousView.current=view;
  },[view,dialogOpen]);
  return {open:open??localOpen,onOpenChange:change};
}

export function preserveDialogFocus(event:Event){
  if(document.querySelector('[role="dialog"][data-state="open"], [role="menu"][data-state="open"]')||
     document.activeElement?.matches('input,textarea,select,[contenteditable="true"]'))event.preventDefault();
}

export function restoreFocusIfIdle(target:HTMLElement|null){
  if(document.activeElement===document.body&&
     !document.querySelector('[role="dialog"][data-state="open"], [role="menu"][data-state="open"]'))target?.focus();
}
