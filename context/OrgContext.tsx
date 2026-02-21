import { createContext, useContext } from 'react';
import type { OrganizationProfile, OrgMembership, OrgStats } from '../types';

export interface OrgContextValue {
  organizationProfile: OrganizationProfile | null;
  activeOrgId: string | null;
  userOrgs: OrgMembership[];
  orgMemberRole: 'admin' | 'editor' | 'viewer' | null;
  savedGrantIds: string[];
  savedCountByOrg: Record<string, number>;
  orgStatsMap: Record<string, OrgStats>;
  handleSetActiveOrg: (orgId: string | null) => Promise<void>;
  handleToggleSaveGrant: (grantId: string) => Promise<void>;
  handleSaveProfile: (profile: OrganizationProfile) => Promise<void>;
}

export const OrgContext = createContext<OrgContextValue | null>(null);

export const useOrgContext = (): OrgContextValue => {
  const ctx = useContext(OrgContext);
  if (!ctx) throw new Error('useOrgContext must be used within an OrgContext.Provider');
  return ctx;
};
