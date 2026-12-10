import { useState } from 'react';
import { FileText, Plus, X } from 'lucide-react';
import type { OrderStatus, ReplenishmentOrder, WorkspaceState, WorkspaceUser } from '../domain/types';
import { getPermissions } from '../domain/permissions';
import {
  closeOrder,
  getStockMetrics,
  reviewReplenishmentOrder,
  submitOrCancelDraftOrder,
} from '../domain/inventoryEngine';
import { OrderStatusText, PriorityText } from '../components/StatusText';
import type { PrintableDocType } from '../components/PrintableDocumentModal';

interface Props {
  state: WorkspaceState;
  fullState: WorkspaceState;
  currentUser: WorkspaceUser;
  globalSearch: string;
  onUpdateState: (next: WorkspaceState, toast: string) => void;
  onOpenNewOrder: () => void;
  onPrintDoc: (order: ReplenishmentOrder, docType: PrintableDocType) => void;
}

type StatusGroup = 'ALL' | 'PENDING' | 'APPROVED' | 'IN_TRANSIT' | 'COMPLETED';

export function OrdersView({
  state,
  fullState,
  currentUser,
  globalSearch,
  onUpdateState,
  onOpenNewOrder,
  onPrintDoc,
}: Props) {
  const perms = getPermissions(currentUser.role);
  const [group, setGroup] = useState<StatusGroup>('ALL');
  const [reviewOrder, setReviewOrder] = useState<ReplenishmentOrder | null>(null);
  const [approvedQtys, setApprovedQtys] = useState<Record<string, number>>({});
  const [decisionRemarks, setDecisionRemarks] = useState('');
  const [reviewError, setReviewError] = useState('');

  const branchById = new Map(fullState.branches.map((b) => [b.id, b]));
  const productById = new Map(fullState.products.map((p) => [p.id, p]));

  const matchesGroup = (status: OrderStatus): boolean => {
    if (group === 'ALL') return true;
    if (group === 'PENDING') return ['Draft', 'Submitted', 'Under Review', 'Revision Requested', 'On Hold'].includes(status);
    if (group === 'APPROVED') return ['Approved', 'Partially Approved', 'Picking', 'Packed'].includes(status);
    if (group === 'IN_TRANSIT') return ['Dispatched', 'In Transit', 'Partially Received'].includes(status);
    return ['Received', 'Closed', 'Rejected', 'Cancelled'].includes(status);
  };

  const filteredOrders = state.orders.filter((ord) => {
    if (!matchesGroup(ord.status)) return false;
    if (globalSearch.trim()) {
      const q = globalSearch.toLowerCase();
      const br = branchById.get(ord.destinationBranchId);
      const skuHit = ord.lines.some((l) => {
        const p = productById.get(l.productId);
        return p?.sku.toLowerCase().includes(q) || p?.name.toLowerCase().includes(q);
      });
      return (
        ord.orderNumber.toLowerCase().includes(q) ||
        ord.dispatchRef.toLowerCase().includes(q) ||
        (br?.name.toLowerCase().includes(q) ?? false) ||
        (br?.code.toLowerCase().includes(q) ?? false) ||
        skuHit
      );
    }
    return true;
  });

  const openReviewModal = (ord: ReplenishmentOrder) => {
    const initial: Record<string, number> = {};
    for (const line of ord.lines) {
      const centralAtp = getStockMetrics(fullState.stockBalances, ord.sourceBranchId, line.productId).available;
      initial[line.productId] = Math.min(line.requestedQty, centralAtp);
    }
    setApprovedQtys(initial);
    setDecisionRemarks('');
    setReviewError('');
    setReviewOrder(ord);
  };

  const submitReview = (decision: 'APPROVE' | 'REJECT' | 'REVISION_REQUESTED' | 'ON_HOLD') => {
    if (!reviewOrder) return;
    setReviewError('');
    const res = reviewReplenishmentOrder(fullState, currentUser, reviewOrder.id, {
      decision,
      decisionRemarks,
      approvedQuantities: approvedQtys,
    });
    if (!res.ok) {
      setReviewError(res.error ?? 'Decision failed.');
      return;
    }
    onUpdateState(
      res.state,
      `Order ${reviewOrder.orderNumber} updated to ${res.data?.status}.`,
    );
    setReviewOrder(null);
  };

  const handleDraftAction = (ord: ReplenishmentOrder, action: 'SUBMIT' | 'CANCEL') => {
    const res = submitOrCancelDraftOrder(fullState, currentUser, ord.id, action);
    if (res.ok) {
      onUpdateState(
        res.state,
        action === 'SUBMIT'
          ? `Submitted ${ord.orderNumber} for Main Branch review.`
          : `Cancelled ${ord.orderNumber}.`,
      );
    }
  };

  const handleCloseOrder = (ord: ReplenishmentOrder) => {
    const res = closeOrder(fullState, currentUser, ord.id);
    if (res.ok) {
      onUpdateState(res.state, `Closed ${ord.orderNumber}.`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Replenishment Orders
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Structured Sub-Branch ordering workflow with Main Branch ATP verification, approval controls, and traceability.
          </p>
        </div>

        {perms.canCreateOrders && (
          <button
            type="button"
            onClick={onOpenNewOrder}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0 shadow-[0_1px_2px_rgba(79,70,229,0.22)]"
          >
            <Plus className="w-4 h-4" />
            New Replenishment Order
          </button>
        )}
      </div>

      {/* Status Filter Segmented Bar */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/65 rounded-lg w-fit">
        {(
          [
            ['ALL', 'All Orders'],
            ['PENDING', 'Pending & Drafts'],
            ['APPROVED', 'Approved / Picking'],
            ['IN_TRANSIT', 'In Transit'],
            ['COMPLETED', 'Received & Closed'],
          ] as Array<[StatusGroup, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setGroup(key)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              group === key
                ? 'bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Order Register Table */}
      <div className="surface-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                <th className="py-3 pl-4 pr-3 whitespace-nowrap">Order &amp; Challan</th>
                <th className="py-3 px-3 whitespace-nowrap">Destination Branch</th>
                <th className="py-3 px-3 whitespace-nowrap">Priority</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Req / Appr / Recv</th>
                <th className="py-3 px-3 whitespace-nowrap">Status</th>
                <th className="py-3 px-3 whitespace-nowrap">Required By</th>
                <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredOrders.map((ord) => {
                const dest = branchById.get(ord.destinationBranchId);
                const reqQty = ord.lines.reduce((s, l) => s + l.requestedQty, 0);
                const apprQty = ord.lines.reduce((s, l) => s + l.approvedQty, 0);
                const recvQty = ord.lines.reduce((s, l) => s + l.acceptedQty, 0);
                const canReview =
                  perms.canApproveOrders && ['Submitted', 'Under Review', 'On Hold'].includes(ord.status);
                const canSubmitDraft =
                  perms.canCreateOrders && ['Draft', 'Revision Requested'].includes(ord.status);
                const canCancelDraft =
                  perms.canCreateOrders && ['Draft', 'Submitted', 'Revision Requested'].includes(ord.status);
                const canClose =
                  perms.canApproveOrders && ['Received', 'Partially Received'].includes(ord.status);

                return (
                  <tr key={ord.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 pl-4 pr-3 whitespace-nowrap">
                      <p className="font-mono font-semibold text-slate-900">{ord.orderNumber}</p>
                      <p className="text-slate-500 mt-0.5 font-mono text-[11px]">
                        {ord.lines.length} SKU{ord.lines.length > 1 ? 's' : ''}
                        {ord.dispatchRef ? ` · ${ord.dispatchRef}` : ''}
                      </p>
                    </td>
                    <td className="py-3.5 px-3">
                      <p className="font-medium text-slate-900 truncate max-w-[180px]">{dest?.name}</p>
                      <p className="text-slate-500 mt-0.5 truncate max-w-[180px]">
                        <span className="font-mono">{dest?.code}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{ord.createdBy}</span>
                      </p>
                    </td>
                    <td className="py-3.5 px-3">
                      <PriorityText priority={ord.priority} />
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {reqQty} / {apprQty} / {recvQty}
                    </td>
                    <td className="py-3.5 px-3">
                      <OrderStatusText status={ord.status} />
                      {ord.decisionRemarks && (
                        <p className="text-[11px] text-slate-500 mt-0.5 max-w-[140px] truncate" title={ord.decisionRemarks}>
                          {ord.decisionRemarks}
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {ord.requiredByDate}
                    </td>
                    <td className="py-3.5 pl-3 pr-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {canReview && (
                          <button
                            type="button"
                            onClick={() => openReviewModal(ord)}
                            className="px-2.5 py-1 text-xs font-medium bg-indigo-600 text-white rounded hover:bg-indigo-700 transition-colors"
                          >
                            Review
                          </button>
                        )}
                        {canSubmitDraft && (
                          <button
                            type="button"
                            onClick={() => handleDraftAction(ord, 'SUBMIT')}
                            className="text-indigo-600 hover:text-indigo-800 font-medium"
                          >
                            Submit
                          </button>
                        )}
                        {canCancelDraft && (
                          <button
                            type="button"
                            onClick={() => handleDraftAction(ord, 'CANCEL')}
                            className="text-red-700 hover:text-red-900 font-medium"
                          >
                            Cancel
                          </button>
                        )}
                        {canClose && (
                          <button
                            type="button"
                            onClick={() => handleCloseOrder(ord)}
                            className="text-emerald-700 hover:text-emerald-900 font-medium"
                          >
                            Close
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onPrintDoc(ord, 'ORDER_SUMMARY')}
                          aria-label={`Print summary for ${ord.orderNumber}`}
                          className="text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Summary
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredOrders.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                    No replenishment orders match the current status or search filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Main Branch Order Review & Allocation Modal */}
      {reviewOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={`Review ${reviewOrder.orderNumber}`}
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full shadow-[0_24px_48px_-12px_rgba(15,23,42,0.28)] overflow-hidden my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Review &amp; Approve {reviewOrder.orderNumber}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Requested by {branchById.get(reviewOrder.destinationBranchId)?.name} · Priority: {reviewOrder.priority}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewOrder(null)}
                aria-label="Close review modal"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {reviewError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700" role="alert">
                  {reviewError}
                </div>
              )}

              {reviewOrder.remarks && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700">
                  <span className="font-semibold text-slate-900">Branch Remarks: </span>
                  {reviewOrder.remarks}
                </div>
              )}

              <div className="border border-slate-200 rounded-md overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 px-3 font-medium">SKU &amp; Product</th>
                      <th className="py-2.5 px-3 font-medium text-right">Central On-Hand</th>
                      <th className="py-2.5 px-3 font-medium text-right">Central ATP</th>
                      <th className="py-2.5 px-3 font-medium text-right">Requested</th>
                      <th className="py-2.5 px-3 font-medium text-right">Approve Qty</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reviewOrder.lines.map((line) => {
                      const prod = productById.get(line.productId);
                      const central = getStockMetrics(
                        fullState.stockBalances,
                        reviewOrder.sourceBranchId,
                        line.productId,
                      );
                      return (
                        <tr key={line.productId}>
                          <td className="py-2.5 px-3">
                            <p className="font-medium text-slate-900">{prod?.name}</p>
                            <p className="font-mono text-slate-500">{prod?.sku}</p>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {central.onHand}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                            {central.available}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                            {line.requestedQty}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <input
                              type="number"
                              min={0}
                              max={Math.min(line.requestedQty, central.available)}
                              aria-label={`Approved quantity for ${prod?.sku}`}
                              value={approvedQtys[line.productId] ?? 0}
                              onChange={(e) =>
                                setApprovedQtys({
                                  ...approvedQtys,
                                  [line.productId]: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-20 px-2 py-1 text-right font-mono border border-slate-300 rounded"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div>
                <label htmlFor="rev-remarks" className="block text-xs font-medium text-slate-700 mb-1">
                  Approver Decision Remarks (required for Reject / Revision / Hold)
                </label>
                <textarea
                  id="rev-remarks"
                  rows={2}
                  value={decisionRemarks}
                  onChange={(e) => setDecisionRemarks(e.target.value)}
                  placeholder="Enter allocation remarks, partial fill reason, or revision instructions..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => submitReview('REJECT')}
                    className="px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50"
                  >
                    Reject Order
                  </button>
                  <button
                    type="button"
                    onClick={() => submitReview('REVISION_REQUESTED')}
                    className="px-3 py-2 text-xs font-medium text-amber-800 bg-white border border-amber-200 rounded-md hover:bg-amber-50"
                  >
                    Return for Revision
                  </button>
                  <button
                    type="button"
                    onClick={() => submitReview('ON_HOLD')}
                    className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                  >
                    Place On Hold
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setReviewOrder(null)}
                    className="px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => submitReview('APPROVE')}
                    className="px-4 py-2 text-xs font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700 transition-colors"
                  >
                    Approve &amp; Reserve Stock
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
