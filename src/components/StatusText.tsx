import type { DiscrepancyStatus, OrderPriority, OrderStatus, ReturnStatus } from '../domain/types';

// Soft semantic rectangular indicators harmonized with the light Invento-inspired dashboard
export function OrderStatusText({ status }: { status: OrderStatus }) {
  const tone: Record<OrderStatus, string> = {
    Draft: 'bg-slate-100 text-slate-600 border-slate-200/80',
    Submitted: 'bg-indigo-50 text-indigo-700 border-indigo-100',
    'Under Review': 'bg-indigo-50 text-indigo-700 border-indigo-100',
    Approved: 'bg-emerald-50 text-emerald-700 border-emerald-100',
    'Partially Approved': 'bg-amber-50 text-amber-700 border-amber-100',
    Rejected: 'bg-rose-50 text-rose-600 border-rose-100',
    'Revision Requested': 'bg-amber-50 text-amber-700 border-amber-100',
    'On Hold': 'bg-slate-100 text-slate-600 border-slate-200/80',
    Picking: 'bg-indigo-50 text-indigo-700 border-indigo-100',
    Packed: 'bg-indigo-50 text-indigo-800 border-indigo-200/70',
    Dispatched: 'bg-violet-50 text-violet-700 border-violet-100',
    'In Transit': 'bg-amber-50 text-amber-700 border-amber-100',
    'Partially Received': 'bg-amber-50 text-amber-700 border-amber-100',
    Received: 'bg-emerald-50 text-emerald-700 border-emerald-100',
    Closed: 'bg-slate-100 text-slate-700 border-slate-200/80',
    Cancelled: 'bg-rose-50 text-rose-600 border-rose-100',
  };

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${tone[status]}`}
    >
      {status}
    </span>
  );
}

export function StockLevelBadge({
  level,
}: {
  level: 'In Stock' | 'Low Stock' | 'Out of Stock';
}) {
  const tone =
    level === 'In Stock'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-100'
      : level === 'Low Stock'
      ? 'bg-amber-50 text-amber-700 border-amber-100'
      : 'bg-rose-50 text-rose-600 border-rose-100';

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${tone}`}
    >
      {level}
    </span>
  );
}

export function PriorityText({ priority }: { priority: OrderPriority }) {
  const tone: Record<OrderPriority, string> = {
    Normal: 'text-slate-600 font-normal',
    High: 'text-amber-700 font-medium',
    Urgent: 'text-rose-600 font-semibold',
  };
  return <span className={`text-xs whitespace-nowrap ${tone[priority]}`}>{priority}</span>;
}

export function DiscrepancyStatusText({ status }: { status: DiscrepancyStatus }) {
  const tone: Record<DiscrepancyStatus, string> = {
    Open: 'bg-rose-50 text-rose-600 border-rose-100',
    'Under Investigation': 'bg-amber-50 text-amber-700 border-amber-100',
    Resolved: 'bg-emerald-50 text-emerald-700 border-emerald-100',
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${tone[status]}`}
    >
      {status}
    </span>
  );
}

export function ReturnStatusText({ status }: { status: ReturnStatus }) {
  const tone: Record<ReturnStatus, string> = {
    Requested: 'bg-indigo-50 text-indigo-700 border-indigo-100',
    Authorized: 'bg-violet-50 text-violet-700 border-violet-100',
    Dispatched: 'bg-amber-50 text-amber-700 border-amber-100',
    Received: 'bg-emerald-50 text-emerald-700 border-emerald-100',
    Rejected: 'bg-rose-50 text-rose-600 border-rose-100',
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${tone[status]}`}
    >
      {status}
    </span>
  );
}
