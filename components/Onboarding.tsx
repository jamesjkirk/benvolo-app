import React, { useState } from 'react';
import { supabase } from '../lib/supabase';
import { BenvoloLogo } from './icons';
import { toast } from 'sonner';

interface OnboardingProps {
  userId: string;
  onComplete: () => void;
}

// Org type options — keep in sync with organizations.org_type CHECK constraint in schema.sql
const ORG_TYPE_OPTIONS = [
  { value: 'non-profit',           label: 'Non-Profit (501c3 / 501c4)' },
  { value: 'social-enterprise',    label: 'Social Enterprise / B-Corp' },
  { value: 'small-business',       label: 'Small Business' },
  { value: 'tech-startup',         label: 'Tech Startup (SBIR/STTR eligible)' },
  { value: 'biotech-life-sciences',label: 'Biotech / Life Sciences' },
  { value: 'research-institution', label: 'Research Institution / University' },
  { value: 'government-entity',    label: 'Government / Tribal Entity' },
  { value: 'other',                label: 'Other' },
] as const;

const Onboarding: React.FC<OnboardingProps> = ({ userId, onComplete }) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [loading, setLoading] = useState(false);

  // Step 1: About You + Your Org
  const [fullName, setFullName] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [orgName, setOrgName] = useState('');
  const [orgType, setOrgType] = useState('non-profit');
  const [orgSize, setOrgSize] = useState('');
  const [mission, setMission] = useState('');

  // Step 2: Project Data
  const [projectName, setProjectName] = useState('');
  const [projectDesc, setProjectDesc] = useState('');

  const handleOrgSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName || !orgName || !mission) {
      toast.error("Please fill in all required fields.");
      return;
    }
    setStep(2);
  };

  const handleFinalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectName || !projectDesc) {
      toast.error("Please describe your primary project.");
      return;
    }

    setLoading(true);
    const loadingToast = toast.loading("Setting up your workspace...");

    try {
      // 1. Create Organization (generate UUID client-side so we don't need
      //    .select() — the SELECT RLS policy would block the RETURNING clause
      //    since the user isn't linked to the org yet at this point)
      const orgId = crypto.randomUUID();
      const { error: orgError } = await supabase
        .from('organizations')
        .insert([{
          id: orgId,
          name: orgName,
          mission_statement: mission,
          org_type: orgType,
          enable_federal_compliance: false
        }]);

      if (orgError) throw orgError;

      // 2. Link User to Organization (Profile) + save name/title/size
      const { error: profileError } = await supabase
        .from('profiles')
        .update({
          organization_id: orgId,
          full_name: fullName.trim(),
          job_title: jobTitle.trim() || null,
          org_size: orgSize || null,
        })
        .eq('id', userId);

      if (profileError) throw profileError;

      // 3. Add to Organization Members (Junction Table) - Future proofing
      const { error: memberError } = await supabase
        .from('organization_members')
        .insert([{
            organization_id: orgId,
            user_id: userId,
            role: 'admin'
        }]);
        
      if (memberError) console.warn("Member junction warning:", memberError); // Non-blocking

      // 4. Create First Project
      const { error: projectError } = await supabase
        .from('projects')
        .insert([{
          organization_id: orgId,
          name: projectName,
          description: projectDesc,
          status: 'active'
        }]);

      if (projectError) throw projectError;

      toast.dismiss(loadingToast);
      toast.success("Welcome to Benvolo!");
      
      // Trigger App refresh
      onComplete();

    } catch (error: unknown) {
      toast.dismiss(loadingToast);
      const message = error instanceof Error ? error.message : "An error occurred during setup.";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex justify-center">
            <BenvoloLogo className="h-12 w-auto" />
        </div>
        <h2 className="mt-6 text-center text-3xl font-extrabold text-slate-900">
          {step === 1 ? "Let's set up your Organization" : "Create your first Project"}
        </h2>
        <p className="mt-2 text-center text-sm text-slate-600">
          {step === 1 
            ? "Benvolo needs to understand who you are to find the best grants." 
            : "Grants are usually awarded for specific initiatives. Tell us what you're working on."}
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-4 shadow sm:rounded-lg sm:px-10 border border-slate-200">

          {/* Step indicator */}
          <div className="flex items-center justify-center mb-6 space-x-2">
            <div className={`h-2 rounded-full transition-all ${step === 1 ? 'w-8 bg-primary' : 'w-4 bg-primary opacity-40'}`} />
            <div className={`h-2 rounded-full transition-all ${step === 2 ? 'w-8 bg-primary' : 'w-4 bg-slate-300'}`} />
          </div>

          {step === 1 ? (
            <form className="space-y-5" onSubmit={handleOrgSubmit}>

              {/* — About You — */}
              <div className="space-y-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">About You</p>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-medium text-slate-700">
                      Full Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Jane Smith"
                      className="mt-1 appearance-none block w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm placeholder-slate-400 focus:outline-none focus:ring-secondary focus:border-secondary sm:text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700">Job Title</label>
                    <input
                      type="text"
                      value={jobTitle}
                      onChange={(e) => setJobTitle(e.target.value)}
                      placeholder="Grants Manager"
                      className="mt-1 appearance-none block w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm placeholder-slate-400 focus:outline-none focus:ring-secondary focus:border-secondary sm:text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* — About Your Organization — */}
              <div className="space-y-4 pt-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Your Organization</p>

                <div>
                  <label className="block text-sm font-medium text-slate-700">
                    Organization Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    className="mt-1 appearance-none block w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm placeholder-slate-400 focus:outline-none focus:ring-secondary focus:border-secondary sm:text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-medium text-slate-700">Organization Type</label>
                    <select
                      value={orgType}
                      onChange={(e) => setOrgType(e.target.value)}
                      className="mt-1 block w-full pl-3 pr-10 py-2 text-base border border-slate-300 focus:outline-none focus:ring-secondary focus:border-secondary sm:text-sm rounded-md"
                    >
                      {ORG_TYPE_OPTIONS.map(({ value, label }) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700">Team Size</label>
                    <select
                      value={orgSize}
                      onChange={(e) => setOrgSize(e.target.value)}
                      className="mt-1 block w-full pl-3 pr-10 py-2 text-base border border-slate-300 focus:outline-none focus:ring-secondary focus:border-secondary sm:text-sm rounded-md"
                    >
                      <option value="">Select…</option>
                      <option value="1">Just me</option>
                      <option value="2-10">2–10</option>
                      <option value="11-50">11–50</option>
                      <option value="51-200">51–200</option>
                      <option value="201+">201+</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700">
                    Mission Statement <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={mission}
                    onChange={(e) => setMission(e.target.value)}
                    placeholder="e.g. To alleviate hunger in the downtown metro area..."
                    className="mt-1 appearance-none block w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm placeholder-slate-400 focus:outline-none focus:ring-secondary focus:border-secondary sm:text-sm"
                  />
                  <p className="mt-1 text-xs text-slate-500">The AI uses this to match you with relevant funders.</p>
                </div>
              </div>

              <div className="pt-1">
                <button
                  type="submit"
                  className="w-full flex justify-center py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-primary hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary transition-colors"
                >
                  Next: Define Your First Project →
                </button>
              </div>
            </form>
          ) : (
             <form className="space-y-6" onSubmit={handleFinalSubmit}>
              <div>
                <label className="block text-sm font-medium text-slate-700">Project / Initiative Name</label>
                <div className="mt-1">
                  <input
                    type="text"
                    required
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    placeholder="e.g. 2025 Community Garden"
                    className="appearance-none block w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm placeholder-slate-400 focus:outline-none focus:ring-secondary focus:border-secondary sm:text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">Project Description</label>
                <div className="mt-1">
                  <textarea
                    required
                    rows={4}
                    value={projectDesc}
                    onChange={(e) => setProjectDesc(e.target.value)}
                    placeholder="Describe what this funding will specifically support..."
                    className="appearance-none block w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm placeholder-slate-400 focus:outline-none focus:ring-secondary focus:border-secondary sm:text-sm"
                  />
                </div>
              </div>

              <div className="flex space-x-3">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="w-1/3 flex justify-center py-2 px-4 border border-slate-300 rounded-md shadow-sm text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-secondary"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-2/3 flex justify-center py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-primary hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary transition-colors disabled:opacity-70"
                >
                  {loading ? "Finishing Up..." : "Complete Setup"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default Onboarding;
