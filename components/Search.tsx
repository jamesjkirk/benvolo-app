import React, { useState } from 'react';
import { mockGrants } from '../data/mockGrants';
import { SearchIcon } from './icons';
import GrantCard from './GrantCard';
import { useOrgContext } from '../context/OrgContext';

const Search: React.FC = () => {
  const { savedGrantIds, handleToggleSaveGrant: onToggleSave, activeOrgId } = useOrgContext();
  const [searchTerm, setSearchTerm] = useState('');
  const [category, setCategory] = useState('all');
  
  const categories = ['all', ...Array.from(new Set(mockGrants.map(g => g.category)))];

  const filteredGrants = mockGrants.filter(grant => {
    const matchesSearch = grant.title.toLowerCase().includes(searchTerm.toLowerCase()) || grant.description.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = category === 'all' || grant.category === category;
    return matchesSearch && matchesCategory;
  });

  return (
    <div className="p-6 md:p-10 min-h-full">
      <header className="mb-8">
        <h1 className="text-3xl font-bold text-slate-900">Search for Grants</h1>
        <p className="text-slate-600 mt-1">Explore thousands of funding opportunities.</p>
      </header>

      <div className="bg-white p-4 rounded-lg shadow-sm border border-slate-200 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2 relative">
            <input
              type="text"
              placeholder="Search by keyword, title..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-slate-50 text-slate-900 border border-slate-300 rounded-md focus:ring-2 focus:ring-secondary focus:border-secondary transition placeholder-slate-500"
              aria-label="Search grants"
            />
            <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
          </div>
          <div>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-4 py-2 bg-slate-50 text-slate-900 border border-slate-300 rounded-md focus:ring-2 focus:ring-secondary focus:border-secondary transition appearance-none"
              aria-label="Filter by category"
              style={{ backgroundImage: `url("data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3e%3cpath stroke='%236b7280' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='M6 8l4 4 4-4'/%3e%3c/svg%3e")`, backgroundPosition: 'right 0.5rem center', backgroundRepeat: 'no-repeat', backgroundSize: '1.5em 1.5em', paddingRight: '2.5rem' }}
            >
              {categories.map(cat => <option key={cat} value={cat}>{cat === 'all' ? 'All Categories' : cat}</option>)}
            </select>
          </div>
        </div>
      </div>
      
      <div className="space-y-4">
        {filteredGrants.map(grant => (
          <GrantCard
            key={grant.id}
            grant={grant}
            isSaved={savedGrantIds.includes(grant.id)}
            onToggleSave={() => onToggleSave(grant.id)}
            showCategory
            matchPending={!!activeOrgId}
          />
        ))}
        {filteredGrants.length === 0 && (
          <div className="text-center py-10 bg-white rounded-lg border border-slate-200">
            <h3 className="text-lg font-semibold text-slate-700">No Grants Found</h3>
            <p className="text-slate-500 mt-1">Try adjusting your search terms or category filter.</p>
          </div>
        )}
      </div>

    </div>
  );
};

export default Search;