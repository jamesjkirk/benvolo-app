import React, { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { mockGrants } from '../../data/mockGrants';
import { XIcon } from '../../components/icons';

/**
 * GrantDetailPanel — right-side slide-over drawer for /grants/:grantId
 *
 * Rendered as an overlay on top of the current list page using React Router's
 * background location pattern. The underlying list (Dashboard, Search, or
 * SavedGrants) stays mounted and visible behind the panel.
 *
 * Close actions (Escape key, backdrop click, × button) navigate back to the
 * previous page, restoring the background list view.
 *
 * Note: Grant detail content is a stub. Full data + Supabase JOIN will be
 * implemented in a future sprint per the spec in PLAN.md §13.
 */
const GrantDetailPanel: React.FC = () => {
  const { grantId } = useParams<{ grantId: string }>();
  const navigate = useNavigate();

  const grant = mockGrants.find(g => g.id === grantId);

  const handleClose = () => navigate(-1);

  // Close on Escape key
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-black/30"
        onClick={handleClose}
        aria-hidden="true"
      />

      {/* Panel */}
      <div
        className="fixed inset-y-0 right-0 z-50 w-full max-w-xl bg-white shadow-2xl flex flex-col overflow-hidden animate-slide-in-right"
        role="dialog"
        aria-modal="true"
        aria-label={grant?.title ?? 'Grant Details'}
      >
        {/* Header */}
        <div className="flex items-start justify-between px-6 py-5 border-b border-slate-200 bg-slate-50">
          <div className="min-w-0 pr-4">
            <h2 className="text-lg font-bold text-primary leading-snug">
              {grant?.title ?? 'Grant Not Found'}
            </h2>
            {grant?.funder && (
              <p className="text-sm text-slate-500 mt-0.5">{grant.funder}</p>
            )}
          </div>
          <button
            onClick={handleClose}
            className="flex-shrink-0 p-1.5 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-200 transition-colors"
            aria-label="Close panel"
          >
            <XIcon className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {!grant ? (
            <p className="text-slate-500">Grant not found. It may have been removed from the database.</p>
          ) : (
            <>
              {/* Key figures */}
              <div className="grid grid-cols-2 gap-4">
                <div className="bg-slate-50 rounded-lg p-4">
                  <p className="text-xs text-slate-500 mb-1">Amount</p>
                  <p className="text-lg font-bold text-green-600">
                    ${grant.amount.toLocaleString()}
                  </p>
                </div>
                <div className="bg-slate-50 rounded-lg p-4">
                  <p className="text-xs text-slate-500 mb-1">Deadline</p>
                  <p className="text-lg font-bold text-red-600">
                    {new Date(grant.deadline).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </p>
                </div>
              </div>

              {/* Category */}
              <div>
                <span className="inline-block text-xs font-medium bg-slate-100 text-slate-700 px-2.5 py-1 rounded-md">
                  {grant.category}
                </span>
              </div>

              {/* Description */}
              <div>
                <h3 className="text-sm font-semibold text-slate-700 mb-2">About this Grant</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{grant.description}</p>
              </div>

              {/* Coming soon notice */}
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                <p className="text-sm font-medium text-blue-800">Full grant details coming soon</p>
                <p className="text-xs text-blue-600 mt-1">
                  Eligibility requirements, funder info, and AI match analysis will appear here in a future sprint.
                </p>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-slate-200 px-6 py-4 bg-white">
          <button
            onClick={handleClose}
            className="w-full px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </>
  );
};

export default GrantDetailPanel;
