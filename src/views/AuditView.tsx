import { useState } from 'react';
import { Download } from 'lucide-react';
import type { WorkspaceState } from '../domain/types';
import { ROLE_PERMISSION_MATRIX } from '../domain/permissions';
import { exportRowsToCsv, formatDateTime } from '../utils/exportCsv';

interface Props {
  state: WorkspaceState;
  globalSearch: string;
}

export function AuditView({ state, globalSearch }: Props) {
  const [entityFilter, setEntityFilter] = useState<string>('ALL');
  const entityTypes = Array.from(new Set(state.auditLogs.map((a) => a.entityType)));

  const filtered = state.auditLogs.filter((log) => {
    if (entityFilter !== 'ALL' && log.entityType !== entityFilter) return false;
    if (globalSearch.trim()) {
      const q = globalSearch.toLowerCase();
      return (
        log.actorName.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        log.entityRef.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Security &amp; Transaction Audit Trail
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Immutable governance record of order creations, approvals, dispatches, receipts, stock adjustments, and master changes.
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            exportRowsToCsv(
              'pisquare-audit-trail.csv',
              ['Timestamp', 'Actor', 'Role', 'Action', 'Entity', 'Reference', 'Details'],
              filtered.map((a) => [
                a.createdAt,
                a.actorName,
                ROLE_PERMISSION_MATRIX[a.actorRole].label,
                a.action,
                a.entityType,
                a.entityRef,
                a.details,
              ]),
            )
          }
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-800 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Export Audit CSV
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md w-fit">
        <button
          type="button"
          onClick={() => setEntityFilter('ALL')}
          className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
            entityFilter === 'ALL' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          All Events ({state.auditLogs.length})
        </button>
        {entityTypes.map((et) => (
          <button
            key={et}
            type="button"
            onClick={() => setEntityFilter(et)}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              entityFilter === et ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {et}
          </button>
        ))}
      </div>

      <div className="surface-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                <th className="py-3 px-4 font-medium">Timestamp</th>
                <th className="py-3 px-4 font-medium">Actor &amp; Role</th>
                <th className="py-3 px-4 font-medium">Action</th>
                <th className="py-3 px-4 font-medium">Reference</th>
                <th className="py-3 px-4 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                    {formatDateTime(log.createdAt)}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <p className="font-medium text-slate-900">{log.actorName}</p>
                    <p className="text-slate-500">{ROLE_PERMISSION_MATRIX[log.actorRole].shortLabel}</p>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-800 whitespace-nowrap">{log.action}</td>
                  <td className="py-3 px-4 font-mono text-indigo-600 whitespace-nowrap">
                    {log.entityType} · {log.entityRef}
                  </td>
                  <td className="py-3 px-4 text-slate-700">{log.details}</td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                    No audit records match your current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
