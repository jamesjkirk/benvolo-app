import React, { useState } from 'react';
import type { OrganizationProfile } from '../types';
import { mockGrants } from '../data/mockGrants';
import { SearchIcon, BookmarkIcon } from './icons';

interface SearchProps {
  profile: OrganizationProfile;
  savedGrantIds: string[];
  onToggleSave: (id: string) => void;
}

const Search: React.FC<SearchProps> = ({ profile, savedGrantIds, onToggleSave }) => {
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
        {filteredGrants.map(grant => {
          const isSaved = savedGrantIds.includes(grant.id);
          return (
            <div key={grant.id} className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 hover:shadow-md transition-shadow relative">
               <div className="flex justify-between items-start pr-10">
                <h3 className="text-lg font-bold text-primary">{grant.title}</h3>
              </div>
              
              <button
                onClick={() => onToggleSave(grant.id)}
                className={`absolute top-6 right-6 p-1 rounded-full hover:bg-slate-100 transition-colors focus:outline-none ${isSaved ? 'text-primary' : 'text-slate-300 hover:text-primary'}`}
                title={isSaved ? "Remove from Saved" : "Save Grant"}
              >
                <BookmarkIcon solid={isSaved} className="w-6 h-6" />
              </button>

              <p className="text-sm text-slate-500 mb-2">{grant.funder}</p>
              <p className="text-slate-700 text-sm mb-4">{grant.description}</p>
              <div className="flex justify-between items-center text-sm text-slate-600">
                <span className="font-medium">Amount: <span className="text-green-600 font-semibold">${grant.amount.toLocaleString()}</span></span>
                <span className="font-medium">Deadline: <span className="text-red-600 font-semibold">{new Date(grant.deadline).toLocaleDateString()}</span></span>
                <span className="font-medium bg-slate-100 text-slate-700 px-2 py-1 rounded-md">{grant.category}</span>
              </div>
            </div>
          );
        })}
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