"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Wallet,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Expense, PaymentMethod } from "@/types/database";
import {
  formatDateID,
  formatRupiah,
  parseRupiahInput,
  toLocalDateInput,
} from "@/lib/format";
import {
  EXPENSE_CATEGORIES,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
} from "@/lib/constants";
import { getReadableErrorMessage } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";
import { Modal } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/Badge";

export function ExpensesClient({
  tenantId,
  userId,
  canManage,
  initialExpenses,
}: {
  tenantId: string;
  userId: string;
  canManage: boolean;
  initialExpenses: Expense[];
}) {
  const router = useRouter();
  const toast = useToast();

  const [expenses, setExpenses] = useState<Expense[]>(initialExpenses);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [amountRaw, setAmountRaw] = useState("");
  const [expenseDate, setExpenseDate] = useState(toLocalDateInput());
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses.filter((e) => {
      if (categoryFilter !== "all" && e.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        (e.notes && e.notes.toLowerCase().includes(q))
      );
    });
  }, [expenses, search, categoryFilter]);

  const currentMonthPrefix = toLocalDateInput().slice(0, 7);
  const monthTotal = useMemo(
    () =>
      expenses
        .filter((e) => e.expense_date.startsWith(currentMonthPrefix))
        .reduce((sum, e) => sum + Number(e.amount || 0), 0),
    [expenses, currentMonthPrefix]
  );
  const filteredTotal = useMemo(
    () => filtered.reduce((sum, e) => sum + Number(e.amount || 0), 0),
    [filtered]
  );

  const openCreate = () => {
    setEditing(null);
    setTitle("");
    setCategory(EXPENSE_CATEGORIES[0]);
    setAmountRaw("");
    setExpenseDate(toLocalDateInput());
    setPaymentMethod("cash");
    setNotes("");
    setModalOpen(true);
  };

  const openEdit = (exp: Expense) => {
    setEditing(exp);
    setTitle(exp.title);
    setCategory(exp.category);
    setAmountRaw(new Intl.NumberFormat("id-ID").format(exp.amount));
    setExpenseDate(exp.expense_date);
    setPaymentMethod(exp.payment_method);
    setNotes(exp.notes || "");
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseRupiahInput(amountRaw);
    if (!title.trim() || amount <= 0) {
      toast.error("Judul dan nominal pengeluaran wajib diisi (> Rp 0).");
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();

      if (editing) {
        const { data, error } = await supabase
          .from("expenses")
          .update({
            title: title.trim(),
            category,
            amount,
            expense_date: expenseDate,
            payment_method: paymentMethod,
            notes: notes.trim() || null,
          })
          .eq("id", editing.id)
          .select("*")
          .single();
        if (error) throw error;
        setExpenses((prev) =>
          prev.map((x) => (x.id === editing.id ? (data as Expense) : x))
        );
        toast.success("Pengeluaran diperbarui");
      } else {
        const { data, error } = await supabase
          .from("expenses")
          .insert({
            tenant_id: tenantId,
            title: title.trim(),
            category,
            amount,
            expense_date: expenseDate,
            payment_method: paymentMethod,
            notes: notes.trim() || null,
            created_by: userId,
          })
          .select("*")
          .single();
        if (error) throw error;
        setExpenses((prev) => [data as Expense, ...prev]);
        toast.success("Pengeluaran berhasil dicatat");
      }

      setModalOpen(false);
      router.refresh();
    } catch (err) {
      toast.error("Gagal menyimpan pengeluaran", getReadableErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (exp: Expense) => {
    if (!window.confirm(`Hapus catatan pengeluaran "${exp.title}"?`)) return;
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("expenses")
        .delete()
        .eq("id", exp.id);
      if (error) throw error;
      setExpenses((prev) => prev.filter((x) => x.id !== exp.id));
      toast.success("Pengeluaran dihapus");
      router.refresh();
    } catch (err) {
      toast.error("Gagal menghapus pengeluaran", getReadableErrorMessage(err));
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Pengeluaran Operasional
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Catat biaya harian (listrik, kemasan, gaji, dll) agar hitungan laba bersih akurat.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-accent-500 px-4 py-2.5 text-sm font-bold text-white shadow-orange hover:bg-accent-600"
          >
            <Plus className="h-4 w-4" />
            Catat Pengeluaran
          </button>
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft">
          <p className="text-xs font-semibold text-slate-500">
            Total Pengeluaran Bulan Ini
          </p>
          <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-slate-900">
            {formatRupiah(monthTotal)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft">
          <p className="text-xs font-semibold text-slate-500">
            Total Sesuai Filter ({filtered.length} catatan)
          </p>
          <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-rose-600">
            {formatRupiah(filteredTotal)}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari judul pengeluaran atau catatan..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-10 pr-4 text-sm outline-none focus:border-emerald-500 focus:bg-white"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-700 outline-none focus:border-emerald-500"
        >
          <option value="all">Semua Kategori</option>
          {EXPENSE_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      {/* List */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-soft">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <Wallet className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-bold text-slate-800">
              Belum ada catatan pengeluaran
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Catat biaya operasional supaya laporan laba bersih Anda lebih nyata.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3.5">Tanggal</th>
                  <th className="px-4 py-3.5">Keterangan</th>
                  <th className="px-4 py-3.5">Kategori</th>
                  <th className="px-4 py-3.5">Pembayaran</th>
                  <th className="px-4 py-3.5 text-right">Nominal</th>
                  {canManage && (
                    <th className="px-4 py-3.5 text-right">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((exp) => (
                  <tr key={exp.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3.5 text-xs tabular-nums text-slate-500">
                      {formatDateID(`${exp.expense_date}T00:00:00+07:00`)}
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-bold text-slate-900">{exp.title}</p>
                      {exp.notes && (
                        <p className="text-xs text-slate-400">{exp.notes}</p>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge variant="slate">{exp.category}</Badge>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      {PAYMENT_METHOD_LABELS[exp.payment_method]}
                    </td>
                    <td className="px-4 py-3.5 text-right font-extrabold tabular-nums text-rose-600">
                      -{formatRupiah(exp.amount)}
                    </td>
                    {canManage && (
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(exp)}
                            className="rounded-lg p-2 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(exp)}
                            className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit Pengeluaran" : "Catat Pengeluaran Baru"}
        size="md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Judul Pengeluaran
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Beli es batu & cup plastik"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Kategori
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white"
              >
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Tanggal
              </label>
              <input
                type="date"
                required
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm tabular-nums outline-none focus:border-emerald-500 focus:bg-white"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nominal (Rp)
              </label>
              <input
                type="text"
                inputMode="numeric"
                required
                value={amountRaw}
                onChange={(e) => {
                  const n = parseRupiahInput(e.target.value);
                  setAmountRaw(
                    n > 0 ? new Intl.NumberFormat("id-ID").format(n) : ""
                  );
                }}
                placeholder="150.000"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-bold tabular-nums outline-none focus:border-emerald-500 focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Sumber Dana
              </label>
              <select
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(e.target.value as PaymentMethod)
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm.value} value={pm.value}>
                    {pm.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Catatan (Opsional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Nota supplier toko maju"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white"
            />
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent-500 px-4 py-2.5 text-sm font-bold text-white shadow-orange hover:bg-accent-600"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Simpan
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
