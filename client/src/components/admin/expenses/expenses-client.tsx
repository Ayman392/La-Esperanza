"use client";

import AdminPageHeader from "@/components/admin/admin-page-header";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_CATEGORY_LIST,
  EXPENSE_CATEGORY_TONES,
  EXPENSE_PAYER_TYPE_LABELS,
  formatDhakaYmdReadable,
  parseAdminExpensesFilters,
  serializeAdminExpensesFilters,
  type AdminExpenseCategory,
  type AdminExpenseCategoryFilter,
  type AdminExpenseItem,
  type AdminExpensePartnerOption,
  type AdminExpensePayerType,
  type AdminExpensePayerTypeFilter,
  type AdminExpenseSort,
  type AdminExpensesFilterState,
  type AdminExpensesListResponse,
} from "@/lib/admin-expenses-types";
import { formatAdminBdt } from "@/lib/admin-orders-types";
import {
  Banknote,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Filter,
  Loader2,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Trash2,
  Users,
  Wallet,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

interface ExpensesClientProps {
  initialData: AdminExpensesListResponse;
  initialFilters: AdminExpensesFilterState;
  currentOwnerId: string;
}

type EditorModalState =
  | { mode: "create" }
  | { mode: "edit"; expense: AdminExpenseItem };

function ExpenseEditorModal({
  state,
  partners,
  defaultExpenseDate,
  defaultPartnerId,
  onClose,
  onSaved,
}: {
  state: EditorModalState;
  partners: AdminExpensePartnerOption[];
  defaultExpenseDate: string;
  defaultPartnerId: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const isEdit = state.mode === "edit";
  const existing = isEdit ? state.expense : null;

  const [expenseDate, setExpenseDate] = useState(
    existing?.expenseDateDhaka ?? defaultExpenseDate,
  );
  const [category, setCategory] = useState<AdminExpenseCategory>(
    existing?.category ?? "MATERIALS",
  );
  const [amountInput, setAmountInput] = useState(
    existing ? String(existing.amountBdt) : "",
  );
  const [paidByType, setPaidByType] = useState<AdminExpensePayerType>(
    existing?.paidByType ?? "PARTNER_PERSONAL",
  );
  const [paidByUserId, setPaidByUserId] = useState(
    existing?.paidByUser.id ?? defaultPartnerId,
  );
  const [orderNumber, setOrderNumber] = useState(
    existing?.order?.orderNumber ?? "",
  );
  const [note, setNote] = useState(existing?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const savingRef = useRef(false);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }, []);

  // Ensure existing partner remains selectable even if later deactivated
  const partnerOptions: AdminExpensePartnerOption[] =
    existing && !partners.some((p) => p.id === existing.paidByUser.id)
      ? [existing.paidByUser, ...partners]
      : partners;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current) return;

    const trimmedAmount = amountInput.trim();
    if (!/^\d+$/.test(trimmedAmount)) {
      setError("Enter a valid positive whole taka amount.");
      return;
    }
    const parsedAmount = Number.parseInt(trimmedAmount, 10);
    if (!Number.isSafeInteger(parsedAmount) || parsedAmount < 1) {
      setError("Amount must be at least ৳1.");
      return;
    }

    if (!expenseDate.trim()) {
      setError("Select an expense date.");
      return;
    }
    if (!paidByUserId) {
      setError("Select who paid for this expense.");
      return;
    }

    const cleanedOrderNumber = orderNumber.trim().toUpperCase();
    const cleanedNote = note.trim();

    if (isEdit && existing) {
      const patchPayload: Record<string, string | number | null> = {};
      if (expenseDate !== existing.expenseDateDhaka) {
        patchPayload.expenseDate = expenseDate;
      }
      if (category !== existing.category) {
        patchPayload.category = category;
      }
      if (parsedAmount !== existing.amountBdt) {
        patchPayload.amountBdt = parsedAmount;
      }
      if (paidByType !== existing.paidByType) {
        patchPayload.paidByType = paidByType;
      }
      if (paidByUserId !== existing.paidByUser.id) {
        patchPayload.paidByUserId = paidByUserId;
      }

      const existingOrderNo = existing.order?.orderNumber ?? "";
      if (cleanedOrderNumber !== existingOrderNo) {
        patchPayload.orderNumber = cleanedOrderNumber || null;
      }

      const existingNote = existing.note ?? "";
      if (cleanedNote !== existingNote) {
        patchPayload.note = cleanedNote || null;
      }

      if (Object.keys(patchPayload).length === 0) {
        dialogRef.current?.close();
        return;
      }

      savingRef.current = true;
      setSaving(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/admin/expenses/${encodeURIComponent(existing.id)}`,
          {
            method: "PATCH",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patchPayload),
          },
        );
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        if (!res.ok) {
          throw new Error(body?.error ?? "Could not update expense.");
        }
        onSaved("Expense updated.");
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Could not update expense.",
        );
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
      return;
    }

    // Create new expense
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/expenses", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expenseDate,
          category,
          amountBdt: parsedAmount,
          paidByType,
          paidByUserId,
          orderNumber: cleanedOrderNumber || null,
          note: cleanedNote || null,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(body?.error ?? "Could not record expense.");
      }
      onSaved("Expense recorded.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not record expense.",
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <dialog
      aria-labelledby={titleId}
      className="gd-dialog"
      onCancel={(e) => {
        if (saving) e.preventDefault();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) {
          e.currentTarget.close();
        }
      }}
      onClose={onClose}
      ref={dialogRef}
      style={{ maxInlineSize: "min(calc(100% - 24px), 560px)" }}
    >
      <section className="gd-dialog-inner">
        <header>
          <h2 id={titleId}>{isEdit ? "Edit expense" : "Record expense"}</h2>
          <button
            aria-label="Close dialog"
            className="gd-icon-button"
            disabled={saving}
            onClick={() => dialogRef.current?.close()}
            type="button"
          >
            <X aria-hidden="true" />
          </button>
        </header>

        <form className="gd-form-stack" onSubmit={handleSubmit}>
          {error ? (
            <div className="gd-alert-error" role="alert">
              {error}
            </div>
          ) : null}

          <div className="gd-form-grid">
            <div className="gd-field">
              <Label htmlFor="exp-date">Date (Dhaka) *</Label>
              <Input
                className="gd-input"
                disabled={saving}
                id="exp-date"
                onChange={(e) => {
                  setExpenseDate(e.target.value);
                  setError(null);
                }}
                required
                type="date"
                value={expenseDate}
              />
            </div>

            <div className="gd-field">
              <Label htmlFor="exp-amount">Amount (৳) *</Label>
              <Input
                className="gd-input [appearance:textfield] [-moz-appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                disabled={saving}
                id="exp-amount"
                inputMode="numeric"
                min={1}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  setError(null);
                }}
                onWheel={(e) => e.currentTarget.blur()}
                placeholder="e.g. 450"
                required
                step={1}
                type="number"
                value={amountInput}
              />
            </div>
          </div>

          <div className="gd-form-grid">
            <div className="gd-field">
              <Label htmlFor="exp-category">Category *</Label>
              <select
                className="gd-filter w-full"
                disabled={saving}
                id="exp-category"
                onChange={(e) =>
                  setCategory(e.target.value as AdminExpenseCategory)
                }
                style={{ minBlockSize: "40px", paddingInline: "10px" }}
                value={category}
              >
                {EXPENSE_CATEGORY_LIST.map((cat) => (
                  <option key={cat} value={cat}>
                    {EXPENSE_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div className="gd-field">
              <Label htmlFor="exp-payer-type">Funding source *</Label>
              <select
                className="gd-filter w-full"
                disabled={saving}
                id="exp-payer-type"
                onChange={(e) =>
                  setPaidByType(e.target.value as AdminExpensePayerType)
                }
                style={{ minBlockSize: "40px", paddingInline: "10px" }}
                value={paidByType}
              >
                <option value="PARTNER_PERSONAL">Partner personal</option>
                <option value="BUSINESS_CASH">Business cash</option>
              </select>
            </div>
          </div>

          <div className="gd-form-grid">
            <div className="gd-field">
              <Label htmlFor="exp-partner">
                {paidByType === "BUSINESS_CASH"
                  ? "Paid from business cash by *"
                  : "Paid personally by *"}
              </Label>
              <select
                className="gd-filter w-full"
                disabled={saving}
                id="exp-partner"
                onChange={(e) => setPaidByUserId(e.target.value)}
                required
                style={{ minBlockSize: "40px", paddingInline: "10px" }}
                value={paidByUserId}
              >
                <option value="">Select owner…</option>
                {partnerOptions.map((partner) => (
                  <option key={partner.id} value={partner.id}>
                    {partner.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="gd-field">
              <Label htmlFor="exp-order">Linked order # (optional)</Label>
              <Input
                className="gd-input font-mono uppercase"
                disabled={saving}
                id="exp-order"
                maxLength={40}
                onChange={(e) => {
                  setOrderNumber(e.target.value);
                  setError(null);
                }}
                placeholder="LE-261229-XXXX"
                spellCheck={false}
                value={orderNumber}
              />
            </div>
          </div>

          <div className="gd-field">
            <Label htmlFor="exp-note">Note (optional)</Label>
            <Textarea
              className="gd-textarea"
              disabled={saving}
              id="exp-note"
              maxLength={500}
              onChange={(e) => {
                setNote(e.target.value);
                setError(null);
              }}
              placeholder="Vendor, invoice reference, or description…"
              rows={3}
              value={note}
            />
          </div>

          <div className="gd-form-footer">
            <button
              className="gd-secondary"
              disabled={saving}
              onClick={() => dialogRef.current?.close()}
              type="button"
            >
              Cancel
            </button>
            <button className="gd-primary" disabled={saving} type="submit">
              {saving ? (
                <Loader2 aria-hidden="true" className="animate-spin" />
              ) : (
                <Receipt aria-hidden="true" />
              )}
              {saving
                ? isEdit
                  ? "Saving…"
                  : "Recording…"
                : isEdit
                  ? "Save changes"
                  : "Record expense"}
            </button>
          </div>
        </form>
      </section>
    </dialog>
  );
}

function DeleteExpenseModal({
  expense,
  onClose,
  onDeleted,
}: {
  expense: AdminExpenseItem;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [reason, setReason] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const deletingRef = useRef(false);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }, []);

  async function handleConfirmDelete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (deletingRef.current) return;

    const trimmedReason = reason.trim();
    if (trimmedReason.length < 3) {
      setError("Please enter a short reason (at least 3 characters).");
      return;
    }

    deletingRef.current = true;
    setDeleting(true);
    setError(null);

    try {
      const res = await fetch(
        `/api/admin/expenses/${encodeURIComponent(expense.id)}`,
        {
          method: "DELETE",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: trimmedReason }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(body?.error ?? "Could not delete expense.");
      }
      onDeleted();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not delete expense.",
      );
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  }

  return (
    <dialog
      aria-labelledby={titleId}
      className="gd-dialog"
      onCancel={(e) => {
        if (deleting) e.preventDefault();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !deleting) {
          e.currentTarget.close();
        }
      }}
      onClose={onClose}
      ref={dialogRef}
    >
      <section className="gd-dialog-inner">
        <header>
          <h2 id={titleId}>Delete expense</h2>
          <button
            aria-label="Close dialog"
            className="gd-icon-button"
            disabled={deleting}
            onClick={() => dialogRef.current?.close()}
            type="button"
          >
            <X aria-hidden="true" />
          </button>
        </header>

        <form className="gd-form-stack" onSubmit={handleConfirmDelete}>
          <div
            className="flex flex-col gap-1 rounded-xl border p-3 text-xs"
            style={{
              borderColor: "var(--gd-line)",
              background: "var(--gd-inner)",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <strong>{EXPENSE_CATEGORY_LABELS[expense.category]}</strong>
              <strong
                className="tabular-nums"
                style={{ color: "var(--gd-coral)" }}
              >
                {formatAdminBdt(expense.amountBdt)}
              </strong>
            </div>
            <span style={{ color: "var(--gd-muted)" }}>
              {formatDhakaYmdReadable(expense.expenseDateDhaka)} ·{" "}
              {expense.paidByUser.name} (
              {EXPENSE_PAYER_TYPE_LABELS[expense.paidByType]})
            </span>
            {expense.note ? (
              <span style={{ color: "var(--gd-muted)" }}>{expense.note}</span>
            ) : null}
          </div>

          <p className="text-xs" style={{ color: "var(--gd-muted)" }}>
            This removes the expense from totals and permanently records a full
            snapshot with your reason in the Audit Log.
          </p>

          {error ? (
            <div className="gd-alert-error" role="alert">
              {error}
            </div>
          ) : null}

          <div className="gd-field">
            <Label htmlFor="exp-delete-reason">Deletion reason *</Label>
            <Input
              className="gd-input"
              disabled={deleting}
              id="exp-delete-reason"
              maxLength={300}
              onChange={(e) => {
                setReason(e.target.value);
                setError(null);
              }}
              placeholder="e.g. Duplicate entry, entered wrong amount"
              required
              value={reason}
            />
          </div>

          <div className="gd-form-footer">
            <button
              className="gd-secondary"
              disabled={deleting}
              onClick={() => dialogRef.current?.close()}
              type="button"
            >
              Cancel
            </button>
            <button
              className="gd-primary"
              disabled={deleting}
              style={{
                background: "var(--gd-coral)",
                color: "#fff",
              }}
              type="submit"
            >
              {deleting ? (
                <Loader2 aria-hidden="true" className="animate-spin" />
              ) : (
                <Trash2 aria-hidden="true" />
              )}
              {deleting ? "Deleting…" : "Confirm delete"}
            </button>
          </div>
        </form>
      </section>
    </dialog>
  );
}

export default function ExpensesClient({
  initialData,
  initialFilters,
  currentOwnerId,
}: ExpensesClientProps) {
  const router = useRouter();
  const [data, setData] = useState<AdminExpensesListResponse>(initialData);
  const [filters, setFilters] =
    useState<AdminExpensesFilterState>(initialFilters);
  const [searchDraft, setSearchDraft] = useState(initialFilters.q);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editorState, setEditorState] = useState<EditorModalState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminExpenseItem | null>(
    null,
  );

  const isFirstRenderRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);

  const fetchExpenses = useCallback(
    async (next: AdminExpensesFilterState, syncUrl = true) => {
      if (next.from && next.to && next.from > next.to) {
        setError("Start date cannot be after end date.");
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);

      if (syncUrl) {
        const qs = serializeAdminExpensesFilters(next);
        router.replace(qs ? `/admin/expenses?${qs}` : "/admin/expenses", {
          scroll: false,
        });
      }

      try {
        const params = new URLSearchParams({
          page: String(next.page),
          pageSize: "20",
          category: next.category,
          paidByType: next.paidByType,
          paidByUserId: next.paidByUserId,
          sort: next.sort,
        });
        if (next.q.trim()) params.set("q", next.q.trim());
        if (next.from) params.set("from", next.from);
        if (next.to) params.set("to", next.to);

        const res = await fetch(`/api/admin/expenses?${params.toString()}`, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });

        if (!res.ok) {
          const errBody = (await res.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(
            errBody?.error ?? "Could not load expenses from the server.",
          );
        }

        const nextData = (await res.json()) as AdminExpensesListResponse;
        setData(nextData);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof Error
            ? err.message
            : "Could not load expenses. Please try again.",
        );
      } finally {
        setLoading(false);
      }
    },
    [router],
  );

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    const timer = setTimeout(() => {
      setFilters((prev) => {
        if (prev.q === searchDraft.trim()) return prev;
        const next: AdminExpensesFilterState = {
          ...prev,
          q: searchDraft.trim(),
          page: 1,
        };
        void fetchExpenses(next, true);
        return next;
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [searchDraft, fetchExpenses]);

  const applyFilterUpdate = (patch: Partial<AdminExpensesFilterState>) => {
    const next: AdminExpensesFilterState = {
      ...filters,
      ...patch,
      page: patch.page ?? 1,
    };
    setFilters(next);
    setNotice(null);
    if (patch.q !== undefined) {
      setSearchDraft(patch.q);
    }
    void fetchExpenses(next, true);
  };

  const resetAllFilters = () => {
    const empty = parseAdminExpensesFilters({});
    setFilters(empty);
    setSearchDraft("");
    setNotice(null);
    void fetchExpenses(empty, true);
  };

  const hasActiveFilters =
    filters.q.length > 0 ||
    filters.category !== "ALL" ||
    filters.paidByType !== "ALL" ||
    filters.paidByUserId !== "ALL" ||
    filters.from.length > 0 ||
    filters.to.length > 0 ||
    filters.sort !== "DATE_DESC";

  const { summary } = data;
  const isThisMonthActive =
    filters.from === summary.thisMonthFrom &&
    filters.to === summary.thisMonthTo;

  const defaultPartnerId = data.availablePartners.some(
    (p) => p.id === currentOwnerId,
  )
    ? currentOwnerId
    : (data.availablePartners[0]?.id ?? "");

  return (
    <>
      <AdminPageHeader
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="gd-secondary"
              disabled={loading}
              onClick={() => void fetchExpenses(filters, false)}
              type="button"
            >
              <RefreshCw
                aria-hidden="true"
                className={loading ? "animate-spin" : undefined}
              />
              Refresh
            </button>
            <button
              className="gd-primary"
              onClick={() => {
                setNotice(null);
                setEditorState({ mode: "create" });
              }}
              type="button"
            >
              <Plus aria-hidden="true" />
              Record expense
            </button>
          </div>
        }
        description="Track courier charges, oils, packaging, ads, and partner out-of-pocket vs. business cash spending."
        title="Expenses"
      />

      <div className="gd-form-stack">
        {notice ? (
          <div
            className="flex items-center justify-between gap-3 rounded-xl border p-3 text-xs font-semibold"
            role="status"
            style={{
              borderColor: "var(--gd-teal)",
              color: "var(--gd-teal)",
              background: "color-mix(in srgb, var(--gd-teal) 10%, transparent)",
            }}
          >
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
              {notice}
            </span>
            <button
              aria-label="Dismiss notification"
              onClick={() => setNotice(null)}
              type="button"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        ) : null}

        {/* 4 Clickable KPI Summary Cards */}
        <section aria-label="Expense summary" className="gd-metric-grid">
          <button
            className="gd-metric text-left transition-transform hover:-translate-y-0.5"
            onClick={() =>
              applyFilterUpdate(
                isThisMonthActive
                  ? { from: "", to: "" }
                  : { from: summary.thisMonthFrom, to: summary.thisMonthTo },
              )
            }
            style={
              isThisMonthActive
                ? { borderColor: "var(--gd-teal)" }
                : undefined
            }
            type="button"
          >
            <div className="gd-metric-head">
              <span>This month (Dhaka)</span>
              <span className="gd-metric-icon">
                <Calendar aria-hidden="true" />
              </span>
            </div>
            <strong className="gd-metric-value">
              {formatAdminBdt(summary.thisMonthTotalBdt)}
            </strong>
            <span className="gd-metric-caption">
              {formatDhakaYmdReadable(summary.thisMonthFrom)} –{" "}
              {formatDhakaYmdReadable(summary.thisMonthTo)}
            </span>
          </button>

          <button
            className="gd-metric text-left transition-transform hover:-translate-y-0.5"
            onClick={resetAllFilters}
            type="button"
          >
            <div className="gd-metric-head">
              <span>{hasActiveFilters ? "Filtered total" : "All-time total"}</span>
              <span className="gd-metric-icon">
                <CircleDollarSign aria-hidden="true" />
              </span>
            </div>
            <strong className="gd-metric-value">
              {formatAdminBdt(summary.filteredTotalBdt)}
            </strong>
            <span className="gd-metric-caption">
              {summary.filteredCount.toLocaleString("en-US")}{" "}
              {summary.filteredCount === 1 ? "entry" : "entries"}
              {hasActiveFilters
                ? ` · All-time ${formatAdminBdt(summary.allTimeTotalBdt)}`
                : ""}
            </span>
          </button>

          <button
            className="gd-metric text-left transition-transform hover:-translate-y-0.5"
            onClick={() =>
              applyFilterUpdate({
                paidByType:
                  filters.paidByType === "PARTNER_PERSONAL"
                    ? "ALL"
                    : "PARTNER_PERSONAL",
              })
            }
            style={
              filters.paidByType === "PARTNER_PERSONAL"
                ? { borderColor: "var(--gd-ochre)" }
                : undefined
            }
            type="button"
          >
            <div className="gd-metric-head">
              <span>Partner personal</span>
              <span
                className="gd-metric-icon"
                style={{ color: "var(--gd-ochre)" }}
              >
                <Wallet aria-hidden="true" />
              </span>
            </div>
            <strong className="gd-metric-value">
              {formatAdminBdt(summary.partnerPersonalTotalBdt)}
            </strong>
            <span className="gd-metric-caption">Out-of-pocket by owners</span>
          </button>

          <button
            className="gd-metric text-left transition-transform hover:-translate-y-0.5"
            onClick={() =>
              applyFilterUpdate({
                paidByType:
                  filters.paidByType === "BUSINESS_CASH"
                    ? "ALL"
                    : "BUSINESS_CASH",
              })
            }
            style={
              filters.paidByType === "BUSINESS_CASH"
                ? { borderColor: "var(--gd-teal)" }
                : undefined
            }
            type="button"
          >
            <div className="gd-metric-head">
              <span>Business cash</span>
              <span
                className="gd-metric-icon"
                style={{ color: "var(--gd-teal)" }}
              >
                <Banknote aria-hidden="true" />
              </span>
            </div>
            <strong className="gd-metric-value">
              {formatAdminBdt(summary.businessCashTotalBdt)}
            </strong>
            <span className="gd-metric-caption">Paid from business funds</span>
          </button>
        </section>

        {/* Category & Partner Breakdown Panels */}
        {summary.categoryBreakdown.length > 0 ||
        summary.partnerBreakdown.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2>By category</h2>
                  <p>Click a category to filter the ledger below.</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {summary.categoryBreakdown.map((item) => {
                  const selected = filters.category === item.category;
                  return (
                    <button
                      className="gd-row-btn"
                      key={item.category}
                      onClick={() =>
                        applyFilterUpdate({
                          category: selected ? "ALL" : item.category,
                        })
                      }
                      style={
                        selected
                          ? {
                              borderColor: "var(--gd-focus)",
                              background: "var(--gd-raised)",
                            }
                          : undefined
                      }
                      type="button"
                    >
                      <span>{EXPENSE_CATEGORY_LABELS[item.category]}</span>
                      <strong className="tabular-nums">
                        {formatAdminBdt(item.totalBdt)}
                      </strong>
                      <span style={{ color: "var(--gd-muted)" }}>
                        ({item.count})
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2 className="inline-flex items-center gap-1.5">
                    <Users aria-hidden="true" className="size-4" />
                    By partner (personal vs. business cash)
                  </h2>
                  <p>Click a partner row to filter their recorded expenses.</p>
                </div>
              </div>
              <div className="gd-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Partner</th>
                      <th>Personal</th>
                      <th>Business cash</th>
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.partnerBreakdown.map((partner) => {
                      const selected =
                        filters.paidByUserId === partner.partnerId;
                      return (
                        <tr key={partner.partnerId}>
                          <td>
                            <button
                              className="font-bold hover:underline"
                              onClick={() =>
                                applyFilterUpdate({
                                  paidByUserId: selected
                                    ? "ALL"
                                    : partner.partnerId,
                                })
                              }
                              style={
                                selected
                                  ? { color: "var(--gd-teal)" }
                                  : undefined
                              }
                              type="button"
                            >
                              {partner.partnerName}
                            </button>
                          </td>
                          <td
                            className="tabular-nums"
                            style={
                              partner.partnerPersonalBdt > 0
                                ? { color: "var(--gd-ochre)" }
                                : { color: "var(--gd-muted)" }
                            }
                          >
                            {partner.partnerPersonalBdt > 0
                              ? formatAdminBdt(partner.partnerPersonalBdt)
                              : "—"}
                          </td>
                          <td
                            className="tabular-nums"
                            style={
                              partner.businessCashBdt > 0
                                ? { color: "var(--gd-teal)" }
                                : { color: "var(--gd-muted)" }
                            }
                          >
                            {partner.businessCashBdt > 0
                              ? formatAdminBdt(partner.businessCashBdt)
                              : "—"}
                          </td>
                          <td className="font-bold tabular-nums">
                            {formatAdminBdt(partner.totalBdt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        ) : null}

        {/* Expenses Ledger Table Panel */}
        <section className="gd-panel">
          <div className="gd-panel-head">
            <div>
              <h2>Expense ledger</h2>
              <p>
                {data.total.toLocaleString("en-US")}{" "}
                {data.total === 1 ? "expense" : "expenses"} ·{" "}
                {formatAdminBdt(summary.filteredTotalBdt)}
              </p>
            </div>

            <div className="gd-table-tools">
              <label className="gd-search">
                <Search aria-hidden="true" />
                <input
                  aria-label="Search expenses by note, order number, or partner"
                  className="w-40 sm:w-52"
                  onChange={(e) => setSearchDraft(e.target.value)}
                  placeholder="Note, order #, partner…"
                  type="search"
                  value={searchDraft}
                />
              </label>

              <label className="gd-filter">
                <Filter aria-hidden="true" />
                <select
                  aria-label="Filter by category"
                  onChange={(e) =>
                    applyFilterUpdate({
                      category: e.target.value as AdminExpenseCategoryFilter,
                    })
                  }
                  value={filters.category}
                >
                  <option value="ALL">All categories</option>
                  {EXPENSE_CATEGORY_LIST.map((cat) => (
                    <option key={cat} value={cat}>
                      {EXPENSE_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="gd-filter">
                <select
                  aria-label="Filter by funding source"
                  onChange={(e) =>
                    applyFilterUpdate({
                      paidByType: e.target.value as AdminExpensePayerTypeFilter,
                    })
                  }
                  value={filters.paidByType}
                >
                  <option value="ALL">All sources</option>
                  <option value="PARTNER_PERSONAL">Partner personal</option>
                  <option value="BUSINESS_CASH">Business cash</option>
                </select>
              </label>

              <label className="gd-filter">
                <select
                  aria-label="Filter by partner"
                  onChange={(e) =>
                    applyFilterUpdate({ paidByUserId: e.target.value })
                  }
                  value={filters.paidByUserId}
                >
                  <option value="ALL">All partners</option>
                  {data.availablePartners.map((partner) => (
                    <option key={partner.id} value={partner.id}>
                      {partner.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="gd-filter">
                <span
                  className="text-[10px]"
                  style={{ color: "var(--gd-muted)" }}
                >
                  From
                </span>
                <input
                  aria-label="Start date (Dhaka)"
                  className="bg-transparent text-[11px] outline-none"
                  onChange={(e) => applyFilterUpdate({ from: e.target.value })}
                  type="date"
                  value={filters.from}
                />
              </label>

              <label className="gd-filter">
                <span
                  className="text-[10px]"
                  style={{ color: "var(--gd-muted)" }}
                >
                  To
                </span>
                <input
                  aria-label="End date (Dhaka)"
                  className="bg-transparent text-[11px] outline-none"
                  onChange={(e) => applyFilterUpdate({ to: e.target.value })}
                  type="date"
                  value={filters.to}
                />
              </label>

              <label className="gd-filter">
                <select
                  aria-label="Sort expenses"
                  onChange={(e) =>
                    applyFilterUpdate({
                      sort: e.target.value as AdminExpenseSort,
                    })
                  }
                  value={filters.sort}
                >
                  <option value="DATE_DESC">Date (newest)</option>
                  <option value="DATE_ASC">Date (oldest)</option>
                  <option value="AMOUNT_DESC">Amount (high–low)</option>
                  <option value="AMOUNT_ASC">Amount (low–high)</option>
                  <option value="CREATED_DESC">Recently recorded</option>
                </select>
              </label>

              {hasActiveFilters ? (
                <button
                  className="gd-row-btn"
                  onClick={resetAllFilters}
                  type="button"
                >
                  <X aria-hidden="true" className="size-3.5" />
                  Clear
                </button>
              ) : null}
            </div>
          </div>

          {error ? (
            <div
              className="gd-alert-error mb-3 flex flex-wrap items-center justify-between gap-3"
              role="alert"
            >
              <span>{error}</span>
              <button
                className="gd-row-btn"
                onClick={() => void fetchExpenses(filters, false)}
                type="button"
              >
                Retry
              </button>
            </div>
          ) : null}

          {loading && data.items.length === 0 ? (
            <p className="gd-empty flex items-center gap-2" role="status">
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              Loading expenses…
            </p>
          ) : data.items.length === 0 ? (
            <div className="gd-empty flex flex-wrap items-center justify-between gap-3">
              <span>
                {hasActiveFilters
                  ? "No expenses match the active search or filters."
                  : "No expenses recorded yet. Click Record expense to log your first cost."}
              </span>
              {hasActiveFilters ? (
                <button
                  className="gd-row-btn"
                  onClick={resetAllFilters}
                  type="button"
                >
                  Clear filters
                </button>
              ) : (
                <button
                  className="gd-row-btn"
                  onClick={() => setEditorState({ mode: "create" })}
                  type="button"
                >
                  <Plus aria-hidden="true" className="size-3.5" />
                  Record expense
                </button>
              )}
            </div>
          ) : (
            <>
              <div
                className="gd-table-scroll"
                style={{ opacity: loading ? 0.65 : 1 }}
              >
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Category</th>
                      <th>Amount</th>
                      <th>Paid by</th>
                      <th>Order</th>
                      <th>Note</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((expense) => (
                      <tr key={expense.id}>
                        <td>{formatDhakaYmdReadable(expense.expenseDateDhaka)}</td>
                        <td>
                          <span
                            className="gd-status"
                            data-state={EXPENSE_CATEGORY_TONES[expense.category]}
                          >
                            <i />
                            {EXPENSE_CATEGORY_LABELS[expense.category]}
                          </span>
                        </td>
                        <td className="font-bold tabular-nums">
                          {formatAdminBdt(expense.amountBdt)}
                        </td>
                        <td>
                          <div className="inline-flex items-center gap-1.5">
                            <span className="font-semibold">
                              {expense.paidByUser.name}
                            </span>
                            <span
                              className="gd-status"
                              data-state={
                                expense.paidByType === "BUSINESS_CASH"
                                  ? "teal"
                                  : "ochre"
                              }
                            >
                              <i />
                              {expense.paidByType === "BUSINESS_CASH"
                                ? "Business cash"
                                : "Personal"}
                            </span>
                          </div>
                        </td>
                        <td>
                          {expense.order ? (
                            <Link
                              className="font-mono font-semibold hover:underline"
                              href={`/admin/orders/${expense.order.id}`}
                            >
                              {expense.order.orderNumber}
                            </Link>
                          ) : (
                            <span style={{ color: "var(--gd-muted)" }}>—</span>
                          )}
                        </td>
                        <td
                          className="max-w-sm !whitespace-normal"
                          style={{ color: "var(--gd-muted)" }}
                        >
                          {expense.note ?? "—"}
                        </td>
                        <td>
                          <div className="gd-row-actions">
                            <button
                              className="gd-row-btn"
                              onClick={() => {
                                setNotice(null);
                                setEditorState({ mode: "edit", expense });
                              }}
                              type="button"
                            >
                              <Pencil aria-hidden="true" className="size-3" />
                              Edit
                            </button>
                            <button
                              className="gd-row-btn"
                              onClick={() => {
                                setNotice(null);
                                setDeleteTarget(expense);
                              }}
                              style={{ color: "var(--gd-coral)" }}
                              type="button"
                            >
                              <Trash2 aria-hidden="true" className="size-3" />
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="gd-pagination">
                <span>
                  Page {data.page} of {data.totalPages} ({data.total} total)
                </span>
                <div className="gd-row-actions">
                  <button
                    className="gd-row-btn"
                    disabled={loading || data.page <= 1}
                    onClick={() =>
                      applyFilterUpdate({ page: Math.max(1, data.page - 1) })
                    }
                    type="button"
                  >
                    <ChevronLeft aria-hidden="true" className="size-3.5" />
                    Prev
                  </button>
                  <button
                    className="gd-row-btn"
                    disabled={loading || data.page >= data.totalPages}
                    onClick={() =>
                      applyFilterUpdate({
                        page: Math.min(data.totalPages, data.page + 1),
                      })
                    }
                    type="button"
                  >
                    Next
                    <ChevronRight aria-hidden="true" className="size-3.5" />
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {editorState ? (
        <ExpenseEditorModal
          defaultExpenseDate={data.defaultExpenseDate}
          defaultPartnerId={defaultPartnerId}
          onClose={() => setEditorState(null)}
          onSaved={(message) => {
            setEditorState(null);
            setNotice(message);
            void fetchExpenses(filters, false);
          }}
          partners={data.availablePartners}
          state={editorState}
        />
      ) : null}

      {deleteTarget ? (
        <DeleteExpenseModal
          expense={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onDeleted={() => {
            setDeleteTarget(null);
            setNotice("Expense deleted and recorded in Audit Log.");
            void fetchExpenses(filters, false);
          }}
        />
      ) : null}
    </>
  );
}
