import { Printer, X } from 'lucide-react';
import type { Branch, Product, ReplenishmentOrder } from '../domain/types';
import { formatShortDate } from '../utils/exportCsv';

export type PrintableDocType = 'ORDER_SUMMARY' | 'PICKING_LIST' | 'DISPATCH_CHALLAN' | 'RECEIPT_CONFIRMATION';

interface Props {
  order: ReplenishmentOrder;
  docType: PrintableDocType;
  branches: Branch[];
  products: Product[];
  onClose: () => void;
}

const DOC_TITLES: Record<PrintableDocType, string> = {
  ORDER_SUMMARY: 'Replenishment Order Summary',
  PICKING_LIST: 'Central Store Picking List',
  DISPATCH_CHALLAN: 'Stock Transfer Dispatch Note / Challan',
  RECEIPT_CONFIRMATION: 'Branch Goods Receipt Confirmation',
};

export function PrintableDocumentModal({ order, docType, branches, products, onClose }: Props) {
  const sourceBranch = branches.find((b) => b.id === order.sourceBranchId);
  const destBranch = branches.find((b) => b.id === order.destinationBranchId);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={DOC_TITLES[docType]}
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-3xl w-full shadow-xl overflow-hidden my-8">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 no-print">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{DOC_TITLES[docType]}</h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono">
              Ref: {order.dispatchRef || order.orderNumber}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700 transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Document
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document preview"
              className="p-2 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-8 space-y-6 text-slate-900">
          <div className="flex items-start justify-between border-b border-slate-200 pb-5">
            <div>
              <p className="text-lg font-bold tracking-tight text-slate-900 font-display">
                Pi Square StockOS
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Centralized B2B Branch Ordering &amp; Inventory Control
              </p>
            </div>
            <div className="text-right">
              <p className="text-sm font-semibold text-slate-900">{DOC_TITLES[docType]}</p>
              <p className="text-xs font-mono text-slate-600 mt-1">Order: {order.orderNumber}</p>
              {order.dispatchRef && (
                <p className="text-xs font-mono text-slate-600">Challan: {order.dispatchRef}</p>
              )}
              <p className="text-xs text-slate-500 mt-0.5">
                Date: {formatShortDate(order.dispatchDate || order.updatedAt)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
            <div>
              <p className="font-semibold text-slate-900 mb-1">Source Main Branch</p>
              <p className="text-slate-700 font-medium">
                {sourceBranch?.name} ({sourceBranch?.code})
              </p>
              <p className="text-slate-500 mt-0.5">{sourceBranch?.address}</p>
              <p className="text-slate-500 mt-0.5">
                Contact: {sourceBranch?.contactName} · {sourceBranch?.contactPhone}
              </p>
            </div>
            <div>
              <p className="font-semibold text-slate-900 mb-1">Destination Sub-Branch</p>
              <p className="text-slate-700 font-medium">
                {destBranch?.name} ({destBranch?.code})
              </p>
              <p className="text-slate-500 mt-0.5">{destBranch?.address}</p>
              <p className="text-slate-500 mt-0.5">
                Contact: {destBranch?.contactName} · {destBranch?.contactPhone}
              </p>
            </div>
          </div>

          {(order.transporter || order.trackingRef || order.requiredByDate) && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 border-y border-slate-200 text-xs">
              <div>
                <p className="text-slate-500">Status</p>
                <p className="font-semibold text-slate-900 mt-0.5">{order.status}</p>
              </div>
              <div>
                <p className="text-slate-500">Required By</p>
                <p className="font-mono text-slate-900 mt-0.5">{order.requiredByDate}</p>
              </div>
              <div>
                <p className="text-slate-500">Transporter</p>
                <p className="text-slate-900 mt-0.5">{order.transporter || '—'}</p>
              </div>
              <div>
                <p className="text-slate-500">Tracking Ref</p>
                <p className="font-mono text-slate-900 mt-0.5">{order.trackingRef || '—'}</p>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-300 text-slate-600">
                  <th className="py-2 pr-3 font-semibold">SKU</th>
                  <th className="py-2 pr-3 font-semibold">Product Description</th>
                  <th className="py-2 px-2 font-semibold text-right">UOM</th>
                  <th className="py-2 px-2 font-semibold text-right">Req</th>
                  <th className="py-2 px-2 font-semibold text-right">Appr</th>
                  {(docType === 'PICKING_LIST' || docType === 'DISPATCH_CHALLAN') && (
                    <th className="py-2 px-2 font-semibold text-right">Picked/Packed</th>
                  )}
                  {docType === 'DISPATCH_CHALLAN' && (
                    <th className="py-2 pl-2 font-semibold text-right">Dispatched</th>
                  )}
                  {docType === 'RECEIPT_CONFIRMATION' && (
                    <>
                      <th className="py-2 px-2 font-semibold text-right">Dispatched</th>
                      <th className="py-2 px-2 font-semibold text-right">Accepted</th>
                      <th className="py-2 pl-2 font-semibold text-right">Short/Dmg</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {order.lines.map((line) => {
                  const prod = products.find((p) => p.id === line.productId);
                  return (
                    <tr key={line.productId}>
                      <td className="py-2.5 pr-3 font-mono text-slate-800">{prod?.sku}</td>
                      <td className="py-2.5 pr-3 text-slate-900">
                        <div>{prod?.name}</div>
                        {prod?.variant && <div className="text-slate-500">{prod.variant}</div>}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-600">{prod?.uom}</td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums">{line.requestedQty}</td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums">{line.approvedQty}</td>
                      {(docType === 'PICKING_LIST' || docType === 'DISPATCH_CHALLAN') && (
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                          {line.pickedQty} / {line.packedQty}
                        </td>
                      )}
                      {docType === 'DISPATCH_CHALLAN' && (
                        <td className="py-2.5 pl-2 text-right font-mono font-semibold tabular-nums">
                          {line.dispatchedQty}
                        </td>
                      )}
                      {docType === 'RECEIPT_CONFIRMATION' && (
                        <>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">{line.dispatchedQty}</td>
                          <td className="py-2.5 px-2 text-right font-mono font-semibold tabular-nums text-emerald-700">
                            {line.acceptedQty}
                          </td>
                          <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-red-700">
                            {line.shortageQty + line.damagedQty}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {(order.remarks || order.decisionRemarks || order.deliveryNotes) && (
            <div className="text-xs space-y-1.5 pt-2 border-t border-slate-200">
              {order.remarks && (
                <p>
                  <span className="font-semibold text-slate-700">Branch Remarks: </span>
                  <span className="text-slate-600">{order.remarks}</span>
                </p>
              )}
              {order.decisionRemarks && (
                <p>
                  <span className="font-semibold text-slate-700">Approval Remarks: </span>
                  <span className="text-slate-600">{order.decisionRemarks}</span>
                </p>
              )}
              {order.deliveryNotes && (
                <p>
                  <span className="font-semibold text-slate-700">Delivery Instructions: </span>
                  <span className="text-slate-600">{order.deliveryNotes}</span>
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-3 gap-6 pt-8 text-xs text-slate-500">
            <div className="border-t border-slate-300 pt-2">
              <p className="font-medium text-slate-800">Prepared By</p>
              <p>{order.createdBy}</p>
            </div>
            <div className="border-t border-slate-300 pt-2">
              <p className="font-medium text-slate-800">Approved / Dispatched By</p>
              <p>{order.approverName || 'Pending Sign-off'}</p>
            </div>
            <div className="border-t border-slate-300 pt-2">
              <p className="font-medium text-slate-800">Received &amp; Verified By</p>
              <p>{order.receiptSubmittedBy || 'Branch Authorized Signatory'}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
