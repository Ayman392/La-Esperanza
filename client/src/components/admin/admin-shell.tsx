"use client";

import "@fontsource-variable/manrope";
import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import {
  Bell,
  ChevronRight,
  LogOut,
  Moon,
  Search,
  Sun,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { AdminOwner } from "@/lib/admin-auth";
import { ADMIN_NAV_ITEMS, findAdminNavItem } from "./admin-nav";
import "./admin-shell.css";

gsap.registerPlugin(useGSAP);

interface AdminShellProps {
  owner: AdminOwner;
  children: ReactNode;
}

function Dock({
  activeHref,
  side = false,
}: {
  activeHref: string;
  side?: boolean;
}) {
  const navRef = useRef<HTMLElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const container = navRef.current;
    const indicator = markerRef.current;
    if (!container || !indicator) return;

    const adjust = () => {
      const current = container.querySelector<HTMLElement>(
        '[aria-current="page"]',
      );
      if (!current) return;
      indicator.style.width = `${current.offsetWidth}px`;
      indicator.style.height = `${current.offsetHeight}px`;
      indicator.style.transform = `translate(${current.offsetLeft}px, ${current.offsetTop}px)`;
      indicator.dataset.ready = "true";
    };

    const observer = new ResizeObserver(adjust);
    observer.observe(container);
    container.querySelectorAll("a").forEach((link) => observer.observe(link));
    adjust();

    return () => observer.disconnect();
  }, [activeHref]);

  return (
    <nav
      aria-label={side ? "Workspace shortcuts" : "Workspace views"}
      className={side ? "gd-dock gd-dock-side" : "gd-dock gd-dock-bottom"}
      ref={navRef}
    >
      <span aria-hidden="true" className="gd-dock-indicator" ref={markerRef} />
      {ADMIN_NAV_ITEMS.map(({ href, label, short, icon: Icon }) => (
        <Link
          aria-current={activeHref === href ? "page" : undefined}
          aria-label={label}
          href={href}
          key={href}
        >
          <Icon aria-hidden="true" />
          <span aria-hidden="true" className="gd-dock-text">
            {label}
          </span>
          <span aria-hidden="true" className="gd-dock-short">
            {short}
          </span>
          {side ? (
            <span aria-hidden="true" className="gd-dock-tip">
              {label}
            </span>
          ) : null}
        </Link>
      ))}
    </nav>
  );
}

function GlassDialog({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const labelId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) {
      dialog.showModal();
    }
    dialog.querySelector("input")?.focus();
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
      onClose={close}
      ref={dialogRef}
    >
      <section className="gd-dialog-inner">
        <header>
          <h2 id={labelId}>{title}</h2>
          <button
            aria-label="Close dialog"
            className="gd-icon-button"
            onClick={() => dialogRef.current?.close()}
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

function QuickActionsDialog({
  onSelect,
  close,
}: {
  onSelect: (href: string) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const results = ADMIN_NAV_ITEMS.filter((item) =>
    terms.every((term) =>
      `${item.label} ${item.description} ${item.prompt} ${item.href}`
        .toLowerCase()
        .includes(term),
    ),
  );

  return (
    <GlassDialog close={close} title="Search LA ESPERANZA">
      <label className="gd-search gd-command-input">
        <Search aria-hidden="true" />
        <input
          aria-label="Find an admin page"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Find an admin page"
          type="search"
          value={query}
        />
      </label>
      <div className="gd-quick-list">
        {results.map(({ href, label, description, icon: Icon }) => (
          <button
            key={href}
            onClick={() => {
              close();
              onSelect(href);
            }}
            type="button"
          >
            <Icon aria-hidden="true" />
            <div>
              <strong>{label}</strong>
              <small>{description}</small>
            </div>
            <ChevronRight aria-hidden="true" />
          </button>
        ))}
        {results.length === 0 ? (
          <p className="gd-empty" role="status">
            No matching pages.
          </p>
        ) : null}
      </div>
    </GlassDialog>
  );
}

type ModalKind = "search" | "notifications" | null;

export default function AdminShell({ owner, children }: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const currentNav = findAdminNavItem(pathname);

  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [modal, setModal] = useState<ModalKind>(null);
  const [signingOut, setSigningOut] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  // Sync sliding session refresh on browser mount through the /api proxy so any
  // refreshed Set-Cookie from Better Auth is delivered directly to the browser.
  useEffect(() => {
    void fetch("/api/admin/me", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    scrollAreaRef.current?.scrollTo({ top: 0 });
  }, [pathname]);

  // Entrance animation for secondary pages (Dashboard runs its own full timeline
  // with counters, bar growth, and period transitions).
  useGSAP(
    () => {
      if (pathname === "/admin") return;
      const layer = contentRef.current;
      if (!layer) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return;
      }

      gsap.set(layer, { clearProps: "opacity,filter" });
      const timeline = gsap.timeline({ defaults: { ease: "power3.out" } });
      timeline.fromTo(
        layer,
        { opacity: 0.55, filter: "blur(5px)" },
        {
          opacity: 1,
          filter: "blur(0px)",
          clearProps: "opacity,filter",
          duration: 0.32,
        },
        0,
      );
      const cards = layer.querySelectorAll("[data-gd-enter]");
      if (cards.length > 0) {
        timeline.from(
          cards,
          {
            y: 18,
            opacity: 0,
            stagger: 0.045,
            duration: 0.5,
            clearProps: "transform,opacity",
          },
          0.035,
        );
      }
    },
    { scope: contentRef, dependencies: [pathname], revertOnUpdate: true },
  );

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch("/api/auth/sign-out", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });
    } finally {
      router.replace("/admin/login");
    }
  };

  return (
    <div
      className="gd-app"
      data-theme={theme}
      ref={rootRef}
      style={{ "--gd-panel-frost": "12px" } as CSSProperties}
    >
      <div className="gd-surround">
        <header className="gd-top">
          <Link className="gd-brand" href="/admin">
            <span aria-hidden="true" className="gd-logo">
              <svg fill="none" viewBox="0 0 28 28">
                <path
                  d="M7 7h3.2v11.5h8.2V21H7V7Z"
                  fill="currentColor"
                />
                <path
                  d="M14.2 7h7.3v2.5h-4.5v2.8h4v2.4h-4v2.6h4.7v2.4h-7.5V7Z"
                  fill="currentColor"
                  opacity="0.88"
                />
              </svg>
            </span>
            <div>
              <strong>LA ESPERANZA</strong>
              <small>
                <span className="gd-brand-sub-desktop">Workspace</span>
                <span className="gd-brand-sub-mobile">{owner.name}</span>
              </small>
            </div>
          </Link>

          <button
            aria-label="Search LA ESPERANZA admin pages"
            className="gd-ask"
            onClick={() => setModal("search")}
            type="button"
          >
            <span aria-hidden="true" className="gd-orb" />
            <span className="gd-prompt" key={pathname}>
              {currentNav.prompt}
            </span>
            <Search aria-hidden="true" className="gd-ask-search" />
          </button>

          <div className="gd-top-actions">
            <span className="gd-owner-badge" title={owner.name}>
              {owner.name}
            </span>

            <button
              aria-label={
                theme === "light"
                  ? "Switch to dark theme"
                  : "Switch to light theme"
              }
              className="gd-icon-button"
              onClick={() => setTheme(theme === "light" ? "dark" : "light")}
              title={
                theme === "light"
                  ? "Switch to dark theme"
                  : "Switch to light theme"
              }
              type="button"
            >
              {theme === "light" ? (
                <Moon aria-hidden="true" />
              ) : (
                <Sun aria-hidden="true" />
              )}
            </button>

            <button
              aria-label="Notifications"
              className="gd-icon-button gd-notices"
              onClick={() => setModal("notifications")}
              title="Notifications"
              type="button"
            >
              <Bell aria-hidden="true" />
            </button>

            <button
              aria-label={signingOut ? "Signing out" : "Sign out"}
              className="gd-signout-button"
              disabled={signingOut}
              onClick={handleSignOut}
              title="Sign out"
              type="button"
            >
              <LogOut aria-hidden="true" />
              <span className="gd-signout-label">
                {signingOut ? "Signing out…" : "Sign out"}
              </span>
            </button>
          </div>
        </header>

        <div className="gd-stage-wrap">
          <Dock activeHref={currentNav.href} side />
          <main className="gd-stage">
            <div className="gd-stage-scroll" ref={scrollAreaRef}>
              <div className="gd-content" key={pathname} ref={contentRef}>
                {children}
              </div>
            </div>
          </main>
          <Dock activeHref={currentNav.href} />
        </div>

        <footer className="gd-footer">
          <span>Sample data</span>
        </footer>
      </div>

      {modal === "search" ? (
        <QuickActionsDialog
          close={() => setModal(null)}
          onSelect={(href) => router.push(href)}
        />
      ) : null}

      {modal === "notifications" ? (
        <GlassDialog close={() => setModal(null)} title="Notifications">
          <p className="gd-empty" role="status">
            No notifications yet. Order, payment, and low-stock alerts will
            appear here once live data is connected.
          </p>
        </GlassDialog>
      ) : null}
    </div>
  );
}
