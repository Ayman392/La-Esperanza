"use client";

import gsap from "gsap";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FALLBACK_DELIVERY_SETTINGS,
  type PublicDeliverySettings,
} from "@/lib/public-delivery";
import { formatBdt } from "@/lib/public-products";
import { cn } from "@/lib/utils";

export interface OrderStepItem {
  num: string;
  name: string;
  description: string;
  clipId: "clip-original" | "clip-hexagons" | "clip-pixels";
  image: string;
  imageAlt: string;
}

export interface HowToOrderProps {
  delivery?: PublicDeliverySettings;
  className?: string;
}

const STEP_VISUALS = [
  {
    num: "01",
    name: "Pick Perfume",
    clipId: "clip-original",
    image: "/images/order-1.jpg",
    imageAlt: "LA ESPERANZA perfume bottles in 15 ml, 30 ml and tester sizes",
  },
  {
    num: "02",
    name: "Send Order",
    clipId: "clip-hexagons",
    image: "/images/order-2.jpg",
    imageAlt: "Ordering LA ESPERANZA perfume via WhatsApp",
  },
  {
    num: "03",
    name: "Get Delivery",
    clipId: "clip-pixels",
    image: "/images/order-3.jpg",
    imageAlt: "Packed LA ESPERANZA perfume ready for delivery in Bangladesh",
  },
] as const;

function buildOrderSteps(
  insideDhakaBdt: number,
  outsideDhakaBdt: number,
  requireAdvanceOutsideDhaka: boolean,
): OrderStepItem[] {
  const deliveryBase = `${formatBdt(insideDhakaBdt)} inside Dhaka, ${formatBdt(outsideDhakaBdt)} outside Dhaka.`;
  const deliveryDescription = requireAdvanceOutsideDhaka
    ? `${deliveryBase} Delivery charge is paid in advance outside Dhaka.`
    : deliveryBase;

  const descriptions = [
    "15 ml, 30 ml or tester",
    "Order on WhatsApp. Pay by bKash, Nagad or cash on delivery.",
    deliveryDescription,
  ] as const;

  return STEP_VISUALS.map((step, index) => ({
    ...step,
    description: descriptions[index] ?? "",
  }));
}

export function HowToOrder({
  delivery = FALLBACK_DELIVERY_SETTINGS,
  className,
}: HowToOrderProps) {
  const { insideDhakaBdt, outsideDhakaBdt, requireAdvanceOutsideDhaka } =
    delivery;

  const items = useMemo(
    () =>
      buildOrderSteps(
        insideDhakaBdt,
        outsideDhakaBdt,
        requireAdvanceOutsideDhaka,
      ),
    [insideDhakaBdt, outsideDhakaBdt, requireAdvanceOutsideDhaka],
  );

  const [activeIndex, setActiveIndex] = useState(0);
  const activeIndexRef = useRef(0);
  const containerRef = useRef<HTMLElement>(null);
  const imageRef = useRef<SVGImageElement>(null);
  const mainGroupRef = useRef<SVGGElement>(null);
  const masterTl = useRef<gsap.core.Timeline | null>(null);
  const gsapCtxRef = useRef<gsap.Context | null>(null);
  const reducedMotionRef = useRef(false);

  const showStaticImage = useCallback((index: number) => {
    const item = STEP_VISUALS[index] ?? STEP_VISUALS[0];

    if (masterTl.current) {
      masterTl.current.kill();
      masterTl.current = null;
    }

    if (imageRef.current) {
      imageRef.current.setAttribute("href", item.image);
    }
    if (mainGroupRef.current) {
      mainGroupRef.current.removeAttribute("clip-path");
    }
  }, []);

  const createLoop = useCallback(
    (index: number) => {
      const item = STEP_VISUALS[index] ?? STEP_VISUALS[0];

      if (reducedMotionRef.current) {
        showStaticImage(index);
        return;
      }

      const run = () => {
        const selector = `#${item.clipId} .path`;

        if (masterTl.current) {
          masterTl.current.kill();
          masterTl.current = null;
        }

        if (imageRef.current) {
          imageRef.current.setAttribute("href", item.image);
        }
        if (mainGroupRef.current) {
          mainGroupRef.current.setAttribute(
            "clip-path",
            `url(#${item.clipId})`,
          );
        }

        gsap.set(selector, { scale: 0, transformOrigin: "50% 50%" });

        const tl = gsap.timeline({ repeat: -1, repeatDelay: 1 });

        // 1. IN (Expo Out)
        tl.to(selector, {
          scale: 1,
          duration: 0.8,
          stagger: { amount: 0.4, from: "random" },
          ease: "expo.out",
        })
          // 2. IDLE (Sine Breath)
          .to(selector, {
            scale: 1.05,
            duration: 1.5,
            yoyo: true,
            repeat: 1,
            ease: "sine.inOut",
            stagger: { amount: 0.2, from: "center" },
          })
          // 3. OUT (Expo In)
          .to(selector, {
            scale: 0,
            duration: 0.6,
            stagger: { amount: 0.3, from: "edges" },
            ease: "expo.in",
          });

        masterTl.current = tl;
      };

      if (gsapCtxRef.current) {
        gsapCtxRef.current.add(run);
      } else {
        run();
      }
    },
    [showStaticImage],
  );

  useEffect(() => {
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionRef.current = motionQuery.matches;

    const ctx = gsap.context(() => {
      if (motionQuery.matches) {
        showStaticImage(activeIndexRef.current);
      } else {
        createLoop(activeIndexRef.current);
      }
    }, containerRef);

    gsapCtxRef.current = ctx;

    const handleMotionChange = (event: MediaQueryListEvent) => {
      reducedMotionRef.current = event.matches;
      if (event.matches) {
        showStaticImage(activeIndexRef.current);
      } else {
        createLoop(activeIndexRef.current);
      }
    };

    motionQuery.addEventListener("change", handleMotionChange);

    return () => {
      motionQuery.removeEventListener("change", handleMotionChange);
      if (masterTl.current) {
        masterTl.current.kill();
        masterTl.current = null;
      }
      ctx.revert();
      gsapCtxRef.current = null;
    };
  }, [createLoop, showStaticImage]);

  const handleItemActivate = (index: number) => {
    if (index === activeIndexRef.current) return;
    activeIndexRef.current = index;
    setActiveIndex(index);
    if (reducedMotionRef.current) {
      showStaticImage(index);
    } else {
      createLoop(index);
    }
  };

  const activeItem = items[activeIndex] ?? items[0];

  return (
    <section
      aria-labelledby="how-to-order-heading"
      className={cn(
        "mt-16 md:mt-24 flex flex-col md:flex-row items-center justify-between min-h-0 md:min-h-screen w-full py-14 md:py-24 overflow-x-clip transition-colors duration-500",
        "bg-shop-brown text-brand-ivory",
        className,
      )}
      id="how-to-order"
      ref={containerRef}
      style={{ paddingInline: "var(--edge, clamp(14px, 2.35vw, 44px))" }}
    >
      {/* LEFT SIDE: HIGH CONTRAST MENU */}
      <div className="z-20 w-full md:w-1/2">
        <p
          className="mb-8 md:mb-10 font-sans text-xs font-bold uppercase tracking-[0.22em] text-brand-rose-gold"
          id="how-to-order-heading"
        >
          How to order
        </p>

        <nav aria-label="How to order steps">
          <ul className="flex flex-col gap-8 md:gap-14">
            {items.map((item, index) => {
              const isActive = activeIndex === index;
              const [firstWord, ...restWords] = item.name.split(" ");
              const secondLine = restWords.join(" ");

              return (
                <li className="group" key={item.num}>
                  <button
                    aria-pressed={isActive}
                    className="w-full cursor-pointer rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-ivory"
                    onClick={() => handleItemActivate(index)}
                    onFocus={() => handleItemActivate(index)}
                    onMouseEnter={() => handleItemActivate(index)}
                    type="button"
                  >
                    <div className="flex items-start gap-4 sm:gap-6">
                      {/* Numbers */}
                      <span
                        className={cn(
                          "mt-1 sm:mt-2 origin-left font-sans text-2xl sm:text-3xl font-bold transition-all duration-500 tabular-nums",
                          isActive
                            ? "text-brand-rose-gold scale-110"
                            : "text-brand-ivory/40",
                        )}
                      >
                        {item.num}
                      </span>

                      <div className="min-w-0">
                        {/* Main Text */}
                        <h2
                          className={cn(
                            "font-serif text-4xl sm:text-5xl md:text-6xl font-bold uppercase tracking-tight leading-[0.88] transition-all duration-700",
                            isActive
                              ? "text-brand-ivory opacity-100 translate-x-2 sm:translate-x-4"
                              : "opacity-55 translate-x-0 text-transparent [text-stroke:1.25px_color-mix(in_srgb,var(--brand-rose-gold)_72%,transparent)] [-webkit-text-stroke:1.25px_color-mix(in_srgb,var(--brand-rose-gold)_72%,transparent)]",
                          )}
                        >
                          {firstWord}
                          {secondLine ? (
                            <>
                              <br />
                              {secondLine}
                            </>
                          ) : null}
                        </h2>

                        <p
                          className={cn(
                            "mt-2.5 max-w-md font-sans text-sm leading-relaxed transition-all duration-500",
                            isActive
                              ? "text-brand-ivory/85 translate-x-2 sm:translate-x-4"
                              : "text-brand-ivory/55 translate-x-0",
                          )}
                        >
                          {item.description}
                        </p>
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>

      {/* RIGHT SIDE: ANIMATED CLIP-PATH FRAME */}
      <div className="relative w-full md:w-1/2 flex justify-center items-center mt-12 md:mt-0">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute w-[120%] h-[120%] bg-brand-rose-gold/10 blur-[120px] rounded-full transition-opacity duration-1000"
        />

        <svg
          aria-label={activeItem?.imageAlt ?? "How to order LA ESPERANZA"}
          className="w-full max-w-[500px] h-auto z-10 drop-shadow-[0_0_60px_rgba(0,0,0,0.65)]"
          role="img"
          viewBox="0 0 500 500"
        >
          <defs>
            <clipPath id="clip-original">
              <path
                className="path"
                d="M20,480V150a70,70 0 0 1 140,0V480Z"
              />
              <path
                className="path"
                d="M175,480V95a75,75 0 0 1 150,0V480Z"
              />
              <path
                className="path"
                d="M340,480V150a70,70 0 0 1 140,0V480Z"
              />
            </clipPath>

            <clipPath id="clip-hexagons">
              <rect
                className="path"
                height="280"
                rx="12"
                width="200"
                x="20"
                y="20"
              />
              <rect
                className="path"
                height="160"
                rx="12"
                width="200"
                x="20"
                y="320"
              />
              <rect
                className="path"
                height="140"
                rx="12"
                width="240"
                x="240"
                y="20"
              />
              <rect
                className="path"
                height="160"
                rx="12"
                width="110"
                x="240"
                y="180"
              />
              <rect
                className="path"
                height="160"
                rx="12"
                width="110"
                x="370"
                y="180"
              />
              <rect
                className="path"
                height="120"
                rx="12"
                width="240"
                x="240"
                y="360"
              />
            </clipPath>

            <clipPath id="clip-pixels">
              {Array.from({ length: 9 }).map((_, i) => (
                <rect
                  className="path"
                  height="140"
                  key={i}
                  rx="4"
                  width="140"
                  x={(i % 3) * 160 + 20}
                  y={Math.floor(i / 3) * 160 + 20}
                />
              ))}
            </clipPath>
          </defs>

          <g clipPath={`url(#${items[0]?.clipId ?? "clip-original"})`} ref={mainGroupRef}>
            <image
              height="500"
              href={items[0]?.image ?? "/images/order-1.jpg"}
              preserveAspectRatio="xMidYMid slice"
              ref={imageRef}
              width="500"
            />
          </g>
        </svg>
      </div>
    </section>
  );
}

export default HowToOrder;
