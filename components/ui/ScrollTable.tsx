import React from 'react';

interface ScrollTableProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Wraps a <table> in a horizontally-scrollable container with standard card styling.
 * Use this instead of a plain `overflow-hidden` div when the table may overflow on small screens.
 *
 * Usage:
 *   <ScrollTable>
 *     <table>...</table>
 *   </ScrollTable>
 */
const ScrollTable: React.FC<ScrollTableProps> = ({ children, className = '' }) => (
  <div className={`bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden ${className}`}>
    <div className="overflow-x-auto">
      {children}
    </div>
  </div>
);

export default ScrollTable;
