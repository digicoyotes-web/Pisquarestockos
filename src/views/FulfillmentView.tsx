import { useState } from 'react';
import { ClipboardList, Truck, X } from 'lucide-react';
import type { ReplenishmentOrder, WorkspaceState, WorkspaceUser } from '../domain/types';
import { getPermissions } from '../domain/permissions';
import { dispatchOrder, updateFulfillmentStage } from '../domain/inventoryEngine';
import { OrderStatusText, PriorityText } from '../components/StatusText';
import type { PrintableDocType } from '../components/PrintableDocumentModal';

interface Props {
  state: WorkspaceState;
  fullState: WorkspaceState;
  currentUser: WorkspaceUser;
  onUpdateState: (next: WorkspaceState, toast: string) => void;
  onPrintDoc: (order: ReplenishmentOrder, docType: PrintableDocType) => void;
}

export function FulfillmentView({ fullState, currentUser, onUpdateState, onPrintDoc }: Props) {
  const perms = getPermissions(currentUser.role);
  const [selectedOrder, setSelectedOrder] = useState<ReplenishmentOrder | null>(null);
  const [pickedMap, setPickedMap] = useState<Record<string, number>>({});
  const [packedMap, setPackedMap] = useState<Record<string, number>>({});
  const [dispatchDate, setDispatchDate] = useState('2026-12-10');
  const [transporter, setTransporter] = useState('BlueDart Surface Freight');
  const [trackingRef, setTrackingRef] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [error, setError] = useState('');

  const branchById = new Map(fullState.branches.map((b) => [b.id, b]));
  const productById = new Map(fullState.products.map((p) => [p.id, p]));

  const activeQueue = fullState.orders.filter((o) =>
    ['Approved', 'Partially Approved', 'Picking', 'Packed'].includes(o.status),
  );
  const dispatchedHistory = fullState.orders.filter((o) =>
    ['Dispatched', 'In Transit', 'Partially Received', 'Received', 'Closed'].includes(o.status) && o.dispatchRef,
  );

  const openFulfillmentDesk = (ord: ReplenishmentOrder) => {
    const pMap: Record<string, number> = {};
    const pkMap: Record<string, number> = {};
    for (const line of ord.lines) {
      pMap[line.productId] = line.pickedQty > 0 ? line.pickedQty : line.approvedQty;
      pkMap[line.productId] = line.packedQty > 0 ? line.packedQty : line.approvedQty;
    }
    setPickedMap(pMap);
    setPackedMap(pkMap);
    setDispatchDate('2026-12-10');
    setTransporter('BlueDart Surface Freight');
    setTrackingRef('');
    setDeliveryNotes('');
    setError('');
    setSelectedOrder(ord);
  };

  const handleStageUpdate = (stage: 'Picking' | 'Packed') => {
    if (!selectedOrder) return;
    setError('');
    const lineUpdates = selectedOrder.lines.map((l) => ({
      productId: l.productId,
      pickedQty: pickedMap[l.productId] ?? l.approvedQty,
      packedQty: packedMap[l.productId] ?? l.approvedQty,
    }));
    const res = updateFulfillmentStage(fullState, currentUser, selectedOrder.id, stage, lineUpdates);
    if (!res.ok) {
      setError(res.error ?? 'Failed to update stage.');
      return;
    }
    onUpdateState(res.state, `${selectedOrder.orderNumber} updated to ${stage}.`);
    setSelectedOrder(res.data ?? null);
  };

  const handleDispatch = () => {
    if (!selectedOrder) return;
    setError('');
    const res = dispatchOrder(fullState, currentUser, selectedOrder.id, {
      dispatchDate,
      transporter,
      trackingRef,
      deliveryNotes,
      packedQuantities: packedMap,
    });
    if (!res.ok) {
      setError(res.error ?? 'Dispatch failed.');
      return;
    }
    onUpdateState(
      res.state,
      `Dispatched ${selectedOrder.orderNumber} under challan ${res.data?.dispatchRef} (stock moved to In-Transit).`,
    );
    setSelectedOrder(null);
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Allocation, Picking, Packing &amp; Dispatch
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Generate picking lists from approved quantities, flag short picks, and issue dispatch challans moving stock to In-Transit.
        </p>
      </div>

      {/* Pending Fulfillment Queue */}
      <section className="surface-card rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Central Fulfilment Queue ({activeQueue.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Approved orders with reserved stock ready for warehouse picking and dispatch
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Order Ref</th>
                <th className="py-3 px-4">Destination</th>
                <th className="py-3 px-4">Priority</th>
                <th className="py-3 px-4 text-right">Approved Units</th>
                <th className="py-3 px-4">Stage</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {activeQueue.map((ord) => {
                const dest = branchById.get(ord.destinationBranchId);
                const approvedTotal = ord.lines.reduce((s, l) => s + l.approvedQty, 0);
                return (
                  <tr key={ord.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4 font-mono font-semibold text-slate-900">
                      {ord.orderNumber}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-slate-900">{dest?.name}</p>
                      <p className="text-slate-500 font-mono">{dest?.code}</p>
                    </td>
                    <td className="py-3.5 px-4">
                      <PriorityText priority={ord.priority} />
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900">
                      {approvedTotal}
                    </td>
                    <td className="py-3.5 px-4">
                      <OrderStatusText status={ord.status} />
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-3">
                      <button
                        type="button"
                        onClick={() => onPrintDoc(ord, 'PICKING_LIST')}
                        className="text-slate-600 hover:text-slate-900 font-medium inline-flex items-center gap-1"
                      >
                        <ClipboardList className="w-3.5 h-3.5" />
                        Picking List
                      </button>
                      {perms.canPickPackDispatch && (
                        <button
                          type="button"
                          onClick={() => openFulfillmentDesk(ord)}
                          className="px-3 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded hover:bg-indigo-700 transition-colors inline-flex items-center gap-1.5"
                        >
                          <Truck className="w-3.5 h-3.5" />
                          Pick &amp; Dispatch
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {activeQueue.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                    No approved orders are currently waiting in the picking queue.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Dispatches Register */}
      <section className="surface-card rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Issued Dispatch Challans</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Challan / Order</th>
                <th className="py-3 px-4">Destination</th>
                <th className="py-3 px-4">Transporter &amp; Tracking</th>
                <th className="py-3 px-4 text-right">Dispatched Units</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Document</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {dispatchedHistory.map((ord) => {
                const dest = branchById.get(ord.destinationBranchId);
                const qty = ord.lines.reduce((s, l) => s + l.dispatchedQty, 0);
                return (
                  <tr key={ord.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <p className="font-mono font-semibold text-slate-900">{ord.dispatchRef}</p>
                      <p className="font-mono text-slate-500">{ord.orderNumber} · {ord.dispatchDate}</p>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800">{dest?.name}</td>
                    <td className="py-3 px-4 text-slate-600">
                      {ord.transporter} · <span className="font-mono">{ord.trackingRef}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">{qty}</td>
                    <td className="py-3 px-4">
                      <OrderStatusText status={ord.status} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onPrintDoc(ord, 'DISPATCH_CHALLAN')}
                        className="text-indigo-600 hover:text-indigo-800 font-medium"
                      >
                        Print Challan
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Pick, Pack & Dispatch Modal */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={`Fulfill ${selectedOrder.orderNumber}`}
        >
          <div className="surface-card rounded-2xl max-w-3xl w-full shadow-xl overflow-hidden my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Pick, Pack &amp; Dispatch — {selectedOrder.orderNumber}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Destination: {branchById.get(selectedOrder.destinationBranchId)?.name} · Current Stage: {selectedOrder.status}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                aria-label="Close dispatch modal"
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
                      <th className="py-2.5 px-3 font-medium text-right">Approved</th>
                      <th className="py-2.5 px-3 font-medium text-right">Picked Qty</th>
                      <th className="py-2.5 px-3 font-medium text-right">Packed Qty</th>
                      <th className="py-2.5 px-3 font-medium">Pick Check</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedOrder.lines.map((line) => {
                      const prod = productById.get(line.productId);
                      const picked = pickedMap[line.productId] ?? line.approvedQty;
                      const packed = packedMap[line.productId] ?? line.approvedQty;
                      const isShortPick = packed < line.approvedQty;
                      return (
                        <tr key={line.productId}>
                          <td className="py-2.5 px-3">
                            <p className="font-medium text-slate-900">{prod?.name}</p>
                            <p className="font-mono text-slate-500">{prod?.sku}</p>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                            {line.approvedQty}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <input
                              type="number"
                              min={0}
                              max={line.approvedQty}
                              aria-label={`Picked quantity for ${prod?.sku}`}
                              value={picked}
                              onChange={(e) => {
                                const v = Math.max(0, Math.min(line.approvedQty, Number(e.target.value) || 0));
                                setPickedMap({ ...pickedMap, [line.productId]: v });
                                if (packed > v) setPackedMap({ ...packedMap, [line.productId]: v });
                              }}
                              className="w-20 px-2 py-1 text-right font-mono border border-slate-300 rounded"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <input
                              type="number"
                              min={0}
                              max={picked}
                              aria-label={`Packed quantity for ${prod?.sku}`}
                              value={packed}
                              onChange={(e) => {
                                const v = Math.max(0, Math.min(picked, Number(e.target.value) || 0));
                                setPackedMap({ ...packedMap, [line.productId]: v });
                              }}
                              className="w-20 px-2 py-1 text-right font-mono border border-slate-300 rounded"
                            />
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className={isShortPick ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-medium'}>
                              {isShortPick ? `Short Pick (-${line.approvedQty - packed})` : 'Full Match'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="dsp-date" className="block text-xs font-medium text-slate-700 mb-1">
                    Dispatch Date
                  </label>
                  <input
                    id="dsp-date"
                    type="date"
                    value={dispatchDate}
                    onChange={(e) => setDispatchDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="dsp-transporter" className="block text-xs font-medium text-slate-700 mb-1">
                    Transporter / Carrier
                  </label>
                  <input
                    id="dsp-transporter"
                    type="text"
                    required
                    value={transporter}
                    onChange={(e) => setTransporter(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="dsp-tracking" className="block text-xs font-medium text-slate-700 mb-1">
                    AWB / Tracking Reference
                  </label>
                  <input
                    id="dsp-tracking"
                    type="text"
                    value={trackingRef}
                    onChange={(e) => setTrackingRef(e.target.value)}
                    placeholder="Auto-generated if blank"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="dsp-notes" className="block text-xs font-medium text-slate-700 mb-1">
                  Shipment &amp; Delivery Notes
                </label>
                <input
                  id="dsp-notes"
                  type="text"
                  value={deliveryNotes}
                  onChange={(e) => setDeliveryNotes(e.target.value)}
                  placeholder="Seal numbers, gate instructions, or pallet count..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleStageUpdate('Picking')}
                    className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                  >
                    Mark Picking
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStageUpdate('Packed')}
                    className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                  >
                    Mark Packed
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedOrder(null)}
                    className="px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleDispatch}
                    className="px-4 py-2 text-xs font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700 transition-colors"
                  >
                    Confirm Dispatch &amp; Issue Challan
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
