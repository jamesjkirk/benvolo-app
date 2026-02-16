import React, { useState, useEffect } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { BenvoloLogo, GoogleIcon, DocumentIcon, LinkIcon } from './icons';

export const Auth: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSignUp, setIsSignUp] = useState(false);
  const [message, setMessage] = useState<{ text: string; type: 'error' | 'success' } | null>(null);
  const [currentOrigin, setCurrentOrigin] = useState('');
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  
  // New state for handling environment issues
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  const [isIframe, setIsIframe] = useState(false);
  const [isDynamicUrl, setIsDynamicUrl] = useState(false);

  const supabaseCallbackUrl = 'Configured via Supabase Dashboard';

  useEffect(() => {
    // Capture the current window URL
    const origin = window.location.origin;
    const hostname = window.location.hostname;
    
    setCurrentOrigin(origin);
    setIsIframe(window.self !== window.top);

    // Heuristic: If we are not on localhost and the hostname is long/complex, 
    // it's likely a dynamic cloud preview that changes often.
    if (!hostname.includes('localhost') && !hostname.includes('127.0.0.1')) {
      setIsDynamicUrl(true);
    }
  }, []);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setMessage(null);

    try {
      if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: email.split('@')[0] }, // Default name from email
          },
        });
        if (error) throw error;

        // Smart Handling:
        // If 'Confirm Email' is OFF in Supabase, data.session will exist immediately.
        // We don't need to show a message because App.tsx will detect the session and redirect.
        // If 'Confirm Email' is ON, data.session is null, so we tell them to check their inbox.
        if (data && data.session) {
           // Login successful, App.tsx will handle the view switch
        } else {
           setMessage({ text: 'Check your email for the confirmation link!', type: 'success' });
        }

      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
      }
    } catch (error: any) {
      setMessage({ text: error.message || 'An error occurred', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    try {
      setLoading(true);
      setAuthUrl(null); // Reset previous attempts
      
      const redirectUrl = window.location.origin;
      console.log("Attempting Google Sign-In.");
      console.log("Redirect URL:", redirectUrl);
      
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectUrl,
          skipBrowserRedirect: true, 
        }
      });
      
      if (error) throw error;
      
      if (data?.url) {
        setAuthUrl(data.url);
        if (!isIframe) {
           window.location.href = data.url;
        } else {
           setLoading(false); // Stop loading so they see the link
        }
      }
      
    } catch (error: any) {
      console.error("Google Login Error:", error);
      setMessage({ text: error.message || 'An error occurred with Google Login', type: 'error' });
      setLoading(false);
    }
  };

  // If Supabase is not configured via .env, we show a critical error
  if (!isSupabaseConfigured()) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-4">
        <div className="max-w-md w-full bg-white rounded-lg shadow-md p-8 border border-slate-200">
           <div className="flex justify-center mb-6">
              <BenvoloLogo className="h-10 w-auto" />
           </div>
           <h2 className="text-xl font-bold text-red-600 mb-4 text-center">Configuration Missing</h2>
           
           <p className="text-slate-600 mb-6 text-sm text-center">
             We couldn't detect your <code>.env</code> settings for Supabase. Please check your project configuration.
           </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4 py-12">
      <div className="max-w-md w-full bg-white rounded-lg shadow-md p-8 border border-slate-200">
        <div className="flex justify-center mb-6">
          <BenvoloLogo className="h-12 w-auto" />
        </div>
        <h2 className="text-2xl font-bold text-center text-slate-900 mb-2">
          {isSignUp ? 'Create your account' : 'Sign in to Benvolo'}
        </h2>
        <p className="text-center text-slate-600 mb-8">
          AI-powered grant discovery for your organization.
        </p>

        {message && (
          <div className={`p-4 mb-4 text-sm rounded-md ${message.type === 'success' ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-800'}`}>
            {message.text}
          </div>
        )}
        
        {/* Dynamic URL Warning */}
        {isDynamicUrl && (
           <div className="mb-6 p-4 bg-orange-50 border border-orange-200 rounded-md text-sm text-orange-900">
              <h3 className="font-bold flex items-center gap-2 mb-2">
                <span className="text-lg">⚠️</span> Dynamic Preview URL Detected
              </h3>
              <p className="mb-2">
                Your browser URL seems to change with every refresh/deployment. 
              </p>
              <p className="font-semibold mb-2">
                Google Sign-In will likely fail (Error 403) because the URL won't match your Cloud Console settings.
              </p>
              <p className="text-orange-800">
                <strong>Recommendation:</strong> Use the <strong>Email/Password</strong> form below to test the app now. To test Google Auth, please download the code and run locally (localhost).
              </p>
           </div>
        )}

        <form onSubmit={handleAuth} className="space-y-6">
          <div>
            <label className="block text-sm font-medium text-slate-700">Email address</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 block w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm text-slate-900 relative z-10"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 block w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm text-slate-900 relative z-10"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full flex justify-center py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-primary hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary disabled:opacity-50 transition-colors"
          >
            {loading && !authUrl ? 'Processing...' : (isSignUp ? 'Sign Up' : 'Sign In')}
          </button>
        </form>

        <div className="mt-6 text-center">
          <button
            onClick={() => { setIsSignUp(!isSignUp); setMessage(null); }}
            className="text-sm font-medium text-secondary hover:text-secondary/80 focus:outline-none"
          >
            {isSignUp ? 'Already have an account? Sign in' : "Don't have an account? Sign up"}
          </button>
        </div>

        <div className="relative my-8">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-slate-300" />
          </div>
          <div className="relative flex justify-center text-sm">
            <span className="px-2 bg-white text-slate-500">Or (if running locally)</span>
          </div>
        </div>

        {/* Google SSO Button or Generated Link */}
        {authUrl ? (
          <div className="mb-6 animate-fadeIn">
            <a
              href={authUrl}
              target="_blank"
              rel="noreferrer" 
              className="w-full flex justify-center items-center py-3 px-4 border border-transparent rounded-md shadow-sm text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 focus:outline-none ring-2 ring-offset-2 ring-blue-500"
            >
              <LinkIcon className="w-5 h-5 mr-3" />
              Click here to continue to Google
            </a>
            <p className="text-xs text-center text-slate-500 mt-2">Opens in a new tab to bypass preview restrictions.</p>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={loading}
            className="w-full flex justify-center items-center py-2 px-4 border border-slate-300 rounded-md shadow-sm text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-secondary transition-colors"
          >
            {loading ? (
              <span className="flex items-center">
                 <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-slate-700" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                 Preparing Sign In...
              </span>
            ) : (
              <>
                <GoogleIcon className="w-5 h-5 mr-3" />
                Sign in with Google
              </>
            )}
          </button>
        )}

        {/* Diagnostic / Help Toggle */}
        <div className="mt-8 border-t border-slate-200 pt-6">
          <button 
            onClick={() => setShowDiagnostics(!showDiagnostics)}
            className="w-full flex items-center justify-between text-sm text-slate-600 hover:text-primary font-medium focus:outline-none"
          >
            <span className="flex items-center">
               <DocumentIcon className="w-4 h-4 mr-2" />
               Configuration Help
            </span>
            <span>{showDiagnostics ? 'Hide' : 'Show'}</span>
          </button>

          {showDiagnostics && (
            <div className="mt-4 animate-fadeIn text-xs text-slate-500 break-all space-y-4">
               
               {/* Origin Check */}
               <div className="p-3 bg-blue-50 border border-blue-100 rounded">
                 <p className="font-bold text-blue-800 mb-1">Your Current Origin</p>
                 <code className="block p-1 bg-white border border-blue-100 rounded select-all mb-1">
                    {currentOrigin}
                 </code>
                 <p>This URL must be in your Google Cloud <strong>Authorized JavaScript origins</strong>.</p>
               </div>

               {/* Redirect URI Check */}
               <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                 <p className="font-bold text-slate-700 mb-1">Required Redirect URI</p>
                 <code className="block p-1 bg-white border border-slate-200 rounded select-all mb-1">
                    {supabaseCallbackUrl}
                 </code>
                 <p>This URL must be in your Google Cloud <strong>Authorized redirect URIs</strong>.</p>
               </div>

               <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                  <p className="mb-2"><strong>Database Setup:</strong> Copy contents of <code>supabase/schema.sql</code> to SQL Editor.</p>
               </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
