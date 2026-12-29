"use client";

import { ArrowDown, ArrowUpRight, PackagePlus } from "lucide-react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { PublicDeliverySettings } from "@/lib/public-delivery";
import type { PublicProduct } from "@/lib/public-products";
import type { PublicReview } from "@/lib/public-reviews";
import { HowToOrder } from "./how-to-order";
import "./knockout-storefront.css";
import { StorefrontFooter } from "./storefront-footer";
import { buildIntroBottleSlides, StorefrontIntro } from "./storefront-intro";
import { StorefrontProductCard } from "./storefront-product-card";
import { StorefrontProductDialog } from "./storefront-product-dialog";
import { StorefrontWordmark } from "./storefront-wordmark";
import { TestimonialsSection } from "./testimonials-section";
import {
  prefersReducedMotion,
  useStorefrontCursor,
  useStorefrontShopMotion,
} from "./use-storefront-motion";

type IntroPhase = "pending" | "stacking" | "entering" | "ready";

export interface KnockoutStorefrontProps {
  products: PublicProduct[];
  deliverySettings?: PublicDeliverySettings;
  reviews?: PublicReview[];
  catalogError?: boolean;
}

function returnToMasthead() {
  if (window.location.hash) {
    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname + window.location.search,
    );
  }
  window.scrollTo({ top: 0, behavior: "instant" });
}

function chunkSpreads(items: PublicProduct[]): PublicProduct[][] {
  const groups: PublicProduct[][] = [];
  for (let i = 0; i < items.length; i += 3) {
    groups.push(items.slice(i, i + 3));
  }
  return groups;
}

export function KnockoutStorefront({
  products,
  deliverySettings,
  reviews = [],
  catalogError = false,
}: KnockoutStorefrontProps) {
  const introSlides = useMemo(
    () =>
      buildIntroBottleSlides(
        products.flatMap((product) => product.imageUrls),
      ),
    [products],
  );

  const [introPhase, setIntroPhase] = useState<IntroPhase>("pending");
  const [focusSkip, setFocusSkip] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<PublicProduct | null>(
    null,
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleFrameRef = useRef<HTMLDivElement>(null);

  const introActive = introPhase === "stacking" || introPhase === "entering";
  const shopReady = introPhase === "ready";
  const shopVisible = introPhase === "entering" || introPhase === "ready";

  // Play the intro on every open or refresh unless reduced motion, a URL hash, or ?skipIntro is set.
  useEffect(() => {
    const shouldSkip =
      prefersReducedMotion() ||
      Boolean(window.location.hash) ||
      new URLSearchParams(window.location.search).has("skipIntro");

    const frame = window.requestAnimationFrame(() => {
      setIntroPhase(shouldSkip ? "ready" : "stacking");
    });

    return () => window.cancelAnimationFrame(frame);
  }, []);

  useLayoutEffect(() => {
    const frame = titleFrameRef.current;
    const word = titleRef.current?.querySelector<HTMLElement>(".cutline-word");
    if (!frame || !word) return;

    const fit = () => {
      if (word.offsetWidth > 0) {
        const ratio = frame.clientWidth / word.offsetWidth;
        frame.style.setProperty("--word-stretch", String(Math.min(1.18, ratio)));
      }
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(frame);
    observer.observe(word);
    return () => observer.disconnect();
  }, [products.length]);

  const finishIntro = useCallback((moveFocus = false) => {
    const restoreFocus =
      moveFocus || Boolean(document.activeElement?.closest(".cutline-intro"));
    setFocusSkip(false);
    window.scrollTo({ top: 0, behavior: "instant" });
    setIntroPhase("ready");
    if (restoreFocus) {
      requestAnimationFrame(() =>
        titleRef.current?.focus({ preventScroll: true }),
      );
    }
  }, []);

  const handleIntroEnter = useCallback(() => {
    setIntroPhase("entering");
  }, []);

  const handleIntroSkip = useCallback(() => {
    finishIntro(true);
  }, [finishIntro]);

  const handleReplayIntro = useCallback(() => {
    returnToMasthead();
    if (prefersReducedMotion()) {
      titleRef.current?.focus({ preventScroll: true });
      return;
    }
    setFocusSkip(true);
    setIntroPhase("stacking");
  }, []);

  useStorefrontShopMotion(
    rootRef,
    shopReady,
    shopVisible,
    Boolean(selectedProduct),
  );
  useStorefrontCursor(rootRef, !selectedProduct && !introActive);

  // Layout A: 3 lead cards, followed by asymmetric 3-card editorial spreads
  const leadProducts = products.slice(0, 3);
  const spreadGroups = chunkSpreads(products.slice(3));
  const countStamp =
    products.length > 0
      ? `(${String(products.length).padStart(2, "0")})`
      : undefined;

  return (
    <div
      className="cutline"
      data-intro={introActive ? introPhase : undefined}
      id="top"
      ref={rootRef}
    >
      <div className="cutline-shop-outer" inert={introActive}>
        <div className="cutline-shop-inner">
          <div className="cutline-shop">
            <a className="cutline-skip" href="#collection">
              Skip to collection
            </a>

            <div className="cutline-scroll-frame">
              <div className="cutline-scroll-content">
                <main>
                  <section
                    aria-labelledby="cutline-title"
                    className="cutline-hero cutline-wrap"
                  >
                    <div className="cutline-title-frame" ref={titleFrameRef}>
                      <h1
                        aria-label="ESPERANZA"
                        id="cutline-title"
                        ref={titleRef}
                        tabIndex={-1}
                      >
                        <StorefrontWordmark stamp={countStamp} />
                      </h1>
                    </div>

                    <div aria-hidden="true" className="cutline-hero-rule" />

                    <div className="cutline-hero-note">
                      <strong>LA ESPERANZA</strong>
                      <a href="#collection">
                        Explore the collection <ArrowDown aria-hidden="true" />
                      </a>
                      <p>
                        Inspired perfumes in 15 ml, 30 ml and tester sizes.
                      </p>
                      <span>© 2026</span>
                    </div>
                  </section>

                  <section
                    aria-label="Perfume collection"
                    className="cutline-collection cutline-wrap"
                    id="collection"
                    tabIndex={-1}
                  >
                    {catalogError ? (
                      <div className="cutline-state-card" role="alert">
                        <h2>Collection temporarily unavailable</h2>
                        <p>
                          We could not load our perfumes right now. Please
                          refresh the page in a moment.
                        </p>
                        <button
                          className="cutline-state-retry"
                          onClick={() => window.location.reload()}
                          type="button"
                        >
                          Refresh page
                        </button>
                      </div>
                    ) : products.length === 0 ? (
                      <div className="cutline-state-card" role="status">
                        <h2>Collection coming soon</h2>
                        <p>
                          Our inspired perfumes are being prepared and will
                          appear here shortly.
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="mb-5 flex justify-end">
                          <Link
                            className="inline-flex min-h-10 items-center gap-2 rounded-full border border-brand-rose-gold/45 bg-shop-brown/80 px-4 py-2 text-xs font-semibold tracking-wide text-brand-ivory transition-colors hover:border-brand-rose-gold hover:bg-brand-rose-gold/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-rose-gold"
                            href="/checkout?bundle=15ml"
                          >
                            <PackagePlus
                              aria-hidden="true"
                              className="size-3.5 text-brand-rose-gold"
                            />
                            <span>Pick any 3 Bundle</span>
                            <ArrowUpRight
                              aria-hidden="true"
                              className="size-3.5 text-brand-rose-gold"
                            />
                          </Link>
                        </div>

                        <ul className="cutline-products cutline-products-lead">
                          {leadProducts.map((product, index) => (
                            <StorefrontProductCard
                              key={product.id}
                              onSelect={setSelectedProduct}
                              priority={index < 3}
                              product={product}
                            />
                          ))}
                        </ul>

                        {spreadGroups.map((group, groupIndex) => {
                          const spreadVariant = (groupIndex % 3) + 1;
                          return (
                            <ul
                              className={`cutline-products cutline-spread cutline-spread-${spreadVariant}`}
                              key={group[0]?.id ?? groupIndex}
                            >
                              {group.map((product, cardIndex) => {
                                const isFeatured =
                                  (spreadVariant === 1 && cardIndex === 2) ||
                                  (spreadVariant === 3 && cardIndex === 0);
                                return (
                                  <StorefrontProductCard
                                    featured={isFeatured}
                                    key={product.id}
                                    onSelect={setSelectedProduct}
                                    product={product}
                                  />
                                );
                              })}
                            </ul>
                          );
                        })}
                      </>
                    )}
                  </section>

                  <HowToOrder delivery={deliverySettings} />

                  <TestimonialsSection reviews={reviews} />
                </main>

                <StorefrontFooter
                  canReplayIntro
                  onReplayIntro={handleReplayIntro}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {introActive ? (
        <StorefrontIntro
          focusSkip={focusSkip}
          onComplete={() => finishIntro(false)}
          onEnter={handleIntroEnter}
          onSkip={handleIntroSkip}
          slides={introSlides}
        />
      ) : null}

      <div aria-hidden="true" className="cutline-cursor">
        <span>View scent</span>
      </div>

      {selectedProduct ? (
        <StorefrontProductDialog
          key={selectedProduct.id}
          onClose={() => setSelectedProduct(null)}
          product={selectedProduct}
        />
      ) : null}
    </div>
  );
}

export default KnockoutStorefront;
