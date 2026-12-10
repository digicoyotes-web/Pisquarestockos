import { useState } from 'react';
import { CheckCircle2, FileText, X } from 'lucide-react';
import type {
  DiscrepancyCase,
  DiscrepancyStatus,
  ReplenishmentOrder,
  WorkspaceState,
  WorkspaceUser,
} from '../domain/types';
import { getPermissions } from '../domain/permissions';
import { recordGoodsReceipt, resolveDiscrepancy } from '../domain/inventoryEngine';
import { DiscrepancyStatusText, OrderStatusText } from '../components/StatusText';
import type { PrintableDocType } from '../components/PrintableDocumentModal';

interface Props {
  state: WorkspaceState;
  fullState: WorkspaceState;
  currentUser: WorkspaceUser;
  onUpdateState: (next: WorkspaceState, toast: string) => void;
  onPrintDoc: (order: ReplenishmentOrder, docType: PrintableDocType) => void;
}

interface LineReceiptForm {
  receivedQty: number;
  damagedQty: number;
  remarks: string;
}

export function ReceiptsView({ state, fullState, currentUser, onUpdateState, onPrintDoc }: Props) {
  const perms = getPermissions(currentUser.role);
  const [activeOrder, setActiveOrder] = useState<ReplenishmentOrder | null>(null);
  const [lineForms, setLineForms] = useState<Record<string, LineReceiptForm>>({});
  const [error, setError] = useState('');
  const [resolvingCase, setResolvingCase] = useState<DiscrepancyCase | null>(null);
  const [resolveStatus, setResolveStatus] = useState<DiscrepancyStatus>('Resolved');
  const [resolveNotes, setResolveNotes] = useState('');

  const branchById = new Map(fullState.branches.map((b) => [b.id, b]));
  const productById = new Map(fullState.products.map((p) => [p.id, p]));

  const inboundShipments = state.orders.filter((o) =>
    ['Dispatched', 'In Transit', 'Partially Received'].includes(o.status),
  );
  const completedReceipts = state.orders.filter((o) => ['Received', 'Closed'].includes(o.status));

  const openReceiptModal = (ord: ReplenishmentOrder) => {
    const initial: Record<string, LineReceiptForm> = {};
    for (const line of ord.lines) {
      const remaining = ord.receiptPendingManagerConfirm
        ? line.receivedQty
        : Math.max(0, line.dispatchedQty - line.receivedQty);
      initial[line.productId] = {
        receivedQty: remaining,
        damagedQty: ord.receiptPendingManagerConfirm ? line.damagedQty : 0,
        remarks: line.lineRemarks || '',
      };
    }
    setLineForms(initial);
    setError('');
    setActiveOrder(ord);
  };

  const handleConfirmReceipt = () => {
    if (!activeOrder) return;
    setError('');
    const payload = activeOrder.lines.map((l) => ({
      productId: l.productId,
      receivedQty: lineForms[l.productId]?.receivedQty ?? 0,
      damagedQty: lineForms[l.productId]?.damagedQty ?? 0,
      remarks: lineForms[l.productId]?.remarks ?? '',
    }));
    const res = recordGoodsReceipt(fullState, currentUser, activeOrder.id, payload);
    if (!res.ok) {
      setError(res.error ?? 'Failed to record goods receipt.');
      return;
    }
    const staged = res.data?.order.receiptPendingManagerConfirm;
    const discCount = res.data?.newDiscrepancies.length ?? 0;
    onUpdateState(
      res.state,
      staged
        ? `Physical receipt counts for ${activeOrder.orderNumber} submitted for Branch Manager confirmation.`
        : `Goods receipt posted for ${activeOrder.orderNumber}${discCount > 0 ? ` (${discCount} discrepancy case(s) opened)` : ''}.`,
    );
    setActiveOrder(null);
  };

  const handleResolveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingCase) return;
    const res = resolveDiscrepancy(fullState, currentUser, resolvingCase.id, resolveStatus, resolveNotes);
    if (res.ok) {
      onUpdateState(res.state, `Discrepancy case on ${resolvingCase.dispatchRef} marked ${resolveStatus}.`);
      setResolvingCase(null);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Branch Goods Receipt &amp; Discrepancies
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Verify physical inbound deliveries against dispatch challans, post accepted quantities to branch stock, and log shortage or damage cases.
        </p>
      </div>

      {/* Inbound Shipments Pending Receipt */}
      <section className="surface-card rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Inbound Shipments Awaiting Receipt ({inboundShipments.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Challan / Order</th>
                <th className="py-3 px-4">Destination Branch</th>
                <th className="py-3 px-4">Transporter</th>
                <th className="py-3 px-4 text-right">Dispatched / Received</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {inboundShipments.map((ord) => {
                const dest = branchById.get(ord.destinationBranchId);
                const dspTotal = ord.lines.reduce((s, l) => s + l.dispatchedQty, 0);
                const recvTotal = ord.lines.reduce((s, l) => s + l.acceptedQty, 0);
                return (
                  <tr key={ord.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4">
                      <p className="font-mono font-semibold text-slate-900">{ord.dispatchRef || ord.orderNumber}</p>
                      <p className="font-mono text-slate-500">{ord.orderNumber} · {ord.dispatchDate}</p>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-slate-900">{dest?.name}</p>
                      <p className="text-slate-500">
                        {dest?.twoStepReceipt ? '2-Step Confirmation Enabled' : 'Direct Confirmation'}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600">
                      {ord.transporter || '—'} · <span className="font-mono">{ord.trackingRef || '—'}</span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-800">
                      {dspTotal} / {recvTotal}
                    </td>
                    <td className="py-3.5 px-4">
                      <OrderStatusText status={ord.status} />
                      {ord.receiptPendingManagerConfirm && (
                        <p className="text-[11px] text-amber-700 font-medium mt-0.5">
                          Awaiting Manager Sign-Off ({ord.receiptSubmittedBy})
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-3">
                      <button
                        type="button"
                        onClick={() => onPrintDoc(ord, 'RECEIPT_CONFIRMATION')}
                        className="text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        GRN
                      </button>
                      {perms.canRecordReceipt && (
                        <button
                          type="button"
                          onClick={() => openReceiptModal(ord)}
                          className="px-3 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded hover:bg-indigo-700 transition-colors inline-flex items-center gap-1.5"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {ord.receiptPendingManagerConfirm && perms.canConfirmReceipt
                            ? 'Confirm Staged Receipt'
                            : 'Record Receipt'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {inboundShipments.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                    No inbound dispatches currently awaiting receipt confirmation.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Discrepancy Cases Register */}
      <section className="surface-card rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Discrepancy Cases ({state.discrepancies.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Shortage, excess, and damage discrepancies linked directly to originating orders and dispatch challans
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Order / Challan</th>
                <th className="py-3 px-4">Branch &amp; SKU</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4 text-right">Qty</th>
                <th className="py-3 px-4">Notes</th>
                <th className="py-3 px-4">Status</th>
                {perms.canResolveDiscrepancies && <th className="py-3 px-4 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {state.discrepancies.map((dsc) => {
                const br = branchById.get(dsc.branchId);
                const prod = productById.get(dsc.productId);
                return (
                  <tr key={dsc.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono">
                      <p className="font-semibold text-slate-900">{dsc.dispatchRef}</p>
                      <p className="text-slate-500">{dsc.orderNumber}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{prod?.name}</p>
                      <p className="text-slate-500">
                        <span className="font-mono">{prod?.sku}</span> · {br?.name}
                      </p>
                    </td>
                    <td className="py-3 px-4 font-semibold text-red-700">{dsc.type}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {dsc.quantity}
                    </td>
                    <td className="py-3 px-4 text-slate-600 max-w-xs">{dsc.notes}</td>
                    <td className="py-3 px-4">
                      <DiscrepancyStatusText status={dsc.status} />
                    </td>
                    {perms.canResolveDiscrepancies && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {dsc.status !== 'Resolved' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setResolvingCase(dsc);
                              setResolveStatus('Resolved');
                              setResolveNotes(dsc.notes);
                            }}
                            className="text-indigo-600 hover:text-indigo-800 font-medium"
                          >
                            Update Case
                          </button>
                        ) : (
                          <span className="text-slate-400">Closed</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
              {state.discrepancies.length === 0 && (
                <tr>
                  <td colSpan={perms.canResolveDiscrepancies ? 7 : 6} className="py-8 text-center text-sm text-slate-500">
                    Zero receipt discrepancies reported for this scope.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {completedReceipts.length > 0 && (
        <section className="surface-card rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Confirmed Receipts History</h2>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {completedReceipts.map((ord) => (
              <div key={ord.id} className="px-5 py-3 flex items-center justify-between gap-4">
                <div>
                  <span className="font-mono font-semibold text-slate-900">{ord.orderNumber}</span>
                  <span className="text-slate-400"> · </span>
                  <span className="text-slate-700">{branchById.get(ord.destinationBranchId)?.name}</span>
                  <span className="text-slate-400"> · </span>
                  <OrderStatusText status={ord.status} />
                </div>
                <button
                  type="button"
                  onClick={() => onPrintDoc(ord, 'RECEIPT_CONFIRMATION')}
                  className="text-indigo-600 hover:text-indigo-800 font-medium whitespace-nowrap"
                >
                  Print Receipt Confirmation
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Goods Receipt Entry Modal */}
      {activeOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={`Record Receipt for ${activeOrder.orderNumber}`}
        >
          <div className="surface-card rounded-2xl max-w-3xl w-full shadow-xl overflow-hidden my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Goods Receipt Entry — {activeOrder.dispatchRef || activeOrder.orderNumber}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Order {activeOrder.orderNumber} · {branchById.get(activeOrder.destinationBranchId)?.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveOrder(null)}
                aria-label="Close receipt modal"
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

              <div className="border border-slate-200 rounded-md overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 px-3 font-medium">SKU &amp; Product</th>
                      <th className="py-2.5 px-3 font-medium text-right">Dispatched</th>
                      <th className="py-2.5 px-3 font-medium text-right">Physical Recv</th>
                      <th className="py-2.5 px-3 font-medium text-right">Damaged</th>
                      <th className="py-2.5 px-3 font-medium text-right">Accepted</th>
                      <th className="py-2.5 px-3 font-medium">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeOrder.lines.map((line) => {
                      const prod = productById.get(line.productId);
                      const f = lineForms[line.productId] ?? { receivedQty: line.dispatchedQty, damagedQty: 0, remarks: '' };
                      const accepted = Math.max(0, f.receivedQty - f.damagedQty);
                      const expected = activeOrder.receiptPendingManagerConfirm
                        ? line.dispatchedQty
                        : Math.max(0, line.dispatchedQty - line.receivedQty);
                      const shortage = Math.max(0, expected - f.receivedQty);
                      const excess = Math.max(0, f.receivedQty - expected);

                      return (
                        <tr key={line.productId}>
                          <td className="py-2.5 px-3">
                            <p className="font-medium text-slate-900">{prod?.name}</p>
                            <p className="font-mono text-slate-500">{prod?.sku}</p>
                            {(shortage > 0 || excess > 0) && (
                              <p className="text-[11px] font-medium text-amber-700 mt-0.5">
                                {shortage > 0 ? `Shortage: ${shortage}` : `Excess: ${excess}`}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {expected}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <input
                              type="number"
                              min={0}
                              aria-label={`Physical received for ${prod?.sku}`}
                              value={f.receivedQty}
                              onChange={(e) => {
                                const recv = Math.max(0, Number(e.target.value) || 0);
                                setLineForms({
                                  ...lineForms,
                                  [line.productId]: {
                                    ...f,
                                    receivedQty: recv,
                                    damagedQty: Math.min(f.damagedQty, recv),
                                  },
                                });
                              }}
                              className="w-20 px-2 py-1 text-right font-mono border border-slate-300 rounded"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <input
                              type="number"
                              min={0}
                              max={f.receivedQty}
                              aria-label={`Damaged quantity for ${prod?.sku}`}
                              value={f.damagedQty}
                              onChange={(e) => {
                                const dmg = Math.max(0, Math.min(f.receivedQty, Number(e.target.value) || 0));
                                setLineForms({
                                  ...lineForms,
                                  [line.productId]: { ...f, damagedQty: dmg },
                                });
                              }}
                              className="w-20 px-2 py-1 text-right font-mono border border-slate-300 rounded"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                            {accepted}
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="text"
                              value={f.remarks}
                              placeholder="Discrepancy note..."
                              onChange={(e) =>
                                setLineForms({
                                  ...lineForms,
                                  [line.productId]: { ...f, remarks: e.target.value },
                                })
                              }
                              className="w-full min-w-[130px] px-2 py-1 border border-slate-300 rounded"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setActiveOrder(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmReceipt}
                  className="px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700 transition-colors"
                >
                  {perms.canConfirmReceipt
                    ? 'Confirm & Post Branch Inventory'
                    : 'Submit Counts for Manager Sign-Off'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Discrepancy Resolution Modal */}
      {resolvingCase && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Update Discrepancy Case"
        >
          <div className="surface-card rounded-2xl max-w-md w-full shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                Update Discrepancy ({resolvingCase.type})
              </h2>
              <button
                type="button"
                onClick={() => setResolvingCase(null)}
                aria-label="Close discrepancy modal"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleResolveSubmit} className="p-6 space-y-4">
              <div>
                <label htmlFor="dsc-status" className="block text-xs font-medium text-slate-700 mb-1">
                  Case Status
                </label>
                <select
                  id="dsc-status"
                  value={resolveStatus}
                  onChange={(e) => setResolveStatus(e.target.value as DiscrepancyStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                >
                  <option value="Under Investigation">Under Investigation</option>
                  <option value="Resolved">Resolved</option>
                </select>
              </div>
              <div>
                <label htmlFor="dsc-notes" className="block text-xs font-medium text-slate-700 mb-1">
                  Investigation / Resolution Notes
                </label>
                <textarea
                  id="dsc-notes"
                  rows={3}
                  required
                  value={resolveNotes}
                  onChange={(e) => setResolveNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setResolvingCase(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700"
                >
                  Save Resolution
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
