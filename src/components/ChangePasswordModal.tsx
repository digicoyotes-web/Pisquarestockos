import { useState } from 'react';
import { AlertCircle, Eye, EyeOff, KeyRound, Loader2, X } from 'lucide-react';
import {
  ApiAuthError,
  changeUserPassword,
  type AuthSessionResponse,
} from '../services/authClient';
import { validatePasswordRotation } from '../domain/authPolicy';

interface ChangePasswordModalProps {
  token: string;
  username: string;
  onClose: () => void;
  onRotated: (session: AuthSessionResponse) => void;
}

export function ChangePasswordModal({
  token,
  username,
  onClose,
  onRotated,
}: ChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const err = validatePasswordRotation(currentPassword, newPassword, confirmPassword);
    if (err) {
      setError(err);
      return;
    }

    setSubmitting(true);
    try {
      const updatedSession = await changeUserPassword(token, {
        currentPassword,
        newPassword,
      });
      onRotated(updatedSession);
    } catch (e2) {
      setError(e2 instanceof ApiAuthError ? e2.message : 'Unable to change password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Change User Password"
    >
      <div className="surface-card rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#ECEEF4] flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Change Password</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Account <span className="font-mono">{username}</span> · Renews 24-hour validity
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close change password modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-100 text-xs text-rose-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label htmlFor="modal-cur-pw" className="block text-xs font-medium text-slate-700 mb-1">
              Current Password
            </label>
            <input
              id="modal-cur-pw"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
            />
          </div>

          <div>
            <label htmlFor="modal-new-pw" className="block text-xs font-medium text-slate-700 mb-1">
              New Password
            </label>
            <div className="relative">
              <input
                id="modal-new-pw"
                type={showNew ? 'text' : 'password'}
                required
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min. 8 chars with letters & numbers"
                className="w-full pl-3.5 pr-10 py-2 text-sm border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                aria-label={showNew ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="modal-cfm-pw" className="block text-xs font-medium text-slate-700 mb-1">
              Confirm New Password
            </label>
            <input
              id="modal-cfm-pw"
              type={showNew ? 'text' : 'password'}
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#ECEEF4]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 transition-colors disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <KeyRound className="w-3.5 h-3.5" />
              )}
              Save New Password
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
