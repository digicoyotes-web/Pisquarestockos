import { useState, useRef } from 'react';
import { Download, Pencil, Plus, Upload, X } from 'lucide-react';
import type { Product, WorkspaceState, WorkspaceUser } from '../domain/types';
import { getPermissions } from '../domain/permissions';
import { saveProduct } from '../domain/inventoryEngine';
import { exportRowsToCsv, formatCurrencyINR } from '../utils/exportCsv';

interface Props {
  state: WorkspaceState;
  currentUser: WorkspaceUser;
  globalSearch: string;
  onUpdateState: (next: WorkspaceState, toast: string) => void;
}

interface ProductFormState {
  id?: string;
  sku: string;
  name: string;
  category: string;
  subcategory: string;
  uom: string;
  packSize: number;
  variant: string;
  barcode: string;
  unitCost: number;
  minStock: number;
  reorderPoint: number;
  targetStock: number;
  active: boolean;
}

const EMPTY_PRODUCT: ProductFormState = {
  sku: '',
  name: '',
  category: 'Industrial Hardware',
  subcategory: 'Components',
  uom: 'PCS',
  packSize: 10,
  variant: '',
  barcode: '',
  unitCost: 500,
  minStock: 20,
  reorderPoint: 50,
  targetStock: 120,
  active: true,
};

export function CatalogueView({ state, currentUser, globalSearch, onUpdateState }: Props) {
  const perms = getPermissions(currentUser.role);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_PRODUCT);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const categories = Array.from(new Set(state.products.map((p) => p.category)));

  const filtered = state.products.filter((p) => {
    if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
    if (statusFilter === 'ACTIVE' && !p.active) return false;
    if (statusFilter === 'INACTIVE' && p.active) return false;
    if (globalSearch.trim()) {
      const q = globalSearch.toLowerCase();
      return (
        p.sku.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const openCreate = () => {
    setForm(EMPTY_PRODUCT);
    setError('');
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setForm({
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
      subcategory: p.subcategory,
      uom: p.uom,
      packSize: p.packSize,
      variant: p.variant,
      barcode: p.barcode,
      unitCost: p.unitCost,
      minStock: p.minStock,
      reorderPoint: p.reorderPoint,
      targetStock: p.targetStock,
      active: p.active,
    });
    setError('');
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = saveProduct(state, currentUser, form);
    if (!res.ok) {
      setError(res.error ?? 'Failed to save SKU.');
      return;
    }
    onUpdateState(res.state, form.id ? `Updated SKU ${res.data?.sku}.` : `Added SKU ${res.data?.sku} to catalogue.`);
    setModalOpen(false);
  };

  const handleExportTemplate = () => {
    exportRowsToCsv(
      'pisquare-product-catalogue.csv',
      ['SKU', 'Name', 'Category', 'Subcategory', 'UOM', 'PackSize', 'Variant', 'Barcode', 'UnitCost', 'MinStock', 'ReorderPoint', 'TargetStock', 'Active'],
      filtered.map((p) => [
        p.sku,
        p.name,
        p.category,
        p.subcategory,
        p.uom,
        p.packSize,
        p.variant,
        p.barcode,
        p.unitCost,
        p.minStock,
        p.reorderPoint,
        p.targetStock,
        p.active ? 'Yes' : 'No',
      ]),
    );
  };

  const handleCsvImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length < 2) return;
      let nextState = state;
      let imported = 0;
      for (const row of lines.slice(1)) {
        const cols = row.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
        if (cols.length < 5) continue;
        const res = saveProduct(nextState, currentUser, {
          sku: cols[0],
          name: cols[1],
          category: cols[2] || 'General',
          subcategory: cols[3] || 'Standard',
          uom: cols[4] || 'PCS',
          packSize: Number(cols[5]) || 1,
          variant: cols[6] || '',
          barcode: cols[7] || '',
          unitCost: Number(cols[8]) || 0,
          minStock: Number(cols[9]) || 10,
          reorderPoint: Number(cols[10]) || 25,
          targetStock: Number(cols[11]) || 60,
          active: true,
        });
        if (res.ok) {
          nextState = res.state;
          imported++;
        }
      }
      if (imported > 0) {
        onUpdateState(nextState, `Imported ${imported} SKU(s) from CSV template.`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Product Catalogue &amp; Master Data
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Central SKU definitions, units of measure, pack sizes, barcodes, and branch reorder parameters.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          {perms.canManageCatalogue && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvImport}
                className="hidden"
                aria-label="Import products CSV"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Import CSV
              </button>
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Product SKU
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
          <button
            type="button"
            onClick={() => setCategoryFilter('ALL')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              categoryFilter === 'ALL' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All Categories ({state.products.length})
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                categoryFilter === cat ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
          {(['ALL', 'ACTIVE', 'INACTIVE'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                statusFilter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st === 'ALL' ? 'All Status' : st === 'ACTIVE' ? 'Active' : 'Inactive'}
            </button>
          ))}
        </div>
      </div>

      <div className="surface-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">SKU &amp; Product</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">UOM / Pack</th>
                <th className="py-3 px-4 text-right">Unit Cost</th>
                <th className="py-3 px-4 text-right">Min / Reorder / Target</th>
                <th className="py-3 px-4">Status</th>
                {perms.canManageCatalogue && <th className="py-3 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.map((prod) => (
                <tr key={prod.id} className="hover:bg-slate-50/70">
                  <td className="py-3.5 px-4">
                    <p className="font-semibold text-slate-900 text-sm">{prod.name}</p>
                    <p className="text-slate-500 mt-0.5">
                      <span className="font-mono text-slate-700">{prod.sku}</span>
                      {prod.variant && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>{prod.variant}</span>
                        </>
                      )}
                      {prod.barcode && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono">{prod.barcode}</span>
                        </>
                      )}
                    </p>
                  </td>
                  <td className="py-3.5 px-4 text-slate-700">
                    {prod.category}
                    <span className="text-slate-400"> / </span>
                    <span className="text-slate-500">{prod.subcategory}</span>
                  </td>
                  <td className="py-3.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                    {prod.uom} · Pack of {prod.packSize}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900">
                    {formatCurrencyINR(prod.unitCost)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {prod.minStock} / {prod.reorderPoint} / {prod.targetStock}
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <span className={`font-semibold ${prod.active ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {prod.active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  {perms.canManageCatalogue && (
                    <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-3">
                      <button
                        type="button"
                        onClick={() => openEdit(prod)}
                        className="text-indigo-600 hover:text-indigo-800 font-medium inline-flex items-center gap-1"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={perms.canManageCatalogue ? 7 : 6} className="py-10 text-center text-sm text-slate-500">
                    No SKUs match the active category or search filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={form.id ? 'Edit Product SKU' : 'Add Product SKU'}
        >
          <div className="surface-card rounded-2xl max-w-2xl w-full shadow-xl overflow-hidden my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                {form.id ? `Edit SKU ${form.sku}` : 'Add New Product SKU'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close SKU modal"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="sku-code" className="block text-xs font-medium text-slate-700 mb-1">
                    Unique SKU Code
                  </label>
                  <input
                    id="sku-code"
                    type="text"
                    required
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })}
                    placeholder="e.g. IND-BEARING-6205"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="sku-name" className="block text-xs font-medium text-slate-700 mb-1">
                    Product Name
                  </label>
                  <input
                    id="sku-name"
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. Deep Groove Ball Bearing 6205-2RS"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="sku-cat" className="block text-xs font-medium text-slate-700 mb-1">
                    Category
                  </label>
                  <input
                    id="sku-cat"
                    type="text"
                    required
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="sku-sub" className="block text-xs font-medium text-slate-700 mb-1">
                    Subcategory
                  </label>
                  <input
                    id="sku-sub"
                    type="text"
                    required
                    value={form.subcategory}
                    onChange={(e) => setForm({ ...form, subcategory: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="sku-variant" className="block text-xs font-medium text-slate-700 mb-1">
                    Variant / Spec
                  </label>
                  <input
                    id="sku-variant"
                    type="text"
                    value={form.variant}
                    onChange={(e) => setForm({ ...form, variant: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label htmlFor="sku-uom" className="block text-xs font-medium text-slate-700 mb-1">
                    UOM
                  </label>
                  <input
                    id="sku-uom"
                    type="text"
                    required
                    value={form.uom}
                    onChange={(e) => setForm({ ...form, uom: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="sku-pack" className="block text-xs font-medium text-slate-700 mb-1">
                    Pack Size
                  </label>
                  <input
                    id="sku-pack"
                    type="number"
                    min={1}
                    required
                    value={form.packSize}
                    onChange={(e) => setForm({ ...form, packSize: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="sku-cost" className="block text-xs font-medium text-slate-700 mb-1">
                    Unit Cost (INR)
                  </label>
                  <input
                    id="sku-cost"
                    type="number"
                    min={0}
                    required
                    value={form.unitCost}
                    onChange={(e) => setForm({ ...form, unitCost: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="sku-barcode" className="block text-xs font-medium text-slate-700 mb-1">
                    Barcode
                  </label>
                  <input
                    id="sku-barcode"
                    type="text"
                    value={form.barcode}
                    onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label htmlFor="sku-min" className="block text-xs font-medium text-slate-700 mb-1">
                    Min Stock
                  </label>
                  <input
                    id="sku-min"
                    type="number"
                    min={0}
                    required
                    value={form.minStock}
                    onChange={(e) => setForm({ ...form, minStock: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="sku-reorder" className="block text-xs font-medium text-slate-700 mb-1">
                    Reorder Point
                  </label>
                  <input
                    id="sku-reorder"
                    type="number"
                    min={0}
                    required
                    value={form.reorderPoint}
                    onChange={(e) => setForm({ ...form, reorderPoint: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="sku-target" className="block text-xs font-medium text-slate-700 mb-1">
                    Target Stock
                  </label>
                  <input
                    id="sku-target"
                    type="number"
                    min={0}
                    required
                    value={form.targetStock}
                    onChange={(e) => setForm({ ...form, targetStock: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 pt-1">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) => setForm({ ...form, active: e.target.checked })}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Product active for branch replenishment orders
              </label>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-md hover:bg-indigo-700 transition-colors"
                >
                  {form.id ? 'Save SKU' : 'Create SKU'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
