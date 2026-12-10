import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { ReturnStatus, WorkspaceState, WorkspaceUser } from '../domain/types';
import { getPermissions, isBranchScopedUser } from '../domain/permissions';
import { createReturnRequest, getStockMetrics, transitionReturnRequest } from '../domain/inventoryEngine';
import { ReturnStatusText } from '../components/StatusText';
import { formatDateTime } from '../utils/exportCsv';

interface Props {
  state: WorkspaceState;
  fullState: WorkspaceState;
  currentUser: WorkspaceUser;
  onUpdateState: (next: WorkspaceState, toast: string) => void;
}

export function ReturnsView({ state, fullState, currentUser, onUpdateState }: Props) {
  const perms = getPermissions(currentUser.role);
  const isScoped = isBranchScopedUser(currentUser);
  const subBranches = fullState.branches.filter(
    (b) => b.type === 'SUB_BRANCH' && b.active && (!isScoped || b.id === currentUser.branchId),
  );
  const mainBranch = fullState.branches.find((b) => b.type === 'MAIN_BRANCH' && b.active);

  const [modalOpen, setModalOpen] = useState(false);
  const [fromBranchId, setFromBranchId] = useState(subBranches[0]?.id ?? 'br-west');
  const [productId, setProductId] = useState(fullState.products[0]?.id ?? 'prd-01');
  const [quantity, setQuantity] = useState(5);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const branchById = new Map(fullState.branches.map((b) => [b.id, b]));
  const productById = new Map(fullState.products.map((p) => [p.id, p]));

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = createReturnRequest(fullState, currentUser, {
      fromBranchId,
      toBranchId: mainBranch?.id ?? 'br-main',
      productId,
      quantity,
      reason,
    });
    if (!res.ok) {
      setError(res.error ?? 'Failed to create return request.');
      return;
    }
    onUpdateState(res.state, `Submitted return request ${res.data?.returnNumber}.`);
    setModalOpen(false);
    setReason('');
  };

  const handleTransition = (returnId: string, nextStatus: ReturnStatus) => {
    const res = transitionReturnRequest(fullState, currentUser, returnId, nextStatus);
    if (res.ok) {
      onUpdateState(res.state, `Return ${res.data?.returnNumber} marked ${nextStatus}.`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Branch Returns &amp; Authorization
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Controlled branch-to-central stock return workflow requiring authorization prior to physical movement.
          </p>
        </div>

        {perms.canCreateReturns && (
          <button
            type="button"
            onClick={() => {
              setError('');
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            New Return Request
          </button>
        )}
      </div>

      <div className="surface-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Return Ref</th>
                <th className="py-3 px-4">From Branch</th>
                <th className="py-3 px-4">SKU &amp; Product</th>
                <th className="py-3 px-3 text-right">Qty</th>
                <th className="py-3 px-4">Reason</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Workflow Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {state.returns.map((ret) => {
                const fromBr = branchById.get(ret.fromBranchId);
                const prod = productById.get(ret.productId);
                return (
                  <tr key={ret.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <p className="font-mono font-semibold text-slate-900">{ret.returnNumber}</p>
                      <p className="text-slate-500">{formatDateTime(ret.createdAt)}</p>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-slate-900">{fromBr?.name}</p>
                      <p className="text-slate-500">By {ret.createdBy}</p>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-slate-900">{prod?.name}</p>
                      <p className="font-mono text-slate-500">{prod?.sku}</p>
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {ret.quantity}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 max-w-xs">{ret.reason}</td>
                    <td className="py-3.5 px-4">
                      <ReturnStatusText status={ret.status} />
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-2">
                      {ret.status === 'Requested' && perms.canManageReturns && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleTransition(ret.id, 'Authorized')}
                            className="px-2.5 py-1 text-xs font-medium bg-indigo-600 text-white rounded hover:bg-indigo-700"
                          >
                            Authorize
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTransition(ret.id, 'Rejected')}
                            className="text-red-700 hover:text-red-900 font-medium"
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {ret.status === 'Authorized' && (perms.canCreateReturns || perms.canManageReturns) && (
                        <button
                          type="button"
                          onClick={() => handleTransition(ret.id, 'Dispatched')}
                          className="px-2.5 py-1 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800"
                        >
                          Dispatch Return
                        </button>
                      )}
                      {ret.status === 'Dispatched' && perms.canManageReturns && (
                        <button
                          type="button"
                          onClick={() => handleTransition(ret.id, 'Received')}
                          className="px-2.5 py-1 text-xs font-medium bg-emerald-700 text-white rounded hover:bg-emerald-800"
                        >
                          Confirm Central Receipt
                        </button>
                      )}
                      {(ret.status === 'Received' || ret.status === 'Rejected') && (
                        <span className="text-slate-400">Closed</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {state.returns.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                    No branch return requests logged yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create Branch Return Request"
        >
          <div className="surface-card rounded-2xl max-w-md w-full shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">Branch Return Request</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close return modal"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-6 space-y-4">
              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700" role="alert">
                  {error}
                </div>
              )}
              <div>
                <label htmlFor="ret-branch" className="block text-xs font-medium text-slate-700 mb-1">
                  Origin Sub-Branch
                </label>
                <select
                  id="ret-branch"
                  value={fromBranchId}
                  onChange={(e) => setFromBranchId(e.target.value)}
                  disabled={isScoped}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white disabled:bg-slate-50"
                >
                  {subBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="ret-sku" className="block text-xs font-medium text-slate-700 mb-1">
                  Product SKU
                </label>
                <select
                  id="ret-sku"
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  {fullState.products
                    .filter((p) => p.active)
                    .map((p) => {
                      const avail = getStockMetrics(fullState.stockBalances, fromBranchId, p.id).available;
                      return (
                        <option key={p.id} value={p.id}>
                          {p.sku} — {p.name} (Branch Avail: {avail})
                        </option>
                      );
                    })}
                </select>
              </div>
              <div>
                <label htmlFor="ret-qty" className="block text-xs font-medium text-slate-700 mb-1">
                  Return Quantity
                </label>
                <input
                  id="ret-qty"
                  type="number"
                  min={1}
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="ret-reason" className="block text-xs font-medium text-slate-700 mb-1">
                  Return Reason
                </label>
                <textarea
                  id="ret-reason"
                  rows={2}
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Overstock reallocation, damaged packaging, or recall..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700"
                >
                  Submit Return Request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
