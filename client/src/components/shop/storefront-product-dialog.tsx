"use client";

import { ArrowRight, Check, ShoppingBag, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useShopBag } from "@/components/shop/shop-bag-provider";
import {
  buildWhatsAppOrderHref,
  formatBdt,
  GENDER_LABELS,
  getDefaultDialogVariant,
  type PublicProduct,
} from "@/lib/public-products";
import { MAX_BAG_ITEM_QTY } from "@/lib/shop-bag";

interface StorefrontProductDialogProps {
  product: PublicProduct;
  onClose: () => void;
}

function WhatsAppButtonIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path
        d="M12 2.5a9.45 9.45 0 0 0-8.18 14.18L2.6 21.4l4.86-1.2A9.47 9.47 0 1 0 12 2.5Zm0 17.28a7.8 7.8 0 0 1-3.98-1.09l-.29-.17-2.88.71.77-2.81-.19-.29A7.82 7.82 0 1 1 12 19.78Zm4.29-5.85c-.24-.12-1.39-.69-1.6-.77-.22-.08-.37-.12-.53.12-.16.24-.61.77-.75.93-.14.16-.27.18-.51.06-.24-.12-1-.37-1.9-1.17-.7-.63-1.18-1.4-1.32-1.64-.14-.24-.01-.36.1-.48.11-.11.24-.27.35-.41.12-.14.16-.24.24-.4.08-.16.04-.3-.02-.42-.06-.12-.53-1.28-.73-1.75-.19-.46-.39-.4-.53-.41h-.45c-.16 0-.41.06-.63.3-.22.24-.83.81-.83 1.98 0 1.16.85 2.29.97 2.45.12.16 1.67 2.55 4.05 3.57.57.24 1.01.39 1.35.5.57.18 1.09.16 1.5.09.46-.07 1.39-.57 1.59-1.12.2-.55.2-1.02.14-1.12-.06-.1-.22-.16-.45-.28Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function StorefrontProductDialog({
  product,
  onClose,
}: StorefrontProductDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { addItem } = useShopBag();
  const defaultVariant = getDefaultDialogVariant(product);
  const [selectedVariantId, setSelectedVariantId] = useState<string>(
    defaultVariant?.id ?? "",
  );
  const [showAlternatePhoto, setShowAlternatePhoto] = useState(false);
  const [bagFeedback, setBagFeedback] = useState<{
    variantId: string;
    quantity: number;
    capped: boolean;
  } | null>(null);

  useEffect(() => {
    const element = dialogRef.current;
    if (!element) return;
    if (!element.open) {
      element.showModal();
    }
    return () => {
      if (element.open) {
        element.close();
      }
    };
  }, []);

  const selectedVariant =
    product.variants.find((v) => v.id === selectedVariantId) ?? defaultVariant;

  const primaryPhoto = product.imageUrls[0] ?? null;
  const alternatePhoto = product.imageUrls[1] ?? null;
  const activePhoto =
    showAlternatePhoto && alternatePhoto ? alternatePhoto : primaryPhoto;

  const whatsappHref = buildWhatsAppOrderHref(
    process.env.NEXT_PUBLIC_WHATSAPP_URL,
    product,
    selectedVariant,
  );

  const isSelectedInStock = selectedVariant ? selectedVariant.inStock : false;

  const hasNotes =
    product.topNotes.length > 0 ||
    product.heartNotes.length > 0 ||
    product.baseNotes.length > 0;

  const factItems: string[] = [];
  if (product.longevity) factItems.push(`Longevity: ${product.longevity}`);
  if (product.projection) factItems.push(`Projection: ${product.projection}`);
  if (product.seasons.length > 0) {
    factItems.push(`Season: ${product.seasons.join(", ")}`);
  }
  if (product.occasions.length > 0) {
    factItems.push(`Occasion: ${product.occasions.join(", ")}`);
  }

  function handleClose() {
    dialogRef.current?.close();
    onClose();
  }

  return (
    <dialog
      aria-label={product.name}
      className="cutline-dialog"
      onCancel={(event) => {
        event.preventDefault();
        handleClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          handleClose();
        }
      }}
      ref={dialogRef}
    >
      <div className="cutline-dialog-inner">
        <button
          aria-label="Close dialog"
          className="cutline-dialog-close"
          onClick={handleClose}
          type="button"
        >
          <X aria-hidden="true" />
        </button>

        <div className="cutline-product-detail">
          <div className="cutline-detail-media">
            {activePhoto ? (
              <Image
                alt={
                  showAlternatePhoto && alternatePhoto
                    ? `${product.name} alternate view`
                    : `${product.name} perfume bottle`
                }
                fill
                sizes="(max-width: 570px) 92vw, 390px"
                src={activePhoto}
              />
            ) : (
              <div aria-hidden="true" className="cutline-photo-placeholder">
                <span className="cutline-placeholder-mark">{product.name}</span>
                <span className="cutline-placeholder-caption">
                  {product.concentration}
                </span>
              </div>
            )}

            {alternatePhoto ? (
              <button
                aria-pressed={showAlternatePhoto}
                className="cutline-detail-toggle"
                onClick={() => setShowAlternatePhoto((value) => !value)}
                type="button"
              >
                {showAlternatePhoto ? "Show main photo" : "Show alternate photo"}
              </button>
            ) : null}
          </div>

          <div className="cutline-product-detail-text">
            <div>
              <p className="cutline-detail-meta">
                {GENDER_LABELS[product.gender]} · {product.concentration}
              </p>
              <h2>{product.name}</h2>
              <p className="cutline-detail-inspired">
                Inspired by {product.inspiredBy}
              </p>
            </div>

            {product.description ? (
              <p className="cutline-detail-description">{product.description}</p>
            ) : null}

            {hasNotes ? (
              <dl className="cutline-notes-grid">
                {product.topNotes.length > 0 ? (
                  <div className="cutline-notes-row">
                    <dt>Top notes</dt>
                    <dd>{product.topNotes.join(", ")}</dd>
                  </div>
                ) : null}
                {product.heartNotes.length > 0 ? (
                  <div className="cutline-notes-row">
                    <dt>Heart notes</dt>
                    <dd>{product.heartNotes.join(", ")}</dd>
                  </div>
                ) : null}
                {product.baseNotes.length > 0 ? (
                  <div className="cutline-notes-row">
                    <dt>Base notes</dt>
                    <dd>{product.baseNotes.join(", ")}</dd>
                  </div>
                ) : null}
              </dl>
            ) : null}

            {factItems.length > 0 ? (
              <div className="cutline-facts">
                {factItems.map((fact) => (
                  <span className="cutline-fact-chip" key={fact}>
                    {fact}
                  </span>
                ))}
              </div>
            ) : null}

            {selectedVariant ? (
              <>
                <div className="cutline-size-head">
                  <span className="cutline-size-price">
                    {formatBdt(selectedVariant.priceBdt)}
                  </span>
                  <span
                    className="cutline-availability"
                    data-instock={isSelectedInStock ? "true" : "false"}
                  >
                    {isSelectedInStock ? "In stock" : "Out of stock"}
                  </span>
                </div>

                <div
                  aria-label="Choose bottle size"
                  className="cutline-sizes"
                  role="group"
                >
                  {product.variants.map((variant) => (
                    <button
                      aria-pressed={variant.id === selectedVariant.id}
                      key={variant.id}
                      onClick={() => {
                        setSelectedVariantId(variant.id);
                        setBagFeedback(null);
                      }}
                      type="button"
                    >
                      {variant.sizeLabel}
                    </button>
                  ))}
                </div>
              </>
            ) : null}

            {selectedVariant && isSelectedInStock ? (
              <div className="cutline-cta-stack">
                <button
                  className="cutline-bag-cta"
                  onClick={() => {
                    const result = addItem(selectedVariant.id, 1);
                    setBagFeedback({
                      variantId: selectedVariant.id,
                      quantity: result.quantity,
                      capped: result.capped,
                    });
                  }}
                  type="button"
                >
                  {bagFeedback?.variantId === selectedVariant.id ? (
                    <>
                      <Check aria-hidden="true" />
                      Added to Bag ({bagFeedback.quantity})
                    </>
                  ) : (
                    <>
                      <ShoppingBag aria-hidden="true" />
                      Add to Bag
                    </>
                  )}
                </button>

                {bagFeedback?.variantId === selectedVariant.id ? (
                  <div className="cutline-bag-feedback" role="status">
                    <span>
                      {bagFeedback.capped
                        ? `Maximum ${MAX_BAG_ITEM_QTY} per size reached.`
                        : "Ready for checkout."}
                    </span>
                    <Link
                      className="cutline-checkout-link"
                      href="/checkout"
                      onClick={handleClose}
                    >
                      <span>Checkout</span>
                      <ArrowRight aria-hidden="true" />
                    </Link>
                  </div>
                ) : null}

                {whatsappHref ? (
                  <a
                    className="cutline-whatsapp-cta"
                    data-secondary="true"
                    href={whatsappHref}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    <WhatsAppButtonIcon />
                    Order on WhatsApp
                  </a>
                ) : null}
              </div>
            ) : whatsappHref ? (
              <a
                className="cutline-whatsapp-cta"
                data-restock="true"
                href={whatsappHref}
                rel="noopener noreferrer"
                target="_blank"
              >
                <WhatsAppButtonIcon />
                Ask about restock
              </a>
            ) : (
              <p className="cutline-whatsapp-unavailable" role="status">
                WhatsApp ordering is currently unavailable.
              </p>
            )}

            <p className="cutline-dialog-disclaimer">
              Inspired fragrance by LA ESPERANZA. Not affiliated with the
              referenced brand.
            </p>
          </div>
        </div>
      </div>
    </dialog>
  );
}
