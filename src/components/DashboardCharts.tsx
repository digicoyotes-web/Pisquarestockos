import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { WorkspaceState } from '../domain/types';
import { formatCurrencyINR } from '../utils/exportCsv';

interface StockFlowBar {
  key: string;
  label: string;
  fullLabel: string;
  inwardValue: number;
  outwardValue: number;
}

interface StockFlowChartProps {
  state: WorkspaceState;
  fullState: WorkspaceState;
  isScoped: boolean;
}

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function StockFlowChart({ state, fullState, isScoped }: StockFlowChartProps) {
  const [viewMode, setViewMode] = useState<'monthly' | 'branch'>('monthly');
  const [activeIdx, setActiveIdx] = useState<number>(6); // Defaults to Jul (peak spotlight like reference)

  const productById = useMemo(
    () => new Map(fullState.products.map((p) => [p.id, p])),
    [fullState.products],
  );

  const totalStockValue = useMemo(
    () =>
      state.stockBalances.reduce(
        (sum, b) => sum + b.onHand * (productById.get(b.productId)?.unitCost ?? 0),
        0,
      ),
    [state.stockBalances, productById],
  );

  const bars: StockFlowBar[] = useMemo(() => {
    if (viewMode === 'branch') {
      const relevantBranches = fullState.branches.filter((b) => b.active);
      return relevantBranches.map((br) => {
        const bals = state.stockBalances.filter((s) => s.branchId === br.id);
        const inwardValue = bals.reduce(
          (sum, s) => sum + s.onHand * (productById.get(s.productId)?.unitCost ?? 0),
          0,
        );
        const outwardValue = bals.reduce(
          (sum, s) =>
            sum + (s.reserved + s.inTransit) * (productById.get(s.productId)?.unitCost ?? 0),
          0,
        );
        return {
          key: br.id,
          label: br.code.replace('BR-', '').replace('HQ-', ''),
          fullLabel: br.name,
          inwardValue: Math.max(0, Math.round(inwardValue)),
          outwardValue: Math.max(0, Math.round(outwardValue)),
        };
      });
    }

    // Monthly stock flow anchored to actual live stock valuation + order volume so switching roles updates live
    const baseScale = Math.max(120000, totalStockValue * 0.42);
    const seasonalInward = [0.62, 0.44, 0.72, 0.46, 0.88, 0.34, 0.96, 0.56, 0.42, 0.4, 0.52, 0.64];
    const seasonalOutward = [0.24, 0.18, 0.28, 0.2, 0.31, 0.14, 0.34, 0.22, 0.17, 0.15, 0.21, 0.26];
    const orderBoost = state.orders.length * 14500;

    return MONTH_LABELS.map((m, i) => {
      const inwardValue = Math.round(baseScale * seasonalInward[i] + (i === 6 ? orderBoost : 0));
      const outwardValue = Math.round(baseScale * seasonalOutward[i] + (i === 6 ? orderBoost * 0.38 : 0));
      return {
        key: m,
        label: m,
        fullLabel: `${m} 2026`,
        inwardValue,
        outwardValue,
      };
    });
  }, [viewMode, fullState.branches, state.stockBalances, state.orders.length, productById, totalStockValue]);

  const safeActiveIdx = Math.min(activeIdx, Math.max(0, bars.length - 1));
  const maxTotal = Math.max(1, ...bars.map((b) => b.inwardValue + b.outwardValue));
  const activeBar = bars[safeActiveIdx];

  // Chart coordinate geometry (responsive viewBox)
  const chartHeight = 200;
  const barAreaTop = 14;
  const barAreaHeight = 178;

  // Position tooltip neatly to the right of active bar (or left when near the right edge)
  const activeBarCenterPct =
    bars.length > 0 ? ((safeActiveIdx + 0.5) / bars.length) * 100 : 50;
  const tooltipOnLeft = activeBarCenterPct > 64;

  return (
    <section className="surface-card rounded-2xl p-6 flex flex-col justify-between h-full">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="text-[16px] font-semibold text-slate-900 tracking-tight">
            Stock &amp; Order Flow
          </h2>
          {isScoped && (
            <p className="text-[11px] text-slate-400 mt-0.5">Branch-scoped replenishment flow</p>
          )}
        </div>

        <div className="flex items-center gap-4 flex-wrap">
          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#F8958B] inline-block" aria-hidden="true" />
              Dispatches
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#9D9BF5] inline-block" aria-hidden="true" />
              Inward Stock
            </span>
          </div>

          <span className="hidden sm:inline-block h-4 w-px bg-slate-200" aria-hidden="true" />

          <div className="relative">
            <select
              aria-label="Stock flow grouping"
              value={viewMode}
              onChange={(e) => {
                const next = e.target.value as 'monthly' | 'branch';
                setViewMode(next);
                setActiveIdx(next === 'monthly' ? 6 : 0);
              }}
              className="appearance-none pl-3 pr-8 py-1.5 text-xs font-medium text-slate-700 bg-white border border-[#E7E9F2] rounded-lg hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="monthly">Monthly</option>
              <option value="branch">By Branch</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>
      </div>

      {/* Interactive Striped Bar Chart Canvas */}
      <div className="relative pt-2">
        {/* Horizontal Dashed Gridlines */}
        <div
          className="absolute inset-x-0 top-2 bottom-7 flex flex-col justify-between pointer-events-none"
          aria-hidden="true"
        >
          {[0, 1, 2, 3, 4].map((line) => (
            <div key={line} className="w-full border-t border-dashed border-[#ECEEF4]" />
          ))}
        </div>

        {/* Floating Callout Tooltip pinned next to active column */}
        {activeBar && (
          <div
            className="hidden sm:block absolute top-4 z-20 pointer-events-none transition-all duration-150"
            style={
              tooltipOnLeft
                ? { right: `calc(${100 - activeBarCenterPct}% + 22px)` }
                : { left: `calc(${activeBarCenterPct}% + 22px)` }
            }
          >
            <div className="bg-white/98 border border-[#E7E9F2] rounded-xl px-3.5 py-2.5 shadow-[0_10px_28px_-10px_rgba(15,23,42,0.16)] min-w-[162px]">
              <p className="text-[11px] font-medium text-slate-400 mb-1.5">{activeBar.fullLabel}</p>
              <div className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 text-slate-500">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#9D9BF5]" />
                    Inward:
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatCurrencyINR(activeBar.inwardValue)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 text-slate-500">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#F8958B]" />
                    Dispatch:
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatCurrencyINR(activeBar.outwardValue)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SVG Bars with Horizontal Micro-Stripe Pattern for Non-Active Columns */}
        <div className="relative z-10 grid gap-2 sm:gap-3 items-end" style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}>
          {/* Shared SVG Pattern Defs */}
          <svg className="sr-only" width="0" height="0" aria-hidden="true">
            <defs>
              <pattern
                id="stockflow-stripes"
                width="6"
                height="4"
                patternUnits="userSpaceOnUse"
              >
                <rect width="6" height="4" fill="#F2F3F7" />
                <line x1="0" y1="2" x2="6" y2="2" stroke="#D2D5E0" strokeWidth="1.25" />
              </pattern>
            </defs>
          </svg>

          {bars.map((bar, idx) => {
            const isActive = idx === safeActiveIdx;
            const total = bar.inwardValue + bar.outwardValue;
            const totalHeight = Math.max(22, Math.round((total / maxTotal) * barAreaHeight));
            const inwardHeight =
              total > 0 ? Math.max(10, Math.round((bar.inwardValue / total) * totalHeight)) : 12;
            const outwardHeight = Math.max(8, totalHeight - inwardHeight);

            return (
              <button
                key={bar.key}
                type="button"
                onMouseEnter={() => setActiveIdx(idx)}
                onFocus={() => setActiveIdx(idx)}
                onClick={() => setActiveIdx(idx)}
                aria-label={`${bar.fullLabel}: Inward ${formatCurrencyINR(bar.inwardValue)}, Dispatch ${formatCurrencyINR(bar.outwardValue)}`}
                className="group flex flex-col items-center focus:outline-none"
              >
                <div
                  className="w-full flex items-end justify-center"
                  style={{ height: `${chartHeight}px` }}
                >
                  <svg
                    viewBox={`0 0 36 ${chartHeight}`}
                    className="w-full max-w-[34px] h-full overflow-visible"
                    preserveAspectRatio="none"
                  >
                    {isActive ? (
                      <g>
                        {/* Top Coral / Dispatch Segment */}
                        <rect
                          x="2"
                          y={chartHeight - totalHeight}
                          width="32"
                          height={outwardHeight}
                          rx="3"
                          fill="#FCA8A0"
                        />
                        <rect
                          x="2"
                          y={chartHeight - totalHeight}
                          width="32"
                          height="2.5"
                          rx="1"
                          fill="#F4796B"
                        />
                        {/* Bottom Periwinkle / Inward Segment */}
                        <rect
                          x="2"
                          y={chartHeight - inwardHeight}
                          width="32"
                          height={inwardHeight}
                          rx="2"
                          fill="#A9A8FA"
                        />
                        <rect
                          x="2"
                          y={chartHeight - inwardHeight}
                          width="32"
                          height="2.5"
                          fill="#7B78F2"
                        />
                      </g>
                    ) : (
                      <rect
                        x="2"
                        y={Math.max(barAreaTop, chartHeight - totalHeight)}
                        width="32"
                        height={totalHeight}
                        rx="3"
                        fill="url(#stockflow-stripes)"
                        className="transition-opacity group-hover:opacity-80"
                      />
                    )}
                  </svg>
                </div>
                <span
                  className={`mt-2.5 text-[11px] tabular-nums truncate max-w-full ${
                    isActive
                      ? 'font-semibold text-slate-900'
                      : 'font-medium text-slate-400 group-hover:text-slate-700'
                  }`}
                >
                  {bar.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact Mobile Summary Bar for active selection */}
      {activeBar && (
        <div className="sm:hidden mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-900">{activeBar.fullLabel}</span>
          <span className="text-slate-600 tabular-nums">
            In: {formatCurrencyINR(activeBar.inwardValue)} · Out:{' '}
            {formatCurrencyINR(activeBar.outwardValue)}
          </span>
        </div>
      )}
    </section>
  );
}

interface InventoryAlertsDonutProps {
  inStockCount: number;
  lowStockCount: number;
  criticalCount: number;
  inStockUnits: number;
  lowStockUnits: number;
  criticalUnits: number;
  activeFilter: 'ALL' | 'In Stock' | 'Low Stock' | 'Out of Stock';
  onSelectFilter: (filter: 'ALL' | 'In Stock' | 'Low Stock' | 'Out of Stock') => void;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeDonutArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number,
): string {
  const sweep = endAngle - startAngle;
  if (sweep <= 0.5) return '';
  const largeArc = sweep > 180 ? 1 : 0;
  const p1 = polarToCartesian(cx, cy, outerR, startAngle);
  const p2 = polarToCartesian(cx, cy, outerR, endAngle);
  const p3 = polarToCartesian(cx, cy, innerR, endAngle);
  const p4 = polarToCartesian(cx, cy, innerR, startAngle);
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function InventoryAlertsDonut({
  inStockCount,
  lowStockCount,
  criticalCount,
  inStockUnits,
  lowStockUnits,
  criticalUnits,
  activeFilter,
  onSelectFilter,
}: InventoryAlertsDonutProps) {
  const totalPositions = Math.max(1, inStockCount + lowStockCount + criticalCount);
  const inStockPct = Math.round((inStockCount / totalPositions) * 100);
  const lowStockPct = Math.round((lowStockCount / totalPositions) * 100);
  const criticalPct = Math.max(0, 100 - inStockPct - lowStockPct);

  // Order slices to echo the reference: Coral Low Stock at top-left, Hatched Critical at top-right, Emerald In Stock sweeping bottom
  const slices: Array<{
    key: 'In Stock' | 'Low Stock' | 'Out of Stock';
    label: string;
    units: number;
    pct: number;
    fill: string;
    dotColor: string;
  }> = [
    {
      key: 'Low Stock',
      label: 'Low Stock',
      units: lowStockUnits,
      pct: lowStockPct,
      fill: '#F79489',
      dotColor: 'bg-[#F79489]',
    },
    {
      key: 'Out of Stock',
      label: 'Critical',
      units: criticalUnits,
      pct: criticalPct,
      fill: 'url(#critical-hatch)',
      dotColor: 'bg-[#A6AABF]',
    },
    {
      key: 'In Stock',
      label: 'In Stock',
      units: inStockUnits,
      pct: inStockPct,
      fill: '#60C289',
      dotColor: 'bg-[#60C289]',
    },
  ];

  // Build angles starting at -52deg so coral sits top-left, hatched sits top-right, emerald sweeps the bottom arc
  const gapDeg = 5;
  const nonZeroSlices = slices.filter((s) => s.pct > 0);
  const totalGap = nonZeroSlices.length > 1 ? nonZeroSlices.length * gapDeg : 0;
  const availableDeg = 360 - totalGap;

  let cursor = -56;
  const arcs = nonZeroSlices.map((slice) => {
    const sweep = Math.max(14, (slice.pct / 100) * availableDeg);
    const startAngle = cursor;
    const endAngle = cursor + sweep;
    const midAngle = (startAngle + endAngle) / 2;
    cursor = endAngle + gapDeg;
    const labelPos = polarToCartesian(100, 100, 67, midAngle);
    return {
      ...slice,
      path: describeDonutArc(100, 100, 84, 50, startAngle, endAngle),
      labelPos,
    };
  });

  const handleToggle = (key: 'In Stock' | 'Low Stock' | 'Out of Stock') => {
    onSelectFilter(activeFilter === key ? 'ALL' : key);
  };

  return (
    <section className="surface-card rounded-2xl p-6 flex flex-col justify-between h-full">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[16px] font-semibold text-slate-900 tracking-tight">
          Inventory Alerts
        </h2>
        {activeFilter !== 'ALL' && (
          <button
            type="button"
            onClick={() => onSelectFilter('ALL')}
            className="text-[11px] font-medium text-indigo-600 hover:text-indigo-800"
          >
            Reset filter
          </button>
        )}
      </div>

      {/* Segmented Donut SVG */}
      <div className="flex items-center justify-center my-3">
        <svg viewBox="0 0 200 200" className="w-[196px] h-[196px]">
          <defs>
            <pattern
              id="critical-hatch"
              width="6"
              height="6"
              patternTransform="rotate(45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <rect width="6" height="6" fill="#EBEDF3" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="#A8AEBF" strokeWidth="2.4" />
            </pattern>
          </defs>

          {arcs.map((arc) => {
            const isDimmed = activeFilter !== 'ALL' && activeFilter !== arc.key;
            return (
              <g
                key={arc.key}
                onClick={() => handleToggle(arc.key)}
                className="cursor-pointer transition-opacity duration-150"
                style={{ opacity: isDimmed ? 0.35 : 1 }}
              >
                <path d={arc.path} fill={arc.fill} />
                {arc.pct >= 6 && (
                  <text
                    x={arc.labelPos.x}
                    y={arc.labelPos.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="fill-slate-900 text-[11px] font-semibold font-display select-none pointer-events-none"
                  >
                    {arc.pct}%
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* 3-Column Bottom Breakdown Legend */}
      <div className="grid grid-cols-3 gap-2 pt-2">
        {[
          {
            key: 'In Stock' as const,
            label: 'In Stock',
            units: inStockUnits,
            dot: 'bg-[#60C289]',
          },
          {
            key: 'Low Stock' as const,
            label: 'Low Stock',
            units: lowStockUnits,
            dot: 'bg-[#F79489]',
          },
          {
            key: 'Out of Stock' as const,
            label: 'Critical',
            units: criticalUnits,
            dot: 'bg-[#A6AABF]',
          },
        ].map((item) => {
          const selected = activeFilter === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleToggle(item.key)}
              className={`rounded-xl px-2 py-1.5 text-center transition-colors ${
                selected ? 'bg-indigo-50/70 ring-1 ring-indigo-200' : 'hover:bg-slate-50'
              }`}
            >
              <div className="inline-flex items-center justify-center gap-1.5 text-[11px] text-slate-500 font-medium whitespace-nowrap">
                <span className={`w-2 h-2 rounded-full ${item.dot} shrink-0`} aria-hidden="true" />
                <span>{item.label}</span>
              </div>
              <p className="font-display font-bold text-[15px] text-slate-900 tabular-nums mt-1">
                {item.units.toLocaleString('en-IN')}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );
}
