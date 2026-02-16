import React, { useState, useEffect } from 'react';
import type { OrganizationProfile, Grant } from '../types';
import { geminiService, DraftingConfig } from '../services/geminiService';
import { XIcon, UploadIcon, DocumentIcon, LinkIcon } from './icons';
import { FEDERAL_COMPLIANCE_LIST_2025 } from '../data/complianceList';

interface GrantDraftingModalProps {
  isOpen: boolean;
  onClose: () => void;
  grant: Grant;
  profile: OrganizationProfile;
}

const GrantDraftingModal: React.FC<GrantDraftingModalProps> = ({ isOpen, onClose, grant, profile }) => {
  const [question, setQuestion] = useState('Describe your organization\u2019s capacity to execute this project.');
  const [generatedText, setGeneratedText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [showConfig, setShowConfig] = useState(false);

  // File State
  const [files, setFiles] = useState<File[]>([]);

  // URL State
  const [urls, setUrls] = useState<string[]>([]);
  const [urlInput, setUrlInput] = useState('');

  // Local Configuration State (Defaults to Profile Settings)
  const [config, setConfig] = useState<DraftingConfig>({
    use_federal_compliance: profile.enable_federal_compliance || false,
    custom_avoid_list: profile.custom_avoid_keywords || []
  });

  // Reset config when modal opens or profile changes
  useEffect(() => {
    if (isOpen) {
      setConfig({
        use_federal_compliance: profile.enable_federal_compliance || false,
        custom_avoid_list: profile.custom_avoid_keywords || []
      });
      setGeneratedText('');
      setFiles([]);
      setUrls([]);
      setUrlInput('');
    }
  }, [isOpen, profile]);

  if (!isOpen) return null;

  const handleGenerate = async () => {
    setIsGenerating(true);
    try {
      const text = await geminiService.generateApplicationText(profile, grant, question, config, files, urls);
      setGeneratedText(text);
    } catch (error) {
      console.error(error);
      setGeneratedText("Error generating draft. Please try again.");
    } finally {
      setIsGenerating(false);
    }
  };

  const toggleFederalCompliance = () => {
    setConfig(prev => ({ ...prev, use_federal_compliance: !prev.use_federal_compliance }));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const newFiles = Array.from(e.target.files).filter((file: File) => file.type === 'application/pdf');
      if (newFiles.length !== e.target.files.length) {
        alert('Some files were ignored. Only PDF files are supported.');
      }
      setFiles(prev => [...prev, ...newFiles]);
    }
  };

  const removeFile = (index: number) => {
    setFiles(prev => prev.filter((_, i) => i !== index));
  };

  const handleAddUrl = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (urlInput.trim()) {
      setUrls(prev => [...prev, urlInput.trim()]);
      setUrlInput('');
    }
  };

  const removeUrl = (index: number) => {
    setUrls(prev => prev.filter((_, i) => i !== index));
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto" aria-labelledby="modal-title" role="dialog" aria-modal="true">
      <div className="flex items-end justify-center min-h-screen pt-4 px-4 pb-20 text-center sm:block sm:p-0">
        {/* Background overlay */}
        <div className="fixed inset-0 bg-slate-500 bg-opacity-75 transition-opacity" aria-hidden="true" onClick={onClose}></div>

        <span className="hidden sm:inline-block sm:align-middle sm:h-screen" aria-hidden="true">&#8203;</span>

        <div className="inline-block align-bottom bg-white rounded-lg text-left overflow-hidden shadow-xl transform transition-all sm:my-8 sm:align-middle sm:max-w-3xl sm:w-full">
          <div className="bg-white px-4 pt-5 pb-4 sm:p-6 sm:pb-4">
            <div className="flex justify-between items-start mb-4">
              <div>
                <h3 className="text-lg leading-6 font-medium text-slate-900" id="modal-title">
                  Draft Application Response
                </h3>
                <p className="text-sm text-slate-500 mt-1">
                  Drafting for: <span className="font-semibold">{grant.title}</span> ({grant.funder})
                </p>
              </div>
              <button onClick={onClose} className="text-slate-400 hover:text-slate-500 focus:outline-none">
                <XIcon className="h-6 w-6" />
              </button>
            </div>

            {/* Main Workbench Area */}
            <div className="space-y-4">

               {/* 1. Context / RFP Upload (Files + URLs) */}
               <div>
                 <label className="block text-sm font-medium text-slate-700 mb-1">RFP Context (Documents & URLs)</label>
                 <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* File Upload Zone */}
                    <div className="flex flex-col">
                         <div className="flex-1 flex justify-center px-4 pt-5 pb-6 border-2 border-slate-300 border-dashed rounded-md hover:bg-slate-50 transition-colors cursor-pointer relative">
                             <div className="space-y-1 text-center">
                                <UploadIcon className="mx-auto h-10 w-10 text-slate-400" />
                                <div className="flex text-xs text-slate-600 justify-center">
                                  <label htmlFor="file-upload" className="relative cursor-pointer bg-white rounded-md font-medium text-secondary hover:text-secondary focus-within:outline-none">
                                    <span>Upload PDFs</span>
                                    <input id="file-upload" name="file-upload" type="file" className="sr-only" accept=".pdf" multiple onChange={handleFileChange} />
                                  </label>
                                </div>
                                <p className="text-[10px] text-slate-500">PDFs up to 10MB</p>
                              </div>
                         </div>
                    </div>

                    {/* URL Input Zone */}
                    <div className="flex flex-col">
                        <div className="flex space-x-2 mb-2">
                             <input
                                type="url"
                                placeholder="https://example.com/guidelines"
                                className="flex-1 px-3 py-2 border border-slate-300 rounded-md text-sm focus:ring-secondary focus:border-secondary"
                                value={urlInput}
                                onChange={(e) => setUrlInput(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && handleAddUrl(e)}
                             />
                             <button
                                type="button"
                                onClick={handleAddUrl}
                                className="px-3 py-2 bg-slate-100 text-slate-600 rounded-md hover:bg-slate-200 text-sm font-medium"
                             >
                                Add
                             </button>
                        </div>
                        <p className="text-xs text-slate-500">Add URLs to guidelines or criteria.</p>
                    </div>
                 </div>

                 {/* Attached Items List */}
                 {(files.length > 0 || urls.length > 0) && (
                     <div className="mt-3 space-y-2 bg-slate-50 p-3 rounded-md border border-slate-100">
                        {files.map((file, idx) => (
                           <div key={idx} className="flex justify-between items-center text-sm bg-white p-2 rounded border border-slate-200">
                               <div className="flex items-center truncate">
                                   <DocumentIcon className="w-4 h-4 text-blue-500 mr-2 flex-shrink-0" />
                                   <span className="truncate text-slate-700">{file.name}</span>
                               </div>
                               <button onClick={() => removeFile(idx)} className="text-slate-400 hover:text-red-500 ml-2">
                                   <XIcon className="w-4 h-4" />
                               </button>
                           </div>
                        ))}
                        {urls.map((url, idx) => (
                           <div key={idx} className="flex justify-between items-center text-sm bg-white p-2 rounded border border-slate-200">
                               <div className="flex items-center truncate">
                                   <LinkIcon className="w-4 h-4 text-green-500 mr-2 flex-shrink-0" />
                                   <span className="truncate text-slate-700">{url}</span>
                               </div>
                               <button onClick={() => removeUrl(idx)} className="text-slate-400 hover:text-red-500 ml-2">
                                   <XIcon className="w-4 h-4" />
                               </button>
                           </div>
                        ))}
                     </div>
                 )}
               </div>

              {/* 2. The Question */}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Grant Question / Prompt</label>
                <input
                  type="text"
                  className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:ring-primary focus:border-primary"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="e.g. Please describe your target demographic."
                />
              </div>

              {/* 3. Configuration Toggle */}
              <div className="bg-slate-50 border border-slate-200 rounded-md overflow-hidden">
                <button
                  onClick={() => setShowConfig(!showConfig)}
                  className="w-full flex justify-between items-center px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors"
                >
                  <span>
                    AI Sensitivity & Compliance Settings
                    {config.use_federal_compliance ?
                      <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-red-100 text-red-800">Federal Filter Active</span> :
                      <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-green-100 text-green-800">Standard Mode</span>
                    }
                  </span>
                  <span className="text-xs text-slate-500">{showConfig ? 'Hide' : 'Edit'}</span>
                </button>

                {showConfig && (
                  <div className="p-4 space-y-4">
                    <div className="flex items-start">
                      <div className="flex items-center h-5">
                        <input
                          id="draft-federal-compliance"
                          name="draft-federal-compliance"
                          type="checkbox"
                          checked={config.use_federal_compliance}
                          onChange={toggleFederalCompliance}
                          className="focus:ring-primary h-4 w-4 text-primary border-slate-300 rounded"
                        />
                      </div>
                      <div className="ml-3 text-sm">
                        <label htmlFor="draft-federal-compliance" className="font-medium text-slate-900">Enforce 2025 Federal Compliance</label>
                        <p className="text-slate-500">
                          When enabled, AI will actively replace terms like "Equity" and "Advocacy" with neutral alternatives.
                          <br/>
                          <span className="italic text-xs">Recommended for NSF/Federal grants. Disable for private foundations.</span>
                        </p>
                        {config.use_federal_compliance && (
                             <div className="mt-2 text-xs text-slate-500 bg-white p-2 border rounded">
                                 <strong>Active Filters:</strong> {FEDERAL_COMPLIANCE_LIST_2025.slice(0, 5).map(i => i.term).join(", ")}... (+{FEDERAL_COMPLIANCE_LIST_2025.length - 5} more)
                             </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* 4. Output Area */}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">AI Draft</label>
                <div className="relative">
                   <textarea
                    rows={8}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:ring-primary focus:border-primary font-mono text-sm"
                    value={generatedText}
                    onChange={(e) => setGeneratedText(e.target.value)}
                    placeholder="Generated draft will appear here..."
                  />
                  {isGenerating && (
                    <div className="absolute inset-0 bg-white bg-opacity-70 flex items-center justify-center">
                         <div className="flex flex-col items-center">
                            <svg className="animate-spin h-8 w-8 text-primary mb-2" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg>
                            <span className="text-sm font-medium text-slate-700">Reading Context & Writing draft...</span>
                         </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-slate-50 px-4 py-3 sm:px-6 sm:flex sm:flex-row-reverse">
            <button
              type="button"
              className="w-full inline-flex justify-center rounded-md border border-transparent shadow-sm px-4 py-2 bg-primary text-base font-medium text-white hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary sm:ml-3 sm:w-auto sm:text-sm disabled:opacity-50"
              onClick={handleGenerate}
              disabled={isGenerating || !question}
            >
              {generatedText ? 'Regenerate Draft' : 'Generate Draft'}
            </button>
            <button
              type="button"
              className="mt-3 w-full inline-flex justify-center rounded-md border border-slate-300 shadow-sm px-4 py-2 bg-white text-base font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 sm:mt-0 sm:ml-3 sm:w-auto sm:text-sm"
              onClick={onClose}
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default GrantDraftingModal;
