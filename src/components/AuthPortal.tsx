import { useState } from 'react';
import {
  AlertCircle,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import {
  ApiAuthError,
  changeUserPassword,
  loginWithCredentials,
  setupOwnerAccount,
  type AuthSessionResponse,
  type AuthStatusResponse,
} from '../services/authClient';
import {
  validatePasswordRotation,
  validatePasswordStrength,
  validateUsername,
  type AuthAccountSummary,
} from '../domain/authPolicy';

interface AuthPortalProps {
  authStatus: AuthStatusResponse;
  pendingRotation: {
    token: string;
    user: AuthAccountSummary;
    reason?: 'expired' | 'forced';
  } | null;
  onAuthenticated: (session: AuthSessionResponse) => void;
  onCancelRotation: () => void;
  onRefreshStatus: () => Promise<void>;
}

function BrandCubeMark() {
  return (
    <svg width="34" height="34" viewBox="0 0 32 32" fill="none" aria-hidden="true" className="shrink-0">
      <path d="M16 3L27.5 9.5L16 16L4.5 9.5L16 3Z" fill="#7C7BFF" />
      <path d="M4.5 9.5L16 16V29L4.5 22.5V9.5Z" fill="#5B5CE6" />
      <path d="M27.5 9.5L16 16V29L27.5 22.5V9.5Z" fill="#A5A6FF" />
      <path d="M16 16L16 29" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1" />
      <path d="M4.5 9.5L16 16L27.5 9.5" stroke="#FFFFFF" strokeOpacity="0.5" strokeWidth="1" />
      <path d="M21.5 16.5L21.5 25.5" stroke="#FFFFFF" strokeOpacity="0.4" strokeWidth="1.2" />
    </svg>
  );
}

export function AuthPortal({
  authStatus,
  pendingRotation,
  onAuthenticated,
  onCancelRotation,
  onRefreshStatus,
}: AuthPortalProps) {
  // Login & Owner Setup state
  const [loginTab, setLoginTab] = useState<'OWNER' | 'USER'>('OWNER');
  const [forceLoginMode, setForceLoginMode] = useState(false);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);
  const [ownerName, setOwnerName] = useState('Aarav Sharma');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Forced 1-day rotation state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSetupOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const userErr = validateUsername(username);
    if (userErr) {
      setError(userErr);
      return;
    }
    const pwErr = validatePasswordStrength(password);
    if (pwErr) {
      setError(pwErr);
      return;
    }
    if (password !== confirmPassword) {
      setError('Permanent password and confirmation do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const session = await setupOwnerAccount({
        name: ownerName.trim() || 'Workspace Owner',
        username: username.trim(),
        password,
      });
      onAuthenticated(session);
    } catch (err) {
      if (err instanceof ApiAuthError && err.status === 409) {
        setForceLoginMode(true);
        setLoginTab('OWNER');
        setError(null);
        setInfoBanner(
          'Permanent Owner credentials are already configured. Sign in below using your Owner username and password.',
        );
        void onRefreshStatus();
      } else {
        setError(err instanceof ApiAuthError ? err.message : 'Unable to complete owner setup.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError('Enter both your username and password.');
      return;
    }

    setSubmitting(true);
    try {
      const session = await loginWithCredentials({
        username: username.trim(),
        password,
      });
      setPassword('');
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof ApiAuthError ? err.message : 'Unable to sign in right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRotatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingRotation) return;
    setError(null);

    const validationErr = validatePasswordRotation(currentPassword, newPassword, confirmNewPassword);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    setSubmitting(true);
    try {
      const session = await changeUserPassword(pendingRotation.token, {
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof ApiAuthError ? err.message : 'Could not update password.');
    } finally {
      setSubmitting(false);
    }
  };

  // Mode C: Mandatory 1-Day Password Rotation Gate for Users
  if (pendingRotation) {
    return (
      <div className="min-h-screen bg-[#F5F6FA] flex items-center justify-center p-5">
        <div className="w-full max-w-md surface-card rounded-2xl p-7 sm:p-8 space-y-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <BrandCubeMark />
              <span className="font-display font-bold text-lg text-slate-900">StockOS</span>
            </div>
            <button
              type="button"
              onClick={onCancelRotation}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>

          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-1.5">
              <Clock className="w-3.5 h-3.5" />
              {pendingRotation.reason === 'expired'
                ? '24-Hour Password Expired'
                : 'Password Rotation Required'}
            </div>
            <h1 className="font-display text-xl font-bold text-slate-900 tracking-tight">
              Set a New User Password
            </h1>
            <p className="text-xs text-slate-500 leading-relaxed">
              Signed in as <strong className="text-slate-800">{pendingRotation.user.name}</strong> (
              <span className="font-mono">{pendingRotation.user.username}</span>). Standard user
              passwords expire every 24 hours and must be changed to a new password to continue.
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-100 text-xs text-rose-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleRotatePassword} className="space-y-4">
            <div>
              <label
                htmlFor="rot-current-pw"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Current Password
              </label>
              <input
                id="rot-current-pw"
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter your expiring password"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
              />
            </div>

            <div>
              <label
                htmlFor="rot-new-pw"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                New Password
              </label>
              <div className="relative">
                <input
                  id="rot-new-pw"
                  type={showNewPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min. 8 characters with letters & numbers"
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="rot-confirm-pw"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Confirm New Password
              </label>
              <input
                id="rot-confirm-pw"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 transition-colors inline-flex items-center justify-center gap-2 shadow-[0_2px_8px_rgba(79,70,229,0.25)] disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <KeyRound className="w-4 h-4" />
              )}
              Update Password &amp; Continue
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Mode A: First-Run Permanent Owner Setup OR Mode B: Owner & User Login
  const isFirstRunSetup = !authStatus.ownerConfigured && !forceLoginMode;

  return (
    <div className="min-h-screen bg-[#F5F6FA] flex items-center justify-center p-5">
      <div className="w-full max-w-[920px] grid grid-cols-1 lg:grid-cols-12 surface-card rounded-2xl overflow-hidden shadow-[0_18px_50px_-24px_rgba(15,23,42,0.12)]">
        {/* Left Informational Column */}
        <div className="lg:col-span-5 bg-[#FAFAFD] border-b lg:border-b-0 lg:border-r border-[#ECEEF4] p-7 sm:p-8 flex flex-col justify-between gap-8">
          <div className="space-y-6">
            <div className="flex items-center gap-2.5">
              <BrandCubeMark />
              <span className="font-display font-bold text-xl tracking-tight text-slate-900">
                StockOS
              </span>
            </div>

            <div className="space-y-2.5">
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                {isFirstRunSetup
                  ? 'Configure Permanent Owner Access'
                  : 'Branch Ordering & Inventory Portal'}
              </h2>
              <p className="text-[13px] text-slate-500 leading-relaxed">
                {isFirstRunSetup
                  ? 'Set your permanent Owner username and password once to lock down workspace administration and start creating staff accounts.'
                  : 'Sign in with your Owner or User credentials to access centralized stock, branch replenishment orders, and audit ledgers.'}
              </p>
            </div>

            <div className="space-y-3.5 pt-2">
              <div className="bg-white border border-[#ECEEF4] rounded-xl p-4 space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                  <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>Owner Account</span>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Permanent username and password that never expires. Full control over branches,
                  catalogue, stock ledger, and staff accounts.
                </p>
              </div>

              <div className="bg-white border border-[#ECEEF4] rounded-xl p-4 space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                  <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>User Accounts · 1-Day Rotation</span>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Staff passwords stay valid for strictly{' '}
                  <strong className="text-slate-700">24 hours (1 day)</strong> and automatically
                  require a fresh password once expired.
                </p>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-400">
            Pi Square Innovations · Local Server Authentication
          </p>
        </div>

        {/* Right Form Column */}
        <div className="lg:col-span-7 bg-white p-7 sm:p-9 flex flex-col justify-center">
          {isFirstRunSetup ? (
            <form onSubmit={handleSetupOwner} className="space-y-5">
              <div>
                <h1 className="font-display text-xl font-bold text-slate-900 tracking-tight">
                  Create Permanent Owner Login
                </h1>
                <p className="text-xs text-slate-500 mt-1">
                  This one-time setup locks automatically after the permanent Owner account is saved.
                </p>
              </div>

              {error && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-100 text-xs text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="setup-owner-name"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Owner Full Name
                  </label>
                  <input
                    id="setup-owner-name"
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="e.g. Aarav Sharma"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                  />
                </div>

                <div>
                  <label
                    htmlFor="setup-owner-username"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Permanent Owner Username
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="setup-owner-username"
                      type="text"
                      autoComplete="username"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="e.g. owner"
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="setup-owner-password"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Permanent Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="setup-owner-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min. 8 characters with letters & numbers"
                      className="w-full pl-10 pr-10 py-2.5 text-sm bg-white border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="setup-owner-confirm"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Confirm Permanent Password
                  </label>
                  <input
                    id="setup-owner-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter permanent password"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 transition-colors inline-flex items-center justify-center gap-2 shadow-[0_2px_8px_rgba(79,70,229,0.25)] disabled:opacity-60"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
                Save Permanent Owner Login
              </button>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setForceLoginMode(true);
                    setError(null);
                    void onRefreshStatus();
                  }}
                  className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
                >
                  Already configured Owner credentials? Go to Sign In
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-5">
              <div className="space-y-3">
                <h1 className="font-display text-xl font-bold text-slate-900 tracking-tight">
                  Sign in to StockOS
                </h1>

                {/* Interactive Segmented Owner / User Sign-In Mode Selector */}
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#F5F6FA] border border-[#ECEEF4] rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginTab('OWNER');
                      setError(null);
                    }}
                    className={`py-2 px-3 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                      loginTab === 'OWNER'
                        ? 'bg-white text-slate-900 shadow-xs border border-[#E7E9F2]'
                        : 'text-slate-500 hover:text-slate-800 border border-transparent'
                    }`}
                  >
                    Owner Login
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginTab('USER');
                      setError(null);
                    }}
                    className={`py-2 px-3 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                      loginTab === 'USER'
                        ? 'bg-white text-slate-900 shadow-xs border border-[#E7E9F2]'
                        : 'text-slate-500 hover:text-slate-800 border border-transparent'
                    }`}
                  >
                    User Login
                  </button>
                </div>

                <p className="text-xs text-slate-500">
                  {loginTab === 'OWNER'
                    ? authStatus.envOwnerManaged
                      ? 'Owner credentials are active from your configured environment secrets. Enter your permanent Owner username and password.'
                      : 'Sign in with your permanent Owner username and password.'
                    : authStatus.userCount === 0
                    ? 'No staff User accounts exist yet. Sign in on the Owner Login tab and open Team & Roles to generate staff logins.'
                    : 'Sign in with your assigned staff username. Passwords must be updated every 24 hours.'}
                </p>
              </div>

              {infoBanner && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-indigo-50 border border-indigo-100 text-xs text-indigo-800">
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-indigo-600" />
                  <span>{infoBanner}</span>
                </div>
              )}

              {error && (
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-100 text-xs text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="login-username"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Username
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-username"
                      type="text"
                      autoComplete="username"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={
                        loginTab === 'OWNER' ? 'Enter permanent owner username' : 'Enter staff username'
                      }
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-10 pr-10 py-2.5 text-sm bg-white border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 transition-colors inline-flex items-center justify-center gap-2 shadow-[0_2px_8px_rgba(79,70,229,0.25)] disabled:opacity-60"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {loginTab === 'OWNER' ? 'Sign In as Owner' : 'Sign In as User'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
