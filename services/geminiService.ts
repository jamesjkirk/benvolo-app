import type { OrganizationProfile, Grant, GrantMatch } from '../types';
import { supabase } from '../lib/supabase';

const getAuthHeaders = async () => {
  const { data: { session } } = await supabase.auth.getSession();
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${session?.access_token}`
  };
};

const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
      const base64 = reader.result as string;
      const base64Data = base64.split(',')[1];
      resolve(base64Data);
    };
    reader.onerror = (error) => reject(error);
  });
};

const findMatchingGrants = async (profile: OrganizationProfile, grants: Grant[]): Promise<GrantMatch[]> => {
  try {
    const response = await fetch('/api/match-grants', {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify({ profile, grants }),
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error || 'Failed to match grants');
    }

    return await response.json();
  } catch (error) {
    console.error('Error matching grants:', error);
    return grants.map(g => ({ ...g, match_score: 0, match_reasoning: "AI analysis unavailable." }));
  }
};

export interface DraftingConfig {
  useFederalCompliance: boolean;
  customAvoidList: string[];
}

const generateApplicationText = async (
  profile: OrganizationProfile, 
  grant: Grant, 
  question: string,
  config: DraftingConfig,
  files: File[] = [],
  urls: string[] = []
): Promise<string> => {
    try {
      const base64Files = await Promise.all(files.map(async (file) => ({
        type: file.type,
        data: await fileToBase64(file)
      })));

      const response = await fetch('/api/generate-draft', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ 
          profile, 
          grant, 
          question, 
          config, 
          files: base64Files,
          urls 
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to generate draft');
      }

      const data = await response.json();
      return data.text;
    } catch (error: any) {
      console.error("Error generating text:", error);
      return `An error occurred: ${error.message}`;
    }
};

export const geminiService = {
  findMatchingGrants,
  generateApplicationText
};