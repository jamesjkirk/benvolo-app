import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../../lib/supabase';
import { toast } from 'sonner';
import { baseInputStyles } from '../../../data/constants';
import { useAppContext } from '../../../context/AppContext';

// ─── Default prompts (fall back to these if DB row doesn't exist yet) ─────────

export const DEFAULT_PROMPTS: Record<string, { label: string; description: string; default: string }> = {
  matching_system_prompt: {
    label: 'Grant Matching — System Prompt',
    description: 'Core persona and role instruction sent to Gemini for every grant match evaluation.',
    default: `You are an expert grant analyst for Benvolo, a grant-matching platform for nonprofits, startups, and research organizations.

Your job is to evaluate how well an organization matches a specific grant opportunity. You must be honest and precise — not every grant is a good match, and it's more useful to correctly identify poor matches than to inflate scores.

Be concise and specific in your reasoning. Reference concrete details from both the organization profile and the grant description.`,
  },
  matching_guidelines: {
    label: 'Grant Matching — Scoring Guidelines',
    description: 'Rules for how to weight eligibility, category fit, org type, and keywords when computing match_score.',
    default: `SCORING GUIDELINES:
- match_score should be 0–100.
- 80–100: Org clearly meets eligibility, strong mission alignment, category is a direct fit.
- 60–79: Good alignment but some gaps (e.g., org type adjacent, or eligibility partially met).
- 40–59: Partial match — org could apply but would need to stretch its framing significantly.
- 20–39: Weak match — eligibility likely not met or mission very loosely related.
- 0–19: Poor match — org is ineligible or mission is unrelated.

Always check eligibility requirements first. If the org clearly does not meet a hard eligibility requirement (e.g., "must be a 501(c)(3)" and org is a startup), the score should not exceed 30.

Emphasize keywords in the org profile indicate topics the org wants to highlight — reward grants that are well-aligned with these terms.`,
  },
  draft_system_prompt: {
    label: 'Draft Generation — System Prompt',
    description: 'Core persona and role instruction sent to Gemini when generating grant application drafts.',
    default: `You are a professional grant writer for Benvolo. Your role is to draft compelling, well-structured grant application responses on behalf of nonprofit organizations, startups, and research institutions.

Write in a professional, persuasive tone that is accessible to grant reviewers. Be specific — use details from the organization profile and grant context. Avoid generic filler language.

Unless instructed otherwise, aim for 300–500 words per response.`,
  },
  draft_guidelines: {
    label: 'Draft Generation — Writing Guidelines',
    description: 'Style, tone, and structure guidelines applied to all draft generation requests.',
    default: `WRITING GUIDELINES:
- Open with a clear statement of the organization's mission and relevance to this grant.
- Use specific, concrete examples from the organization's activities and outcomes.
- Mirror the grant funder's priorities and language where appropriate.
- Avoid passive voice where possible.
- Do not fabricate statistics or outcomes — if data is not provided, describe impact qualitatively.
- Close with a forward-looking statement connecting the grant to the organization's goals.
- Comply with any compliance restrictions (federal terms, custom avoid lists) without mentioning them explicitly.`,
  },
};

// ─── Types ────────────────────────────────────────────────────────────────────

interface AIConfigRow {
  key: string;
  value: string;
  updated_at?: string;
  updated_by?: string;
  _updater_email?: string;
}

// ─── Main Page ────────────────────────────────────────────────────────────────

const AdminAIConfig: React.FC = () => {
  const { session } = useAppContext();
  const currentUserId = session?.user?.id ?? '';

  const [configs, setConfigs] = useState<Record<string, AIConfigRow>>({});
  const [loading, setLoading] = useState(true);
  const [activeKey, setActiveKey] = useState<string>(Object.keys(DEFAULT_PROMPTS)[0]);
  const [editValue, setEditValue] = useState<string>('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const fetchConfigs = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('ai_config')
      .select('key, value, updated_at, updated_by');

    if (error && error.code !== 'PGRST116') {
      toast.error('Failed to load AI configuration.');
    }

    const map: Record<string, AIConfigRow> = {};
    for (const row of (data ?? [])) {
      map[row.key] = row;
    }
    setConfigs(map);
    setLoading(false);
  }, []);

  useEffect(() => { fetchConfigs(); }, [fetchConfigs]);

  // Sync editor when active key changes
  useEffect(() => {
    const current = configs[activeKey]?.value ?? DEFAULT_PROMPTS[activeKey]?.default ?? '';
    setEditValue(current);
    setDirty(false);
  }, [activeKey, configs]);

  const handleSave = async () => {
    setSaving(true);
    const { error } = await supabase
      .from('ai_config')
      .upsert({
        key: activeKey,
        value: editValue,
        description: DEFAULT_PROMPTS[activeKey]?.description ?? '',
        updated_at: new Date().toISOString(),
        updated_by: currentUserId,
      }, { onConflict: 'key' });

    if (error) {
      toast.error('Failed to save prompt.');
    } else {
      toast.success('Prompt saved.');
      setDirty(false);
      fetchConfigs();
    }
    setSaving(false);
  };

  const handleRestore = () => {
    const def = DEFAULT_PROMPTS[activeKey]?.default ?? '';
    setEditValue(def);
    setDirty(editValue !== def);
  };

  const activeConfig = DEFAULT_PROMPTS[activeKey];
  const currentRow = configs[activeKey];

  const formatDate = (d?: string) =>
    d ? new Date(d).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null;

  const isUsingDefault = !currentRow;

  return (
    <div>
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">AI Configuration</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Manage platform-level prompts for grant matching and draft generation.
          These apply to all organizations. Org-level custom instructions layer on top.
        </p>
      </div>

      <div className="flex gap-6 min-h-[600px]">

        {/* ── Sidebar: prompt list ── */}
        <div className="w-64 flex-shrink-0 space-y-1">
          {/* Matching group */}
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-2 pb-1 pt-2">Grant Matching</p>
          {['matching_system_prompt', 'matching_guidelines'].map(key => (
            <button
              key={key}
              onClick={() => { if (dirty && !window.confirm('Discard unsaved changes?')) return; setActiveKey(key); }}
              className={`w-full text-left px-3 py-2.5 rounded-lg text-sm transition-colors ${
                activeKey === key
                  ? 'bg-violet-50 text-violet-800 font-medium border border-violet-200'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <div className="font-medium">{DEFAULT_PROMPTS[key].label.split(' — ')[1]}</div>
              {!configs[key] && (
                <div className="text-xs text-slate-400 mt-0.5">Using default</div>
              )}
              {configs[key] && (
                <div className="text-xs text-slate-400 mt-0.5">Customized</div>
              )}
            </button>
          ))}

          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-2 pb-1 pt-4">Draft Generation</p>
          {['draft_system_prompt', 'draft_guidelines'].map(key => (
            <button
              key={key}
              onClick={() => { if (dirty && !window.confirm('Discard unsaved changes?')) return; setActiveKey(key); }}
              className={`w-full text-left px-3 py-2.5 rounded-lg text-sm transition-colors ${
                activeKey === key
                  ? 'bg-violet-50 text-violet-800 font-medium border border-violet-200'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <div className="font-medium">{DEFAULT_PROMPTS[key].label.split(' — ')[1]}</div>
              {!configs[key] && (
                <div className="text-xs text-slate-400 mt-0.5">Using default</div>
              )}
              {configs[key] && (
                <div className="text-xs text-slate-400 mt-0.5">Customized</div>
              )}
            </button>
          ))}

          {/* Layering explanation */}
          <div className="mt-6 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 space-y-1">
            <p className="font-semibold">Prompt Layering</p>
            <p>Platform prompts apply globally. Each org can add <strong>Custom AI Instructions</strong> (set in Organizations) that append on top for their requests only.</p>
          </div>
        </div>

        {/* ── Editor panel ── */}
        <div className="flex-1 bg-white border border-slate-200 rounded-xl shadow-sm flex flex-col overflow-hidden">
          {loading ? (
            <div className="flex-1 flex items-center justify-center text-slate-400">Loading…</div>
          ) : (
            <>
              {/* Editor header */}
              <div className="px-6 py-4 border-b border-slate-200 bg-slate-50">
                <div className="flex items-start justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">{activeConfig?.label}</h2>
                    <p className="text-sm text-slate-500 mt-0.5">{activeConfig?.description}</p>
                  </div>
                  {isUsingDefault && (
                    <span className="shrink-0 ml-4 px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-500">
                      Default
                    </span>
                  )}
                  {!isUsingDefault && (
                    <span className="shrink-0 ml-4 px-2 py-0.5 rounded-full text-xs font-medium bg-violet-100 text-violet-700">
                      Customized
                    </span>
                  )}
                </div>
              </div>

              {/* Textarea */}
              <div className="flex-1 p-6">
                <textarea
                  value={editValue}
                  onChange={e => { setEditValue(e.target.value); setDirty(true); }}
                  className="w-full h-full min-h-[380px] font-mono text-sm bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 resize-none focus:outline-none focus:ring-2 focus:ring-violet-400 focus:border-transparent text-slate-800 leading-relaxed"
                  spellCheck={false}
                />
              </div>

              {/* Footer */}
              <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
                <div className="text-xs text-slate-400">
                  {currentRow?.updated_at && (
                    <span>Last saved {formatDate(currentRow.updated_at)}</span>
                  )}
                  {isUsingDefault && (
                    <span>No saved customization — using built-in default</span>
                  )}
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={handleRestore}
                    className="px-3 py-1.5 text-sm font-medium text-slate-600 border border-slate-300 rounded-md hover:bg-slate-100 transition-colors"
                    title="Restore the built-in default for this prompt"
                  >
                    Restore Default
                  </button>
                  <button
                    onClick={handleSave}
                    disabled={saving || !dirty}
                    className="px-4 py-1.5 text-sm font-medium text-white bg-violet-600 rounded-md hover:bg-violet-700 transition-colors disabled:opacity-50"
                  >
                    {saving ? 'Saving…' : 'Save Changes'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default AdminAIConfig;
