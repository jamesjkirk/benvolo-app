import React, { useState } from 'react';
import { supabase } from '../lib/supabase';
import { BenvoloLogo } from './icons';
import { toast } from 'sonner';

interface OnboardingProps {
  userId: string;
  onComplete: () => void;
}

const Onboarding: React.FC<OnboardingProps> = ({ userId, onComplete }) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [loading, setLoading] = useState(false);
  
  // Step 1: Org Data
  const [orgName, setOrgName] = useState('');
  const [mission, setMission] = useState('');
  const [orgType, setOrgType] = useState('non-profit');

  // Step 2: Project Data
  const [projectName, setProjectName] = useState('');
  const [projectDesc, setProjectDesc] = useState('');

  const handleOrgSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgName || !mission) {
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

      // 2. Link User to Organization (Profile)
      const { error: profileError } = await supabase
        .from('profiles')
        .update({ organization_id: orgId })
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

    } catch (error: any) {
      toast.dismiss(loadingToast);
      toast.error(error.message || "An error occurred during setup.");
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
          
          {step === 1 ? (
            <form className="space-y-6" onSubmit={handleOrgSubmit}>
              <div>
                <label className="block text-sm font-medium text-slate-700">Organization Name</label>
                <div className="mt-1">
                  <input
                    type="text"
                    required
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    className="appearance-none block w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm placeholder-slate-400 focus:outline-none focus:ring-secondary focus:border-secondary sm:text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">Mission Statement</label>
                <div className="mt-1">
                  <textarea
                    required
                    rows={4}
                    value={mission}
                    onChange={(e) => setMission(e.target.value)}
                    placeholder="e.g. To alleviate hunger in the downtown metro area..."
                    className="appearance-none block w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm placeholder-slate-400 focus:outline-none focus:ring-secondary focus:border-secondary sm:text-sm"
                  />
                </div>
                <p className="mt-1 text-xs text-slate-500">The AI uses this to match you with funders.</p>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">Organization Type</label>
                <select
                  value={orgType}
                  onChange={(e) => setOrgType(e.target.value)}
                  className="mt-1 block w-full pl-3 pr-10 py-2 text-base border-slate-300 focus:outline-none focus:ring-secondary focus:border-secondary sm:text-sm rounded-md"
                >
                  <option value="non-profit">Non-Profit (501c3)</option>
                  <option value="small-business">Small Business</option>
                  <option value="research-institution">Research Institution</option>
                  <option value="other">Other</option>
                </select>
              </div>

              <div>
                <button
                  type="submit"
                  className="w-full flex justify-center py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-primary hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary transition-colors"
                >
                  Next: Define Project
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
