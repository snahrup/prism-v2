import { createContext, useContext, useState, type ReactNode } from 'react';
import { workspaces, type Workspace } from '@/lib/mock-data';

interface WorkspaceContextType {
  current: Workspace;
  all: Workspace[];
  setCurrent: (id: string) => void;
}

const WorkspaceContext = createContext<WorkspaceContextType | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [currentId, setCurrentId] = useState('personal');
  const current = workspaces.find(w => w.id === currentId) || workspaces[0];
  return (
    <WorkspaceContext.Provider value={{ current, all: workspaces, setCurrent: setCurrentId }}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used within WorkspaceProvider');
  return ctx;
}
