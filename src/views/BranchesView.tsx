import { useState } from 'react';
import { Plus, Pencil, X } from 'lucide-react';
import type { Branch, BranchType, WorkspaceState, WorkspaceUser } from '../domain/types';
import { getPermissions } from '../domain/permissions';
import { saveBranch } from '../domain/inventoryEngine';

interface Props {
  state: WorkspaceState;
  currentUser: WorkspaceUser;
  onUpdateState: (next: WorkspaceState, toast: string) => void;
}

interface BranchFormState {
  id?: string;
  code: string;
  name: string;
  type: BranchType;
  address: string;
  contactName: string;
  contactPhone: string;
  orderCutoffHour: string;
  twoStepReceipt: boolean;
  active: boolean;
  locationsText: string;
}

const EMPTY_FORM: BranchFormState = {
  code: '',
  name: '',
  type: 'SUB_BRANCH',
  address: '',
  contactName: '',
  contactPhone: '',
  orderCutoffHour: '16:00',
  twoStepReceipt: false,
  active: true,
  locationsText: 'Branch Store, Receiving Dock',
};

export function BranchesView({ state, currentUser, onUpdateState }: Props) {
  const perms = getPermissions(currentUser.role);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<BranchFormState>(EMPTY_FORM);
  const [error, setError] = useState('');

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setError('');
    setModalOpen(true);
  };

  const openEdit = (branch: Branch) => {
    setForm({
      id: branch.id,
      code: branch.code,
      name: branch.name,
      type: branch.type,
      address: branch.address,
      contactName: branch.contactName,
      contactPhone: branch.contactPhone,
      orderCutoffHour: branch.orderCutoffHour,
      twoStepReceipt: branch.twoStepReceipt,
      active: branch.active,
      locationsText: branch.locations.join(', '),
    });
    setError('');
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const locations = form.locationsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = saveBranch(state, currentUser, {
      id: form.id,
      code: form.code,
      name: form.name,
      type: form.type,
      address: form.address || 'Address pending',
      contactName: form.contactName || 'Branch Lead',
      contactPhone: form.contactPhone || '+91 00000 00000',
      orderCutoffHour: form.orderCutoffHour || '16:00',
      twoStepReceipt: form.twoStepReceipt,
      active: form.active,
      locations: locations.length ? locations : ['Main Store'],
    });
    if (!res.ok) {
      setError(res.error ?? 'Failed to save branch.');
      return;
    }
    onUpdateState(res.state, form.id ? `Updated branch ${res.data?.code}.` : `Added branch ${res.data?.code}.`);
    setModalOpen(false);
  };

  const handleToggleActive = (branch: Branch) => {
    const res = saveBranch(state, currentUser, {
      ...branch,
      active: !branch.active,
    });
    if (res.ok) {
      onUpdateState(
        res.state,
        `${branch.name} ${!branch.active ? 'activated' : 'deactivated (historical records preserved)'}.`,
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Branch &amp; Location Master
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Configure Main Branch central fulfilment stores, Sub-Branches, cut-off times, and internal stock locations.
          </p>
        </div>
        {perms.canManageBranches && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Branch
          </button>
        )}
      </div>

      <div className="surface-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Branch Code &amp; Name</th>
                <th className="py-3 px-4">Designation</th>
                <th className="py-3 px-4">Stock Locations</th>
                <th className="py-3 px-4">Manager &amp; Contact</th>
                <th className="py-3 px-4">Controls</th>
                <th className="py-3 px-4">Status</th>
                {perms.canManageBranches && <th className="py-3 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {state.branches.map((branch) => (
                <tr key={branch.id} className="hover:bg-slate-50/70">
                  <td className="py-3.5 px-4">
                    <p className="font-semibold text-slate-900 text-sm">{branch.name}</p>
                    <p className="text-slate-500 mt-0.5">
                      <span className="font-mono">{branch.code}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{branch.address}</span>
                    </p>
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap font-medium text-slate-700">
                    {branch.type === 'MAIN_BRANCH' ? 'Main Branch / Central' : 'Sub-Branch'}
                  </td>
                  <td className="py-3.5 px-4 text-slate-600">{branch.locations.join(' / ')}</td>
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-slate-800">{branch.contactName}</p>
                    <p className="text-slate-500 font-mono">{branch.contactPhone}</p>
                  </td>
                  <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap">
                    Cutoff {branch.orderCutoffHour} · {branch.twoStepReceipt ? '2-Step Receipt' : 'Direct Receipt'}
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <span className={`font-semibold ${branch.active ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {branch.active ? 'Active' : 'Inactive (Historical)'}
                    </span>
                  </td>
                  {perms.canManageBranches && (
                    <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-3">
                      <button
                        type="button"
                        onClick={() => openEdit(branch)}
                        className="text-indigo-600 hover:text-indigo-800 font-medium inline-flex items-center gap-1"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(branch)}
                        className="text-slate-600 hover:text-slate-900 font-medium"
                      >
                        {branch.active ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={form.id ? 'Edit Branch' : 'Add Branch'}
        >
          <div className="surface-card rounded-2xl max-w-xl w-full shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                {form.id ? 'Edit Branch Configuration' : 'Create New Branch'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close branch modal"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="br-code" className="block text-xs font-medium text-slate-700 mb-1">
                    Unique Branch Code
                  </label>
                  <input
                    id="br-code"
                    type="text"
                    required
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                    placeholder="e.g. BR-CENTRAL-05"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="br-type" className="block text-xs font-medium text-slate-700 mb-1">
                    Branch Type
                  </label>
                  <select
                    id="br-type"
                    value={form.type}
                    onChange={(e) => setForm({ ...form, type: e.target.value as BranchType })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="SUB_BRANCH">Sub-Branch</option>
                    <option value="MAIN_BRANCH">Main Branch / Central Store</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="br-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Branch Name
                </label>
                <input
                  id="br-name"
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Pune West Depot"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label htmlFor="br-address" className="block text-xs font-medium text-slate-700 mb-1">
                  Facility Address
                </label>
                <input
                  id="br-address"
                  type="text"
                  required
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="br-contact" className="block text-xs font-medium text-slate-700 mb-1">
                    Branch Manager
                  </label>
                  <input
                    id="br-contact"
                    type="text"
                    required
                    value={form.contactName}
                    onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="br-phone" className="block text-xs font-medium text-slate-700 mb-1">
                    Contact Phone
                  </label>
                  <input
                    id="br-phone"
                    type="text"
                    required
                    value={form.contactPhone}
                    onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="br-cutoff" className="block text-xs font-medium text-slate-700 mb-1">
                    Order Cut-Off
                  </label>
                  <input
                    id="br-cutoff"
                    type="time"
                    value={form.orderCutoffHour}
                    onChange={(e) => setForm({ ...form, orderCutoffHour: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="br-locs" className="block text-xs font-medium text-slate-700 mb-1">
                  Inventory Stock Locations (comma-separated)
                </label>
                <input
                  id="br-locs"
                  type="text"
                  value={form.locationsText}
                  onChange={(e) => setForm({ ...form, locationsText: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex items-center gap-6 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.twoStepReceipt}
                    onChange={(e) => setForm({ ...form, twoStepReceipt: e.target.checked })}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  Require 2-Step Storekeeper → Manager Receipt Confirmation
                </label>
              </div>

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
                  {form.id ? 'Save Branch' : 'Create Branch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
