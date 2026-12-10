import { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { OrderPriority, WorkspaceState, WorkspaceUser } from '../domain/types';
import { createReplenishmentOrder, getStockMetrics } from '../domain/inventoryEngine';
import { isBranchScopedUser } from '../domain/permissions';

interface Props {
  state: WorkspaceState;
  currentUser: WorkspaceUser;
  onClose: () => void;
  onCreated: (next: WorkspaceState, toast: string) => void;
}

interface DraftLine {
  productId: string;
  requestedQty: number;
  lineRemarks: string;
}

export function NewOrderModal({ state, currentUser, onClose, onCreated }: Props) {
  const mainBranches = state.branches.filter((b) => b.type === 'MAIN_BRANCH' && b.active);
  const subBranches = state.branches.filter(
    (b) => b.type === 'SUB_BRANCH' && b.active && (!isBranchScopedUser(currentUser) || b.id === currentUser.branchId),
  );
  const activeProducts = state.products.filter((p) => p.active);

  const [sourceBranchId, setSourceBranchId] = useState(mainBranches[0]?.id ?? '');
  const [destinationBranchId, setDestinationBranchId] = useState(
    isBranchScopedUser(currentUser) ? currentUser.branchId : subBranches[0]?.id ?? '',
  );
  const [priority, setPriority] = useState<OrderPriority>('Normal');
  const [requiredByDate, setRequiredByDate] = useState('2026-12-16');
  const [remarks, setRemarks] = useState('');
  const [skuSearch, setSkuSearch] = useState('');
  const [selectedSkuId, setSelectedSkuId] = useState(activeProducts[0]?.id ?? '');
  const [addQty, setAddQty] = useState<number>(25);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [error, setError] = useState('');

  const matchingProducts = activeProducts.filter((p) => {
    if (!skuSearch.trim()) return true;
    const q = skuSearch.toLowerCase();
    return p.sku.toLowerCase().includes(q) || p.name.toLowerCase().includes(q);
  });

  const handleAddLine = () => {
    setError('');
    const targetId = selectedSkuId || matchingProducts[0]?.id;
    if (!targetId) {
      setError('Select an active product from the catalogue.');
      return;
    }
    if (lines.some((l) => l.productId === targetId)) {
      setError('This SKU is already in the order list. Adjust its quantity below.');
      return;
    }
    if (!Number.isInteger(addQty) || addQty <= 0) {
      setError('Requested quantity must be a positive whole number.');
      return;
    }
    setLines([...lines, { productId: targetId, requestedQty: addQty, lineRemarks: '' }]);
    setAddQty(20);
  };

  const handleSave = (submitImmediately: boolean) => {
    setError('');
    const res = createReplenishmentOrder(state, currentUser, {
      sourceBranchId,
      destinationBranchId,
      priority,
      requiredByDate,
      remarks,
      submitImmediately,
      lines,
    });
    if (!res.ok) {
      setError(res.error ?? 'Unable to create replenishment order.');
      return;
    }
    onCreated(
      res.state,
      submitImmediately
        ? `Submitted replenishment order ${res.data?.orderNumber} for Main Branch review.`
        : `Saved draft order ${res.data?.orderNumber}.`,
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="New Replenishment Order"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full shadow-[0_24px_48px_-12px_rgba(15,23,42,0.28)] overflow-hidden my-8">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Create Replenishment Order</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select active SKUs against live Central Store Available-to-Promise stock
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new order modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700" role="alert">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="ord-dest" className="block text-xs font-medium text-slate-700 mb-1">
                Destination Sub-Branch
              </label>
              <select
                id="ord-dest"
                value={destinationBranchId}
                onChange={(e) => setDestinationBranchId(e.target.value)}
                disabled={isBranchScopedUser(currentUser)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {subBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ord-source" className="block text-xs font-medium text-slate-700 mb-1">
                Source Main Branch
              </label>
              <select
                id="ord-source"
                value={sourceBranchId}
                onChange={(e) => setSourceBranchId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {mainBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ord-priority" className="block text-xs font-medium text-slate-700 mb-1">
                Priority
              </label>
              <select
                id="ord-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as OrderPriority)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="Normal">Normal</option>
                <option value="High">High</option>
                <option value="Urgent">Urgent</option>
              </select>
            </div>

            <div>
              <label htmlFor="ord-reqby" className="block text-xs font-medium text-slate-700 mb-1">
                Required By Date
              </label>
              <input
                id="ord-reqby"
                type="date"
                value={requiredByDate}
                onChange={(e) => setRequiredByDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Searchable SKU Picker */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
            <p className="text-xs font-semibold text-slate-800">Add Product Line</p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-3">
                <label htmlFor="sku-filter" className="block text-xs text-slate-600 mb-1">
                  Filter SKU
                </label>
                <input
                  id="sku-filter"
                  type="text"
                  value={skuSearch}
                  onChange={(e) => {
                    setSkuSearch(e.target.value);
                    const first = activeProducts.find(
                      (p) =>
                        p.sku.toLowerCase().includes(e.target.value.toLowerCase()) ||
                        p.name.toLowerCase().includes(e.target.value.toLowerCase()),
                    );
                    if (first) setSelectedSkuId(first.id);
                  }}
                  placeholder="Search SKU or name..."
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="sm:col-span-5">
                <label htmlFor="sku-select" className="block text-xs text-slate-600 mb-1">
                  Product (Central ATP Shown)
                </label>
                <select
                  id="sku-select"
                  value={selectedSkuId}
                  onChange={(e) => setSelectedSkuId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {matchingProducts.map((p) => {
                    const atp = getStockMetrics(state.stockBalances, sourceBranchId, p.id).available;
                    return (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.name} (Central ATP: {atp} {p.uom})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="sku-qty" className="block text-xs text-slate-600 mb-1">
                  Quantity
                </label>
                <input
                  id="sku-qty"
                  type="number"
                  min={1}
                  value={addQty}
                  onChange={(e) => setAddQty(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <button
                  type="button"
                  onClick={handleAddLine}
                  className="w-full inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Line
                </button>
              </div>
            </div>
          </div>

          {/* Order Lines Table */}
          <div className="border border-slate-200 rounded-md overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <th className="py-2 px-3 font-medium">SKU &amp; Product</th>
                  <th className="py-2 px-3 font-medium text-right">Branch Stock</th>
                  <th className="py-2 px-3 font-medium text-right">Central ATP</th>
                  <th className="py-2 px-3 font-medium text-right">Requested Qty</th>
                  <th className="py-2 px-3 font-medium text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((line) => {
                  const prod = state.products.find((p) => p.id === line.productId);
                  const branchStock = getStockMetrics(state.stockBalances, destinationBranchId, line.productId).onHand;
                  const centralAtp = getStockMetrics(state.stockBalances, sourceBranchId, line.productId).available;
                  return (
                    <tr key={line.productId}>
                      <td className="py-2.5 px-3">
                        <p className="font-medium text-slate-900">{prod?.name}</p>
                        <p className="font-mono text-slate-500">{prod?.sku} · {prod?.uom}</p>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {branchStock}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        {centralAtp}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <input
                          type="number"
                          min={1}
                          aria-label={`Requested quantity for ${prod?.sku}`}
                          value={line.requestedQty}
                          onChange={(e) => {
                            const val = Math.max(1, Number(e.target.value) || 1);
                            setLines(
                              lines.map((l) =>
                                l.productId === line.productId ? { ...l, requestedQty: val } : l,
                              ),
                            );
                          }}
                          className="w-20 px-2 py-1 text-right font-mono border border-slate-300 rounded"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => setLines(lines.filter((l) => l.productId !== line.productId))}
                          aria-label={`Remove ${prod?.sku}`}
                          className="p-1 text-slate-400 hover:text-red-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {lines.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-500">
                      No SKU lines added yet. Select a product above and click Add Line.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div>
            <label htmlFor="ord-remarks" className="block text-xs font-medium text-slate-700 mb-1">
              Branch Remarks / Delivery Notes
            </label>
            <textarea
              id="ord-remarks"
              rows={2}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Optional replenishment notes for the Main Branch approval desk..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-md"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleSave(false)}
              className="px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
            >
              Save as Draft
            </button>
            <button
              type="button"
              onClick={() => handleSave(true)}
              className="px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700 transition-colors"
            >
              Submit for Review
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
