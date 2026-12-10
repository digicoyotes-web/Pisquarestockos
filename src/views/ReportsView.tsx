import { useState } from 'react';
import { Download, Printer } from 'lucide-react';
import type { WorkspaceState, WorkspaceUser } from '../domain/types';
import { getAvailableQty } from '../domain/inventoryEngine';
import { isBranchScopedUser } from '../domain/permissions';
import { exportRowsToCsv, formatCurrencyINR, formatDateTime } from '../utils/exportCsv';

interface Props {
  state: WorkspaceState;
  fullState: WorkspaceState;
  currentUser: WorkspaceUser;
}

type ReportKey =
  | 'BRANCH_SNAPSHOT'
  | 'PRODUCT_ACROSS_LOCATIONS'
  | 'STOCK_LEDGER'
  | 'ORDER_REGISTER'
  | 'FULFILMENT_FILL'
  | 'DISPATCH_IN_TRANSIT'
  | 'RECEIPT_DISCREPANCY'
  | 'LOW_STOCK_REORDER'
  | 'ADJUSTMENT_AUDIT';

const REPORT_LIST: Array<{ key: ReportKey; label: string }> = [
  { key: 'BRANCH_SNAPSHOT', label: 'Branch-wise Snapshot' },
  { key: 'PRODUCT_ACROSS_LOCATIONS', label: 'Product Across Locations' },
  { key: 'STOCK_LEDGER', label: 'Stock Movement Ledger' },
  { key: 'ORDER_REGISTER', label: 'Order Register' },
  { key: 'FULFILMENT_FILL', label: 'Fulfilment & Partial-Fill' },
  { key: 'DISPATCH_IN_TRANSIT', label: 'Dispatch & In-Transit' },
  { key: 'RECEIPT_DISCREPANCY', label: 'Receipt & Discrepancies' },
  { key: 'LOW_STOCK_REORDER', label: 'Low-Stock & Reorder' },
  { key: 'ADJUSTMENT_AUDIT', label: 'Adjustments & Audit' },
];

export function ReportsView({ state, fullState, currentUser }: Props) {
  const isScoped = isBranchScopedUser(currentUser);
  const [selectedReport, setSelectedReport] = useState<ReportKey>('BRANCH_SNAPSHOT');
  const [branchFilter, setBranchFilter] = useState<string>(isScoped ? currentUser.branchId : 'ALL');

  const branchById = new Map(fullState.branches.map((b) => [b.id, b]));
  const productById = new Map(fullState.products.map((p) => [p.id, p]));

  const buildReportData = (): { headers: string[]; rows: Array<Array<string | number>> } => {
    switch (selectedReport) {
      case 'BRANCH_SNAPSHOT': {
        const branches = fullState.branches.filter(
          (b) => (!isScoped || b.id === currentUser.branchId) && (branchFilter === 'ALL' || b.id === branchFilter),
        );
        return {
          headers: ['Branch Code', 'Branch Name', 'Type', 'Active', 'On-Hand', 'Reserved', 'Available', 'In-Transit', 'Valuation (INR)'],
          rows: branches.map((b) => {
            const bals = state.stockBalances.filter((s) => s.branchId === b.id);
            const onHand = bals.reduce((sum, s) => sum + s.onHand, 0);
            const reserved = bals.reduce((sum, s) => sum + s.reserved, 0);
            const inTransit = bals.reduce((sum, s) => sum + s.inTransit, 0);
            const val = bals.reduce((sum, s) => sum + s.onHand * (productById.get(s.productId)?.unitCost ?? 0), 0);
            return [
              b.code,
              b.name,
              b.type === 'MAIN_BRANCH' ? 'Main Branch' : 'Sub-Branch',
              b.active ? 'Active' : 'Inactive',
              onHand,
              reserved,
              Math.max(0, onHand - reserved),
              inTransit,
              formatCurrencyINR(val),
            ];
          }),
        };
      }

      case 'PRODUCT_ACROSS_LOCATIONS': {
        return {
          headers: ['SKU', 'Product Name', 'Category', 'Total On-Hand', 'Total Reserved', 'Total Available', 'Total In-Transit', 'Est. Value'],
          rows: fullState.products.map((p) => {
            const bals = state.stockBalances.filter(
              (s) => s.productId === p.id && (branchFilter === 'ALL' || s.branchId === branchFilter),
            );
            const onHand = bals.reduce((sum, s) => sum + s.onHand, 0);
            const reserved = bals.reduce((sum, s) => sum + s.reserved, 0);
            const inTransit = bals.reduce((sum, s) => sum + s.inTransit, 0);
            return [
              p.sku,
              p.name,
              p.category,
              onHand,
              reserved,
              Math.max(0, onHand - reserved),
              inTransit,
              formatCurrencyINR(onHand * p.unitCost),
            ];
          }),
        };
      }

      case 'STOCK_LEDGER': {
        const entries = state.ledgerEntries.filter((e) => branchFilter === 'ALL' || e.branchId === branchFilter);
        return {
          headers: ['Date', 'Reference', 'Movement', 'SKU', 'Branch', 'Delta', 'Bal After', 'Actor', 'Reason'],
          rows: entries.map((e) => [
            formatDateTime(e.createdAt),
            e.reference,
            e.movementType.replace(/_/g, ' '),
            productById.get(e.productId)?.sku ?? e.productId,
            branchById.get(e.branchId)?.name ?? e.branchId,
            e.quantityDelta > 0 ? `+${e.quantityDelta}` : e.quantityDelta,
            e.balanceAfter,
            e.createdBy,
            e.reason,
          ]),
        };
      }

      case 'ORDER_REGISTER': {
        const orders = state.orders.filter(
          (o) => branchFilter === 'ALL' || o.destinationBranchId === branchFilter || o.sourceBranchId === branchFilter,
        );
        return {
          headers: ['Order Number', 'Destination', 'Priority', 'Status', 'Required By', 'Req Units', 'Appr Units', 'Created By'],
          rows: orders.map((o) => [
            o.orderNumber,
            branchById.get(o.destinationBranchId)?.name ?? o.destinationBranchId,
            o.priority,
            o.status,
            o.requiredByDate,
            o.lines.reduce((s, l) => s + l.requestedQty, 0),
            o.lines.reduce((s, l) => s + l.approvedQty, 0),
            o.createdBy,
          ]),
        };
      }

      case 'FULFILMENT_FILL': {
        const orders = state.orders.filter(
          (o) => branchFilter === 'ALL' || o.destinationBranchId === branchFilter,
        );
        return {
          headers: ['Order Number', 'Branch', 'Status', 'Requested', 'Approved', 'Dispatched', 'Accepted', 'Fill Rate'],
          rows: orders.map((o) => {
            const req = o.lines.reduce((s, l) => s + l.requestedQty, 0);
            const appr = o.lines.reduce((s, l) => s + l.approvedQty, 0);
            const dsp = o.lines.reduce((s, l) => s + l.dispatchedQty, 0);
            const acc = o.lines.reduce((s, l) => s + l.acceptedQty, 0);
            const fillPct = req > 0 ? `${Math.round((appr / req) * 100)}%` : '0%';
            return [
              o.orderNumber,
              branchById.get(o.destinationBranchId)?.name ?? o.destinationBranchId,
              o.status,
              req,
              appr,
              dsp,
              acc,
              fillPct,
            ];
          }),
        };
      }

      case 'DISPATCH_IN_TRANSIT': {
        const dispatches = state.orders.filter(
          (o) => o.dispatchRef && (branchFilter === 'ALL' || o.destinationBranchId === branchFilter),
        );
        return {
          headers: ['Challan Ref', 'Order Number', 'Destination', 'Dispatch Date', 'Transporter', 'Tracking', 'Units', 'Status'],
          rows: dispatches.map((o) => [
            o.dispatchRef,
            o.orderNumber,
            branchById.get(o.destinationBranchId)?.name ?? o.destinationBranchId,
            o.dispatchDate,
            o.transporter,
            o.trackingRef,
            o.lines.reduce((s, l) => s + l.dispatchedQty, 0),
            o.status,
          ]),
        };
      }

      case 'RECEIPT_DISCREPANCY': {
        const cases = state.discrepancies.filter((d) => branchFilter === 'ALL' || d.branchId === branchFilter);
        return {
          headers: ['Order', 'Challan', 'Branch', 'SKU', 'Type', 'Qty', 'Status', 'Reported By', 'Notes'],
          rows: cases.map((d) => [
            d.orderNumber,
            d.dispatchRef,
            branchById.get(d.branchId)?.name ?? d.branchId,
            productById.get(d.productId)?.sku ?? d.productId,
            d.type,
            d.quantity,
            d.status,
            d.createdBy,
            d.notes,
          ]),
        };
      }

      case 'LOW_STOCK_REORDER': {
        const rows = state.stockBalances
          .filter((b) => branchFilter === 'ALL' || b.branchId === branchFilter)
          .map((b) => {
            const prod = productById.get(b.productId);
            const avail = getAvailableQty(b);
            return { b, prod, avail };
          })
          .filter((r) => r.prod && r.prod.active && r.avail <= r.prod.reorderPoint);
        return {
          headers: ['Branch', 'SKU', 'Product', 'Available', 'In-Transit', 'Min Stock', 'Reorder Point', 'Suggested Order'],
          rows: rows.map(({ b, prod, avail }) => [
            branchById.get(b.branchId)?.name ?? b.branchId,
            prod!.sku,
            prod!.name,
            avail,
            b.inTransit,
            prod!.minStock,
            prod!.reorderPoint,
            Math.max(0, prod!.targetStock - avail - b.inTransit),
          ]),
        };
      }

      case 'ADJUSTMENT_AUDIT': {
        const adjEntries = state.ledgerEntries.filter(
          (e) =>
            ['OPENING_STOCK', 'CENTRAL_INWARD', 'ADJUSTMENT_DAMAGE', 'ADJUSTMENT_LOSS', 'ADJUSTMENT_EXPIRY', 'REVERSAL'].includes(
              e.movementType,
            ) &&
            (branchFilter === 'ALL' || e.branchId === branchFilter),
        );
        return {
          headers: ['Date', 'Reference', 'Type', 'Branch', 'SKU', 'Delta', 'Actor', 'Reason'],
          rows: adjEntries.map((e) => [
            formatDateTime(e.createdAt),
            e.reference,
            e.movementType.replace(/_/g, ' '),
            branchById.get(e.branchId)?.name ?? e.branchId,
            productById.get(e.productId)?.sku ?? e.productId,
            e.quantityDelta > 0 ? `+${e.quantityDelta}` : e.quantityDelta,
            e.createdBy,
            e.reason,
          ]),
        };
      }
    }
  };

  const { headers, rows } = buildReportData();
  const activeMeta = REPORT_LIST.find((r) => r.key === selectedReport)!;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Management Reports &amp; Exports
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            All 9 standard operational reports reconciled directly against transaction-based stock and order records.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => exportRowsToCsv(`pisquare-${selectedReport.toLowerCase()}.csv`, headers, rows)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-slate-200/90 text-slate-700 rounded-lg hover:bg-slate-50 hover:border-slate-300 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors whitespace-nowrap shadow-[0_1px_2px_rgba(79,70,229,0.22)]"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Report
          </button>
        </div>
      </div>

      {/* Report Selector Bar */}
      <div className="border-b border-slate-200/90 flex items-center gap-1 overflow-x-auto no-print">
        {REPORT_LIST.map((rep) => {
          const active = selectedReport === rep.key;
          return (
            <button
              key={rep.key}
              type="button"
              onClick={() => setSelectedReport(rep.key)}
              className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-blue-700 text-blue-800'
                  : 'border-transparent text-slate-500 hover:text-slate-900 hover:border-slate-300'
              }`}
            >
              {rep.label}
            </button>
          );
        })}
      </div>

      <section className="surface-card rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{activeMeta.label}</h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">{rows.length} record(s) matched</p>
          </div>
          {!isScoped && (
            <select
              aria-label="Filter report by branch"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-200/90 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 no-print"
            >
              <option value="ALL">All Branches</option>
              {fullState.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] text-slate-500">
                {headers.map((h, hIdx) => {
                  const isNumericCol =
                    rows.length > 0 &&
                    (typeof rows[0][hIdx] === 'number' ||
                      /^(On-Hand|Reserved|Available|In-Transit|Valuation|Delta|Bal After|Req Units|Appr Units|Requested|Approved|Dispatched|Accepted|Fill Rate|Units|Qty|Min Stock|Reorder Point|Suggested Order|Total |Est\. Value)/i.test(
                        h,
                      ));
                  return (
                    <th
                      key={h}
                      className={`py-3 px-4 font-medium whitespace-nowrap ${
                        isNumericCol ? 'text-right' : 'text-left'
                      }`}
                    >
                      {h}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-slate-50/70">
                  {row.map((cell, cIdx) => {
                    const h = headers[cIdx] ?? '';
                    const isNumericCol =
                      typeof cell === 'number' ||
                      /^(On-Hand|Reserved|Available|In-Transit|Valuation|Delta|Bal After|Req Units|Appr Units|Requested|Approved|Dispatched|Accepted|Fill Rate|Units|Qty|Min Stock|Reorder Point|Suggested Order|Total |Est\. Value)/i.test(
                        h,
                      );
                    return (
                      <td
                        key={cIdx}
                        className={`py-3 px-4 whitespace-nowrap ${
                          isNumericCol
                            ? 'text-right font-mono tabular-nums text-slate-900'
                            : 'text-slate-700'
                        }`}
                      >
                        {cell}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={headers.length} className="py-10 text-center text-sm text-slate-500">
                    No records available for this report under the selected filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
