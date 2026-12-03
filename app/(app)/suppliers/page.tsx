"use client";
import { useEffect, useState } from "react";
import { Plus, X, ChevronDown, ChevronUp, Truck, RotateCcw, Search, Wrench, User, Pencil, Check } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { Modal } from "@/components/Modal";
import { useDialog } from "@/lib/dialog-context";

type PurchasePayment = { id: number | null; amount: number; paid_at: string; method: string };
type Purchase = {
    id: number; description: string; amount: number; paid_amount: number; remaining: number;
    purchased_at: string; repair: number | null; repair_number?: string | null;
    customer_name?: string | null; payments: PurchasePayment[];
    status: "active" | "cancelled"; status_display: string;
};
type PendingReturn = {
    id: number; repair_number: string; customer_name: string; reason: string;
    part_description: string | null; return_amount: number | null; created_at: string;
};
type Supplier = {
    id: number; name: string; phone: string; note: string;
    purchases: Purchase[]; total_purchased: number; total_paid: number; total_debt: number;
    pending_returns?: PendingReturn[];
};
// Backend "Kassada vəsait yoxdur" kimi konkret səbəb qaytarırsa onu çıxarır.
function apiErrorDetail(err: unknown): string | null {
    if (err instanceof ApiError && err.data && typeof err.data === "object" && "detail" in (err.data as Record<string, unknown>)) {
        return String((err.data as { detail: string }).detail);
    }
    return null;
}

function fmt(n: number) {
    return new Intl.NumberFormat("az-AZ").format(Math.round(n));
}
function fmtDateTime(s: string) {
    // "2026-09-25" (tarix) ya da ISO datetime ola bilər — hər ikisini oxunaqlı göstər
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return s;
    return s.length <= 10
        ? d.toLocaleDateString("az-AZ")
        : d.toLocaleString("az-AZ", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

// Alışlardakı ayların siyahısı (ən yeni ay birinci): [{ key: "2026-12", label: "Dekabr 2026" }, ...]
// Ay adları əl ilə yazılıb — brauzerdə az-AZ dil datası olmayanda "m12" kimi çıxırdı.
const AZ_MONTHS = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "İyun", "İyul", "Avqust", "Sentyabr", "Oktyabr", "Noyabr", "Dekabr"];
function monthLabel(key: string) {
    const [y, m] = key.split("-");
    const name = AZ_MONTHS[parseInt(m, 10) - 1];
    return name ? `${name} ${y}` : key;
}
function purchaseMonths(purchases: Purchase[]) {
    const keys = Array.from(new Set(purchases.map((p) => p.purchased_at.slice(0, 7)))).sort().reverse();
    return keys.map((key) => ({ key, label: monthLabel(key) }));
}

export default function SuppliersPage() {
    const { prompt } = useDialog();
    const [suppliers, setSuppliers] = useState<Supplier[] | null>(null);
    const [error, setError] = useState("");
    const [expanded, setExpanded] = useState<number | null>(null);
    const [monthFilter, setMonthFilter] = useState(""); // "" = bütün aylar, "2026-11" = noyabr 2026
    const [showNewSupplier, setShowNewSupplier] = useState(false);
    const [newName, setNewName] = useState("");
    const [newPhone, setNewPhone] = useState("");
    const [search, setSearch] = useState("");

    const [payForm, setPayForm] = useState<number | null>(null);
    const [payAmount, setPayAmount] = useState("");
    // DİQQƏT: əvvəllər bura həmişə "cash" göndərilirdi — kart balansında pul olsa belə
    // "Kassada vəsait yoxdur" (nağd) xətası verirdi. İndi istifadəçi seçir, seçilən
    // üsulun ÖZ balansı yoxlanır (backend bunu artıq dəstəkləyir, bax: suppliers/views.py pay()).
    const [payMethod, setPayMethod] = useState<"cash" | "card" | "bank_transfer">("cash");

    // Təchizatçının özünün (ad/telefon/qeyd) redaktəsi.
    const [editSupplier, setEditSupplier] = useState<Supplier | null>(null);
    const [editName, setEditName] = useState("");
    const [editPhone, setEditPhone] = useState("");
    const [editNote, setEditNote] = useState("");

    // Bir alışın təsvir VƏ məbləğinin redaktəsi (artıq ödənilmiş hissədən az ola bilməz — bax backend).
    const [editPurchaseId, setEditPurchaseId] = useState<number | null>(null);
    const [editPurchaseDesc, setEditPurchaseDesc] = useState("");
    const [editPurchaseAmount, setEditPurchaseAmount] = useState("");

    // Konkret bir ödəniş qeydinin (alışın "Ödəniş tarixçəsi" sətirlərindən biri) məbləğinin
    // redaktəsi — köhnə (SupplierPurchasePayment yaradılmazdan əvvəlki) sintetik qeydlərin
    // id-si olmur, onlar redaktə oluna bilməz (bax: SupplierPurchaseSerializer.get_payments).
    const [editPaymentKey, setEditPaymentKey] = useState<string | null>(null);
    const [editPaymentAmount, setEditPaymentAmount] = useState("");

    const [busy, setBusy] = useState(false);

    function load(q = search) {
        const params = q.trim() ? `?search=${encodeURIComponent(q.trim())}` : "";
        api.suppliers(params).then((d) => {
            const data = d as { results?: Supplier[] } | Supplier[];
            setSuppliers(Array.isArray(data) ? data : data.results ?? []);
        }).catch(() => setError("Siyahı yüklənmədi."));
    }
    useEffect(() => {
        const t = setTimeout(() => load(search), 300);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [search]);

    function toggleExpand(supplierId: number) {
        setExpanded((cur) => (cur === supplierId ? null : supplierId));
        // Default: aktiv (cari) ay. Bu təchizatçının cari ayda alışı yoxdursa — bütün aylar.
        const now = new Date();
        const curMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
        const sup = suppliers?.find((x) => x.id === supplierId);
        setMonthFilter(sup && sup.purchases.some((p) => p.purchased_at.startsWith(curMonth)) ? curMonth : "");
    }

    function closeNewSupplier() {
        setShowNewSupplier(false); setNewName(""); setNewPhone("");
    }

    async function createSupplier() {
        if (!newName.trim()) return;
        setBusy(true);
        try {
            await api.createSupplier({ name: newName, phone: newPhone });
            closeNewSupplier();
            load();
        } catch (err) {
            setError(apiErrorDetail(err) || "Təchizatçı yaradıla bilmədi.");
        } finally { setBusy(false); }
    }

    async function submitPayment(supplierId: number) {
        const amt = parseFloat(payAmount);
        if (!amt || amt <= 0) return;
        setBusy(true);
        try {
            await api.paySupplier(supplierId, amt, payMethod);
            setPayForm(null); setPayAmount(""); setPayMethod("cash");
            load();
        } catch (err) {
            setError(apiErrorDetail(err) || "Ödəniş edilmədi.");
        } finally { setBusy(false); }
    }

    function openEditSupplier(s: Supplier) {
        setError("");
        setEditSupplier(s); setEditName(s.name); setEditPhone(s.phone); setEditNote(s.note ?? "");
    }

    async function saveEditSupplier() {
        if (!editSupplier || !editName.trim()) return;
        setBusy(true);
        try {
            await api.updateSupplier(editSupplier.id, { name: editName, phone: editPhone, note: editNote });
            setEditSupplier(null);
            load();
        } catch (err) {
            setError(apiErrorDetail(err) || "Təchizatçı yenilənmədi.");
        } finally { setBusy(false); }
    }

    function openEditPurchase(p: Purchase) {
        setError("");
        setEditPurchaseId(p.id); setEditPurchaseDesc(p.description); setEditPurchaseAmount(String(p.amount));
    }

    async function saveEditPurchase(supplierId: number) {
        if (editPurchaseId === null || !editPurchaseDesc.trim()) return;
        const amt = parseFloat(editPurchaseAmount);
        if (!amt || amt <= 0) return;
        setBusy(true);
        try {
            await api.updateSupplierPurchase(supplierId, editPurchaseId, { description: editPurchaseDesc, amount: amt });
            setEditPurchaseId(null);
            load();
        } catch (err) {
            setError(apiErrorDetail(err) || "Alış yenilənmədi — ola bilsin məbləğ artıq ödənilmiş hissədən azdır.");
        } finally { setBusy(false); }
    }

    function openEditPayment(purchaseId: number, pay: PurchasePayment) {
        setError("");
        setEditPaymentKey(`${purchaseId}:${pay.id}`);
        setEditPaymentAmount(String(pay.amount));
    }

    async function saveEditPayment(supplierId: number, purchaseId: number, paymentId: number) {
        const amt = parseFloat(editPaymentAmount);
        if (!amt || amt <= 0) return;
        setBusy(true);
        try {
            await api.updateSupplierPurchasePayment(supplierId, purchaseId, paymentId, amt);
            setEditPaymentKey(null);
            load();
        } catch (err) {
            setError(apiErrorDetail(err) || "Ödəniş yenilənmədi — ola bilsin alışın ödənilmiş məbləğini aşır.");
        } finally { setBusy(false); }
    }

    async function resolveReturn(returnId: number, decision: "accepted" | "rejected") {
        const note = decision === "rejected"
            ? ((await prompt("Rədd səbəbi (məs. fiziki zədə, ləkə):", { title: "Rədd səbəbi" })) ?? "")
            : "";
        setBusy(true);
        try {
            await api.resolveWarrantyReturn(returnId, decision, note);
            load();
        } finally { setBusy(false); }
    }

    return (
        <>
            <div className="flex items-end justify-between flex-wrap gap-3">
                <div>
                    <h1 className="text-[26px] md:text-[28px] font-semibold tracking-tight">Təchizatçılar</h1>
                    <p className="text-ink2 mt-1">Alışlar, hər alışın öz ödəniş tarixçəsi və qalıq borclar.</p>
                </div>
                <button className="btn pri" onClick={() => { setError(""); setShowNewSupplier(true); }}>
                    <Plus size={18} /><span>Yeni təchizatçı</span>
                </button>
            </div>

            {error && <div className="card" style={{ color: "var(--red)" }}>{error}</div>}

            {editSupplier && (
                <Modal title={`${editSupplier.name} — redaktə et`} onClose={() => setEditSupplier(null)}>
                    <div className="flex gap-3 flex-wrap">
                        <div className="fld flex-1 min-w-[160px]">
                            <label>Ad</label>
                            <div className="inp"><input autoFocus value={editName} onChange={(e) => setEditName(e.target.value)} /></div>
                        </div>
                        <div className="fld flex-1 min-w-[160px]">
                            <label>Telefon</label>
                            <div className="inp"><input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} /></div>
                        </div>
                    </div>
                    <div className="fld">
                        <label>Qeyd (istəyə bağlı)</label>
                        <div className="inp"><input value={editNote} onChange={(e) => setEditNote(e.target.value)} /></div>
                    </div>
                    {error && <div className="text-sm font-medium" style={{ color: "var(--red)" }}>{error}</div>}
                    <div className="flex gap-2 justify-end pt-1">
                        <button className="btn" onClick={() => setEditSupplier(null)}>Ləğv et</button>
                        <button className="btn pri" disabled={busy || !editName.trim()} onClick={saveEditSupplier}>Yadda saxla</button>
                    </div>
                </Modal>
            )}

            <div className="flex items-center gap-3 flex-wrap">
                <div className="h-11 px-3.5 rounded-[10px] bg-white border border-line flex items-center gap-2.5 text-ink2 w-full max-w-md">
                    <Search size={18} className="text-muted flex-none" />
                    <input
                        className="w-full outline-none bg-transparent text-sm"
                        placeholder="Ad və ya telefon üzrə axtar…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                    {search && (
                        <button onClick={() => setSearch("")} className="text-muted flex-none"><X size={16} /></button>
                    )}
                </div>
                {suppliers && (
                    <span className="text-sm text-muted">{suppliers.length} təchizatçı</span>
                )}
            </div>

            {showNewSupplier && (
                <Modal title="Yeni təchizatçı" onClose={closeNewSupplier}>
                    <div className="flex gap-3 flex-wrap">
                        <div className="fld flex-1 min-w-[160px]">
                            <label>Ad</label>
                            <div className="inp"><input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="ABC Parts" /></div>
                        </div>
                        <div className="fld flex-1 min-w-[160px]">
                            <label>Telefon</label>
                            <div className="inp"><input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="+994 50 000 00 00" /></div>
                        </div>
                    </div>
                    {error && <div className="text-sm font-medium" style={{ color: "var(--red)" }}>{error}</div>}
                    <div className="flex gap-2 justify-end pt-1">
                        <button className="btn" onClick={closeNewSupplier}>Ləğv et</button>
                        <button className="btn pri" disabled={busy || !newName.trim()} onClick={createSupplier}>Əlavə et</button>
                    </div>
                </Modal>
            )}

            <div className="flex flex-col gap-3">
                {(suppliers ?? []).map((s) => (
                    <div key={s.id} className="card !p-0 overflow-hidden">
                        <button
                            onClick={() => toggleExpand(s.id)}
                            className="w-full flex items-center gap-3 p-4 text-left"
                        >
                            <div className="t-purple w-10 h-10 rounded-[10px] flex items-center justify-center flex-none"><Truck size={18} /></div>
                            <div className="flex-1 min-w-0">
                                <b className="block truncate">{s.name}</b>
                                <span className="text-xs text-muted">{s.phone || "—"}</span>
                            </div>
                            <div className="text-right hidden sm:block">
                                <span className="text-xs text-muted block">Ümumi alış</span>
                                <b>{fmt(s.total_purchased)} AZN</b>
                            </div>
                            <div className="text-right w-28">
                                <span className="text-xs text-muted block">Qalıq borc</span>
                                <b className={s.total_debt > 0 ? "neg" : "pos"}>{fmt(s.total_debt)} AZN</b>
                            </div>
                            <span
                                onClick={(e) => { e.stopPropagation(); openEditSupplier(s); }}
                                className="w-8 h-8 rounded-lg border border-line bg-white flex items-center justify-center text-ink2 flex-none"
                                title="Təchizatçını redaktə et"
                            >
                                <Pencil size={14} />
                            </span>
                            {expanded === s.id ? <ChevronUp size={18} className="text-muted" /> : <ChevronDown size={18} className="text-muted" />}
                        </button>

                        {expanded === s.id && (
                            <div className="border-t border-line p-4 flex flex-col gap-3">
                                {/* DİQQƏT: "Alış əlavə et" (yeni alış) düyməsi qəsdən buradan götürülüb —
                                    alışlar artıq "Yeni xidmət" formasının "Detal mənbəyi" addımında,
                                    təmirlə BİRLİKDƏ (eyni atomic tranzaksiyada, balans yoxlanışı ilə)
                                    yaradılır. Bu manual forma ayrıca, yoxlamasız bir yol idi və
                                    istifadəçinin xahişi ilə ləğv edilib. */}
                                <div className="flex gap-2 flex-wrap">
                                    {s.total_debt > 0 && (
                                        <button className="btn pri" onClick={() => { setError(""); setPayForm(payForm === s.id ? null : s.id); }}>
                                            <span>Borc ödə</span>
                                        </button>
                                    )}
                                </div>

                                {s.pending_returns && s.pending_returns.length > 0 && (
                                    <div className="flex flex-col gap-2 p-3 rounded-[10px] border border-line bg-brand-soft">
                                        <div className="flex items-center gap-2">
                                            <RotateCcw size={16} className="text-muted flex-none" />
                                            <b className="text-sm">Gözləyən zəmanət qaytarmaları</b>
                                        </div>
                                        {s.pending_returns.map((r) => (
                                            <div key={r.id} className="flex items-center justify-between gap-3 py-2 border-t border-line first:border-t-0">
                                                <div className="min-w-0">
                                                    <span className="text-sm block truncate">{r.repair_number} · {r.customer_name}</span>
                                                    <span className="text-xs text-muted block truncate">{r.part_description || r.reason}{r.return_amount !== null ? ` · ${r.return_amount} AZN` : ""}</span>
                                                </div>
                                                <div className="flex gap-2 flex-none">
                                                    <button className="btn sm pri" disabled={busy} onClick={() => resolveReturn(r.id, "accepted")}>Qəbul et</button>
                                                    <button className="btn sm" disabled={busy} onClick={() => resolveReturn(r.id, "rejected")}>Rədd et</button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {payForm === s.id && (
                                    <Modal title={`${s.name} — borc ödə`} onClose={() => setPayForm(null)}>
                                        <div className="flex gap-3 flex-wrap">
                                            <div className="fld flex-1 min-w-[140px]">
                                                <label>Ödəniləcək məbləğ (AZN)</label>
                                                <div className="inp"><input autoFocus type="number" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder={String(s.total_debt)} /></div>
                                            </div>
                                            <div className="fld flex-1 min-w-[140px]">
                                                <label>Ödəniş üsulu</label>
                                                <select className="inp" value={payMethod} onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}>
                                                    <option value="cash">Nağd</option>
                                                    <option value="card">Kart</option>
                                                    <option value="bank_transfer">Bank köçürməsi</option>
                                                </select>
                                            </div>
                                        </div>
                                        <p className="text-xs text-muted">
                                            Ödəniş avtomatik ən köhnə açıq alış(lar)a tətbiq olunur (FIFO). Seçilmiş üsulun öz balansından (nağd və ya kart/bank) çıxılacaq.
                                        </p>
                                        {error && <div className="text-sm font-medium" style={{ color: "var(--red)" }}>{error}</div>}
                                        <div className="flex gap-2 justify-end pt-1">
                                            <button className="btn" onClick={() => setPayForm(null)}>Ləğv et</button>
                                            <button className="btn pri" disabled={busy} onClick={() => submitPayment(s.id)}>Ödə</button>
                                        </div>
                                    </Modal>
                                )}

                                {/* Hər alış öz kartında: nə qədər, nə qədəri qalıb, hansı təmir/müştəri üçün
                                    (olduğu halda) və HANSI TARİXLƏRDƏ nə qədər ödənildiyi — hamısı bir yerdə. */}
                                <div className="flex flex-col gap-2">
                                    <div className="flex items-center justify-between gap-3 flex-wrap">
                                        <b className="text-sm px-0.5">Alışlar</b>
                                        <select className="inp !h-9 !w-auto min-w-[170px]" value={monthFilter}
                                                onChange={(e) => setMonthFilter(e.target.value)}>
                                            <option value="">Bütün aylar</option>
                                            {purchaseMonths(s.purchases).map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
                                        </select>
                                    </div>
                                    {monthFilter && (() => {
                                        const rows = s.purchases.filter((p) => p.purchased_at.startsWith(monthFilter) && p.status !== "cancelled");
                                        const amt = rows.reduce((a, p) => a + Number(p.amount || 0), 0);
                                        const rem = rows.reduce((a, p) => a + Number(p.remaining || 0), 0);
                                        return (
                                            <div className="text-xs text-ink2 px-0.5">
                                                Bu ay: alış <b>{fmt(amt)} AZN</b> · qalıq borc <b className={rem > 0 ? "neg" : ""}>{fmt(rem)} AZN</b>
                                            </div>
                                        );
                                    })()}
                                    {[...s.purchases]
                                        .filter((p) => !monthFilter || p.purchased_at.startsWith(monthFilter))
                                        .sort((a, b) => (a.purchased_at < b.purchased_at ? 1 : a.purchased_at > b.purchased_at ? -1 : b.id - a.id))
                                        .map((p) => (
                                        <div key={p.id} className={`rounded-[10px] border border-line p-3 flex flex-col gap-2 ${p.status === "cancelled" ? "opacity-60" : ""}`}>
                                            <div className="flex items-start justify-between gap-3 flex-wrap">
                                                <div className="min-w-0 flex-1">
                                                    {editPurchaseId === p.id ? (
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <div className="inp !h-9 flex-1 min-w-[160px]">
                                                                <input autoFocus value={editPurchaseDesc} onChange={(e) => setEditPurchaseDesc(e.target.value)} placeholder="Təsvir" />
                                                            </div>
                                                            <div className="inp !h-9 w-[110px]">
                                                                <input type="number" value={editPurchaseAmount} onChange={(e) => setEditPurchaseAmount(e.target.value)} placeholder="Məbləğ" />
                                                            </div>
                                                            <button className="btn sm pri" disabled={busy || !editPurchaseDesc.trim()} onClick={() => saveEditPurchase(s.id)}><Check size={14} /></button>
                                                            <button className="btn sm" onClick={() => setEditPurchaseId(null)}><X size={14} /></button>
                                                        </div>
                                                    ) : (
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="font-semibold block truncate">{p.description}</span>
                                                            <button onClick={() => openEditPurchase(p)} className="text-muted flex-none" title="Təsviri redaktə et"><Pencil size={13} /></button>
                                                            {p.status === "cancelled" && (
                                                                <span className="badge b-red !whitespace-normal"><i />{p.status_display}</span>
                                                            )}
                                                        </div>
                                                    )}
                                                    <span className="text-xs text-muted">{fmtDateTime(p.purchased_at)} tarixində alınıb</span>
                                                </div>
                                                <div className="flex gap-4 text-sm flex-none">
                                                    <div className="text-right"><span className="text-xs text-muted block">Məbləğ</span><b>{fmt(p.amount)} AZN</b></div>
                                                    <div className="text-right"><span className="text-xs text-muted block">Ödənilib</span><b className="pos">{fmt(p.paid_amount)} AZN</b></div>
                                                    <div className="text-right"><span className="text-xs text-muted block">Qalıq</span><b className={p.remaining > 0 ? "neg" : ""}>{fmt(p.remaining)} AZN</b></div>
                                                </div>
                                            </div>

                                            {p.repair_number && (
                                                <div className="flex items-center gap-1.5 text-xs text-ink2">
                                                    <Wrench size={13} className="text-muted flex-none" />
                                                    <span>{p.repair_number}</span>
                                                    {p.customer_name && (
                                                        <>
                                                            <span className="text-muted">·</span>
                                                            <User size={13} className="text-muted flex-none" />
                                                            <span>{p.customer_name}</span>
                                                        </>
                                                    )}
                                                </div>
                                            )}

                                            {p.payments.length > 0 && (
                                                <div className="pt-2 border-t border-line flex flex-col gap-1">
                                                    <span className="text-xs text-muted">Ödəniş tarixçəsi</span>
                                                    {p.payments.map((pay, idx) => {
                                                        const key = `${p.id}:${pay.id}`;
                                                        const editing = editPaymentKey === key;
                                                        return (
                                                            <div key={pay.id ?? idx} className="flex items-center justify-between text-sm gap-2">
                                                                <span className="text-ink2">{fmtDateTime(pay.paid_at)}</span>
                                                                {editing ? (
                                                                    <div className="flex items-center gap-1.5">
                                                                        <div className="inp !h-8 w-[100px]">
                                                                            <input autoFocus type="number" value={editPaymentAmount}
                                                                                   onChange={(e) => setEditPaymentAmount(e.target.value)} />
                                                                        </div>
                                                                        <button className="btn sm pri" disabled={busy}
                                                                                onClick={() => saveEditPayment(s.id, p.id, pay.id!)}><Check size={13} /></button>
                                                                        <button className="btn sm" onClick={() => setEditPaymentKey(null)}><X size={13} /></button>
                                                                    </div>
                                                                ) : (
                                                                    <div className="flex items-center gap-1.5">
                                                                        <b className="neg">-{fmt(pay.amount)} AZN</b>
                                                                        {/* Köhnə sintetik qeydlərin (pay.id === null) redaktəsi mümkün deyil —
                                                                            onlar faktiki SupplierPurchasePayment sətri deyil. */}
                                                                        {pay.id !== null && (
                                                                            <button onClick={() => openEditPayment(p.id, pay)} className="text-muted flex-none" title="Ödənişi redaktə et">
                                                                                <Pencil size={12} />
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                    {s.purchases.length === 0 && <div className="text-center text-muted text-sm py-6">Hələ alış yoxdur.</div>}
                                    {s.purchases.length > 0 && monthFilter && !s.purchases.some((p) => p.purchased_at.startsWith(monthFilter)) && (
                                        <div className="text-center text-muted text-sm py-6">Bu ayda alış yoxdur.</div>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                ))}

                {suppliers && suppliers.length === 0 && (
                    <div className="card text-center text-muted text-sm py-10">Hələ təchizatçı əlavə edilməyib.</div>
                )}
            </div>
        </>
    );
}