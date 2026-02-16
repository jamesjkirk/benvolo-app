import React from 'react';
import { mockGrants } from '../data/mockGrants';
import { BookmarkIcon } from './icons';

interface SavedGrantsProps {
  savedGrantIds: string[];
  onToggleSave: (id: string) => void;
}

const SavedGrants: React.FC<SavedGrantsProps> = ({ savedGrantIds, onToggleSave }) => {
  // In a real app, you might fetch these by ID from an API.
  // Here we filter the mock list.
  const savedGrants = mockGrants.filter(grant => savedGrantIds.includes(grant.id));

  return (
    <div className="p-6 md:p-10 min-h-full">
      <header className="mb-8">
        <h1 className="text-3xl font-bold text-slate-900">Saved Grants</h1>
        <p className="text-slate-600 mt-1">Review and manage your shortlisted opportunities.</p>
      </header>

      {savedGrants.length === 0 ? (
        <div className="text-center py-12 bg-white rounded-lg border border-slate-200">
          <BookmarkIcon className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-lg font-semibold text-slate-700">No Saved Grants Yet</h3>
          <p className="text-slate-500 mt-1 max-w-sm mx-auto">
            Browse the search page or dashboard to find grants and click the bookmark icon to save them here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {savedGrants.map(grant => (
            <div key={grant.id} className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 hover:shadow-md transition-shadow relative">
              <div className="flex justify-between items-start pr-10">
                <div>
                  <h3 className="text-lg font-bold text-primary">{grant.title}</h3>
                  <p className="text-sm text-slate-500 mb-2">{grant.funder}</p>
                </div>
              </div>
              
              <button
                onClick={() => onToggleSave(grant.id)}
                className="absolute top-6 right-6 text-primary hover:text-primary-hover focus:outline-none transition-colors"
                title="Remove from Saved"
              >
                 <BookmarkIcon solid={true} className="w-6 h-6" />
              </button>

              <p className="text-slate-700 text-sm mb-4">{grant.description}</p>
              
              <div className="flex justify-between items-center text-sm text-slate-600 pt-2 border-t border-slate-100 mt-2">
                <span className="font-medium">Amount: <span className="text-green-600 font-semibold">${grant.amount.toLocaleString()}</span></span>
                <span className="font-medium">Deadline: <span className="text-red-600 font-semibold">{new Date(grant.deadline).toLocaleDateString()}</span></span>
                <span className="font-medium bg-slate-100 text-slate-700 px-2 py-1 rounded-md">{grant.category}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default SavedGrants;