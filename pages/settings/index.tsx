import React, { useState } from 'react';
import type { OrganizationProfile } from '../../types';
import { FEDERAL_COMPLIANCE_LIST_2025 } from '../../data/complianceList';
import { XIcon } from '../../components/icons';
import { ORG_TYPE_OPTIONS, baseInputStyles as sharedInputStyles } from '../../data/constants';
import FormRow from '../../components/ui/FormRow';
import { useOrgContext } from '../../context/OrgContext';

const Settings: React.FC = () => {
  const { organizationProfile: initialProfile, handleSaveProfile: onSave } = useOrgContext();
  const [profile, setProfile] = useState<OrganizationProfile>({
    ...(initialProfile ?? {}),
    custom_avoid_keywords: initialProfile?.custom_avoid_keywords || [],
    enable_federal_compliance: initialProfile?.enable_federal_compliance || false
  });

  const [customKeywordInput, setCustomKeywordInput] = useState('');

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setProfile(prev => ({ ...prev, [name]: value }));
  };

  const handleNumberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setProfile(prev => ({ ...prev, [name]: value === '' ? undefined : Number(value) }));
  };

  const handleCheckboxChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, checked } = e.target;
    setProfile(prev => ({ ...prev, [name]: checked }));
  };

  // Custom Keyword Tag Management
  const handleCustomKeywordKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      const term = customKeywordInput.trim();
      if (term && !profile.custom_avoid_keywords?.includes(term)) {
        setProfile(prev => ({
          ...prev,
          custom_avoid_keywords: [...(prev.custom_avoid_keywords || []), term]
        }));
        setCustomKeywordInput('');
      }
    }
  };

  const removeCustomKeyword = (termToRemove: string) => {
    setProfile(prev => ({
      ...prev,
      custom_avoid_keywords: (prev.custom_avoid_keywords || []).filter(term => term !== termToRemove)
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // emphasize_keywords is text[] in Postgres — normalize from string to array before saving
    const normalizedKeywords = typeof profile.emphasize_keywords === 'string'
      ? (profile.emphasize_keywords as string).split(',').map(k => k.trim()).filter(Boolean)
      : (profile.emphasize_keywords ?? []);
    onSave({ ...profile, emphasize_keywords: normalizedKeywords });
  };

  const baseInputStyles = "block w-full px-3 py-2 bg-slate-50 text-slate-900 border border-slate-300 rounded-md shadow-sm placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-secondary focus:border-secondary transition";

  return (
    <div className="p-6 md:p-10 min-h-full">
      <header className="mb-8">
        <h1 className="text-3xl font-bold text-slate-900">Organization Profile</h1>
        <p className="text-slate-600 mt-1">This information is used by the AI to find the best grants for you.</p>
      </header>

      <div className="bg-white p-8 rounded-lg shadow-sm border border-slate-200 max-w-4xl mx-auto">
        <form onSubmit={handleSubmit} className="space-y-6">
          <FormRow label="Organization Name">
            <input type="text" name="name" value={profile.name || ''} onChange={handleChange} className={baseInputStyles} required />
          </FormRow>

          <FormRow label="Mission Statement" description="A concise summary of your organization's purpose.">
            <textarea name="mission_statement" value={profile.mission_statement || ''} onChange={handleChange} rows={4} className={baseInputStyles} required />
          </FormRow>

          <FormRow label="Key Activities & Projects" description="Describe the main activities, services, or research your organization undertakes.">
            <textarea name="activities" value={profile.activities || ''} onChange={handleChange} rows={4} className={baseInputStyles} />
          </FormRow>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <FormRow label="Organization Type">
              <select
                name="org_type"
                value={profile.org_type || ''}
                onChange={handleChange}
                className={`${baseInputStyles} appearance-none`}
                style={{ backgroundImage: `url("data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3e%3cpath stroke='%236b7280' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='M6 8l4 4 4-4'/%3e%3c/svg%3e")`, backgroundPosition: 'right 0.5rem center', backgroundRepeat: 'no-repeat', backgroundSize: '1.5em 1.5em', paddingRight: '2.5rem' }}
              >
                <option value="">Select a type</option>
                {ORG_TYPE_OPTIONS.map(({ value, label }) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </FormRow>

            <FormRow label="Annual Income (USD)">
              <input type="number" name="annual_income" value={profile.annual_income || ''} onChange={handleNumberChange} className={baseInputStyles} placeholder="e.g., 500000" />
            </FormRow>
          </div>

          <FormRow label="Keywords to Emphasize" description="Comma-separated words the AI should focus on (e.g., sustainability, community, innovation).">
            <input
              type="text"
              name="emphasize_keywords"
              value={Array.isArray(profile.emphasize_keywords) ? profile.emphasize_keywords.join(', ') : (profile.emphasize_keywords || '')}
              onChange={handleChange}
              className={baseInputStyles}
              placeholder="sustainability, community, innovation"
            />
          </FormRow>

          {/* Compliance Section */}
          <div className="border-t border-slate-100 pt-6 mt-6">
            <h3 className="text-lg font-semibold text-slate-800 mb-4">Compliance & Sensitivity Guardrails</h3>

            <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 mb-4">
              <div className="flex items-start">
                <div className="flex items-center h-5">
                  <input
                    id="federalCompliance"
                    name="enable_federal_compliance"
                    type="checkbox"
                    checked={profile.enable_federal_compliance || false}
                    onChange={handleCheckboxChange}
                    className="focus:ring-primary h-4 w-4 text-primary border-slate-300 rounded"
                  />
                </div>
                <div className="ml-3 text-sm">
                  <label htmlFor="federalCompliance" className="font-medium text-slate-900">Enable 2025 Federal Grant Sensitivity Filter</label>
                  <p className="text-slate-500">Automatically flags and suggests replacements for terms (e.g., "Equity", "Advocacy") that may trigger scrutiny under current federal guidance.</p>
                </div>
              </div>

              {profile.enable_federal_compliance && (
                 <div className="mt-4 pl-7">
                    <details className="text-sm text-slate-600">
                      <summary className="cursor-pointer font-medium hover:text-primary mb-2">View Active Sensitivity List</summary>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-2 bg-white p-3 rounded border border-slate-200">
                        {FEDERAL_COMPLIANCE_LIST_2025.map((item) => (
                          <div key={item.term} className="flex justify-between items-center text-xs">
                             <span className="text-red-600 font-medium line-through decoration-red-400">{item.term}</span>
                             <span className="text-slate-400">&rarr;</span>
                             <span className="text-green-700 font-medium">{item.alternatives[0]}</span>
                          </div>
                        ))}
                      </div>
                    </details>
                 </div>
              )}
            </div>

            <FormRow label="Custom Organization Avoid List" description="Add specific internal jargon or terms your organization wishes to strictly avoid. Press Enter to add.">
              <div className="space-y-2">
                 <input
                  type="text"
                  value={customKeywordInput}
                  onChange={(e) => setCustomKeywordInput(e.target.value)}
                  onKeyDown={handleCustomKeywordKeyDown}
                  className={baseInputStyles}
                  placeholder="Type a word and press Enter..."
                />
                <div className="flex flex-wrap gap-2 min-h-[30px]">
                  {profile.custom_avoid_keywords?.map((term) => (
                    <span key={term} className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800">
                      {term}
                      <button
                        type="button"
                        onClick={() => removeCustomKeyword(term)}
                        className="flex-shrink-0 ml-1.5 h-4 w-4 rounded-full inline-flex items-center justify-center text-red-600 hover:bg-red-200 hover:text-red-800 focus:outline-none"
                      >
                        <span className="sr-only">Remove {term}</span>
                        <XIcon className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                  {(!profile.custom_avoid_keywords || profile.custom_avoid_keywords.length === 0) && (
                     <span className="text-sm text-slate-400 italic">No custom terms added.</span>
                  )}
                </div>
              </div>
            </FormRow>
          </div>

          <div className="pt-4 flex justify-end">
            <button type="submit" className="px-6 py-2 bg-primary text-white font-semibold rounded-lg shadow-md hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary transition-colors duration-300">
              Save Profile
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default Settings;
