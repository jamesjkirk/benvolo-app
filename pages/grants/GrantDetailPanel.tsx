import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useLocation, Link } from 'react-router-dom';
import type { Grant } from '../../types';
import { XIcon, LinkIcon } from '../../components/icons';
import { supabase } from '../../lib/supabase';

/** Body content of the grant detail panel — separated so the amount logic stays clean. */
const GrantDetailBody: React.FC<{ grant: Grant }> = ({ grant }) => {
  const amountDisplay = (() => {
    if (grant.amount != null) return `$${grant.amount.toLocaleString()}`;
    if (grant.amount_min != null && grant.amount_max != null)
      return `$${grant.amount_min.toLocaleString()} – $${grant.amount_max.toLocaleString()}`;
    if (grant.amount_max != null) return `Up to $${grant.amount_max.toLocaleString()}`;
    if (grant.amount_min != null) return `From $${grant.amount_min.toLocaleString()}`;
    return null;
  })();

  return (
    <>
      {/* Key figures */}
      <div className="grid grid-cols-2 gap-4">
        <div className="bg-slate-50 rounded-lg p-4">
          <p className="text-xs text-slate-500 mb-1">Amount</p>
          {amountDisplay ? (
            <p className="text-lg font-bold text-green-600">{amountDisplay}</p>
          ) : (
            <p className="text-sm text-slate-400 italic">Not specified</p>
          )}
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

      {/* Apply link */}
      {grant.source_url && (
        <div>
          <a
            href={grant.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-primary hover:bg-primary-hover rounded-md transition-colors"
          >
            View on Funder Website ↗
          </a>
        </div>
      )}
    </>
  );
};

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

  const [grant, setGrant] = useState<Grant | null>(null);
  const [loadingGrant, setLoadingGrant] = useState(true);
  const [copied, setCopied] = useState(false);

  // Fetch grant details from Supabase by slug
  useEffect(() => {
    if (!slug) { setLoadingGrant(false); return; }
    setLoadingGrant(true);
    supabase
      .from('grants')
      .select('id, slug, title, funder, description, eligibility, category, deadline, amount_min, amount_max, source_url, funding_type, posted_date')
      .eq('slug', slug)
      .single()
      .then(({ data }) => {
        setGrant(data ?? null);
        setLoadingGrant(false);
      });
  }, [slug]);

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
            {loadingGrant ? 'Loading…' : (grant?.title ?? 'Grant Not Found')}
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
        {loadingGrant ? (
          <div className="flex items-center text-slate-500 text-sm">
            <svg className="animate-spin mr-2 h-4 w-4 text-primary" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg>
            Loading grant details...
          </div>
        ) : !grant ? (
          <p className="text-slate-500">Grant not found. It may have been removed from the database.</p>
        ) : (
          <GrantDetailBody grant={grant} />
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
