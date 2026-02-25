import React from 'react';
import type { Grant } from '../types';
import { BookmarkIcon } from './icons';

// ─── ScoreBadge ────────────────────────────────────────────────────────────────
// Colour-coded match percentage pill. Pass a number for a scored grant or
// 'pending' for a grant that hasn't been evaluated against the org yet.
const ScoreBadge: React.FC<{ score: number | 'pending' }> = ({ score }) => {
  if (score === 'pending') {
    return (
      <span className="px-2.5 py-1 text-xs font-semibold rounded-full flex-shrink-0 bg-slate-100 text-slate-500">
        Match Pending
      </span>
    );
  }
  const color =
    score > 85
      ? 'bg-green-100 text-green-800'
      : score > 60
      ? 'bg-yellow-100 text-yellow-800'
      : 'bg-red-100 text-red-800';
  return (
    <span className={`px-2.5 py-1 text-xs font-semibold rounded-full flex-shrink-0 ${color}`}>
      {score}% Match
    </span>
  );
};

// ─── GrantCard ─────────────────────────────────────────────────────────────────
// Shared card used across Dashboard, Search, and SavedGrants.
//
// Variant guide:
//   Dashboard (org-scoped):  matchScore + matchReasoning + onDraft + onToggleSave
//   Dashboard (cross-org):   matchScore + matchReasoning + onDraft  (no onToggleSave → bookmark disabled)
//   Search:                  showCategory + onToggleSave + matchPending (when org is active)
//   SavedGrants:             showCategory + onToggleSave + matchPending (when org is active)
//
// Badge priority: matchScore (scored) > matchPending (not yet evaluated) > nothing (no org context)

export interface GrantCardProps {
  grant: Grant;
  isSaved: boolean;
  /** Omit to render the bookmark as disabled (e.g. in cross-org Dashboard view). */
  onToggleSave?: () => void;
  /** When provided, renders a "Draft Response" button in the card footer. */
  onDraft?: (grant: Grant) => void;
  /** When provided, renders a colour-coded match score badge in the header. */
  matchScore?: number;
  /** When provided, replaces grant.description as the card body text. */
  matchReasoning?: string;
  /** When true, shows the grant category chip in the footer. */
  showCategory?: boolean;
  /**
   * When true (and matchScore is not set), renders a neutral "Match Pending"
   * badge to indicate the grant hasn't been evaluated against the active org yet.
   * Typically passed as `!!activeOrgId` from Search and SavedGrants.
   */
  matchPending?: boolean;
}

const GrantCard: React.FC<GrantCardProps> = ({
  grant,
  isSaved,
  onToggleSave,
  onDraft,
  matchScore,
  matchReasoning,
  showCategory = false,
  matchPending = false,
}) => {
  const bookmarkDisabled = !onToggleSave;

  // Resolve which badge (if any) to render in the header.
  const scoreBadge =
    matchScore !== undefined ? (
      <ScoreBadge score={matchScore} />
    ) : matchPending ? (
      <ScoreBadge score="pending" />
    ) : null;

  return (
    <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 hover:shadow-md transition-shadow relative">
      {/* ── Header: title + funder + optional score badge ── */}
      <div className="flex justify-between items-start pr-10">
        <div className="min-w-0 mr-3">
          <h3 className="text-lg font-bold text-primary">{grant.title}</h3>
          <p className="text-sm text-slate-500">{grant.funder}</p>
        </div>
        {scoreBadge}
      </div>

      {/* ── Bookmark button ── */}
      <button
        onClick={onToggleSave}
        disabled={bookmarkDisabled}
        title={
          bookmarkDisabled
            ? 'Select an organization to save grants'
            : isSaved
            ? 'Remove from Saved'
            : 'Save Grant'
        }
        className={`absolute top-6 right-6 p-1 rounded-full focus:outline-none transition-colors ${
          bookmarkDisabled
            ? 'text-slate-200 cursor-not-allowed'
            : isSaved
            ? 'text-primary hover:text-primary-hover'
            : 'text-slate-300 hover:text-primary hover:bg-slate-100'
        }`}
      >
        <BookmarkIcon solid={isSaved} className="w-6 h-6" />
      </button>

      {/* ── Body text: AI reasoning (dashboard) or description (search/saved) ── */}
      <p className="text-slate-700 mt-3 text-sm">
        {matchReasoning ?? grant.description}
      </p>

      {/* ── Footer: amount, deadline, optional category chip, optional draft button ── */}
      <div className="mt-4 pt-4 border-t border-slate-200 flex flex-col sm:flex-row justify-between items-start sm:items-center text-sm gap-3">
        <div className="flex flex-wrap gap-x-4 gap-y-1 items-center">
          <p className="text-slate-600 font-medium">
            Amount:{' '}
            <span className="text-green-600 font-semibold">
              ${grant.amount.toLocaleString()}
            </span>
          </p>
          <p className="text-slate-600 font-medium">
            Deadline:{' '}
            <span className="text-red-600 font-semibold">
              {new Date(grant.deadline).toLocaleDateString()}
            </span>
          </p>
          {showCategory && (
            <span className="font-medium bg-slate-100 text-slate-700 px-2 py-1 rounded-md">
              {grant.category}
            </span>
          )}
        </div>
        {onDraft && (
          <button
            onClick={() => onDraft(grant)}
            className="w-full sm:w-auto flex-shrink-0 px-4 py-2 bg-secondary text-white rounded-md hover:bg-opacity-90 transition-colors font-medium text-sm flex items-center justify-center"
          >
            <svg
              className="w-4 h-4 mr-2"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
              />
            </svg>
            Draft Response
          </button>
        )}
      </div>
    </div>
  );
};

export default GrantCard;
