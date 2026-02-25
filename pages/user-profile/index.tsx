import React, { useState } from 'react';
import type { UserProfile } from '../../types';
import { UserIcon } from '../../components/icons';
import { useAppContext } from '../../context/AppContext';

const UserProfilePage: React.FC = () => {
  const { userProfile: initialProfile, handleSaveUserProfile: onSave } = useAppContext();
  const [profile, setProfile] = useState<UserProfile>(initialProfile!);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setProfile(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(profile);
  };

  const baseInputStyles = "block w-full px-3 py-2 bg-slate-50 text-slate-900 border border-slate-300 rounded-md shadow-sm placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-secondary focus:border-secondary transition";

  return (
    <div className="p-6 md:p-10 min-h-full">
      <header className="mb-8 flex items-center">
        <div className="bg-primary/10 p-3 rounded-full mr-4">
            <UserIcon className="w-8 h-8 text-primary" />
        </div>
        <div>
            <h1 className="text-3xl font-bold text-slate-900">User Profile</h1>
            <p className="text-slate-600 mt-1">Manage your personal account settings.</p>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Personal Info */}
        <div className="lg:col-span-2 space-y-6">
            <div className="bg-white p-8 rounded-lg shadow-sm border border-slate-200">
                <h2 className="text-xl font-semibold text-slate-800 mb-6 border-b border-slate-100 pb-2">Personal Information</h2>
                <form onSubmit={handleSubmit} className="space-y-6">
                    <div>
                        <label className="block text-sm font-medium text-slate-700">Full Name</label>
                        <input type="text" name="full_name" value={profile.full_name} onChange={handleChange} className={baseInputStyles} required />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-slate-700">Email Address</label>
                        <input type="email" name="email" value={profile.email} onChange={handleChange} className={baseInputStyles} required />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-slate-700">Role</label>
                         <input type="text" value={profile.role} disabled className={`${baseInputStyles} bg-slate-100 text-slate-500 cursor-not-allowed`} />
                         <p className="mt-1 text-xs text-slate-500">Your role is managed by the organization administrator.</p>
                    </div>

                    <div className="pt-4 flex justify-end">
                        <button type="submit" className="px-6 py-2 bg-primary text-white font-semibold rounded-lg shadow-md hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary transition-colors duration-300">
                        Save Changes
                        </button>
                    </div>
                </form>
            </div>
        </div>

        {/* Security / Sidebar */}
        <div className="space-y-6">
             <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200">
                <h2 className="text-lg font-semibold text-slate-800 mb-4">Security</h2>
                <div className="space-y-4">
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Current Password</label>
                        <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className={baseInputStyles} />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">New Password</label>
                        <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className={baseInputStyles} />
                    </div>
                    <button
                        type="button"
                        onClick={() => { setCurrentPassword(''); setNewPassword(''); alert('Password updated (Simulated)'); }}
                        className="w-full px-4 py-2 bg-white border border-slate-300 text-slate-700 font-medium rounded-lg hover:bg-slate-50 transition-colors"
                    >
                        Update Password
                    </button>
                </div>
            </div>

            <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200">
                <h2 className="text-lg font-semibold text-red-600 mb-2">Danger Zone</h2>
                <p className="text-sm text-slate-600 mb-4">Permanently delete your account and remove access to your organization.</p>
                <button type="button" className="text-sm text-red-600 hover:text-red-800 font-medium underline">
                    Delete Account
                </button>
            </div>
        </div>
      </div>
    </div>
  );
};

export default UserProfilePage;
