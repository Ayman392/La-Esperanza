"use client";

import Image from "next/image";
import { useState } from "react";
import {
  formatBdt,
  GENDER_LABELS,
  getCardDisplayVariant,
  type PublicProduct,
} from "@/lib/public-products";

interface StorefrontProductCardProps {
  product: PublicProduct;
  priority?: boolean;
  featured?: boolean;
  onSelect: (product: PublicProduct) => void;
}

export function StorefrontProductCard({
  product,
  priority = false,
  featured = false,
  onSelect,
}: StorefrontProductCardProps) {
  const [lookReady, setLookReady] = useState(false);

  const primaryPhoto = product.imageUrls[0] ?? null;
  const secondaryPhoto = product.imageUrls[1] ?? null;
  const displayVariant = getCardDisplayVariant(product);
  const priceLabel = displayVariant ? formatBdt(displayVariant.priceBdt) : null;

  const imageSizes = featured
    ? "(max-width: 570px) 94vw, (max-width: 1024px) 52vw, 44vw"
    : "(max-width: 570px) 47vw, (max-width: 1024px) 32vw, 28vw";

  return (
    <li className="cutline-product-entry" data-product={product.slug}>
      <button
        aria-describedby={`cutline-info-${product.id}`}
        aria-label={`View ${product.name}`}
        className="cutline-product"
        onClick={() => onSelect(product)}
        type="button"
      >
        <span className="cutline-product-media">
          <span className="cutline-product-art">
            {primaryPhoto ? (
              <>
                <Image
                  alt={`${product.name} perfume bottle`}
                  className="cutline-packshot"
                  data-has-look={secondaryPhoto ? "true" : "false"}
                  fill
                  priority={priority}
                  sizes={imageSizes}
                  src={primaryPhoto}
                />
                {secondaryPhoto ? (
                  <Image
                    alt=""
                    aria-hidden="true"
                    className="cutline-look"
                    data-ready={lookReady ? "true" : "false"}
                    fill
                    onLoad={() => setLookReady(true)}
                    sizes={imageSizes}
                    src={secondaryPhoto}
                  />
                ) : null}
              </>
            ) : (
              <span aria-hidden="true" className="cutline-photo-placeholder">
                <span className="cutline-placeholder-mark">{product.name}</span>
                <span className="cutline-placeholder-caption">
                  {product.concentration}
                </span>
              </span>
            )}
          </span>
        </span>

        <span className="cutline-product-info" id={`cutline-info-${product.id}`}>
          <span>
            <strong>{product.name}</strong>
            <small>
              {GENDER_LABELS[product.gender]} <span aria-hidden="true">·</span>{" "}
              Inspired by {product.inspiredBy}
              {!product.inStock ? (
                <>
                  {" "}
                  <span aria-hidden="true">·</span> Out of stock
                </>
              ) : null}
            </small>
          </span>
          {priceLabel ? (
            <span className="cutline-price">{priceLabel}</span>
          ) : null}
        </span>
      </button>
    </li>
  );
}
