import React from 'react';

// ---------------------------------------------------------------------------
// Column definition
// ---------------------------------------------------------------------------

export interface TableColumn<T> {
  /** Unique key for this column */
  id: string;
  /** Header label (use '' for action columns with no visible header) */
  header: string;
  /** Renders the cell content for a given row */
  cell: (row: T) => React.ReactNode;
  /**
   * Tailwind classes applied to BOTH <th> and <td>.
   * Ideal for responsive visibility: "hidden md:table-cell"
   */
  className?: string;
  /** Additional classes applied only to <th> */
  headerClassName?: string;
  /** Additional classes applied only to <td> */
  cellClassName?: string;
  /** Text alignment. Defaults to 'left'. */
  align?: 'left' | 'right' | 'center';
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface DataTableProps<T> {
  columns: TableColumn<T>[];
  data: T[];
  /** Returns a unique string key for each row (used as React key) */
  keyExtractor: (row: T) => string;
  loading?: boolean;
  loadingMessage?: string;
  emptyMessage?: string;
  emptySubMessage?: string;
  /** When provided, entire rows become clickable */
  onRowClick?: (row: T) => void;
  className?: string;
}

// ---------------------------------------------------------------------------
// Internal icons (inlined to keep this component self-contained)
// ---------------------------------------------------------------------------

const SpinnerIcon = () => (
  <svg className="animate-spin w-6 h-6 text-slate-300" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
  </svg>
);

const EmptyTableIcon = () => (
  <svg className="w-12 h-12 text-slate-200" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.2} stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" d="M3.375 19.5h17.25m-17.25 0a1.125 1.125 0 01-1.125-1.125M3.375 19.5h7.5c.621 0 1.125-.504 1.125-1.125m-9.75 0V5.625m0 12.75v-1.5c0-.621.504-1.125 1.125-1.125m18.375 2.625V5.625m0 12.75c0 .621-.504 1.125-1.125 1.125m1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125m0 3.75h-7.5A1.125 1.125 0 0112 18.375m9.75-12.75c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125m19.5 0v1.5c0 .621-.504 1.125-1.125 1.125M2.25 5.625v1.5c0 .621.504 1.125 1.125 1.125m0 0h17.25m-17.25 0c0 .621.504 1.125 1.125 1.125h15c.621 0 1.125-.504 1.125-1.125m-18.375 0c0 .621.504 1.125 1.125 1.125h15c.621 0 1.125-.504 1.125-1.125m0 0v12.75" />
  </svg>
);

// ---------------------------------------------------------------------------
// DataTable
// ---------------------------------------------------------------------------

function DataTable<T,>({
  columns,
  data,
  keyExtractor,
  loading = false,
  loadingMessage = 'Loading…',
  emptyMessage = 'No data found',
  emptySubMessage,
  onRowClick,
  className = '',
}: DataTableProps<T>) {
  const alignClass = (align?: 'left' | 'right' | 'center') => {
    if (align === 'right') return 'text-right';
    if (align === 'center') return 'text-center';
    return 'text-left';
  };

  // Base class strings
  const thBase = 'px-5 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wide whitespace-nowrap';
  const tdBase = 'px-5 py-4 text-sm text-slate-700 align-middle';

  return (
    <div className={`bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden ${className}`}>
      <div className="overflow-x-auto">
        <table className="min-w-full">
          {/* ── Header ── */}
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              {columns.map(col => (
                <th
                  key={col.id}
                  scope="col"
                  className={[
                    thBase,
                    alignClass(col.align),
                    col.className,
                    col.headerClassName,
                  ].filter(Boolean).join(' ')}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>

          {/* ── Body ── */}
          <tbody className="divide-y divide-slate-100">
            {/* Loading skeleton */}
            {loading ? (
              <tr>
                <td colSpan={columns.length} className="py-16 text-center">
                  <div className="flex flex-col items-center gap-3 text-slate-400">
                    <SpinnerIcon />
                    <span className="text-sm">{loadingMessage}</span>
                  </div>
                </td>
              </tr>
            ) : data.length === 0 ? (
              /* Empty state */
              <tr>
                <td colSpan={columns.length} className="py-16 text-center">
                  <div className="flex flex-col items-center gap-2">
                    <EmptyTableIcon />
                    <p className="text-sm font-medium text-slate-500 mt-1">{emptyMessage}</p>
                    {emptySubMessage && (
                      <p className="text-xs text-slate-400">{emptySubMessage}</p>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              /* Data rows */
              data.map(row => (
                <tr
                  key={keyExtractor(row)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={[
                    'transition-colors',
                    onRowClick
                      ? 'cursor-pointer hover:bg-indigo-50/40'
                      : 'hover:bg-slate-50/70',
                  ].join(' ')}
                >
                  {columns.map(col => (
                    <td
                      key={col.id}
                      className={[
                        tdBase,
                        alignClass(col.align),
                        col.className,
                        col.cellClassName,
                      ].filter(Boolean).join(' ')}
                    >
                      {col.cell(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default DataTable;
