import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import {
  ApiAuthError,
  changeUserPassword,
  loginWithCredentials,
  rotateUserCredentials,
  updateOwnerCredentials,
  type AuthSessionResponse,
  type AuthStatusResponse,
} from '../services/authClient';
import {
  generateSecurePassword,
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
}

type AuthMode = 'OWNER' | 'USER' | 'CREDENTIALS';
type CredentialTarget = 'OWNER' | 'USER';

function BrandCubeMark() {
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true" className="shrink-0">
      <path d="M16 3L27.5 9.5L16 16L4.5 9.5L16 3Z" fill="#818CF8" />
      <path d="M4.5 9.5L16 16V29L4.5 22.5V9.5Z" fill="#4F46E5" />
      <path d="M27.5 9.5L16 16V29L27.5 22.5V9.5Z" fill="#C7D2FE" />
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
}: AuthPortalProps) {
  const [authMode, setAuthMode] = useState<AuthMode>('OWNER');

  // Standard Sign-In state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // New Username & Password state (for updating Owner credentials or rotating User password)
  const [credTarget, setCredTarget] = useState<CredentialTarget>('OWNER');
  const [currentCredUsername, setCurrentCredUsername] = useState('');
  const [currentCredPassword, setCurrentCredPassword] = useState('');
  const [showCurrentCredPw, setShowCurrentCredPw] = useState(false);
  const [newCredUsername, setNewCredUsername] = useState('');
  const [newCredPassword, setNewCredPassword] = useState('');
  const [confirmCredPassword, setConfirmCredPassword] = useState('');
  const [showNewCredPw, setShowNewCredPw] = useState(true);

  // Forced 1-day rotation state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const switchMode = (next: AuthMode) => {
    setAuthMode(next);
    setError(null);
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

  const handleUpdateCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!currentCredUsername.trim() || !currentCredPassword) {
      setError('Enter your current username and password to verify your identity.');
      return;
    }

    if (credTarget === 'OWNER') {
      const userErr = validateUsername(newCredUsername);
      if (userErr) {
        setError(userErr);
        return;
      }
      const pwErr = validatePasswordStrength(newCredPassword);
      if (pwErr) {
        setError(pwErr);
        return;
      }
      if (newCredPassword !== confirmCredPassword) {
        setError('New password and confirmation do not match.');
        return;
      }

      setSubmitting(true);
      try {
        const session = await updateOwnerCredentials({
          currentUsername: currentCredUsername.trim(),
          currentPassword: currentCredPassword,
          newUsername: newCredUsername.trim(),
          newPassword: newCredPassword,
        });
        setCurrentCredPassword('');
        setNewCredPassword('');
        setConfirmCredPassword('');
        onAuthenticated(session);
      } catch (err) {
        setError(err instanceof ApiAuthError ? err.message : 'Could not update Owner login.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const rotationErr = validatePasswordRotation(
      currentCredPassword,
      newCredPassword,
      confirmCredPassword,
    );
    if (rotationErr) {
      setError(rotationErr);
      return;
    }

    setSubmitting(true);
    try {
      const session = await rotateUserCredentials({
        username: currentCredUsername.trim(),
        currentPassword: currentCredPassword,
        newPassword: newCredPassword,
      });
      setCurrentCredPassword('');
      setNewCredPassword('');
      setConfirmCredPassword('');
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof ApiAuthError ? err.message : 'Could not rotate user password.');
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

  // Mandatory 1-Day Password Rotation Gate for Users
  if (pendingRotation) {
    return (
      <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-white">
        <aside className="lg:col-span-5 bg-[#0F172A] text-white p-8 sm:p-12 lg:p-14 flex flex-col justify-between gap-10">
          <div className="space-y-8">
            <div className="flex items-center gap-3">
              <BrandCubeMark />
              <span className="font-display font-bold text-xl tracking-tight text-white">
                StockOS
              </span>
            </div>
            <div className="space-y-3">
              <p className="text-xs font-medium text-amber-300">
                24-Hour Security Rotation
              </p>
              <h2 className="font-display text-3xl font-bold tracking-tight text-white leading-tight">
                Update your staff password to resume operations
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed max-w-md">
                User passwords remain valid for strictly 24 hours. Setting a fresh password restarts
                your 1-day operational window immediately.
              </p>
            </div>
          </div>
          <p className="text-xs text-slate-400">Pi Square Innovations · StockOS Portal</p>
        </aside>

        <main className="lg:col-span-7 flex items-center justify-center p-6 sm:p-12 lg:p-16">
          <div className="w-full max-w-[420px] space-y-6">
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
                  Set a New User Password
                </h1>
                <p className="text-xs text-slate-500 mt-1">
                  {pendingRotation.reason === 'expired'
                    ? '24-hour password expired'
                    : 'Password rotation required'}{' '}
                  · <span className="font-mono text-slate-700">@{pendingRotation.user.username}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={onCancelRotation}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleRotatePassword} className="space-y-4">
              <div>
                <label
                  htmlFor="rot-current-pw"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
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
                  className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="rot-new-pw" className="block text-xs font-semibold text-slate-700">
                    New 24-Hour Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const generated = generateSecurePassword();
                      setNewPassword(generated);
                      setConfirmNewPassword(generated);
                      setShowNewPassword(true);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800 whitespace-nowrap"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Generate Strong
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="rot-new-pw"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min. 8 characters with letters & numbers"
                    className="w-full h-11 pl-3.5 pr-11 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-md"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="rot-confirm-pw"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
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
                  className="w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 px-4 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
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
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-white">
      {/* Left Architectural Brand Anchor (compact header on mobile, full sidebar on lg+) */}
      <aside className="lg:col-span-5 relative bg-[#0F172A] text-white px-6 py-6 sm:p-10 lg:p-14 flex flex-col justify-between gap-6 lg:gap-10 overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.045]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)',
            backgroundSize: '40px 40px',
          }}
        />

        <div className="relative space-y-4 lg:space-y-10">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <BrandCubeMark />
              <span className="font-display font-bold text-xl tracking-tight text-white">
                StockOS
              </span>
            </div>
            <span className="lg:hidden font-mono text-[11px] text-slate-400">Local Server Auth</span>
          </div>

          <div className="space-y-2 lg:space-y-4">
            <h2 className="font-display text-2xl lg:text-3xl xl:text-[38px] font-bold tracking-tight text-white leading-[1.12]">
              Branch Ordering &amp; Inventory Portal
            </h2>
            <p className="hidden sm:block text-sm lg:text-[15px] text-slate-300 leading-relaxed max-w-md">
              Sign in with your Owner or staff User credentials to manage centralized stock,
              branch replenishment orders, dispatch challans, and immutable audit ledgers.
            </p>
          </div>

          {/* Unboxed Architectural Policy Specification (Desktop) */}
          <div className="hidden lg:block space-y-5 pt-2 max-w-md">
            <div className="border-t border-white/10 pt-5 space-y-1.5">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
                <ShieldCheck className="w-4 h-4 text-indigo-400 shrink-0" />
                <span>Owner Account · Permanent Credentials</span>
              </div>
              <p className="text-[13px] text-slate-400 leading-relaxed">
                Permanent username and password that never expires, with full control across all
                branches, catalogue rules, ledgers, and staff logins.
              </p>
            </div>

            <div className="border-t border-white/10 pt-5 space-y-1.5">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
                <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                <span>User Accounts · 24-Hour Password Cycle</span>
              </div>
              <p className="text-[13px] text-slate-400 leading-relaxed">
                Staff passwords stay valid for strictly{' '}
                <strong className="text-slate-200 font-semibold">24 hours (1 day)</strong> and
                automatically require a fresh password on expiry.
              </p>
            </div>
          </div>
        </div>

        <footer className="hidden lg:flex relative border-t border-white/10 pt-5 items-center justify-between gap-4 text-xs text-slate-400">
          <span>Pi Square Innovations</span>
          <span className="font-mono text-slate-400">Local Server Auth</span>
        </footer>
      </aside>

      {/* Right Sign-In & Credential Update Workspace */}
      <main className="lg:col-span-7 bg-white flex items-start lg:items-center justify-center p-6 sm:p-12 lg:p-16">
        <div className="w-full max-w-[440px] space-y-6">
          <div className="space-y-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
                {authMode === 'CREDENTIALS' ? 'Set New Username & Password' : 'Sign in to StockOS'}
              </h1>
              <p className="text-sm text-slate-500 mt-1">
                {authMode === 'OWNER' && 'Enter your permanent Owner username and password.'}
                {authMode === 'USER' &&
                  (authStatus.userCount === 0
                    ? 'No staff User accounts exist yet. Sign in as Owner and open Team & Roles to generate staff logins.'
                    : 'Enter your staff username and 24-hour password.')}
                {authMode === 'CREDENTIALS' &&
                  'Verify your current login to set a new permanent Owner login or rotate a staff password.'}
              </p>
            </div>

            {/* Clean Underline / Tab Selector */}
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="grid grid-cols-3 border-b border-slate-200"
            >
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'OWNER'}
                onClick={() => switchMode('OWNER')}
                className={`py-2.5 px-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  authMode === 'OWNER'
                    ? 'border-indigo-600 text-indigo-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Owner Login
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'USER'}
                onClick={() => switchMode('USER')}
                className={`py-2.5 px-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  authMode === 'USER'
                    ? 'border-indigo-600 text-indigo-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                User Login
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'CREDENTIALS'}
                onClick={() => switchMode('CREDENTIALS')}
                className={`py-2.5 px-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  authMode === 'CREDENTIALS'
                    ? 'border-indigo-600 text-indigo-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                New Login
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {authMode !== 'CREDENTIALS' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label
                  htmlFor="login-username"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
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
                      authMode === 'OWNER'
                        ? 'Enter permanent owner username'
                        : 'Enter staff username'
                    }
                    className="w-full h-11 pl-10 pr-3.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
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
                    className="w-full h-11 pl-10 pr-11 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-md"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 px-4 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowRight className="w-4 h-4" />
                )}
                {authMode === 'OWNER' ? 'Sign In as Owner' : 'Sign In as User'}
              </button>

              <div className="pt-2 flex items-center justify-between text-xs text-slate-500 border-t border-slate-100">
                <span>Want a new username or password?</span>
                <button
                  type="button"
                  onClick={() => {
                    setCredTarget(authMode === 'USER' ? 'USER' : 'OWNER');
                    setCurrentCredUsername(username);
                    switchMode('CREDENTIALS');
                  }}
                  className="font-semibold text-indigo-600 hover:text-indigo-800 whitespace-nowrap"
                >
                  Update Credentials
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleUpdateCredentials} className="space-y-4">
              {/* Target Account Type Selector */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setCredTarget('OWNER');
                    setError(null);
                  }}
                  className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    credTarget === 'OWNER'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Owner Username &amp; Password
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCredTarget('USER');
                    setError(null);
                  }}
                  className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    credTarget === 'USER'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  User 24h Password
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="cred-cur-user"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Current Username
                  </label>
                  <input
                    id="cred-cur-user"
                    type="text"
                    required
                    value={currentCredUsername}
                    onChange={(e) => setCurrentCredUsername(e.target.value)}
                    placeholder={credTarget === 'OWNER' ? 'Current owner username' : 'Staff username'}
                    className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cred-cur-pw"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Current Password
                  </label>
                  <div className="relative">
                    <input
                      id="cred-cur-pw"
                      type={showCurrentCredPw ? 'text' : 'password'}
                      required
                      value={currentCredPassword}
                      onChange={(e) => setCurrentCredPassword(e.target.value)}
                      placeholder="Current password"
                      className="w-full h-10 pl-3 pr-9 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentCredPw((v) => !v)}
                      aria-label={showCurrentCredPw ? 'Hide current password' : 'Show current password'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 rounded"
                    >
                      {showCurrentCredPw ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4 space-y-3.5">
                {credTarget === 'OWNER' && (
                  <div>
                    <label
                      htmlFor="cred-new-user"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      New Permanent Owner Username
                    </label>
                    <input
                      id="cred-new-user"
                      type="text"
                      required
                      value={newCredUsername}
                      onChange={(e) => setNewCredUsername(e.target.value)}
                      placeholder="e.g. pisquare.owner"
                      className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15"
                    />
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="cred-new-pw"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      {credTarget === 'OWNER'
                        ? 'New Permanent Owner Password'
                        : 'New 24-Hour Password'}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const generated = generateSecurePassword();
                        setNewCredPassword(generated);
                        setConfirmCredPassword(generated);
                        setShowNewCredPw(true);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800 whitespace-nowrap"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Generate Strong
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="cred-new-pw"
                      type={showNewCredPw ? 'text' : 'password'}
                      required
                      value={newCredPassword}
                      onChange={(e) => setNewCredPassword(e.target.value)}
                      placeholder="Min. 8 chars with letters & numbers"
                      className="w-full h-10 pl-3 pr-10 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewCredPw((v) => !v)}
                      aria-label={showNewCredPw ? 'Hide new password' : 'Show new password'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 rounded"
                    >
                      {showNewCredPw ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="cred-confirm-pw"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Confirm New Password
                  </label>
                  <input
                    id="cred-confirm-pw"
                    type={showNewCredPw ? 'text' : 'password'}
                    required
                    value={confirmCredPassword}
                    onChange={(e) => setConfirmCredPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 px-4 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <KeyRound className="w-4 h-4" />
                )}
                {credTarget === 'OWNER'
                  ? 'Save New Owner Login & Sign In'
                  : 'Save New User Password & Sign In'}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
