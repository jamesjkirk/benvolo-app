import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useLocation, Link } from 'react-router-dom';
import { mockGrants } from '../../data/mockGrants';
import { XIcon, LinkIcon } from '../../components/icons';

/**
 * GrantDetailPanel — right-side slide-over drawer for /grants/:slug
 *
 * Two display modes:
 *  - Overlay: navigated to from a list page (location.state?.backgroundLocation present).
 *    Backdrop dims the list behind the panel; close navigates back.
 *  - Standalone: direct deep link (no background location state).
 *    Renders as a full-page white layout with a "← Search Grants" back link.
 *
 * Copy Link button in footer copies {origin}/grants/{slug} to clipboard.
 */
const GrantDetailPanel: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  const backgroundLocation = (location.state as { backgroundLocation?: Location } | null)?.backgroundLocation;
  const isOverlay = Boolean(backgroundLocation);

  const grant = mockGrants.find(g => g.slug === slug);

  const [copied, setCopied] = useState(false);

  const handleClose = () => navigate(-1);

  const handleCopyLink = () => {
    const url = `${window.location.origin}/grants/${slug}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  // Close on Escape key (overlay mode only)
  useEffect(() => {
    if (!isOverlay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOverlay]);

  const panelContent = (
    <div
      className="flex flex-col h-full"
      role="dialog"
      aria-modal={isOverlay}
      aria-label={grant?.title ?? 'Grant Details'}
    >
      {/* Header */}
      <div className="flex items-start justify-between px-6 py-5 border-b border-slate-200 bg-slate-50 flex-shrink-0">
        <div className="min-w-0 pr-4">
          <h2 className="text-lg font-bold text-primary leading-snug">
            {grant?.title ?? 'Grant Not Found'}
          </h2>
          {grant?.funder && (
            <p className="text-sm text-slate-500 mt-0.5">{grant.funder}</p>
          )}
        </div>
        {isOverlay && (
          <button
            onClick={handleClose}
            className="flex-shrink-0 p-1.5 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-200 transition-colors"
            aria-label="Close panel"
          >
            <XIcon className="w-5 h-5" />
          </button>
        )}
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
                  ${(grant.amount ?? grant.amount_max ?? 0).toLocaleString()}
                </p>
              </div>
              <div className="bg-slate-50 rounded-lg p-4">
                <p className="text-xs text-slate-500 mb-1">Deadline</p>
                <p className="text-lg font-bold text-red-600">
                  {grant.deadline
                    ? new Date(grant.deadline).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })
                    : '—'}
                </p>
              </div>
            </div>

            {/* Category */}
            {grant.category && (
              <div>
                <span className="inline-block text-xs font-medium bg-slate-100 text-slate-700 px-2.5 py-1 rounded-md">
                  {grant.category}
                </span>
              </div>
            )}

            {/* Description */}
            <div>
              <h3 className="text-sm font-semibold text-slate-700 mb-2">About this Grant</h3>
              <p className="text-sm text-slate-600 leading-relaxed">{grant.description}</p>
            </div>

            {/* Eligibility */}
            {grant.eligibility && (
              <div>
                <h3 className="text-sm font-semibold text-slate-700 mb-2">Eligibility</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{grant.eligibility}</p>
              </div>
            )}

            {/* Coming soon notice */}
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <p className="text-sm font-medium text-blue-800">Full grant details coming soon</p>
              <p className="text-xs text-blue-600 mt-1">
                Funder info, AI match analysis, and application drafting will appear here in a future sprint.
              </p>
            </div>
          </>
        )}
      </div>

      {/* Footer */}
      <div className="border-t border-slate-200 px-6 py-4 bg-white flex-shrink-0 flex items-center gap-3">
        <button
          onClick={handleCopyLink}
          className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
          title="Copy shareable link"
        >
          <LinkIcon className="w-4 h-4" />
          {copied ? 'Copied!' : 'Copy Link'}
        </button>
        {isOverlay && (
          <button
            onClick={handleClose}
            className="ml-auto px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
          >
            Close
          </button>
        )}
      </div>
    </div>
  );

  // Standalone (direct deep-link) mode — full page layout
  if (!isOverlay) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <div className="max-w-2xl w-full mx-auto my-8 px-4">
          <Link
            to="/search"
            className="inline-flex items-center text-sm text-slate-500 hover:text-slate-800 mb-6 transition-colors"
          >
            ← Search Grants
          </Link>
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
            {panelContent}
          </div>
        </div>
      </div>
    );
  }

  // Overlay mode — slide-over on top of list page
  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-black/30"
        onClick={handleClose}
        aria-hidden="true"
      />

      {/* Panel */}
      <div className="fixed inset-y-0 right-0 z-50 w-full max-w-xl bg-white shadow-2xl overflow-hidden animate-slide-in-right">
        {panelContent}
      </div>
    </>
  );
};

export default GrantDetailPanel;
