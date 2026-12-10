import { useState } from 'react';
import { Plus, RotateCcw, X } from 'lucide-react';
import type { LedgerMovementType, StockLedgerEntry, WorkspaceState, WorkspaceUser } from '../domain/types';
import { getPermissions, isBranchScopedUser } from '../domain/permissions';
import { getAvailableQty, postStockAdjustment, reverseLedgerEntry } from '../domain/inventoryEngine';
import { formatCurrencyINR, formatDateTime } from '../utils/exportCsv';

interface Props {
  state: WorkspaceState;
  fullState: WorkspaceState;
  currentUser: WorkspaceUser;
  globalSearch: string;
  onUpdateState: (next: WorkspaceState, toast: string) => void;
}

type TabKey = 'BALANCES' | 'LEDGER';

export function InventoryLedgerView({ state, fullState, currentUser, globalSearch, onUpdateState }: Props) {
  const perms = getPermissions(currentUser.role);
  const isScoped = isBranchScopedUser(currentUser);
  const [tab, setTab] = useState<TabKey>('BALANCES');
  const [branchFilter, setBranchFilter] = useState<string>(isScoped ? currentUser.branchId : 'ALL');
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjBranchId, setAdjBranchId] = useState<string>(
    isScoped ? currentUser.branchId : fullState.branches[0]?.id ?? 'br-main',
  );
  const [adjProductId, setAdjProductId] = useState<string>(fullState.products[0]?.id ?? 'prd-01');
  const [adjType, setAdjType] = useState<
    Extract<
      LedgerMovementType,
      'CENTRAL_INWARD' | 'OPENING_STOCK' | 'ADJUSTMENT_DAMAGE' | 'ADJUSTMENT_LOSS' | 'ADJUSTMENT_EXPIRY'
    >
  >(perms.canAdjustCentralStock ? 'CENTRAL_INWARD' : 'ADJUSTMENT_DAMAGE');
  const [adjQty, setAdjQty] = useState<number>(20);
  const [adjRef, setAdjRef] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjError, setAdjError] = useState('');

  const [revTarget, setRevTarget] = useState<StockLedgerEntry | null>(null);
  const [revReason, setRevReason] = useState('');
  const [revError, setRevError] = useState('');

  const branchById = new Map(fullState.branches.map((b) => [b.id, b]));
  const productById = new Map(fullState.products.map((p) => [p.id, p]));

  const visibleBranches = fullState.branches.filter((b) => !isScoped || b.id === currentUser.branchId);
  const canPostAdjustment = perms.canAdjustCentralStock || perms.canAdjustBranchStock;

  const filteredBalances = state.stockBalances.filter((b) => {
    if (branchFilter !== 'ALL' && b.branchId !== branchFilter) return false;
    if (globalSearch.trim()) {
      const q = globalSearch.toLowerCase();
      const prod = productById.get(b.productId);
      const br = branchById.get(b.branchId);
      return (
        (prod?.sku.toLowerCase().includes(q) ?? false) ||
        (prod?.name.toLowerCase().includes(q) ?? false) ||
        (br?.name.toLowerCase().includes(q) ?? false) ||
        b.locationName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const filteredLedger = state.ledgerEntries.filter((e) => {
    if (branchFilter !== 'ALL' && e.branchId !== branchFilter) return false;
    if (globalSearch.trim()) {
      const q = globalSearch.toLowerCase();
      const prod = productById.get(e.productId);
      const br = branchById.get(e.branchId);
      return (
        e.reference.toLowerCase().includes(q) ||
        e.movementType.toLowerCase().includes(q) ||
        (prod?.sku.toLowerCase().includes(q) ?? false) ||
        (prod?.name.toLowerCase().includes(q) ?? false) ||
        (br?.name.toLowerCase().includes(q) ?? false)
      );
    }
    return true;
  });

  const handlePostAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    setAdjError('');
    const res = postStockAdjustment(fullState, currentUser, {
      branchId: adjBranchId,
      productId: adjProductId,
      movementType: adjType,
      quantity: adjQty,
      reference: adjRef,
      reason: adjReason,
    });
    if (!res.ok) {
      setAdjError(res.error ?? 'Adjustment failed.');
      return;
    }
    onUpdateState(res.state, `Posted ${adjType.replace(/_/g, ' ')} (${res.data?.reference}) to stock ledger.`);
    setAdjOpen(false);
    setAdjRef('');
    setAdjReason('');
  };

  const handleReverseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!revTarget) return;
    setRevError('');
    const res = reverseLedgerEntry(fullState, currentUser, revTarget.id, revReason);
    if (!res.ok) {
      setRevError(res.error ?? 'Reversal failed.');
      return;
    }
    onUpdateState(res.state, `Posted linked reversal ${res.data?.reference}.`);
    setRevTarget(null);
    setRevReason('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Inventory &amp; Stock Ledger
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Live On-Hand, Reserved, Available-to-Promise, and In-Transit balances backed by an append-only transaction ledger.
          </p>
        </div>

        {canPostAdjustment && (
          <button
            type="button"
            onClick={() => {
              setAdjError('');
              setAdjBranchId(isScoped ? currentUser.branchId : 'br-main');
              setAdjOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0 shadow-[0_1px_2px_rgba(79,70,229,0.22)]"
          >
            <Plus className="w-4 h-4" />
            Record Inward / Adjustment
          </button>
        )}
      </div>

      {/* Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/65 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('BALANCES')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'BALANCES'
                ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Stock Position ({filteredBalances.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('LEDGER')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'LEDGER'
                ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Movement Ledger ({filteredLedger.length})
          </button>
        </div>

        {!isScoped && (
          <div className="flex items-center gap-2">
            <label htmlFor="inv-branch-filter" className="text-xs text-slate-500 whitespace-nowrap">
              Branch Scope:
            </label>
            <select
              id="inv-branch-filter"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-200/90 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="ALL">All Branches</option>
              {visibleBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {tab === 'BALANCES' ? (
        <div className="surface-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                  <th className="py-3 px-4">SKU &amp; Product</th>
                  <th className="py-3 px-4">Branch &amp; Location</th>
                  <th className="py-3 px-3 text-right">On-Hand</th>
                  <th className="py-3 px-3 text-right">Reserved</th>
                  <th className="py-3 px-3 text-right">Available (ATP)</th>
                  <th className="py-3 px-3 text-right">In-Transit</th>
                  <th className="py-3 px-4 text-right">Est. Value</th>
                  <th className="py-3 px-4">Health</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredBalances.map((bal) => {
                  const prod = productById.get(bal.productId);
                  const br = branchById.get(bal.branchId);
                  const avail = getAvailableQty(bal);
                  const val = bal.onHand * (prod?.unitCost ?? 0);
                  const isCritical = prod ? avail <= prod.minStock : false;
                  const isLow = prod ? avail <= prod.reorderPoint : false;

                  return (
                    <tr key={bal.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{prod?.name}</p>
                        <p className="font-mono text-slate-500">
                          {prod?.sku} · {prod?.uom}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-800">{br?.name}</p>
                        <p className="text-slate-500">{bal.locationName}</p>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900 font-medium">
                        {bal.onHand}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                        {bal.reserved}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-indigo-600">
                        {avail}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-700">
                        {bal.inTransit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {formatCurrencyINR(val)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            isCritical ? 'text-red-700' : isLow ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {isCritical ? 'Critical Low' : isLow ? 'Below Reorder' : 'Nominal'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {filteredBalances.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                      No stock balance rows match your filter criteria.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="surface-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                  <th className="py-3 px-4">Date &amp; Ref</th>
                  <th className="py-3 px-4">Movement Type</th>
                  <th className="py-3 px-4">SKU &amp; Branch</th>
                  <th className="py-3 px-3 text-right">Delta</th>
                  <th className="py-3 px-3 text-right">Bal After</th>
                  <th className="py-3 px-4">Actor &amp; Reason</th>
                  {perms.canReverseLedger && <th className="py-3 px-4 text-right">Correction</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredLedger.map((entry) => {
                  const prod = productById.get(entry.productId);
                  const br = branchById.get(entry.branchId);
                  const alreadyReversed = fullState.ledgerEntries.some(
                    (e) => e.linkedEntryId === entry.id && e.movementType === 'REVERSAL',
                  );
                  const reversible =
                    perms.canReverseLedger &&
                    entry.movementType !== 'REVERSAL' &&
                    entry.movementType !== 'RESERVATION' &&
                    entry.movementType !== 'IN_TRANSIT_IN' &&
                    !alreadyReversed;
                  return (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p className="font-mono font-semibold text-slate-900">{entry.reference}</p>
                        <p className="text-slate-500">{formatDateTime(entry.createdAt)}</p>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                        {entry.movementType.replace(/_/g, ' ')}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{prod?.name}</p>
                        <p className="text-slate-500">
                          <span className="font-mono">{prod?.sku}</span> · {br?.name}
                        </p>
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono tabular-nums font-semibold ${
                          entry.quantityDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {entry.quantityDelta > 0 ? `+${entry.quantityDelta}` : entry.quantityDelta}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                        {entry.balanceAfter}
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <p className="text-slate-800">{entry.reason}</p>
                        <p className="text-slate-500 mt-0.5">By {entry.createdBy}</p>
                      </td>
                      {perms.canReverseLedger && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {alreadyReversed ? (
                            <span className="text-slate-400">Reversed</span>
                          ) : reversible ? (
                            <button
                              type="button"
                              onClick={() => {
                                setRevTarget(entry);
                                setRevReason('');
                                setRevError('');
                              }}
                              className="text-amber-700 hover:text-amber-900 font-medium inline-flex items-center gap-1"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Reverse
                            </button>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Stock Inward / Adjustment Modal */}
      {adjOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Record Stock Inward or Adjustment"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full shadow-[0_24px_48px_-12px_rgba(15,23,42,0.28)] overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">Record Stock Inward / Adjustment</h2>
              <button
                type="button"
                onClick={() => setAdjOpen(false)}
                aria-label="Close adjustment modal"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handlePostAdjustment} className="p-6 space-y-4">
              {adjError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700" role="alert">
                  {adjError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="adj-branch" className="block text-xs font-medium text-slate-700 mb-1">
                    Branch
                  </label>
                  <select
                    id="adj-branch"
                    value={adjBranchId}
                    onChange={(e) => setAdjBranchId(e.target.value)}
                    disabled={isScoped}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white disabled:bg-slate-50"
                  >
                    {visibleBranches
                      .filter((b) => b.active)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.code})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="adj-type" className="block text-xs font-medium text-slate-700 mb-1">
                    Transaction Type
                  </label>
                  <select
                    id="adj-type"
                    value={adjType}
                    onChange={(e) =>
                      setAdjType(
                        e.target.value as Extract<
                          LedgerMovementType,
                          'CENTRAL_INWARD' | 'OPENING_STOCK' | 'ADJUSTMENT_DAMAGE' | 'ADJUSTMENT_LOSS' | 'ADJUSTMENT_EXPIRY'
                        >,
                      )
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    {perms.canAdjustCentralStock && (
                      <>
                        <option value="CENTRAL_INWARD">Central Inward Receipt (+)</option>
                        <option value="OPENING_STOCK">Opening Stock Entry (+)</option>
                      </>
                    )}
                    <option value="ADJUSTMENT_DAMAGE">Damage Write-Off (-)</option>
                    <option value="ADJUSTMENT_LOSS">Stock Loss Adjustment (-)</option>
                    <option value="ADJUSTMENT_EXPIRY">Expiry Write-Off (-)</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="adj-sku" className="block text-xs font-medium text-slate-700 mb-1">
                  Product SKU
                </label>
                <select
                  id="adj-sku"
                  value={adjProductId}
                  onChange={(e) => setAdjProductId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  {fullState.products
                    .filter((p) => p.active)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.name}
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="adj-qty" className="block text-xs font-medium text-slate-700 mb-1">
                    Quantity
                  </label>
                  <input
                    id="adj-qty"
                    type="number"
                    min={1}
                    required
                    value={adjQty}
                    onChange={(e) => setAdjQty(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="adj-ref" className="block text-xs font-medium text-slate-700 mb-1">
                    Document / GRN Reference
                  </label>
                  <input
                    id="adj-ref"
                    type="text"
                    value={adjRef}
                    onChange={(e) => setAdjRef(e.target.value)}
                    placeholder="e.g. GRN-VND-912"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="adj-reason" className="block text-xs font-medium text-slate-700 mb-1">
                  Audit Reason &amp; Supporting Notes
                </label>
                <textarea
                  id="adj-reason"
                  rows={2}
                  required
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="Describe supplier invoice, damage inspection, or audit count reference..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setAdjOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700"
                >
                  Post Ledger Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Linked Reversal Modal */}
      {revTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Post Linked Ledger Reversal"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full shadow-[0_24px_48px_-12px_rgba(15,23,42,0.28)] overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">Linked Transaction Reversal</h2>
              <button
                type="button"
                onClick={() => setRevTarget(null)}
                aria-label="Close reversal modal"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleReverseSubmit} className="p-6 space-y-4">
              {revError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700" role="alert">
                  {revError}
                </div>
              )}
              <p className="text-xs text-slate-600 leading-relaxed">
                Posted ledger history is never deleted. Submitting creates a linked reversal entry inverting{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {revTarget.quantityDelta > 0 ? `+${revTarget.quantityDelta}` : revTarget.quantityDelta}
                </span>{' '}
                units on <span className="font-mono">{revTarget.reference}</span>.
              </p>
              <div>
                <label htmlFor="rev-reason-input" className="block text-xs font-medium text-slate-700 mb-1">
                  Mandatory Audit Reason
                </label>
                <textarea
                  id="rev-reason-input"
                  rows={2}
                  required
                  value={revReason}
                  onChange={(e) => setRevReason(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setRevTarget(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium bg-amber-700 text-white rounded-md hover:bg-amber-800"
                >
                  Post Reversal Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
