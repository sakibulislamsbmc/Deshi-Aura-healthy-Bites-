import { useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Power,
  Search,
  X,
  Loader2,
  UtensilsCrossed,
  Info,
} from 'lucide-react';
import {
  INITIAL_HEALTHY_BITES_MENU,
  PRODUCT_CATEGORIES,
  SCHEMA_BOUNDS,
  type ActivePartnerSession,
  type Language,
  type Product,
  type ProductInput,
} from '@/src/types';
import { formatBDT } from '@/src/lib/dates';
import {
  createApprovalRequest,
  createProduct,
  deleteProduct,
  seedDefaultMenuItems,
  toggleProductActive,
  updateProduct,
} from '@/src/lib/salesService';
import { extractFriendlyErrorMessage } from '@/src/lib/firebase';
import { getDisplayProductName, useTranslations } from '@/src/lib/i18n';
import { ConfirmDialog } from './ConfirmDialog';
import { GlassIcon } from './GlassIcon';

interface ProductsViewProps {
  lang: Language;
  isOwner: boolean;
  activePartner: ActivePartnerSession;
  products: Product[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onRefreshApprovals: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const EMPTY_FORM: ProductInput = {
  name: '',
  nameBn: '',
  category: 'Bowls',
  price: 0,
  isActive: true,
  sortOrder: 10,
};

export function ProductsView({
  lang,
  isOwner,
  activePartner,
  products,
  loading,
  onRefresh,
  onRefreshApprovals,
  onNotify,
}: ProductsViewProps) {
  const t = useTranslations(lang);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState<ProductInput>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);

  const hasMissingDefaults = useMemo(() => {
    const existingIds = new Set(products.map((p) => p.id));
    return INITIAL_HEALTHY_BITES_MENU.some((m) => !existingIds.has(m.id));
  }, [products]);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const p of products) {
      if (p.category) set.add(p.category);
    }
    return Array.from(set);
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.nameBn || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter]);

  function openAddModal() {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      sortOrder: products.length + 1,
    });
    setModalOpen(true);
  }

  function openEditModal(product: Product) {
    setEditing(product);
    setForm({
      name: product.name,
      nameBn: product.nameBn || '',
      category: product.category,
      price: product.price,
      isActive: product.isActive,
      sortOrder: product.sortOrder,
    });
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      if (!isOwner) {
        await createApprovalRequest({
          type: editing ? 'product_update' : 'product_create',
          targetPartnerId: '',
          targetPartnerName: '',
          targetProductId: editing?.id || '',
          requestedBy: activePartner,
          summaryEn: editing
            ? `Update product "${form.name.trim()}" (৳${form.price})`
            : `Add product "${form.name.trim()}" (৳${form.price})`,
          summaryBn: editing
            ? `পণ্য সম্পাদনা: "${form.nameBn.trim() || form.name.trim()}" (৳${form.price})`
            : `নতুন পণ্য যোগ: "${form.nameBn.trim() || form.name.trim()}" (৳${form.price})`,
          payload: { ...form },
        });
        await onRefreshApprovals();
        setModalOpen(false);
        onNotify('success', t.approvalSentNotice);
        return;
      }

      if (editing) {
        await updateProduct(editing.id, form);
      } else {
        await createProduct(form);
      }
      await onRefresh();
      setModalOpen(false);
      onNotify('success', t.productSaved);
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(product: Product) {
    setTogglingId(product.id);
    try {
      if (!isOwner) {
        const nextActive = !product.isActive;
        await createApprovalRequest({
          type: 'product_toggle',
          targetPartnerId: '',
          targetPartnerName: '',
          targetProductId: product.id,
          requestedBy: activePartner,
          summaryEn: `${nextActive ? 'Activate' : 'Deactivate'} product "${product.name}"`,
          summaryBn: `পণ্য ${nextActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'} করার অনুরোধ: "${product.nameBn || product.name}"`,
          payload: { isActive: nextActive },
        });
        await onRefreshApprovals();
        onNotify('success', t.approvalSentNotice);
        return;
      }
      await toggleProductActive(product.id, !product.isActive);
      await onRefresh();
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setTogglingId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (!isOwner) {
        await createApprovalRequest({
          type: 'product_delete',
          targetPartnerId: '',
          targetPartnerName: '',
          targetProductId: deleteTarget.id,
          requestedBy: activePartner,
          summaryEn: `Delete product "${deleteTarget.name}"`,
          summaryBn: `পণ্য মুছে ফেলার অনুরোধ: "${deleteTarget.nameBn || deleteTarget.name}"`,
        });
        await onRefreshApprovals();
        setDeleteTarget(null);
        onNotify('success', t.approvalSentNotice);
        return;
      }
      await deleteProduct(deleteTarget.id);
      await onRefresh();
      setDeleteTarget(null);
      onNotify('success', t.productDeleted);
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setDeleting(false);
    }
  }

  async function handleSeedDefaults() {
    setSeeding(true);
    try {
      const added = await seedDefaultMenuItems();
      await onRefresh();
      onNotify('success', `Added ${added} Healthy Bites menu items.`);
    } catch (err) {
      onNotify('error', extractFriendlyErrorMessage(err, t.errorGeneric));
    } finally {
      setSeeding(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header with subtle menu visual */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#143D2B] tracking-tight">
            {t.productsTitle}
          </h1>
          <p className="mt-1 text-sm text-[#56655D] max-w-2xl">
            {t.productsSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isOwner && hasMissingDefaults && (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedDefaults}
              className="min-h-[44px] px-4 py-2 rounded-2xl glass-card text-[#143D2B] text-sm font-semibold hover:scale-[1.01] transition-all inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {seeding ? <Loader2 className="w-4 h-4 animate-spin" /> : <UtensilsCrossed className="w-4 h-4" />}
              <span>{t.loadDefaultMenu}</span>
            </button>
          )}
          <button
            type="button"
            onClick={openAddModal}
            className="min-h-[44px] px-5 py-2 rounded-2xl btn-3d-forest text-white text-sm font-semibold transition-all inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{t.addProduct}</span>
          </button>
        </div>
      </section>

      {!isOwner && (
        <section className="glass-card rounded-2xl px-4 py-3.5 flex items-center gap-3">
          <GlassIcon icon={Info} tone="sky" size="sm" />
          <p className="text-xs sm:text-sm font-medium text-[#143D2B]">
            {t.ownerOnlyProductNotice}
          </p>
        </section>
      )}

      {/* Editorial Menu Strip */}
      <section className="glass-card rounded-3xl overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch">
        <div className="md:col-span-4 h-36 md:h-auto relative overflow-hidden bg-[#EBF2EE]">
          <img
            src="/src/assets/images/healthy_menu_banner_1798021400708.jpg"
            alt="Power Protein Box and Mix Protein Salad"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
        <div className="md:col-span-8 p-5 flex items-center gap-4">
          <GlassIcon icon={UtensilsCrossed} tone="emerald" size="lg" className="hidden sm:inline-flex" />
          <div className="space-y-1.5">
            <p className="font-display text-base font-semibold text-[#143D2B]">
              {products.filter((p) => p.isActive).length} {t.statusActive} · {products.length} Total
            </p>
            <p className="text-sm text-[#52645A] leading-relaxed">
              {t.inactiveHiddenNote}
            </p>
          </div>
        </div>
      </section>

      {/* Search & Category Filter */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-[#52645A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.searchProducts}
            className="w-full min-h-[42px] pl-10 pr-4 rounded-2xl glass-card text-sm text-[#1A2921] placeholder:text-[#7E8D84] focus:outline-none focus:ring-2 focus:ring-[#143D2B]/15"
          />
        </div>

        <div className="flex items-center gap-1 p-1 glass-seg rounded-2xl overflow-x-auto max-w-full">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`min-h-[36px] px-3.5 py-1 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                categoryFilter === cat
                  ? 'glass-seg-active text-[#143D2B]'
                  : 'text-[#52645A] hover:text-[#143D2B]'
              }`}
            >
              {cat === 'All' ? t.allCategories : cat}
            </button>
          ))}
        </div>
      </section>

      {/* Product List Table */}
      <section className="glass-card rounded-3xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-[#52645A]">
            <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#143D2B]" />
            Loading menu...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#52645A]">
            No products found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#143D2B]/10 bg-white/40 text-left text-xs font-semibold text-[#52645A]">
                  <th className="py-3.5 px-5">{t.product}</th>
                  <th className="py-3.5 px-4 hidden sm:table-cell">{t.category}</th>
                  <th className="py-3.5 px-4 text-right">{t.unitPrice}</th>
                  <th className="py-3.5 px-4 hidden md:table-cell">Status</th>
                  <th className="py-3.5 px-5 text-right">{t.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#143D2B]/6">
                {filtered.map((product) => {
                  const displayName = getDisplayProductName(product, lang);
                  const secondary = lang === 'bn' ? product.name : product.nameBn;
                  return (
                    <tr
                      key={product.id}
                      className={`transition-colors hover:bg-white/45 ${
                        !product.isActive ? 'opacity-65' : ''
                      }`}
                    >
                      <td className="py-3.5 px-5">
                        <p className="font-semibold text-[#1E2B24]">{displayName}</p>
                        <p className="text-xs text-[#56655D]">
                          {secondary ? `${secondary} · ` : ''}
                          <span className="sm:hidden">{product.category}</span>
                          <span className="md:hidden sm:inline">
                            {product.isActive ? t.statusActive : t.statusInactive}
                          </span>
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-[#56655D] hidden sm:table-cell">
                        {product.category}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-semibold text-[#D96B27] tabular-nums">
                        {formatBDT(product.price)}
                      </td>
                      <td className="py-3.5 px-4 hidden md:table-cell text-xs font-medium">
                        <span className={product.isActive ? 'text-[#143D2B]' : 'text-[#56655D]'}>
                          {product.isActive ? t.statusActive : t.statusInactive}
                        </span>
                      </td>
                      <td className="py-3.5 px-5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={togglingId === product.id}
                            onClick={() => handleToggleActive(product)}
                            title={product.isActive ? t.deactivate : t.activate}
                            aria-label={product.isActive ? `Deactivate ${product.name}` : `Activate ${product.name}`}
                            className="min-w-[38px] min-h-[38px] rounded-xl bg-white/70 border border-white/85 shadow-xs hover:bg-[#EBF2EE] text-[#143D2B] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Power className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(product)}
                            title={t.edit}
                            aria-label={`Edit ${product.name}`}
                            className="min-w-[38px] min-h-[38px] rounded-xl bg-white/70 border border-white/85 shadow-xs hover:bg-white text-[#1A2921] flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(product)}
                            title={t.delete}
                            aria-label={`Delete ${product.name}`}
                            className="min-w-[38px] min-h-[38px] rounded-xl bg-white/70 border border-white/85 shadow-xs hover:bg-red-50 text-red-700 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Add / Edit Product Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0E2419]/35 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-lg glass-card rounded-3xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold text-[#143D2B]">
                {editing ? t.editProduct : t.addProduct}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="p-2 rounded-xl bg-white/60 text-[#52645A] hover:bg-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#56655D] mb-1">
                  {t.productNameEn} *
                </label>
                <input
                  type="text"
                  required
                  maxLength={SCHEMA_BOUNDS.maxName}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g., Green Detox Smoothie"
                  className="w-full min-h-[44px] rounded-xl border border-[#E6E0D4] px-3.5 text-sm text-[#1E2B24] focus:outline-none focus:border-[#143D2B] focus:ring-2 focus:ring-[#143D2B]/10"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#56655D] mb-1">
                  {t.productNameBn}
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_BOUNDS.maxName}
                  value={form.nameBn}
                  onChange={(e) => setForm({ ...form, nameBn: e.target.value })}
                  placeholder="যেমন: গ্রিন ডিটক্স স্মুদি"
                  className="w-full min-h-[44px] rounded-xl border border-[#E6E0D4] px-3.5 text-sm text-[#1E2B24] focus:outline-none focus:border-[#143D2B] focus:ring-2 focus:ring-[#143D2B]/10"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#56655D] mb-1">
                    {t.priceBdt} *
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={SCHEMA_BOUNDS.maxPrice}
                    step="0.01"
                    value={form.price}
                    onChange={(e) =>
                      setForm({ ...form, price: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-full min-h-[44px] rounded-xl border border-[#E6E0D4] px-3.5 text-sm font-mono font-semibold text-[#1E2B24] tabular-nums focus:outline-none focus:border-[#143D2B] focus:ring-2 focus:ring-[#143D2B]/10"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#56655D] mb-1">
                    {t.sortOrder}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={SCHEMA_BOUNDS.maxSortOrder}
                    value={form.sortOrder}
                    onChange={(e) =>
                      setForm({ ...form, sortOrder: Math.max(0, parseInt(e.target.value, 10) || 0) })
                    }
                    className="w-full min-h-[44px] rounded-xl border border-[#E6E0D4] px-3.5 text-sm font-mono text-[#1E2B24] tabular-nums focus:outline-none focus:border-[#143D2B] focus:ring-2 focus:ring-[#143D2B]/10"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#56655D] mb-1">
                  {t.category}
                </label>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full min-h-[44px] rounded-xl border border-[#E6E0D4] bg-white px-3.5 text-sm text-[#1E2B24] focus:outline-none focus:border-[#143D2B]"
                >
                  {PRODUCT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="w-4 h-4 accent-[#143D2B] rounded"
                />
                <span className="text-sm font-medium text-[#1E2B24]">
                  {t.statusActive}
                </span>
              </label>
            </div>

            <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-[#143D2B]/10">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[42px] px-4 py-2 rounded-2xl bg-white/70 border border-white/85 text-sm font-medium text-[#1A2921] hover:bg-white cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] px-5 py-2 rounded-2xl btn-3d-forest text-white text-sm font-semibold transition-all inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{t.saveProduct}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t.confirmDeleteProductTitle}
        description={`${deleteTarget?.name || ''} — ${t.confirmDeleteProductDesc}`}
        confirmLabel={t.delete}
        cancelLabel={t.cancel}
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
