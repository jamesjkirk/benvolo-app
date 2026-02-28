import React, { useState, useEffect, useCallback } from 'react';
import { toast } from 'sonner';
import { supabase } from '../../../lib/supabase';

// ─── Types (mirrors server-side IngestJob / AdapterMeta) ─────────────────────

interface SourceMeta {
  key: string;
  label: string;
  description: string;
  type: 'source' | 'maintenance';
}

interface IngestJob {
  source: string;
  label: string;
  status: 'running' | 'completed' | 'warning' | 'failed';
  started_at: string;
  completed_at: string | null;
  processed: number;
  upserted: number;
  errors: number;
  error_message?: string;
  duration_ms?: number;
}

// ─── API helpers ──────────────────────────────────────────────────────────────

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json;
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: IngestJob['status'] }) {
  const styles: Record<IngestJob['status'], string> = {
    running:   'bg-blue-100 text-blue-800',
    completed: 'bg-green-100 text-green-700',
    warning:   'bg-amber-100 text-amber-700',
    failed:    'bg-red-100 text-red-700',
  };
  const labels: Record<IngestJob['status'], string> = {
    running:   '⟳ Running',
    completed: '✓ Completed',
    warning:   '⚠ Partial',
    failed:    '✕ Failed',
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${styles[status]}`}>
      {labels[status]}
    </span>
  );
}

function formatDuration(ms?: number): string {
  if (!ms) return '—';
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60_000);
  const s = Math.round((ms % 60_000) / 1000);
  return `${m}m ${s}s`;
}

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString();
}

// Renders a single source or maintenance card
function TaskCard({
  item,
  job,
  isTriggering,
  onRun,
}: {
  item: SourceMeta;
  job?: IngestJob;
  isTriggering: boolean;
  onRun: (item: SourceMeta) => void;
}) {
  const isRunning = job?.status === 'running';
  const isMaintenance = item.type === 'maintenance';

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 flex items-start justify-between gap-4">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <span className="font-semibold text-slate-800 text-sm">{item.label}</span>
          {job && <StatusBadge status={job.status} />}
        </div>
        <p className="text-xs text-slate-500">{item.description}</p>

        {/* Progress for running job */}
        {isRunning && job && (
          <div className="mt-3 text-xs text-slate-600 space-y-1">
            <div className="flex gap-4">
              <span>Processed: <strong>{job.processed.toLocaleString()}</strong></span>
              <span>{isMaintenance ? 'Updated' : 'Upserted'}: <strong>{job.upserted.toLocaleString()}</strong></span>
              {job.errors > 0 && <span className="text-red-600">Errors: <strong>{job.errors}</strong></span>}
            </div>
            <div className="w-full bg-slate-100 rounded-full h-1.5 mt-1">
              <div className="bg-blue-500 h-1.5 rounded-full animate-pulse" style={{ width: '100%' }} />
            </div>
          </div>
        )}

        {/* Last run summary */}
        {job && !isRunning && (
          <div className="mt-3 text-xs space-y-0.5">
            <div className="text-slate-500">Last run: {formatDate(job.started_at)}</div>
            {job.status === 'completed' && (
              <div className="text-green-700">
                {job.upserted.toLocaleString()} {isMaintenance ? 'records updated' : 'records upserted'} in {formatDuration(job.duration_ms)}
              </div>
            )}
            {job.status === 'warning' && (
              <div className="text-amber-700">
                {job.upserted.toLocaleString()} {isMaintenance ? 'updated' : 'upserted'}, {job.errors.toLocaleString()} errors
                {' '}(out of {job.processed.toLocaleString()} processed) — check server logs
              </div>
            )}
            {job.status === 'failed' && (
              <div className="text-red-600">
                {job.error_message ?? 'Unknown error'} — check server logs
              </div>
            )}
          </div>
        )}
      </div>

      <button
        onClick={() => onRun(item)}
        disabled={isRunning || isTriggering}
        className={`shrink-0 px-4 py-2 rounded text-sm font-medium transition-colors ${
          isRunning || isTriggering
            ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
            : isMaintenance
              ? 'bg-slate-700 hover:bg-slate-800 text-white'
              : 'bg-indigo-600 hover:bg-indigo-700 text-white'
        }`}
      >
        {isRunning ? 'Running…' : isTriggering ? 'Starting…' : 'Run Now'}
      </button>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

const AdminIngestion: React.FC = () => {
  const [sources, setSources]       = useState<SourceMeta[]>([]);
  const [jobs, setJobs]             = useState<IngestJob[]>([]);
  const [triggering, setTriggering] = useState<Record<string, boolean>>({});
  const [loading, setLoading]       = useState(true);

  // ── Fetch sources + jobs ────────────────────────────────────────────────────
  const loadData = useCallback(async () => {
    try {
      const [fetchedSources, fetchedJobs] = await Promise.all([
        apiFetch<SourceMeta[]>('/api/admin/ingest/sources'),
        apiFetch<IngestJob[]>('/api/admin/ingest/jobs'),
      ]);
      setSources(fetchedSources);
      setJobs(fetchedJobs);
    } catch (err: any) {
      console.error('Ingestion load error:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // ── Poll while any job is running ───────────────────────────────────────────
  useEffect(() => {
    const hasRunning = jobs.some(j => j.status === 'running');
    if (!hasRunning) return;
    const interval = setInterval(async () => {
      try {
        const updated = await apiFetch<IngestJob[]>('/api/admin/ingest/jobs');
        setJobs(updated);
      } catch {/* silent */}
    }, 3000);
    return () => clearInterval(interval);
  }, [jobs]);

  // ── Trigger a job ────────────────────────────────────────────────────────────
  const handleRun = async (item: SourceMeta) => {
    setTriggering(prev => ({ ...prev, [item.key]: true }));
    try {
      await apiFetch(`/api/admin/ingest/${item.key}`, { method: 'POST' });
      toast.success(`${item.label} started`);
      const updated = await apiFetch<IngestJob[]>('/api/admin/ingest/jobs');
      setJobs(updated);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setTriggering(prev => ({ ...prev, [item.key]: false }));
    }
  };

  const jobFor = (key: string) => jobs.find(j => j.source === key);

  const dataSources   = sources.filter(s => s.type === 'source');
  const maintenanceTasks = sources.filter(s => s.type === 'maintenance');

  // ─────────────────────────────────────────────────────────────────────────────

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Ingestion</h1>
          <p className="text-slate-500 mt-1 text-sm">
            Trigger grant data ingestion from external sources. Jobs run in the background — this page polls for updates every 3 seconds.
          </p>
        </div>
        <button
          onClick={loadData}
          className="text-sm text-slate-500 hover:text-slate-800 border border-slate-200 rounded px-3 py-1.5"
        >
          ↺ Refresh
        </button>
      </div>

      {loading ? (
        <div className="text-slate-400 text-sm">Loading...</div>
      ) : (
        <>
          {/* ── Data Sources ──────────────────────────────────────────────── */}
          <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wide mb-3">
            Data Sources
          </h2>
          <div className="space-y-3 mb-10">
            {dataSources.map(source => (
              <TaskCard
                key={source.key}
                item={source}
                job={jobFor(source.key)}
                isTriggering={!!triggering[source.key]}
                onRun={handleRun}
              />
            ))}
          </div>

          {/* ── Maintenance ───────────────────────────────────────────────── */}
          {maintenanceTasks.length > 0 && (
            <>
              <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wide mb-1">
                Maintenance
              </h2>
              <p className="text-xs text-slate-500 mb-3">
                Run after ingestion to prepare grant data for AI matching.
                Recommended order: <strong>Clean HTML</strong> → <strong>Generate Embeddings</strong>.
              </p>
              <div className="space-y-3 mb-10">
                {maintenanceTasks.map(task => (
                  <TaskCard
                    key={task.key}
                    item={task}
                    job={jobFor(task.key)}
                    isTriggering={!!triggering[task.key]}
                    onRun={handleRun}
                  />
                ))}
              </div>
            </>
          )}
        </>
      )}

      {/* ── Job history ─────────────────────────────────────────────────────── */}
      {jobs.length > 0 && (
        <>
          <h2 className="text-sm font-semibold text-slate-700 uppercase tracking-wide mb-3">Job History</h2>
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  {['Source', 'Status', 'Started', 'Duration', 'Processed', 'Updated/Upserted', 'Errors'].map(h => (
                    <th key={h} className="px-4 py-2.5 text-left text-xs font-semibold text-slate-600 uppercase tracking-wide">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobs.map((job, i) => (
                  <tr key={i} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-700 whitespace-nowrap">{job.label}</td>
                    <td className="px-4 py-3"><StatusBadge status={job.status} /></td>
                    <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{formatDate(job.started_at)}</td>
                    <td className="px-4 py-3 text-slate-500">{formatDuration(job.duration_ms)}</td>
                    <td className="px-4 py-3 text-slate-700">{job.processed.toLocaleString()}</td>
                    <td className="px-4 py-3 text-slate-700">{job.upserted.toLocaleString()}</td>
                    <td className="px-4 py-3">
                      {job.errors > 0
                        ? <span className="text-red-600 font-medium">{job.errors}</span>
                        : <span className="text-slate-400">0</span>
                      }
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};

export default AdminIngestion;
