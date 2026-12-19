"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ExternalLink,
  History,
  Loader2,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Customer, TransactionRecord } from "@/types/database";
import { formatDateID, formatDateTimeID, formatRupiah } from "@/lib/format";
import {
  buildWhatsAppUrl,
  formatPhoneDisplay,
  normalizeWhatsAppNumber,
} from "@/lib/whatsapp";
import { PAYMENT_METHOD_LABELS } from "@/lib/constants";
import { getReadableErrorMessage } from "@/lib/utils";
import { useToast } from "@/components/ui/ToastProvider";
import { Modal } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/Badge";

export function CustomersClient({
  tenantId,
  businessName,
  canDelete,
  initialCustomers,
}: {
  tenantId: string;
  businessName: string;
  canDelete: boolean;
  initialCustomers: Customer[];
}) {
  const router = useRouter();
  const toast = useToast();

  const [customers, setCustomers] = useState<Customer[]>(initialCustomers);
  const [search, setSearch] = useState("");

  // Form modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [name, setName] = useState("");
  const [phoneRaw, setPhoneRaw] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  // History modal
  const [historyCustomer, setHistoryCustomer] = useState<Customer | null>(null);
  const [historyRows, setHistoryRows] = useState<TransactionRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.phone_normalized && c.phone_normalized.includes(q)) ||
        c.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [customers, search]);

  const openCreate = () => {
    setEditing(null);
    setName("");
    setPhoneRaw("");
    setTagsRaw("Langganan");
    setNotes("");
    setModalOpen(true);
  };

  const openEdit = (customer: Customer) => {
    setEditing(customer);
    setName(customer.name);
    setPhoneRaw(customer.phone_raw || customer.phone_normalized || "");
    setTagsRaw((customer.tags || []).join(", "));
    setNotes(customer.notes || "");
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const tags = tagsRaw
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      const supabase = createClient();

      if (editing) {
        const { data, error } = await supabase
          .from("customers")
          .update({
            name: name.trim(),
            phone_raw: phoneRaw.trim() || null,
            tags,
            notes: notes.trim() || null,
          })
          .eq("id", editing.id)
          .select("*")
          .single();

        if (error) throw error;
        setCustomers((prev) =>
          prev.map((c) => (c.id === editing.id ? (data as Customer) : c))
        );
        toast.success("Data pelanggan diperbarui");
      } else {
        const { data, error } = await supabase
          .from("customers")
          .insert({
            tenant_id: tenantId,
            name: name.trim(),
            phone_raw: phoneRaw.trim() || null,
            tags,
            notes: notes.trim() || null,
          })
          .select("*")
          .single();

        if (error) throw error;
        setCustomers((prev) => [data as Customer, ...prev]);
        toast.success("Pelanggan baru ditambahkan");
      }

      setModalOpen(false);
      router.refresh();
    } catch (err) {
      toast.error("Gagal menyimpan pelanggan", getReadableErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (customer: Customer) => {
    if (
      !window.confirm(
        `Hapus "${customer.name}"? Nama & nomor WA di nota transaksi lama tetap tersimpan.`
      )
    ) {
      return;
    }
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("customers")
        .delete()
        .eq("id", customer.id);
      if (error) throw error;
      setCustomers((prev) => prev.filter((c) => c.id !== customer.id));
      toast.success(`"${customer.name}" dihapus`);
    } catch (err) {
      toast.error("Gagal menghapus pelanggan", getReadableErrorMessage(err));
    }
  };

  const openHistory = async (customer: Customer) => {
    setHistoryCustomer(customer);
    setHistoryRows([]);
    setLoadingHistory(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("transactions")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("customer_id", customer.id)
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      setHistoryRows((data ?? []) as TransactionRecord[]);
    } catch (err) {
      toast.error("Gagal memuat riwayat", getReadableErrorMessage(err));
    } finally {
      setLoadingHistory(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Pelanggan (CRM)
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Simpan pelanggan setia, nomor WA otomatis dinormalisasi ke 628..., dan cek riwayat belanja.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-xl bg-accent-500 px-4 py-2.5 text-sm font-bold text-white shadow-orange hover:bg-accent-600"
        >
          <Plus className="h-4 w-4" />
          Tambah Pelanggan
        </button>
      </div>

      {/* Search */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-soft">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama pelanggan, nomor WA, atau tag..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-10 pr-4 text-sm outline-none focus:border-emerald-500 focus:bg-white"
          />
        </div>
      </div>

      {/* Grid / List */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white px-6 py-16 text-center shadow-soft">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
            <Users className="h-6 w-6" />
          </div>
          <p className="mt-3 text-sm font-bold text-slate-800">
            Belum ada pelanggan
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Anda juga bisa menambah pelanggan cepat langsung dari layar Kasir.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((customer) => (
            <div
              key={customer.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft transition hover:shadow-card"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-bold text-slate-900">
                      {customer.name}
                    </h2>
                    <p className="mt-0.5 text-xs font-medium tabular-nums text-slate-500">
                      {customer.phone_normalized
                        ? formatPhoneDisplay(customer.phone_normalized)
                        : "Belum ada nomor WA"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(customer)}
                      title="Edit pelanggan"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleDelete(customer)}
                        title="Hapus pelanggan"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                {customer.tags && customer.tags.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {customer.tags.map((tag) => (
                      <Badge key={tag} variant="teal">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                )}

                {customer.notes && (
                  <p className="mt-2.5 line-clamp-2 text-xs text-slate-500">
                    {customer.notes}
                  </p>
                )}

                <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3">
                  <div>
                    <p className="text-[11px] font-medium text-slate-400">
                      Total Transaksi
                    </p>
                    <p className="text-sm font-extrabold tabular-nums text-slate-900">
                      {customer.total_orders}×
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-400">
                      Total Belanja
                    </p>
                    <p className="text-sm font-extrabold tabular-nums text-navy-900">
                      {formatRupiah(customer.total_spent)}
                    </p>
                  </div>
                </div>

                {customer.last_visit_at && (
                  <p className="mt-2 text-[11px] text-slate-400">
                    Terakhir mampir: {formatDateID(customer.last_visit_at)}
                  </p>
                )}
              </div>

              <div className="mt-4 flex gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => openHistory(customer)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <History className="h-3.5 w-3.5" />
                  Riwayat
                </button>
                {customer.phone_normalized && (
                  <a
                    href={buildWhatsAppUrl(
                      customer.phone_normalized,
                      `Halo Kak ${customer.name}, terima kasih sudah menjadi pelanggan setia ${businessName}!`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-navy-900 px-3 py-2 text-xs font-bold text-white hover:bg-navy-800"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    Chat WA
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit Pelanggan" : "Tambah Pelanggan Baru"}
        size="sm"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nama Pelanggan
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Rina Kusuma"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nomor WhatsApp
            </label>
            <input
              type="tel"
              value={phoneRaw}
              onChange={(e) => setPhoneRaw(e.target.value)}
              placeholder="081234567890"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm tabular-nums outline-none focus:border-emerald-500 focus:bg-white"
            />
            {normalizeWhatsAppNumber(phoneRaw) && (
              <p className="mt-1 text-xs font-medium tabular-nums text-emerald-600">
                Otomatis dirapikan → {normalizeWhatsAppNumber(phoneRaw)}
              </p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Tag (pisahkan dengan koma)
            </label>
            <input
              type="text"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
              placeholder="VIP, Langganan, Reseller"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-emerald-500 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Catatan
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Suka less sugar, sering pesan Jumat pagi"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-emerald-500 focus:bg-white"
            />
          </div>
          <div className="flex gap-2">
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

      {/* Customer Purchase History Modal */}
      <Modal
        open={Boolean(historyCustomer)}
        onClose={() => setHistoryCustomer(null)}
        title={`Riwayat Belanja · ${historyCustomer?.name ?? ""}`}
        subtitle={
          historyCustomer
            ? `${historyCustomer.total_orders} transaksi · Total ${formatRupiah(historyCustomer.total_spent)}`
            : undefined
        }
        size="lg"
      >
        {loadingHistory ? (
          <div className="flex items-center justify-center py-10 text-sm text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Memuat riwayat transaksi...
          </div>
        ) : historyRows.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">
            Belum ada riwayat transaksi untuk pelanggan ini.
          </p>
        ) : (
          <div className="space-y-2.5">
            {historyRows.map((tx) => (
              <div
                key={tx.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5"
              >
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    {tx.invoice_number}
                  </p>
                  <p className="text-xs text-slate-500">
                    {formatDateTimeID(tx.created_at)} ·{" "}
                    {PAYMENT_METHOD_LABELS[tx.payment_method]}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-extrabold tabular-nums text-emerald-700">
                    {formatRupiah(tx.total_amount)}
                  </span>
                  <Link
                    href={`/r/${tx.receipt_token}`}
                    target="_blank"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Nota
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
