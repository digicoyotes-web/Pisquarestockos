import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { UserRole, WorkspaceState, WorkspaceUser } from '../domain/types';
import { getPermissions, ROLE_PERMISSION_MATRIX } from '../domain/permissions';
import { makeId } from '../domain/inventoryEngine';

interface Props {
  state: WorkspaceState;
  currentUser: WorkspaceUser;
  onUpdateState: (next: WorkspaceState, toast: string) => void;
  onSwitchUser: (userId: string) => void;
}

const ROLES_ORDER: UserRole[] = [
  'SUPER_ADMIN',
  'MAIN_BRANCH_MANAGER',
  'SUB_BRANCH_MANAGER',
  'BRANCH_STOREKEEPER',
  'AUDITOR',
];

const MATRIX_CAPABILITIES: Array<{ label: string; key: keyof typeof ROLE_PERMISSION_MATRIX.SUPER_ADMIN }> = [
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

export function UsersRolesView({ state, currentUser, onUpdateState, onSwitchUser }: Props) {
  const perms = getPermissions(currentUser.role);
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('SUB_BRANCH_MANAGER');
  const [branchId, setBranchId] = useState<string>('br-west');

  const branchById = new Map(state.branches.map((b) => [b.id, b]));

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;
    const assignedBranch =
      role === 'SUPER_ADMIN' || role === 'AUDITOR'
        ? 'ALL'
        : role === 'MAIN_BRANCH_MANAGER'
        ? state.branches.find((b) => b.type === 'MAIN_BRANCH')?.id ?? 'br-main'
        : branchId;

    const newUser: WorkspaceUser = {
      id: makeId('usr'),
      name: name.trim(),
      email: email.trim().toLowerCase(),
      role,
      branchId: assignedBranch,
      active: true,
    };

    onUpdateState(
      {
        ...state,
        users: [...state.users, newUser],
        auditLogs: [
          {
            id: makeId('aud'),
            actorName: currentUser.name,
            actorRole: currentUser.role,
            action: 'USER_CREATED',
            entityType: 'User',
            entityRef: newUser.email,
            details: `Assigned ${newUser.name} as ${ROLE_PERMISSION_MATRIX[role].label}.`,
            createdAt: new Date().toISOString(),
          },
          ...state.auditLogs,
        ],
      },
      `Created user ${newUser.name} (${ROLE_PERMISSION_MATRIX[role].label}).`,
    );
    setName('');
    setEmail('');
    setModalOpen(false);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Users, Roles &amp; Governance
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Role-based and branch-scoped access assignments enforcing strict module and inventory boundaries.
          </p>
        </div>
        {perms.canManageUsers && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add User
          </button>
        )}
      </div>

      {/* User Directory */}
      <section className="surface-card rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Assigned Organization Users</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Branch Scope</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Session Preview</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {state.users.map((u) => {
                const br = u.branchId === 'ALL' ? null : branchById.get(u.branchId);
                const isCurrent = u.id === currentUser.id;
                return (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900 text-sm">{u.name}</p>
                      <p className="text-slate-500 font-mono">{u.email}</p>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800">
                      {ROLE_PERMISSION_MATRIX[u.role].label}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {u.branchId === 'ALL' ? 'All Branches (Org-Wide)' : `${br?.name ?? u.branchId} (${br?.code ?? ''})`}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`font-semibold ${u.active ? 'text-emerald-700' : 'text-slate-400'}`}>
                        {u.active ? 'Active' : 'Suspended'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {isCurrent ? (
                        <span className="font-medium text-indigo-600">Active Perspective</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSwitchUser(u.id)}
                          className="text-slate-700 hover:text-indigo-600 font-medium underline underline-offset-4"
                        >
                          Switch to Role
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Permission Matrix */}
      <section className="surface-card rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Module &amp; Action Permission Matrix</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Enforced at both UI navigation and Firestore security rules layer
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                <th className="py-3 px-4 font-medium">Module Action</th>
                {ROLES_ORDER.map((r) => (
                  <th key={r} className="py-3 px-3 font-medium text-center whitespace-nowrap">
                    {ROLE_PERMISSION_MATRIX[r].shortLabel}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {MATRIX_CAPABILITIES.map((cap) => (
                <tr key={cap.label} className="hover:bg-slate-50/60">
                  <td className="py-2.5 px-4 font-medium text-slate-800">{cap.label}</td>
                  {ROLES_ORDER.map((r) => {
                    const allowed = Boolean(ROLE_PERMISSION_MATRIX[r][cap.key]);
                    return (
                      <td key={r} className="py-2.5 px-3 text-center font-mono">
                        <span className={allowed ? 'text-emerald-700 font-semibold' : 'text-slate-300'}>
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

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add User"
        >
          <div className="surface-card rounded-2xl max-w-md w-full shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">Assign Organization User</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close user modal"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="p-6 space-y-4">
              <div>
                <label htmlFor="usr-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name
                </label>
                <input
                  id="usr-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label htmlFor="usr-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Work Email
                </label>
                <input
                  id="usr-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label htmlFor="usr-role" className="block text-xs font-medium text-slate-700 mb-1">
                  Role
                </label>
                <select
                  id="usr-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {ROLES_ORDER.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_PERMISSION_MATRIX[r].label}
                    </option>
                  ))}
                </select>
              </div>
              {(role === 'SUB_BRANCH_MANAGER' || role === 'BRANCH_STOREKEEPER') && (
                <div>
                  <label htmlFor="usr-branch" className="block text-xs font-medium text-slate-700 mb-1">
                    Assigned Sub-Branch
                  </label>
                  <select
                    id="usr-branch"
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700 transition-colors"
                >
                  Save User
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
