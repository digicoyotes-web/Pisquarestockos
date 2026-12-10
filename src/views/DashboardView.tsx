import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpDown,
  Box,
  ChevronDown,
  Filter,
  HardHat,
  MoreVertical,
  Pencil,
  Plus,
  Wrench,
  Zap,
} from 'lucide-react';
import type { NavSection, WorkspaceState, WorkspaceUser } from '../domain/types';
import { getAvailableQty } from '../domain/inventoryEngine';
import { getPermissions, isBranchScopedUser } from '../domain/permissions';
import { OrderStatusText, PriorityText, StockLevelBadge } from '../components/StatusText';
import { InventoryAlertsDonut, StockFlowChart } from '../components/DashboardCharts';
import { formatCurrencyINR, formatDateTime } from '../utils/exportCsv';

interface Props {
  state: WorkspaceState;
  fullState: WorkspaceState;
  currentUser: WorkspaceUser;
  globalSearch?: string;
  onNavigate: (section: NavSection) => void;
  onOpenNewOrder: () => void;
}

type StockStatusLevel = 'In Stock' | 'Low Stock' | 'Out of Stock';
type SortKey = 'name' | 'category' | 'units' | 'status';

function CategoryTile({ category }: { category: string }) {
  const lower = category.toLowerCase();
  let Icon = Box;
  let iconColor = 'text-indigo-600';
  if (lower.includes('electrical')) {
    Icon = Zap;
    iconColor = 'text-amber-600';
  } else if (lower.includes('safety') || lower.includes('ppe')) {
    Icon = HardHat;
    iconColor = 'text-emerald-600';
  } else if (lower.includes('hardware') || lower.includes('industrial') || lower.includes('valve')) {
    Icon = Wrench;
    iconColor = 'text-slate-700';
  }
  return (
    <div className="w-9 h-9 rounded-lg bg-[#F5F6FA] border border-[#ECEEF4] flex items-center justify-center shrink-0">
      <Icon className={`w-4 h-4 ${iconColor}`} />
    </div>
  );
}

export function DashboardView({
  state,
  fullState,
  currentUser,
  globalSearch = '',
  onNavigate,
  onOpenNewOrder,
}: Props) {
  const perms = getPermissions(currentUser.role);
  const isScoped = isBranchScopedUser(currentUser);

  const [statusFilter, setStatusFilter] = useState<'ALL' | StockStatusLevel>('ALL');
  const [sortBy, setSortBy] = useState<SortKey | 'featured'>('featured');
  const [sortAsc, setSortAsc] = useState(true);

  const productById = useMemo(
    () => new Map(fullState.products.map((p) => [p.id, p])),
    [fullState.products],
  );
  const branchById = useMemo(
    () => new Map(fullState.branches.map((b) => [b.id, b])),
    [fullState.branches],
  );

  // Build unified inventory rows with Stock Level classification (In Stock / Low Stock / Out of Stock [below min])
  const inventoryRows = useMemo(() => {
    return state.stockBalances
      .map((bal) => {
        const prod = productById.get(bal.productId);
        const branch = branchById.get(bal.branchId);
        if (!prod || !prod.active) return null;
        const available = getAvailableQty(bal);
        let status: StockStatusLevel = 'In Stock';
        if (available <= prod.minStock) {
          status = 'Out of Stock';
        } else if (available <= prod.reorderPoint) {
          status = 'Low Stock';
        }
        return {
          id: bal.id,
          product: prod,
          branch,
          onHand: bal.onHand,
          available,
          reserved: bal.reserved,
          inTransit: bal.inTransit,
          status,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
  }, [state.stockBalances, productById, branchById]);

  const totalUnits = inventoryRows.reduce((s, r) => s + r.onHand, 0);
  const inStockUnits = inventoryRows
    .filter((r) => r.status === 'In Stock')
    .reduce((s, r) => s + r.available, 0);
  const lowStockUnits = inventoryRows
    .filter((r) => r.status === 'Low Stock')
    .reduce((s, r) => s + r.available, 0);
  const criticalUnits = inventoryRows
    .filter((r) => r.status === 'Out of Stock')
    .reduce((s, r) => s + r.available, 0);

  const totalAvailable = inventoryRows.reduce((s, r) => s + r.available, 0);
  const atpPct = totalUnits > 0 ? Math.round((totalAvailable / totalUnits) * 100) : 100;
  const totalValuation = inventoryRows.reduce(
    (sum, r) => sum + r.onHand * r.product.unitCost,
    0,
  );
  const inStockCount = inventoryRows.filter((r) => r.status === 'In Stock').length;
  const lowCount = inventoryRows.filter((r) => r.status === 'Low Stock').length;
  const criticalCount = inventoryRows.filter((r) => r.status === 'Out of Stock').length;
  const inTransitCount = state.orders.filter((o) =>
    ['In Transit', 'Dispatched'].includes(o.status),
  ).length;

  const filteredTableRows = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    const list = inventoryRows.filter((row) => {
      if (statusFilter !== 'ALL' && row.status !== statusFilter) return false;
      if (!q) return true;
      return (
        row.product.name.toLowerCase().includes(q) ||
        row.product.sku.toLowerCase().includes(q) ||
        row.product.category.toLowerCase().includes(q) ||
        (row.branch?.name.toLowerCase().includes(q) ?? false) ||
        (row.branch?.code.toLowerCase().includes(q) ?? false)
      );
    });

    const rank: Record<StockStatusLevel, number> = {
      'Out of Stock': 0,
      'Low Stock': 1,
      'In Stock': 2,
    };

    if (sortBy === 'featured') {
      // Interleave Low Stock, In Stock, and Out of Stock positions across branches for immediate operational visibility
      const low = list.filter((r) => r.status === 'Low Stock');
      const healthy = list.filter((r) => r.status === 'In Stock');
      const crit = list.filter((r) => r.status === 'Out of Stock');
      const mixed: typeof list = [];
      const maxLen = Math.max(low.length, healthy.length, crit.length);
      for (let i = 0; i < maxLen; i += 1) {
        if (low[i]) mixed.push(low[i]);
        if (healthy[i]) mixed.push(healthy[i]);
        if (crit[i]) mixed.push(crit[i]);
      }
      return mixed;
    }

    return [...list].sort((a, b) => {
      let diff = 0;
      if (sortBy === 'name') diff = a.product.name.localeCompare(b.product.name);
      else if (sortBy === 'category') diff = a.product.category.localeCompare(b.product.category);
      else if (sortBy === 'status') diff = rank[a.status] - rank[b.status];
      else diff = a.available - b.available;
      return sortAsc ? diff : -diff;
    });
  }, [inventoryRows, statusFilter, globalSearch, sortBy, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortAsc((a) => !a);
    } else {
      setSortBy(key);
      setSortAsc(key === 'name' || key === 'category');
    }
  };

  return (
    <div className="space-y-5">
      {/* 4-Column Executive KPI Strip (Reference-Matched Airy White Cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="surface-card rounded-2xl p-5 text-left hover:border-indigo-200 transition-colors group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-slate-500">Total Stock Units</span>
            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[11px] font-semibold tabular-nums">
              {atpPct}% ATP
            </span>
          </div>
          <p className="font-display text-[28px] font-bold tracking-tight text-slate-900 tabular-nums mt-3 leading-none">
            {totalUnits.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-400 mt-2.5 tabular-nums truncate">
            {formatCurrencyINR(totalValuation)} consolidated value
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'In Stock' ? 'ALL' : 'In Stock')}
          className={`surface-card rounded-2xl p-5 text-left transition-colors ${
            statusFilter === 'In Stock'
              ? 'border-emerald-300 ring-2 ring-emerald-500/10'
              : 'hover:border-indigo-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-slate-500">In Stock</span>
            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[11px] font-semibold tabular-nums">
              Nominal
            </span>
          </div>
          <p className="font-display text-[28px] font-bold tracking-tight text-slate-900 tabular-nums mt-3 leading-none">
            {inStockUnits.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-400 mt-2.5 tabular-nums truncate">
            {inventoryRows.filter((r) => r.status === 'In Stock').length} branch SKU positions
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'Low Stock' ? 'ALL' : 'Low Stock')}
          className={`surface-card rounded-2xl p-5 text-left transition-colors ${
            statusFilter === 'Low Stock'
              ? 'border-amber-300 ring-2 ring-amber-500/10'
              : 'hover:border-indigo-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-slate-500">Low Stock</span>
            <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-600 text-[11px] font-semibold tabular-nums">
              {lowCount} SKUs
            </span>
          </div>
          <p className="font-display text-[28px] font-bold tracking-tight text-slate-900 tabular-nums mt-3 leading-none">
            {lowStockUnits.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-400 mt-2.5 tabular-nums truncate">
            At or below reorder threshold
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'Out of Stock' ? 'ALL' : 'Out of Stock')}
          className={`surface-card rounded-2xl p-5 text-left transition-colors ${
            statusFilter === 'Out of Stock'
              ? 'border-rose-300 ring-2 ring-rose-500/10'
              : 'hover:border-indigo-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-slate-500">Critical / Below Min</span>
            <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-600 text-[11px] font-semibold tabular-nums">
              {criticalCount} SKUs
            </span>
          </div>
          <p className="font-display text-[28px] font-bold tracking-tight text-slate-900 tabular-nums mt-3 leading-none">
            {criticalUnits.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-400 mt-2.5 tabular-nums truncate">
            {inTransitCount} {inTransitCount === 1 ? 'shipment' : 'shipments'} currently in transit
          </p>
        </button>
      </div>

      {/* Signature 2-Column Analytical Charts Row (8/4 Split) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-8">
          <StockFlowChart state={state} fullState={fullState} isScoped={isScoped} />
        </div>
        <div className="xl:col-span-4">
          <InventoryAlertsDonut
            inStockCount={inStockCount}
            lowStockCount={lowCount}
            criticalCount={criticalCount}
            inStockUnits={inStockUnits}
            lowStockUnits={lowStockUnits}
            criticalUnits={criticalUnits}
            activeFilter={statusFilter}
            onSelectFilter={setStatusFilter}
          />
        </div>
      </div>

      {/* Full-Width Product Inventory Table Card (Exact Reference Layout) */}
      <section className="surface-card rounded-2xl overflow-hidden">
        <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-[16px] font-semibold text-slate-900 tracking-tight">
              Product Inventory
            </h2>
            {statusFilter !== 'ALL' && (
              <span className="text-xs text-slate-400">
                Filtered by <strong className="font-medium text-slate-700">{statusFilter}</strong>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Filter Dropdown Button */}
            <div className="relative">
              <Filter className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                aria-label="Filter product inventory status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | StockStatusLevel)}
                className="appearance-none pl-8 pr-8 py-2 text-xs font-medium text-slate-700 bg-white border border-[#E7E9F2] rounded-xl hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              >
                <option value="ALL">Filter: All</option>
                <option value="In Stock">In Stock</option>
                <option value="Low Stock">Low Stock</option>
                <option value="Out of Stock">Out of Stock / Critical</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-[#E7E9F2] rounded-xl hover:bg-slate-50 hover:border-slate-300 transition-colors whitespace-nowrap"
            >
              See All
            </button>

            {perms.canCreateOrders && (
              <button
                type="button"
                onClick={onOpenNewOrder}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 transition-colors whitespace-nowrap shadow-[0_2px_6px_rgba(79,70,229,0.22)]"
              >
                <Plus className="w-3.5 h-3.5" />
                New Order
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-y border-[#ECEEF4] bg-[#FAFAFD] text-[12px] font-medium text-slate-500">
                <th className="py-3 pl-6 pr-4 border-r border-[#F0F1F6]">
                  <button
                    type="button"
                    onClick={() => toggleSort('name')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 whitespace-nowrap"
                  >
                    Name
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </button>
                </th>
                <th className="py-3 px-4 border-r border-[#F0F1F6] whitespace-nowrap">SKU</th>
                <th className="py-3 px-4 border-r border-[#F0F1F6]">
                  <button
                    type="button"
                    onClick={() => toggleSort('category')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 whitespace-nowrap"
                  >
                    Category
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </button>
                </th>
                <th className="py-3 px-4 border-r border-[#F0F1F6] whitespace-nowrap">Location</th>
                <th className="py-3 px-4 border-r border-[#F0F1F6]">
                  <button
                    type="button"
                    onClick={() => toggleSort('units')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 whitespace-nowrap"
                  >
                    Units
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </button>
                </th>
                <th className="py-3 px-4 border-r border-[#F0F1F6]">
                  <button
                    type="button"
                    onClick={() => toggleSort('status')}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 whitespace-nowrap"
                  >
                    Status
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  </button>
                </th>
                <th className="py-3 pl-4 pr-6 whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F1F6] text-[13px]">
              {filteredTableRows.slice(0, 7).map((row) => (
                <tr key={row.id} className="hover:bg-[#FAFBFD] transition-colors">
                  <td className="py-3.5 pl-6 pr-4 border-r border-[#F4F5F9]">
                    <div className="flex items-center gap-3 min-w-[200px]">
                      <CategoryTile category={row.product.category} />
                      <span className="font-medium text-slate-900 truncate max-w-[240px]">
                        {row.product.name}
                      </span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 border-r border-[#F4F5F9] font-mono text-xs text-slate-600 whitespace-nowrap">
                    {row.product.sku}
                  </td>
                  <td className="py-3.5 px-4 border-r border-[#F4F5F9] text-slate-600 whitespace-nowrap">
                    {row.product.category}
                  </td>
                  <td className="py-3.5 px-4 border-r border-[#F4F5F9] text-slate-700 whitespace-nowrap">
                    {row.branch?.name ?? 'Central Store'}
                  </td>
                  <td className="py-3.5 px-4 border-r border-[#F4F5F9] font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                    {row.available.toLocaleString('en-IN')}
                  </td>
                  <td className="py-3.5 px-4 border-r border-[#F4F5F9] whitespace-nowrap">
                    <StockLevelBadge level={row.status} />
                  </td>
                  <td className="py-3.5 pl-4 pr-6 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onNavigate('inventory')}
                        aria-label={`Adjust stock for ${row.product.name}`}
                        title="Open in Stock & Ledger"
                        className="w-8 h-8 rounded-lg border border-[#E7E9F2] bg-white text-slate-500 hover:text-indigo-600 hover:border-indigo-200 flex items-center justify-center transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          perms.canCreateOrders ? onOpenNewOrder() : onNavigate('orders')
                        }
                        aria-label={`Replenishment actions for ${row.product.name}`}
                        title={
                          perms.canCreateOrders ? 'Create replenishment order' : 'View branch orders'
                        }
                        className="w-8 h-8 rounded-lg border border-[#E7E9F2] bg-white text-slate-500 hover:text-slate-900 hover:border-slate-300 flex items-center justify-center transition-colors"
                      >
                        <MoreVertical className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredTableRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                    No inventory items match the current search or status filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Secondary Operations Strip: Active Branch Orders & Recent Ledger Activity */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <section className="surface-card rounded-2xl overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-[#F0F1F6] flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-slate-900">Active Branch Orders</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Replenishment requests across approval, dispatch, and receipt
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              All Orders
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-[#F0F1F6] flex-1">
            {state.orders.slice(0, 5).map((ord) => {
              const dest = branchById.get(ord.destinationBranchId);
              const totalOrdUnits = ord.lines.reduce((s, l) => s + l.requestedQty, 0);
              return (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => onNavigate('orders')}
                  className="w-full text-left px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-[#FAFBFD] transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900">
                        {ord.orderNumber}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <PriorityText priority={ord.priority} />
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 truncate">
                      {dest?.name} · {totalOrdUnits} units · Due {ord.requiredByDate}
                    </p>
                  </div>
                  <OrderStatusText status={ord.status} />
                </button>
              );
            })}
            {state.orders.length === 0 && (
              <div className="p-8 text-center text-xs text-slate-500">
                No branch replenishment orders recorded yet.
              </div>
            )}
          </div>
        </section>

        <section className="surface-card rounded-2xl overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-[#F0F1F6] flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-slate-900">Recent Stock Movements</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Immutable ledger transactions across warehouse and branches
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Full Ledger
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-[#F0F1F6] flex-1">
            {state.ledgerEntries.slice(0, 5).map((entry) => {
              const prod = productById.get(entry.productId);
              const br = branchById.get(entry.branchId);
              return (
                <div
                  key={entry.id}
                  className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-[#FAFBFD] transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-slate-900 truncate">
                      {prod?.name ?? entry.productId}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                      <span className="font-medium text-slate-600">
                        {entry.movementType.replace(/_/g, ' ')}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono">{entry.reference}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{br?.name}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{formatDateTime(entry.createdAt)}</span>
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`text-xs font-mono font-semibold tabular-nums ${
                        entry.quantityDelta >= 0 ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {entry.quantityDelta > 0 ? `+${entry.quantityDelta}` : entry.quantityDelta}
                    </p>
                    <p className="text-[11px] font-mono text-slate-400 tabular-nums mt-0.5">
                      Bal {entry.balanceAfter}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
