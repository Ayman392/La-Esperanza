"use client";

import {
  AlertTriangle,
  Eye,
  EyeOff,
  Filter,
  Loader2,
  MessageSquareQuote,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import AdminPageHeader from "@/components/admin/admin-page-header";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type {
  AdminReview,
  AdminReviewListResponse,
  AdminReviewProductOption,
} from "@/lib/admin-reviews-api";
import { triggerPublicProductsRevalidate } from "@/lib/revalidate-public-products";

interface ReviewsClientProps {
  initialData: AdminReviewListResponse;
}

const NO_PRODUCT_VALUE = "__NONE__";
const NO_RATING_VALUE = "__NONE__";

function ReviewDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const labelId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) {
      dialog.showModal();
    }
  }, []);

  return (
    <dialog
      aria-labelledby={labelId}
      className="gd-dialog"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          event.currentTarget.close();
        }
      }}
      onClose={onClose}
      ref={ref}
    >
      <section className="gd-dialog-inner">
        <header>
          <h2 id={labelId}>{title}</h2>
          <button
            aria-label="Close dialog"
            className="gd-icon-button"
            onClick={() => ref.current?.close()}
            type="button"
          >
            <X aria-hidden="true" />
          </button>
        </header>
        {children}
      </section>
    </dialog>
  );
}

export default function ReviewsClient({ initialData }: ReviewsClientProps) {
  const [data, setData] = useState<AdminReviewListResponse>(initialData);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "published" | "hidden"
  >("all");
  const [demoFilter, setDemoFilter] = useState<"all" | "demo" | "real">("all");
  const [page, setPage] = useState(initialData.page);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [editorState, setEditorState] = useState<
    { mode: "create" } | { mode: "edit"; review: AdminReview } | null
  >(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminReview | null>(null);
  const [confirmDeleteDemoOpen, setConfirmDeleteDemoOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const mountedRef = useRef(false);

  const fetchList = useCallback(
    async (opts: {
      q: string;
      status: "all" | "published" | "hidden";
      demo: "all" | "demo" | "real";
      page: number;
    }) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          status: opts.status,
          demo: opts.demo,
          page: String(opts.page),
          pageSize: String(data.pageSize),
        });
        if (opts.q.trim()) params.set("q", opts.q.trim());

        const res = await fetch(`/api/admin/reviews?${params.toString()}`, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!res.ok) {
          throw new Error("Could not load reviews.");
        }
        const next = (await res.json()) as AdminReviewListResponse;
        setData(next);
      } catch {
        setError("Could not load reviews from the server. Please try again.");
      } finally {
        setLoading(false);
      }
    },
    [data.pageSize],
  );

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    const timer = setTimeout(() => {
      void fetchList({
        q: query,
        status: statusFilter,
        demo: demoFilter,
        page,
      });
    }, 220);
    return () => clearTimeout(timer);
  }, [demoFilter, fetchList, page, query, statusFilter]);

  const reloadCurrent = useCallback(async () => {
    await fetchList({
      q: query,
      status: statusFilter,
      demo: demoFilter,
      page,
    });
  }, [demoFilter, fetchList, page, query, statusFilter]);

  const handleTogglePublished = async (review: AdminReview) => {
    if (togglingId) return;
    setTogglingId(review.id);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/reviews/${encodeURIComponent(review.id)}`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isPublished: !review.isPublished }),
        },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error ?? "Could not update review status.");
      }
      await Promise.all([triggerPublicProductsRevalidate(), reloadCurrent()]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update review status.",
      );
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDeleteOne = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/reviews/${encodeURIComponent(deleteTarget.id)}`,
        {
          method: "DELETE",
          credentials: "same-origin",
        },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error ?? "Could not delete review.");
      }
      setDeleteTarget(null);
      await Promise.all([triggerPublicProductsRevalidate(), reloadCurrent()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete review.");
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmDeleteAllDemo = async () => {
    if (deleting) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/reviews/demo", {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error ?? "Could not delete demo reviews.");
      }
      setConfirmDeleteDemoOpen(false);
      setPage(1);
      await Promise.all([
        triggerPublicProductsRevalidate(),
        fetchList({
          q: query,
          status: statusFilter,
          demo: demoFilter,
          page: 1,
        }),
      ]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not delete demo reviews.",
      );
    } finally {
      setDeleting(false);
    }
  };

  const hasFilters =
    query.trim().length > 0 || statusFilter !== "all" || demoFilter !== "all";

  return (
    <>
      <AdminPageHeader
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {data.summary.demoCount > 0 ? (
              <Button
                className="gd-secondary"
                onClick={() => setConfirmDeleteDemoOpen(true)}
                type="button"
                variant="outline"
              >
                <Trash2 aria-hidden="true" />
                Delete demo ({data.summary.demoCount})
              </Button>
            ) : null}
            <Button
              className="gd-primary"
              onClick={() => setEditorState({ mode: "create" })}
              type="button"
            >
              <Plus aria-hidden="true" />
              Add review
            </Button>
          </div>
        }
        description="Curate customer testimonials shown on the storefront and remove demo reviews before launch."
        title="Reviews"
      />

      <div className="gd-form-stack">
        <section aria-label="Review summary" className="gd-metric-grid">
          <article className="gd-metric">
            <div className="gd-metric-head">
              <span>Total reviews</span>
              <span aria-hidden="true" className="gd-metric-icon">
                <MessageSquareQuote />
              </span>
            </div>
            <strong className="gd-metric-value">
              {data.summary.totalCount}
            </strong>
            <div className="gd-metric-caption">
              <span>saved in database</span>
            </div>
          </article>

          <article className="gd-metric" data-tone="teal">
            <div className="gd-metric-head">
              <span>Published</span>
              <span aria-hidden="true" className="gd-metric-icon">
                <Eye />
              </span>
            </div>
            <strong className="gd-metric-value">
              {data.summary.publishedCount}
            </strong>
            <div className="gd-metric-caption">
              <span>visible on home page</span>
            </div>
          </article>

          <article
            className="gd-metric"
            data-tone={data.summary.demoCount > 0 ? "coral" : undefined}
          >
            <div className="gd-metric-head">
              <span>Demo reviews</span>
              <span aria-hidden="true" className="gd-metric-icon">
                <AlertTriangle />
              </span>
            </div>
            <strong className="gd-metric-value">
              {data.summary.demoCount}
            </strong>
            <div className="gd-metric-caption">
              <span>
                {data.summary.demoCount > 0
                  ? "remove before launch"
                  : "all clear for launch"}
              </span>
            </div>
          </article>

          <article className="gd-metric">
            <div className="gd-metric-head">
              <span>Real reviews</span>
              <span aria-hidden="true" className="gd-metric-icon">
                <Star />
              </span>
            </div>
            <strong className="gd-metric-value">
              {Math.max(0, data.summary.totalCount - data.summary.demoCount)}
            </strong>
            <div className="gd-metric-caption">
              <span>protected from demo wipe</span>
            </div>
          </article>
        </section>

        <section className="gd-panel">
          <header className="gd-panel-head">
            <div>
              <h2>Testimonials list</h2>
              <p>
                {data.total} review{data.total === 1 ? "" : "s"} · ordered by
                sort order then newest
              </p>
            </div>

            <div className="gd-table-tools">
              <label className="gd-search">
                <Search aria-hidden="true" />
                <input
                  aria-label="Search reviews"
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setPage(1);
                  }}
                  placeholder="Search quote or name"
                  type="search"
                  value={query}
                />
              </label>

              <label className="gd-filter">
                <Filter aria-hidden="true" />
                <select
                  aria-label="Filter by publish status"
                  onChange={(event) => {
                    setStatusFilter(
                      event.target.value as "all" | "published" | "hidden",
                    );
                    setPage(1);
                  }}
                  value={statusFilter}
                >
                  <option value="all">All statuses</option>
                  <option value="published">Published</option>
                  <option value="hidden">Hidden</option>
                </select>
              </label>

              <label className="gd-filter">
                <Filter aria-hidden="true" />
                <select
                  aria-label="Filter demo vs real reviews"
                  onChange={(event) => {
                    setDemoFilter(
                      event.target.value as "all" | "demo" | "real",
                    );
                    setPage(1);
                  }}
                  value={demoFilter}
                >
                  <option value="all">Demo & real</option>
                  <option value="demo">Demo only</option>
                  <option value="real">Real only</option>
                </select>
              </label>
            </div>
          </header>

          {error ? (
            <div
              className="gd-alert-error mb-3 flex items-center justify-between gap-3"
              role="alert"
            >
              <span>{error}</span>
              <button
                className="gd-row-btn"
                onClick={() => void reloadCurrent()}
                type="button"
              >
                Retry
              </button>
            </div>
          ) : null}

          {loading && data.items.length === 0 ? (
            <p className="gd-empty flex items-center gap-2" role="status">
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              Loading reviews…
            </p>
          ) : data.items.length === 0 ? (
            <div
              className="gd-empty flex flex-wrap items-center justify-between gap-3"
              role="status"
            >
              <span>
                {hasFilters
                  ? "No reviews match your search or filters."
                  : "No reviews yet. Add a genuine customer testimonial to display it on the home page."}
              </span>
              {!hasFilters ? (
                <Button
                  className="gd-primary"
                  onClick={() => setEditorState({ mode: "create" })}
                  type="button"
                >
                  <Plus aria-hidden="true" />
                  Add review
                </Button>
              ) : null}
            </div>
          ) : (
            <>
              <div className="gd-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Author</th>
                      <th scope="col">Quote</th>
                      <th scope="col">Rating</th>
                      <th scope="col">Status</th>
                      <th scope="col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((review) => (
                      <tr key={review.id}>
                        <td>
                          <span className="gd-product-name">
                            {review.authorName}
                          </span>
                          <span className="gd-product-sub">
                            {[review.authorMeta, review.productName]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </span>
                        </td>
                        <td className="max-w-xs !whitespace-normal">
                          <span className="line-clamp-2 text-xs leading-relaxed">
                            {review.quote}
                          </span>
                        </td>
                        <td>
                          {review.rating ? `${review.rating} / 5` : "—"}
                        </td>
                        <td>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="gd-status"
                              data-state={
                                review.isPublished ? "teal" : "ink"
                              }
                            >
                              <i aria-hidden="true" />
                              {review.isPublished ? "Published" : "Hidden"}
                            </span>
                            {review.isDemo ? (
                              <span className="gd-status" data-state="coral">
                                <i aria-hidden="true" />
                                Demo
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td>
                          <div className="gd-row-actions">
                            <button
                              className="gd-row-btn"
                              disabled={togglingId === review.id}
                              onClick={() => void handleTogglePublished(review)}
                              type="button"
                            >
                              {review.isPublished ? (
                                <EyeOff
                                  aria-hidden="true"
                                  className="size-3"
                                />
                              ) : (
                                <Eye aria-hidden="true" className="size-3" />
                              )}
                              {togglingId === review.id
                                ? "Updating…"
                                : review.isPublished
                                  ? "Hide"
                                  : "Publish"}
                            </button>
                            <button
                              className="gd-row-btn"
                              onClick={() =>
                                setEditorState({ mode: "edit", review })
                              }
                              type="button"
                            >
                              <Pencil aria-hidden="true" className="size-3" />
                              Edit
                            </button>
                            <button
                              className="gd-row-btn"
                              onClick={() => setDeleteTarget(review)}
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

              {data.totalPages > 1 ? (
                <div className="gd-pagination">
                  <span>
                    Page {data.page} of {data.totalPages} ({data.total} total)
                  </span>
                  <div className="gd-row-actions">
                    <button
                      className="gd-row-btn"
                      disabled={loading || data.page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      type="button"
                    >
                      Previous
                    </button>
                    <button
                      className="gd-row-btn"
                      disabled={loading || data.page >= data.totalPages}
                      onClick={() =>
                        setPage((p) => Math.min(data.totalPages, p + 1))
                      }
                      type="button"
                    >
                      Next
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </section>
      </div>

      {editorState ? (
        <ReviewEditorDialog
          mode={editorState.mode}
          onClose={() => setEditorState(null)}
          onSaved={async () => {
            setEditorState(null);
            await Promise.all([
              triggerPublicProductsRevalidate(),
              reloadCurrent(),
            ]);
          }}
          products={data.products}
          review={editorState.mode === "edit" ? editorState.review : undefined}
        />
      ) : null}

      {deleteTarget ? (
        <ReviewDialog
          onClose={() => {
            if (!deleting) setDeleteTarget(null);
          }}
          title="Delete review?"
        >
          <div className="gd-form-stack">
            <p className="text-xs leading-relaxed opacity-85">
              Permanently delete the review by{" "}
              <strong>{deleteTarget.authorName}</strong>
              {deleteTarget.isDemo ? " (Demo)" : ""}? This action is recorded in
              the audit log and immediately updates the storefront.
            </p>
            <div className="gd-form-footer">
              <Button
                className="gd-secondary"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                type="button"
                variant="outline"
              >
                Cancel
              </Button>
              <Button
                className="gd-primary"
                disabled={deleting}
                onClick={() => void handleConfirmDeleteOne()}
                type="button"
              >
                {deleting ? (
                  <>
                    <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                    Deleting…
                  </>
                ) : (
                  <>
                    <Trash2 aria-hidden="true" className="size-4" />
                    Delete review
                  </>
                )}
              </Button>
            </div>
          </div>
        </ReviewDialog>
      ) : null}

      {confirmDeleteDemoOpen ? (
        <ReviewDialog
          onClose={() => {
            if (!deleting) setConfirmDeleteDemoOpen(false);
          }}
          title="Delete all demo reviews?"
        >
          <div className="gd-form-stack">
            <p className="text-xs leading-relaxed opacity-85">
              This will permanently remove all{" "}
              <strong>{data.summary.demoCount}</strong> demo review
              {data.summary.demoCount === 1 ? "" : "s"} marked{" "}
              <strong>Demo</strong>. Real customer reviews are never affected.
            </p>
            <div className="gd-form-footer">
              <Button
                className="gd-secondary"
                disabled={deleting}
                onClick={() => setConfirmDeleteDemoOpen(false)}
                type="button"
                variant="outline"
              >
                Cancel
              </Button>
              <Button
                className="gd-primary"
                disabled={deleting}
                onClick={() => void handleConfirmDeleteAllDemo()}
                type="button"
              >
                {deleting ? (
                  <>
                    <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                    Deleting…
                  </>
                ) : (
                  <>
                    <Trash2 aria-hidden="true" className="size-4" />
                    Delete all demo reviews
                  </>
                )}
              </Button>
            </div>
          </div>
        </ReviewDialog>
      ) : null}
    </>
  );
}

function ReviewEditorDialog({
  mode,
  review,
  products,
  onClose,
  onSaved,
}: {
  mode: "create" | "edit";
  review?: AdminReview;
  products: AdminReviewProductOption[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [authorName, setAuthorName] = useState(review?.authorName ?? "");
  const [authorMeta, setAuthorMeta] = useState(review?.authorMeta ?? "");
  const [quote, setQuote] = useState(review?.quote ?? "");
  const [ratingValue, setRatingValue] = useState<string>(
    review?.rating ? String(review.rating) : "5",
  );
  const [productIdValue, setProductIdValue] = useState<string>(
    review?.productId ?? NO_PRODUCT_VALUE,
  );
  const [imageUrl, setImageUrl] = useState(review?.imageUrl ?? "");
  const [sortOrderText, setSortOrderText] = useState(
    String(review?.sortOrder ?? 0),
  );
  const [isPublished, setIsPublished] = useState(review?.isPublished ?? true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const trimmedName = authorName.trim();
    const trimmedQuote = quote.trim();
    if (!trimmedName) {
      setError("Customer name is required.");
      return;
    }
    if (trimmedQuote.length < 5) {
      setError("Quote must be at least 5 characters.");
      return;
    }

    const parsedSort = Number.parseInt(sortOrderText.trim(), 10);
    if (!Number.isSafeInteger(parsedSort) || parsedSort < 0 || parsedSort > 10_000) {
      setError("Sort order must be a whole number between 0 and 10000.");
      return;
    }

    const rating =
      ratingValue === NO_RATING_VALUE ? null : Number.parseInt(ratingValue, 10);
    const productId =
      productIdValue === NO_PRODUCT_VALUE ? null : productIdValue;

    const payload = {
      authorName: trimmedName,
      authorMeta: authorMeta.trim().length > 0 ? authorMeta.trim() : null,
      quote: trimmedQuote,
      rating,
      productId,
      imageUrl: imageUrl.trim().length > 0 ? imageUrl.trim() : null,
      sortOrder: parsedSort,
      isPublished,
    };

    setSubmitting(true);
    setError(null);

    try {
      const endpoint =
        mode === "create"
          ? "/api/admin/reviews"
          : `/api/admin/reviews/${encodeURIComponent(review?.id ?? "")}`;
      const res = await fetch(endpoint, {
        method: mode === "create" ? "POST" : "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = (await res.json().catch(() => null)) as {
        error?: string;
        details?: {
          formErrors?: string[];
          fieldErrors?: Record<string, string[] | undefined>;
        };
      } | null;

      if (!res.ok) {
        const firstField = body?.details?.fieldErrors
          ? Object.values(body.details.fieldErrors).flat().find(Boolean)
          : undefined;
        const firstForm = body?.details?.formErrors?.find(Boolean);
        setError(
          firstField ??
            firstForm ??
            body?.error ??
            "Could not save review. Please check the fields.",
        );
        return;
      }

      await onSaved();
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ReviewDialog
      onClose={() => {
        if (!submitting) onClose();
      }}
      title={mode === "create" ? "Add review" : "Edit review"}
    >
      <form className="gd-form-stack" method="post" onSubmit={handleSubmit}>
        {error ? (
          <div className="gd-alert-error" role="alert">
            {error}
          </div>
        ) : null}

        <div className="gd-form-grid">
          <div className="gd-field">
            <Label htmlFor="review-author">Customer name</Label>
            <Input
              className="gd-input"
              disabled={submitting}
              id="review-author"
              maxLength={80}
              onChange={(event) => setAuthorName(event.target.value)}
              placeholder="e.g. Tanvir Ahmed"
              required
              value={authorName}
            />
          </div>

          <div className="gd-field">
            <Label htmlFor="review-meta">City / label (optional)</Label>
            <Input
              className="gd-input"
              disabled={submitting}
              id="review-meta"
              maxLength={80}
              onChange={(event) => setAuthorMeta(event.target.value)}
              placeholder="e.g. Dhaka · ZEUS (15 ml)"
              value={authorMeta}
            />
          </div>

          <div className="gd-field gd-field-full">
            <Label htmlFor="review-quote">Quote</Label>
            <Textarea
              className="gd-textarea"
              disabled={submitting}
              id="review-quote"
              maxLength={600}
              onChange={(event) => setQuote(event.target.value)}
              placeholder="Customer's review text…"
              required
              rows={4}
              value={quote}
            />
          </div>

          <div className="gd-field">
            <Label htmlFor="review-rating">Rating (optional)</Label>
            <Select
              disabled={submitting}
              onValueChange={setRatingValue}
              value={ratingValue}
            >
              <SelectTrigger
                className="gd-select-trigger w-full"
                id="review-rating"
              >
                <SelectValue placeholder="Select rating" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_RATING_VALUE}>No star rating</SelectItem>
                <SelectItem value="5">5 / 5 stars</SelectItem>
                <SelectItem value="4">4 / 5 stars</SelectItem>
                <SelectItem value="3">3 / 5 stars</SelectItem>
                <SelectItem value="2">2 / 5 stars</SelectItem>
                <SelectItem value="1">1 / 5 stars</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="gd-field">
            <Label htmlFor="review-product">Perfume (optional)</Label>
            <Select
              disabled={submitting}
              onValueChange={setProductIdValue}
              value={productIdValue}
            >
              <SelectTrigger
                className="gd-select-trigger w-full"
                id="review-product"
              >
                <SelectValue placeholder="None" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_PRODUCT_VALUE}>None</SelectItem>
                {products.map((product) => (
                  <SelectItem key={product.id} value={product.id}>
                    {product.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="gd-field">
            <Label htmlFor="review-image">Avatar URL (optional)</Label>
            <Input
              className="gd-input"
              disabled={submitting}
              id="review-image"
              maxLength={500}
              onChange={(event) => setImageUrl(event.target.value)}
              placeholder="/images/... or Cloudinary URL"
              value={imageUrl}
            />
          </div>

          <div className="gd-field">
            <Label htmlFor="review-sort">Sort order</Label>
            <Input
              className="gd-input"
              disabled={submitting}
              id="review-sort"
              inputMode="numeric"
              onChange={(event) => setSortOrderText(event.target.value)}
              pattern="[0-9]*"
              type="text"
              value={sortOrderText}
            />
          </div>

          <div className="gd-field gd-field-full">
            <label className="gd-check-pill w-fit" data-checked={isPublished}>
              <Checkbox
                checked={isPublished}
                disabled={submitting}
                onCheckedChange={(checked) => setIsPublished(checked === true)}
              />
              <span>Published (visible on storefront)</span>
            </label>
          </div>
        </div>

        <div className="gd-form-footer">
          <Button
            className="gd-secondary"
            disabled={submitting}
            onClick={onClose}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button className="gd-primary" disabled={submitting} type="submit">
            {submitting ? (
              <>
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                Saving…
              </>
            ) : mode === "create" ? (
              "Create review"
            ) : (
              "Save changes"
            )}
          </Button>
        </div>
      </form>
    </ReviewDialog>
  );
}
