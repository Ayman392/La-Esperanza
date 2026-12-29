"use client";

import { Menu, ShoppingBag } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { useShopBag } from "@/components/shop/shop-bag-provider";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import "./morphing-scroll-navbar.css";

export type ScrollNavLink = { label: string; href: string };

export type MorphingScrollNavbarProps = {
  brand?: ReactNode;
  links?: ScrollNavLink[];
};

const DEFAULT_LINKS: ScrollNavLink[] = [
  { label: "Home", href: "/" },
  { label: "Shop", href: "/shop" },
  { label: "Men", href: "/shop?gender=men" },
  { label: "Women", href: "/shop?gender=women" },
  { label: "Track", href: "/track" },
];

function isLinkActive(
  linkHref: string,
  pathname: string,
  genderParam: string | null,
): boolean {
  if (linkHref === "/") {
    return pathname === "/";
  }

  const [linkPath, linkQuery] = linkHref.split("?");
  if (pathname !== linkPath) {
    return false;
  }

  const normalizedGender = genderParam?.trim().toLowerCase() ?? "";
  if (!linkQuery) {
    return normalizedGender !== "men" && normalizedGender !== "women";
  }

  const expectedGender =
    new URLSearchParams(linkQuery).get("gender")?.toLowerCase() ?? "";
  return normalizedGender === expectedGender;
}

function DefaultBrand() {
  return (
    <>
      <Image
        alt=""
        className="msn-logo-mark"
        height={383}
        priority
        src="/images/logo-mark.png"
        width={400}
      />
      <span>ESPERANZA</span>
    </>
  );
}

interface MorphingScrollNavbarViewProps {
  brand: ReactNode;
  links: ScrollNavLink[];
  pathname: string | null;
  genderParam: string | null;
}

function MorphingScrollNavbarView({
  brand,
  links,
  pathname,
  genderParam,
}: MorphingScrollNavbarViewProps) {
  const { totalCount, hydrated } = useShopBag();
  const [atTop, setAtTop] = useState(true);
  const [direction, setDirection] = useState<"up" | "down">("up");
  const [progress, setProgress] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);

  const visibleBagCount = hydrated ? totalCount : 0;
  const bagBadgeLabel = visibleBagCount > 99 ? "99+" : String(visibleBagCount);
  const bagAriaLabel =
    visibleBagCount > 0
      ? `Shopping bag, ${visibleBagCount} ${visibleBagCount === 1 ? "item" : "items"}`
      : "Shopping bag";

  useEffect(() => {
    let lastY = window.scrollY;
    let frame = 0;

    const update = () => {
      const y = window.scrollY;
      const delta = y - lastY;
      setAtTop(y < 8);
      if (delta > 4) setDirection("down");
      else if (delta < -4) setDirection("up");

      const doc = document.documentElement;
      const max = doc.scrollHeight - doc.clientHeight;
      setProgress(max > 0 ? Math.min(1, Math.max(0, y / max)) : 0);

      lastY = y;
      frame = 0;
    };

    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  const floating = !atTop;
  const compact = floating && direction === "down";

  return (
    <>
      <div
        aria-hidden="true"
        className="msn-progress"
        style={{ transform: `scaleX(${progress})` }}
      />
      <nav
        aria-label="Primary navigation"
        className={`msn-nav${floating ? " is-floating" : ""}${compact ? " is-compact" : ""}`}
      >
        <div className="msn-shell">
          <Link aria-label="LA ESPERANZA home" className="msn-brand" href="/">
            {brand}
          </Link>

          <div className="msn-links">
            {links.map((link) => {
              const active =
                pathname !== null &&
                isLinkActive(link.href, pathname, genderParam);
              return (
                <Link
                  aria-current={active ? "page" : undefined}
                  href={link.href}
                  key={link.href}
                >
                  {link.label}
                </Link>
              );
            })}
          </div>

          <div className="msn-actions">
            <Link
              aria-current={pathname === "/checkout" ? "page" : undefined}
              aria-label={bagAriaLabel}
              className="msn-button msn-icon-button msn-bag-button"
              href="/checkout"
            >
              <ShoppingBag aria-hidden="true" />
              {visibleBagCount > 0 ? (
                <span aria-hidden="true" className="msn-bag-badge">
                  {bagBadgeLabel}
                </span>
              ) : null}
            </Link>

            <Link
              aria-current={pathname === "/sign-in" ? "page" : undefined}
              className="msn-button"
              href="/sign-in"
            >
              Sign in
            </Link>

            <Link
              aria-current={pathname === "/sign-up" ? "page" : undefined}
              className="msn-button msn-signup"
              href="/sign-up"
            >
              Sign up
            </Link>

            <Sheet onOpenChange={setMenuOpen} open={menuOpen}>
              <SheetTrigger asChild>
                <button
                  aria-label="Open navigation menu"
                  className="msn-button msn-icon-button msn-menu-button"
                  type="button"
                >
                  <Menu aria-hidden="true" />
                </button>
              </SheetTrigger>
              <SheetContent
                className="border-brand-rose-gold/45 bg-shop-brown text-brand-ivory"
                side="right"
              >
                <SheetHeader className="border-b border-brand-rose-gold/30 pr-14">
                  <SheetTitle className="flex items-center gap-2.5 font-serif text-lg tracking-[0.1em] uppercase text-brand-ivory">
                    <Image
                      alt=""
                      className="h-6 w-auto object-contain"
                      height={383}
                      src="/images/logo-mark.png"
                      width={400}
                    />
                    <span>ESPERANZA</span>
                  </SheetTitle>
                  <SheetDescription className="font-sans text-xs text-brand-ivory/75">
                    Fine inspired fragrances
                  </SheetDescription>
                </SheetHeader>

                <nav
                  aria-label="Mobile navigation"
                  className="flex flex-1 flex-col gap-1.5 px-4 py-2"
                >
                  {links.map((link) => {
                    const active =
                      pathname !== null &&
                      isLinkActive(link.href, pathname, genderParam);
                    return (
                      <Link
                        aria-current={active ? "page" : undefined}
                        className={`flex min-h-11 items-center justify-between rounded-xl border px-4 py-2.5 font-sans text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ivory ${
                          active
                            ? "border-brand-rose-gold bg-brand-rose-gold/18 text-brand-ivory"
                            : "border-transparent text-brand-ivory/80 hover:border-brand-rose-gold/35 hover:bg-brand-ivory/5 hover:text-brand-ivory"
                        }`}
                        href={link.href}
                        key={link.href}
                        onClick={() => setMenuOpen(false)}
                      >
                        <span>{link.label}</span>
                        {active ? (
                          <span
                            aria-hidden="true"
                            className="size-1.5 rounded-full bg-brand-rose-gold"
                          />
                        ) : null}
                      </Link>
                    );
                  })}

                  <Link
                    aria-current={pathname === "/checkout" ? "page" : undefined}
                    className={`flex min-h-11 items-center justify-between rounded-xl border px-4 py-2.5 font-sans text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ivory ${
                      pathname === "/checkout"
                        ? "border-brand-rose-gold bg-brand-rose-gold/18 text-brand-ivory"
                        : "border-transparent text-brand-ivory/80 hover:border-brand-rose-gold/35 hover:bg-brand-ivory/5 hover:text-brand-ivory"
                    }`}
                    href="/checkout"
                    onClick={() => setMenuOpen(false)}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <ShoppingBag aria-hidden="true" className="size-4" />
                      <span>Bag &amp; Checkout</span>
                    </span>
                    {visibleBagCount > 0 ? (
                      <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-brand-rose-gold px-1.5 py-0.5 text-[11px] font-bold text-brand-brown tabular-nums">
                        {bagBadgeLabel}
                      </span>
                    ) : null}
                  </Link>
                </nav>

                <div className="mt-auto grid grid-cols-2 gap-2 border-t border-brand-rose-gold/30 p-4">
                  <Link
                    aria-current={pathname === "/sign-in" ? "page" : undefined}
                    className="flex min-h-11 items-center justify-center rounded-xl border border-brand-rose-gold/45 bg-brand-ivory/8 px-3 py-2.5 font-sans text-sm font-semibold text-brand-ivory transition-colors hover:bg-brand-rose-gold/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ivory"
                    href="/sign-in"
                    onClick={() => setMenuOpen(false)}
                  >
                    Sign in
                  </Link>
                  <Link
                    aria-current={pathname === "/sign-up" ? "page" : undefined}
                    className="flex min-h-11 items-center justify-center rounded-xl border border-brand-rose-gold/65 bg-brand-rose-gold/22 px-3 py-2.5 font-sans text-sm font-semibold text-brand-ivory transition-colors hover:bg-brand-rose-gold/32 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ivory"
                    href="/sign-up"
                    onClick={() => setMenuOpen(false)}
                  >
                    Sign up
                  </Link>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </nav>
    </>
  );
}

function MorphingScrollNavbarWithRoute(
  props: Omit<MorphingScrollNavbarViewProps, "pathname" | "genderParam">,
) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const genderParam = searchParams.get("gender");

  return (
    <MorphingScrollNavbarView
      {...props}
      genderParam={genderParam}
      pathname={pathname}
    />
  );
}

export function MorphingScrollNavbar({
  brand,
  links = DEFAULT_LINKS,
}: MorphingScrollNavbarProps) {
  const resolvedBrand = brand ?? <DefaultBrand />;

  return (
    <Suspense
      fallback={
        <MorphingScrollNavbarView
          brand={resolvedBrand}
          genderParam={null}
          links={links}
          pathname={null}
        />
      }
    >
      <MorphingScrollNavbarWithRoute brand={resolvedBrand} links={links} />
    </Suspense>
  );
}

export default MorphingScrollNavbar;
