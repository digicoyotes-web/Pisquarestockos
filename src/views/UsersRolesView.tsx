import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { UserRole, WorkspaceState, WorkspaceUser } from '../domain/types';
import { getPermissions, ROLE_PERMISSION_MATRIX } from '../domain/permissions';
import {
  evaluatePasswordStatus,
  generateSecurePassword,
  suggestUsernameFromName,
  validatePasswordStrength,
  validateUsername,
  type AuthAccountSummary,
} from '../domain/authPolicy';
import { makeId } from '../domain/inventoryEngine';
import {
  ApiAuthError,
  createLoginUser,
  deleteLoginUser,
  expireLoginUserPassword,
  fetchAuthUsers,
  resetLoginUserPassword,
  toggleLoginUserActive,
  updateOwnerCredentials,
  type AuthSessionResponse,
} from '../services/authClient';

interface Props {
  state: WorkspaceState;
  currentUser: WorkspaceUser;
  authToken: string;
  isOwnerAccount: boolean;
  onUpdateState: (next: WorkspaceState, toast: string) => void;
  onOwnerSessionUpdated: (session: AuthSessionResponse) => void;
  onNotify: (text: string, tone?: 'success' | 'info' | 'warning') => void;
}

interface IssuedCredentialNotice {
  name: string;
  username: string;
  password: string;
  roleLabel: string;
  isPermanent?: boolean;
  forceChangeOnFirstLogin: boolean;
}

const ROLES_ORDER: UserRole[] = [
  'SUPER_ADMIN',
  'MAIN_BRANCH_MANAGER',
  'SUB_BRANCH_MANAGER',
  'BRANCH_STOREKEEPER',
  'AUDITOR',
];

const ASSIGNABLE_USER_ROLES: UserRole[] = [
  'MAIN_BRANCH_MANAGER',
  'SUB_BRANCH_MANAGER',
  'BRANCH_STOREKEEPER',
  'AUDITOR',
];

const STAFF_PRESETS: Array<{
  name: string;
  username: string;
  email: string;
  role: UserRole;
  branchId: string;
}> = [
  {
    name: 'Meera Deshmukh',
    username: 'meera.west',
    email: 'meera.d@pisquare-ops.in',
    role: 'SUB_BRANCH_MANAGER',
    branchId: 'br-west',
  },
  {
    name: 'Rajesh Kulkarni',
    username: 'rajesh.central',
    email: 'rajesh.k@pisquare-ops.in',
    role: 'MAIN_BRANCH_MANAGER',
    branchId: 'br-main',
  },
  {
    name: 'Suresh Patil',
    username: 'suresh.store',
    email: 'suresh.p@pisquare-ops.in',
    role: 'BRANCH_STOREKEEPER',
    branchId: 'br-west',
  },
  {
    name: 'Vikramjit Gill',
    username: 'vikramjit.north',
    email: 'vikramjit.g@pisquare-ops.in',
    role: 'SUB_BRANCH_MANAGER',
    branchId: 'br-north',
  },
  {
    name: 'Kavita Iyer',
    username: 'kavita.audit',
    email: 'kavita.i@pisquare-ops.in',
    role: 'AUDITOR',
    branchId: 'ALL',
  },
];

const MATRIX_CAPABILITIES: Array<{
  label: string;
  key: keyof typeof ROLE_PERMISSION_MATRIX.SUPER_ADMIN;
}> = [
  { label: 'Branch & Location Masters', key: 'canManageBranches' },
  { label: 'Product Catalogue & Reorder Rules', key: 'canManageCatalogue' },
  { label: 'Create Replenishment Orders', key: 'canCreateOrders' },
  { label: 'Review, Approve / Reject Orders', key: 'canApproveOrders' },
  { label: 'Pick, Pack & Dispatch Challan', key: 'canPickPackDispatch' },
  { label: 'Record Physical Goods Receipt', key: 'canRecordReceipt' },
  { label: 'Confirm Final Branch Receipt', key: 'canConfirmReceipt' },
  { label: 'Central Stock Inward & Adjustments', key: 'canAdjustCentralStock' },
  { label: 'Linked Ledger Reversals', key: 'canReverseLedger' },
  { label: 'Export Reports & Audit Trail', key: 'canViewAuditLogs' },
];

export function UsersRolesView({
  state,
  currentUser,
  authToken,
  isOwnerAccount,
  onUpdateState,
  onOwnerSessionUpdated,
  onNotify,
}: Props) {
  const perms = getPermissions(currentUser.role);
  const [ownerAccount, setOwnerAccount] = useState<AuthAccountSummary | null>(null);
  const [loginUsers, setLoginUsers] = useState<AuthAccountSummary[]>([]);
  const [loading, setLoading] = useState(isOwnerAccount);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Ephemeral one-time issued credentials banner (never stored in plaintext)
  const [issuedNotice, setIssuedNotice] = useState<IssuedCredentialNotice | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);

  // Create User Login modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showCreatePw, setShowCreatePw] = useState(true);
  const [role, setRole] = useState<UserRole>('SUB_BRANCH_MANAGER');
  const [branchId, setBranchId] = useState<string>('br-west');
  const [forceFirstChange, setForceFirstChange] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Reset Password modal state
  const [resetTarget, setResetTarget] = useState<AuthAccountSummary | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [showResetPw, setShowResetPw] = useState(true);
  const [resetForceChange, setResetForceChange] = useState(true);
  const [resetError, setResetError] = useState<string | null>(null);

  // Update Permanent Owner Username & Password modal state
  const [ownerEditOpen, setOwnerEditOpen] = useState(false);
  const [ownerCurrentPw, setOwnerCurrentPw] = useState('');
  const [ownerNewUsername, setOwnerNewUsername] = useState('');
  const [ownerNewPw, setOwnerNewPw] = useState('');
  const [ownerConfirmPw, setOwnerConfirmPw] = useState('');
  const [showOwnerNewPw, setShowOwnerNewPw] = useState(true);
  const [ownerEditError, setOwnerEditError] = useState<string | null>(null);

  const branchById = new Map(state.branches.map((b) => [b.id, b]));

  const loadAccounts = useCallback(async () => {
    if (!isOwnerAccount) return;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchAuthUsers(authToken);
      setOwnerAccount(res.owner);
      setLoginUsers(res.users);
    } catch (err) {
      setLoadError(err instanceof ApiAuthError ? err.message : 'Unable to load login accounts.');
    } finally {
      setLoading(false);
    }
  }, [authToken, isOwnerAccount]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const defaultSubBranchId =
    state.branches.find((b) => b.type === 'SUB_BRANCH' && b.active)?.id ?? 'br-west';

  const openBlankCreateModal = () => {
    setFormError(null);
    setName('');
    setUsername('');
    setUsernameTouched(false);
    setEmail('');
    setPassword(generateSecurePassword());
    setShowCreatePw(true);
    setRole('SUB_BRANCH_MANAGER');
    setBranchId(defaultSubBranchId);
    setForceFirstChange(false);
    setCreateOpen(true);
  };

  const openGeneratedStaffModal = () => {
    const existing = new Set(loginUsers.map((u) => u.username.toLowerCase()));
    const nextPreset = STAFF_PRESETS.find((p) => !existing.has(p.username));

    setFormError(null);
    if (nextPreset) {
      setName(nextPreset.name);
      setUsername(nextPreset.username);
      setUsernameTouched(true);
      setEmail(nextPreset.email);
      setRole(nextPreset.role);
      const presetBranchActive = state.branches.some(
        (b) => b.id === nextPreset.branchId && b.active,
      );
      setBranchId(
        nextPreset.branchId === 'ALL' || !presetBranchActive
          ? defaultSubBranchId
          : nextPreset.branchId,
      );
    } else {
      const idx = loginUsers.length + 1;
      setName(`Branch Operator ${idx}`);
      setUsername(`staff.user${idx}`);
      setUsernameTouched(true);
      setEmail(`staff.user${idx}@pisquare-ops.in`);
      setRole('SUB_BRANCH_MANAGER');
      setBranchId(defaultSubBranchId);
    }
    setPassword(generateSecurePassword());
    setShowCreatePw(true);
    setForceFirstChange(false);
    setCreateOpen(true);
  };

  const handleCopyIssued = async () => {
    if (!issuedNotice) return;
    const text = `StockOS User Login\nUsername: ${issuedNotice.username}\n24-Hour Password: ${issuedNotice.password}\nRole: ${issuedNotice.roleLabel}`;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedNotice(true);
      window.setTimeout(() => setCopiedNotice(false), 2000);
    } else {
      onNotify('Select and copy the username and password directly from the banner.', 'info');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const userErr = validateUsername(username);
    if (userErr) {
      setFormError(userErr);
      return;
    }
    const pwErr = validatePasswordStrength(password);
    if (pwErr) {
      setFormError(pwErr);
      return;
    }
    if (name.trim().length < 2) {
      setFormError('Enter the user’s full name.');
      return;
    }

    const assignedBranch =
      role === 'AUDITOR'
        ? 'ALL'
        : role === 'MAIN_BRANCH_MANAGER'
        ? state.branches.find((b) => b.type === 'MAIN_BRANCH')?.id ?? 'br-main'
        : branchId;

    const issuedPw = password;
    setSubmitting(true);
    try {
      const { user } = await createLoginUser(authToken, {
        name: name.trim(),
        username: username.trim(),
        email: email.trim() || `${username.trim().toLowerCase()}@pisquare-ops.in`,
        role,
        branchId: assignedBranch,
        password: issuedPw,
        forcePasswordChange: forceFirstChange,
      });

      setLoginUsers((prev) => [...prev, user]);
      setIssuedNotice({
        name: user.name,
        username: user.username,
        password: issuedPw,
        roleLabel: ROLE_PERMISSION_MATRIX[user.role].label,
        forceChangeOnFirstLogin: forceFirstChange,
      });
      setCopiedNotice(false);

      const directoryEntry: WorkspaceUser = {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        branchId: user.branchId,
        active: true,
      };

      onUpdateState(
        {
          ...state,
          users: [...state.users, directoryEntry],
          auditLogs: [
            {
              id: makeId('aud'),
              actorName: currentUser.name,
              actorRole: currentUser.role,
              action: 'USER_LOGIN_CREATED',
              entityType: 'User',
              entityRef: user.username,
              details: `Created user login "${user.username}" (${ROLE_PERMISSION_MATRIX[user.role].label}) with 1-day password rotation policy.`,
              createdAt: new Date().toISOString(),
            },
            ...state.auditLogs,
          ],
        },
        `Created user login "${user.username}". Password expires in 24 hours.`,
      );

      setName('');
      setUsername('');
      setEmail('');
      setPassword('');
      setForceFirstChange(false);
      setCreateOpen(false);
    } catch (err) {
      setFormError(err instanceof ApiAuthError ? err.message : 'Unable to create user account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);
    const pwErr = validatePasswordStrength(resetPassword);
    if (pwErr) {
      setResetError(pwErr);
      return;
    }
    const issuedPw = resetPassword;
    setSubmitting(true);
    try {
      const { user } = await resetLoginUserPassword(
        authToken,
        resetTarget.id,
        issuedPw,
        resetForceChange,
      );
      setLoginUsers((prev) => prev.map((u) => (u.id === user.id ? user : u)));
      setIssuedNotice({
        name: user.name,
        username: user.username,
        password: issuedPw,
        roleLabel: ROLE_PERMISSION_MATRIX[user.role].label,
        forceChangeOnFirstLogin: resetForceChange,
      });
      setCopiedNotice(false);
      onNotify(`Password reset for "${user.username}".`, 'success');
      setResetTarget(null);
      setResetPassword('');
    } catch (err) {
      setResetError(err instanceof ApiAuthError ? err.message : 'Unable to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExpireNow = async (target: AuthAccountSummary) => {
    try {
      const { user } = await expireLoginUserPassword(authToken, target.id);
      setLoginUsers((prev) => prev.map((u) => (u.id === user.id ? user : u)));
      onNotify(
        `Expired password for "${user.username}". They must set a new password on next login.`,
        'info',
      );
    } catch (err) {
      onNotify(
        err instanceof ApiAuthError ? err.message : 'Could not expire user password.',
        'warning',
      );
    }
  };

  const handleToggleActive = async (target: AuthAccountSummary) => {
    try {
      const { user } = await toggleLoginUserActive(authToken, target.id, !target.active);
      setLoginUsers((prev) => prev.map((u) => (u.id === user.id ? user : u)));
      onNotify(`${user.username} is now ${user.active ? 'active' : 'suspended'}.`, 'info');
    } catch (err) {
      onNotify(
        err instanceof ApiAuthError ? err.message : 'Could not update account status.',
        'warning',
      );
    }
  };

  const handleDeleteUser = async (target: AuthAccountSummary) => {
    try {
      await deleteLoginUser(authToken, target.id);
      setLoginUsers((prev) => prev.filter((u) => u.id !== target.id));
      onNotify(`Removed login account "${target.username}".`, 'info');
    } catch (err) {
      onNotify(
        err instanceof ApiAuthError ? err.message : 'Could not remove user account.',
        'warning',
      );
    }
  };

  const openOwnerEditModal = () => {
    const suggestedOwnerUser = (ownerAccount?.username ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9._@-]+/g, '.')
      .replace(/^\.+|\.+$/g, '');
    setOwnerCurrentPw('');
    setOwnerNewUsername(suggestedOwnerUser || 'pisquare.owner');
    setOwnerNewPw(generateSecurePassword());
    setOwnerConfirmPw('');
    setShowOwnerNewPw(true);
    setOwnerEditError(null);
    setOwnerEditOpen(true);
  };

  const handleSaveOwnerCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setOwnerEditError(null);

    if (!ownerCurrentPw) {
      setOwnerEditError('Enter your current Owner password to verify this change.');
      return;
    }
    const userErr = validateUsername(ownerNewUsername);
    if (userErr) {
      setOwnerEditError(userErr);
      return;
    }
    const pwErr = validatePasswordStrength(ownerNewPw);
    if (pwErr) {
      setOwnerEditError(pwErr);
      return;
    }
    if (ownerNewPw !== ownerConfirmPw) {
      setOwnerEditError('New password and confirmation do not match.');
      return;
    }

    const issuedPw = ownerNewPw;
    setSubmitting(true);
    try {
      const session = await updateOwnerCredentials(
        {
          currentPassword: ownerCurrentPw,
          newUsername: ownerNewUsername.trim(),
          newPassword: issuedPw,
        },
        authToken,
      );
      setOwnerAccount(session.user);
      onOwnerSessionUpdated(session);
      setIssuedNotice({
        name: session.user.name,
        username: session.user.username,
        password: issuedPw,
        roleLabel: 'Owner · Permanent',
        isPermanent: true,
        forceChangeOnFirstLogin: false,
      });
      setCopiedNotice(false);
      setOwnerEditOpen(false);
      setOwnerCurrentPw('');
      setOwnerNewPw('');
      setOwnerConfirmPw('');
      onNotify(`Updated permanent Owner login to "@${session.user.username}".`, 'success');
    } catch (err) {
      setOwnerEditError(
        err instanceof ApiAuthError ? err.message : 'Unable to update Owner credentials.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Team Logins, Roles &amp; Password Policy
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Owner holds permanent credentials; all staff User accounts rotate passwords every 24
            hours (1 day).
          </p>
        </div>
        {isOwnerAccount && perms.canManageUsers && (
          <div className="flex items-center gap-2.5 flex-wrap shrink-0">
            <button
              type="button"
              onClick={openGeneratedStaffModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-indigo-700 bg-white border border-indigo-200 rounded-xl hover:bg-indigo-50 transition-colors whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              Generate Staff Login
            </button>
            <button
              type="button"
              onClick={openBlankCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 transition-colors whitespace-nowrap shadow-[0_2px_6px_rgba(79,70,229,0.22)]"
            >
              <Plus className="w-4 h-4" />
              Add User Login
            </button>
          </div>
        )}
      </div>

      {/* One-Time Copyable Issued Credentials Card */}
      {issuedNotice && (
        <section className="surface-card rounded-2xl p-5 border-indigo-200 bg-indigo-50/45 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-indigo-900">
              <KeyRound className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>
                {issuedNotice.isPermanent
                  ? `Updated Permanent Owner Login (${issuedNotice.name})`
                  : `Issued 24-Hour Login for ${issuedNotice.name} (${issuedNotice.roleLabel})`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-700">
              <span>
                Username:{' '}
                <strong className="font-mono text-slate-900 select-all">
                  {issuedNotice.username}
                </strong>
              </span>
              <span>
                Password:{' '}
                <strong className="font-mono text-slate-900 select-all">
                  {issuedNotice.password}
                </strong>
              </span>
              <span className="text-slate-500">
                {issuedNotice.isPermanent
                  ? 'Permanent · Never expires'
                  : issuedNotice.forceChangeOnFirstLogin
                  ? 'Must change on first login · 24h cycle'
                  : 'Valid for 24 hours (1 day)'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Share or store these credentials now—for security, the password is only hashed on the
              server and cannot be viewed again after dismissing this banner.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyIssued()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 transition-colors whitespace-nowrap"
            >
              {copiedNotice ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedNotice ? 'Copied' : 'Copy Login'}
            </button>
            <button
              type="button"
              onClick={() => setIssuedNotice(null)}
              aria-label="Dismiss issued credentials"
              className="p-2 text-slate-500 hover:text-slate-800 hover:bg-white rounded-xl transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Owner & User Login Accounts Table */}
      <section className="surface-card rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#F0F1F6] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-slate-900">
              Active Login Accounts &amp; Rotation Status
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Server-verified accounts with scrypt password hashing and 24-hour user expiry
            </p>
          </div>
          {isOwnerAccount && (
            <button
              type="button"
              onClick={() => void loadAccounts()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-[#E7E9F2] rounded-xl hover:bg-slate-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          )}
        </div>

        {loadError && (
          <div className="mx-6 my-4 flex items-center gap-2 p-3 rounded-xl bg-rose-50 border border-rose-100 text-xs text-rose-700">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#ECEEF4] bg-[#FAFAFD] text-xs font-medium text-slate-500">
                <th className="py-3 pl-6 pr-4">Account &amp; Username</th>
                <th className="py-3 px-4">Type &amp; Role</th>
                <th className="py-3 px-4">Branch Scope</th>
                <th className="py-3 px-4">Password Policy</th>
                <th className="py-3 px-4">Status</th>
                {isOwnerAccount && <th className="py-3 pl-4 pr-6 text-right">Controls</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F1F6] text-xs">
              {ownerAccount && (
                <tr className="bg-indigo-50/25">
                  <td className="py-3.5 pl-6 pr-4">
                    <p className="font-semibold text-slate-900 text-[13px]">{ownerAccount.name}</p>
                    <p className="text-slate-500 font-mono mt-0.5">@{ownerAccount.username}</p>
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-100 font-semibold">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Owner
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-slate-600">All Branches (Org-Wide)</td>
                  <td className="py-3.5 px-4">
                    <span className="inline-flex items-center gap-1.5 font-medium text-indigo-700">
                      Permanent · Never expires
                    </span>
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-100 font-medium">
                      Active
                    </span>
                  </td>
                  {isOwnerAccount && (
                    <td className="py-3.5 pl-4 pr-6 text-right">
                      <button
                        type="button"
                        onClick={openOwnerEditModal}
                        className="px-2.5 py-1 text-[11px] font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors whitespace-nowrap"
                      >
                        New Username &amp; Password
                      </button>
                    </td>
                  )}
                </tr>
              )}

              {loginUsers.map((u) => {
                const br = u.branchId === 'ALL' ? null : branchById.get(u.branchId);
                const pwStatus = evaluatePasswordStatus(u);
                return (
                  <tr key={u.id} className="hover:bg-[#FAFBFD]">
                    <td className="py-3.5 pl-6 pr-4">
                      <p className="font-semibold text-slate-900 text-[13px]">{u.name}</p>
                      <p className="text-slate-500 font-mono mt-0.5">
                        @{u.username} · {u.email}
                      </p>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-slate-800">
                        {ROLE_PERMISSION_MATRIX[u.role].label}
                      </p>
                      <p className="text-[11px] text-slate-400">User · 24h Rotation</p>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600">
                      {u.branchId === 'ALL'
                        ? 'All Branches (Org-Wide)'
                        : `${br?.name ?? u.branchId} (${br?.code ?? ''})`}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border font-medium whitespace-nowrap ${
                          pwStatus.mustChange
                            ? 'bg-amber-50 text-amber-700 border-amber-100'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-100'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        {pwStatus.label}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-md border font-medium ${
                          u.active
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-100'
                            : 'bg-slate-100 text-slate-500 border-slate-200'
                        }`}
                      >
                        {u.active ? 'Active' : 'Suspended'}
                      </span>
                    </td>
                    {isOwnerAccount && (
                      <td className="py-3.5 pl-4 pr-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(u);
                              setResetPassword(generateSecurePassword());
                              setShowResetPw(true);
                              setResetForceChange(true);
                              setResetError(null);
                            }}
                            className="px-2.5 py-1 text-[11px] font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors"
                          >
                            Reset Password
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleExpireNow(u)}
                            title="Force 1-day expiry immediately so user must rotate password on next login"
                            className="px-2.5 py-1 text-[11px] font-medium text-amber-700 bg-amber-50 hover:bg-amber-100 rounded-lg transition-colors"
                          >
                            Expire Now
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(u)}
                            className="px-2.5 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                          >
                            {u.active ? 'Suspend' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteUser(u)}
                            aria-label={`Delete ${u.username}`}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}

              {!loading && loginUsers.length === 0 && (
                <tr>
                  <td
                    colSpan={isOwnerAccount ? 6 : 5}
                    className="py-9 px-6 text-center text-xs text-slate-500"
                  >
                    <p>No staff User logins created yet.</p>
                    {isOwnerAccount && (
                      <button
                        type="button"
                        onClick={openGeneratedStaffModal}
                        className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-xl transition-colors"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Generate First Staff User Login
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Permission Matrix */}
      <section className="surface-card rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#F0F1F6]">
          <h2 className="text-[15px] font-semibold text-slate-900">
            Module &amp; Action Permission Matrix
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Enforced at both UI navigation and server-side API authorization layer
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#ECEEF4] bg-[#FAFAFD] text-slate-500">
                <th className="py-3 pl-6 pr-4 font-medium">Module Action</th>
                {ROLES_ORDER.map((r) => (
                  <th key={r} className="py-3 px-3 font-medium text-center whitespace-nowrap">
                    {ROLE_PERMISSION_MATRIX[r].shortLabel}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F1F6]">
              {MATRIX_CAPABILITIES.map((cap) => (
                <tr key={cap.label} className="hover:bg-[#FAFBFD]">
                  <td className="py-2.5 pl-6 pr-4 font-medium text-slate-800">{cap.label}</td>
                  {ROLES_ORDER.map((r) => {
                    const allowed = Boolean(ROLE_PERMISSION_MATRIX[r][cap.key]);
                    return (
                      <td key={r} className="py-2.5 px-3 text-center font-mono">
                        <span
                          className={allowed ? 'text-emerald-700 font-semibold' : 'text-slate-300'}
                        >
                          {allowed ? 'Allow' : '—'}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Create User Login Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create User Login"
        >
          <div className="surface-card rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#ECEEF4]">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Create User Login</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Password automatically expires after 1 day (24 hours)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close user modal"
                className="p-1.5 text-slate-400 hover:text-slate-800 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="p-6 space-y-4">
              {formError && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-100 text-xs text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label htmlFor="usr-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name
                </label>
                <input
                  id="usr-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => {
                    const val = e.target.value;
                    setName(val);
                    if (!usernameTouched) {
                      setUsername(suggestUsernameFromName(val));
                    }
                  }}
                  placeholder="e.g. Meera Deshmukh"
                  className="w-full px-3.5 py-2 text-sm border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="usr-username"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Login Username
                  </label>
                  <input
                    id="usr-username"
                    type="text"
                    required
                    value={username}
                    onChange={(e) => {
                      setUsernameTouched(true);
                      setUsername(e.target.value);
                    }}
                    placeholder="e.g. meera.west"
                    className="w-full px-3.5 py-2 text-sm font-mono border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                  />
                </div>
                <div>
                  <label
                    htmlFor="usr-email"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Work Email
                  </label>
                  <input
                    id="usr-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="meera@pisquare-ops.in"
                    className="w-full px-3.5 py-2 text-sm border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="usr-password" className="block text-xs font-medium text-slate-700">
                    Initial 24-Hour Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setPassword(generateSecurePassword());
                      setShowCreatePw(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Generate New
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="usr-password"
                    type={showCreatePw ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min. 8 chars with letters & numbers"
                    className="w-full pl-3.5 pr-10 py-2 text-sm font-mono border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCreatePw((v) => !v)}
                    aria-label={showCreatePw ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showCreatePw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="usr-role" className="block text-xs font-medium text-slate-700 mb-1">
                    Role
                  </label>
                  <select
                    id="usr-role"
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 text-sm border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                  >
                    {ASSIGNABLE_USER_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_PERMISSION_MATRIX[r].label}
                      </option>
                    ))}
                  </select>
                </div>

                {(role === 'SUB_BRANCH_MANAGER' || role === 'BRANCH_STOREKEEPER') && (
                  <div>
                    <label
                      htmlFor="usr-branch"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Assigned Sub-Branch
                    </label>
                    <select
                      id="usr-branch"
                      value={branchId}
                      onChange={(e) => setBranchId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                    >
                      {state.branches
                        .filter((b) => b.type === 'SUB_BRANCH' && b.active)
                        .map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} ({b.code})
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 pt-1">
                <input
                  type="checkbox"
                  checked={forceFirstChange}
                  onChange={(e) => setForceFirstChange(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Require password change immediately on first login
              </label>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-[#ECEEF4]">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 transition-colors disabled:opacity-60"
                >
                  {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  Create User Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Owner Reset User Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Reset User Password"
        >
          <div className="surface-card rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#ECEEF4]">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Reset User Password</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {resetTarget.name} (<span className="font-mono">@{resetTarget.username}</span>)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                aria-label="Close reset password modal"
                className="p-1.5 text-slate-400 hover:text-slate-800 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleResetPassword} className="p-6 space-y-4">
              {resetError && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-100 text-xs text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{resetError}</span>
                </div>
              )}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="reset-new-pw"
                    className="block text-xs font-medium text-slate-700"
                  >
                    New Temporary Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetPassword(generateSecurePassword());
                      setShowResetPw(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Generate New
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="reset-new-pw"
                    type={showResetPw ? 'text' : 'password'}
                    required
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    placeholder="Min. 8 chars with letters & numbers"
                    className="w-full pl-3.5 pr-10 py-2 text-sm font-mono border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPw((v) => !v)}
                    aria-label={showResetPw ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showResetPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={resetForceChange}
                  onChange={(e) => setResetForceChange(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Require user to pick a new password on next sign-in
              </label>
              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#ECEEF4]">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 disabled:opacity-60"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="w-3.5 h-3.5" />
                  )}
                  Save Temporary Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Update Permanent Owner Username & Password Modal */}
      {ownerEditOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Update Owner Login"
        >
          <div className="surface-card rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#ECEEF4]">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  New Owner Username &amp; Password
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Updates your permanent Owner credentials immediately
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOwnerEditOpen(false)}
                aria-label="Close owner credentials modal"
                className="p-1.5 text-slate-400 hover:text-slate-800 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveOwnerCredentials} className="p-6 space-y-4">
              {ownerEditError && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-100 text-xs text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{ownerEditError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="owner-cur-pw"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Current Owner Password
                </label>
                <input
                  id="owner-cur-pw"
                  type="password"
                  required
                  value={ownerCurrentPw}
                  onChange={(e) => setOwnerCurrentPw(e.target.value)}
                  placeholder="Enter your current Owner password"
                  className="w-full px-3.5 py-2 text-sm border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                />
              </div>

              <div>
                <label
                  htmlFor="owner-new-user"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  New Permanent Username
                </label>
                <input
                  id="owner-new-user"
                  type="text"
                  required
                  value={ownerNewUsername}
                  onChange={(e) => setOwnerNewUsername(e.target.value)}
                  placeholder="e.g. pisquare.owner"
                  className="w-full px-3.5 py-2 text-sm font-mono border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="owner-new-pw"
                    className="block text-xs font-medium text-slate-700"
                  >
                    New Permanent Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const generated = generateSecurePassword();
                      setOwnerNewPw(generated);
                      setOwnerConfirmPw(generated);
                      setShowOwnerNewPw(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Generate New
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="owner-new-pw"
                    type={showOwnerNewPw ? 'text' : 'password'}
                    required
                    value={ownerNewPw}
                    onChange={(e) => setOwnerNewPw(e.target.value)}
                    placeholder="Min. 8 chars with letters & numbers"
                    className="w-full pl-3.5 pr-10 py-2 text-sm font-mono border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOwnerNewPw((v) => !v)}
                    aria-label={showOwnerNewPw ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showOwnerNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="owner-confirm-pw"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Confirm New Password
                </label>
                <input
                  id="owner-confirm-pw"
                  type={showOwnerNewPw ? 'text' : 'password'}
                  required
                  value={ownerConfirmPw}
                  onChange={(e) => setOwnerConfirmPw(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full px-3.5 py-2 text-sm font-mono border border-[#E2E5F0] rounded-xl focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#ECEEF4]">
                <button
                  type="button"
                  onClick={() => setOwnerEditOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 disabled:opacity-60"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="w-3.5 h-3.5" />
                  )}
                  Save Owner Login
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
