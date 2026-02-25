import { createContext, useContext } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { UserProfile } from '../types';

export interface AppContextValue {
  session: Session | null;
  userProfile: UserProfile | null;
  handleSaveUserProfile: (profile: UserProfile) => Promise<void>;
  isSidebarOpen: boolean;
  setIsSidebarOpen: (open: boolean) => void;
  loadingData: boolean;
  fetchData: () => Promise<void>;
}

export const AppContext = createContext<AppContextValue | null>(null);

export const useAppContext = (): AppContextValue => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppContext must be used within an AppContext.Provider');
  return ctx;
};
