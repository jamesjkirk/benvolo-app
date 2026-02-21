import type { OrganizationProfile, Grant, GrantMatch } from '../types';
import { supabase } from '../lib/supabase';

export interface DraftingConfig {
  use_federal_compliance: boolean;
  custom_avoid_list: string[];
}

const fileToBase64 = (file: File): Promise<{ data: string; mime_type: string }> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
      const base64 = reader.result as string;
      const base64Data = base64.split(',')[1];
      resolve({ data: base64Data, mime_type: file.type });
    };
    reader.onerror = (error) => reject(error);
  });
};

const getAuthHeaders = async (): Promise<Record<string, string>> => {
  const { data: { session } } = await supabase.auth.getSession();
  return {
    'Content-Type': 'application/json',
    ...(session?.access_token ? { 'Authorization': `Bearer ${session.access_token}` } : {}),
  };
};

const findMatchingGrants = async (
  profile: OrganizationProfile,
  grants: Grant[]
): Promise<GrantMatch[]> => {
  const response = await fetch('/api/match-grants', {
    method: 'POST',
    headers: await getAuthHeaders(),
    body: JSON.stringify({ profile, grants }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to match grants');
  }

  return response.json();
};

const generateApplicationText = async (
  profile: OrganizationProfile,
  grant: Grant,
  question: string,
  config: DraftingConfig,
  files: File[] = []
): Promise<string> => {
  const filePayloads = await Promise.all(files.map(fileToBase64));

  const response = await fetch('/api/generate-draft', {
    method: 'POST',
    headers: await getAuthHeaders(),
    body: JSON.stringify({
      profile,
      grant,
      question,
      config,
      files: filePayloads,
    }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to generate draft');
  }

  const result = await response.json();
  return result.text;
};

export const geminiService = {
  findMatchingGrants,
  generateApplicationText,
};
