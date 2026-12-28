"use client";

import { useState, type ReactNode } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

interface SocialItem {
  id: string;
  label: string;
  tooltip: string;
  href: string;
  icon: ReactNode;
}

function sanitizeHttpsUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function ChatTriggerIcon() {
  return (
    <svg aria-hidden="true" className="size-5" fill="none" viewBox="0 0 24 24">
      <path
        d="M12 3.5c-4.97 0-9 3.63-9 8.1 0 2.02.83 3.86 2.18 5.28-.2 1.38-.78 2.6-1.48 3.43a.5.5 0 0 0 .42.82c1.82-.14 3.48-.68 4.65-1.36A9.8 9.8 0 0 0 12 19.7c4.97 0 9-3.63 9-8.1s-4.03-8.1-9-8.1Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.75"
      />
      <circle cx="8.75" cy="11.6" fill="currentColor" r="1" />
      <circle cx="12" cy="11.6" fill="currentColor" r="1" />
      <circle cx="15.25" cy="11.6" fill="currentColor" r="1" />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24">
      <path
        d="M12 2.5a9.45 9.45 0 0 0-8.18 14.18L2.6 21.4l4.86-1.2A9.47 9.47 0 1 0 12 2.5Zm0 17.28a7.8 7.8 0 0 1-3.98-1.09l-.29-.17-2.88.71.77-2.81-.19-.29A7.82 7.82 0 1 1 12 19.78Zm4.29-5.85c-.24-.12-1.39-.69-1.6-.77-.22-.08-.37-.12-.53.12-.16.24-.61.77-.75.93-.14.16-.27.18-.51.06-.24-.12-1-.37-1.9-1.17-.7-.63-1.18-1.4-1.32-1.64-.14-.24-.01-.36.1-.48.11-.11.24-.27.35-.41.12-.14.16-.24.24-.4.08-.16.04-.3-.02-.42-.06-.12-.53-1.28-.73-1.75-.19-.46-.39-.4-.53-.41h-.45c-.16 0-.41.06-.63.3-.22.24-.83.81-.83 1.98 0 1.16.85 2.29.97 2.45.12.16 1.67 2.55 4.05 3.57.57.24 1.01.39 1.35.5.57.18 1.09.16 1.5.09.46-.07 1.39-.57 1.59-1.12.2-.55.2-1.02.14-1.12-.06-.1-.22-.16-.45-.28Z"
        fill="currentColor"
      />
    </svg>
  );
}

function MessengerIcon() {
  return (
    <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24">
      <path
        d="M12 2.5C6.64 2.5 2.5 6.42 2.5 11.7c0 2.76 1.13 5.22 2.97 6.92.15.14.25.34.25.55l.05 1.72a.76.76 0 0 0 1.07.67l1.92-.85c.16-.07.35-.09.52-.04.86.24 1.77.36 2.72.36 5.36 0 9.5-3.92 9.5-9.2C21.5 6.42 17.36 2.5 12 2.5Zm5.71 7.12-2.79 4.43a1.42 1.42 0 0 1-2.06.38l-2.22-1.67a.57.57 0 0 0-.69 0l-3 2.28c-.4.3-.92-.18-.65-.6l2.79-4.43a1.42 1.42 0 0 1 2.06-.38l2.22 1.67a.57.57 0 0 0 .69 0l3-2.28c.4-.3.92.18.65.6Z"
        fill="currentColor"
      />
    </svg>
  );
}

function FacebookIcon() {
  return (
    <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24">
      <path
        d="M13.5 21.2v-8.1h2.72l.41-3.16H13.5V7.92c0-.91.25-1.54 1.56-1.54h1.67V3.56c-.29-.04-1.28-.12-2.43-.12-2.4 0-4.05 1.47-4.05 4.16v2.34H7.53v3.16h2.72v8.1h3.25Z"
        fill="currentColor"
      />
    </svg>
  );
}

function InstagramIcon() {
  return (
    <svg aria-hidden="true" className="size-5" fill="none" viewBox="0 0 24 24">
      <rect
        height="17"
        rx="5"
        stroke="currentColor"
        strokeWidth="1.8"
        width="17"
        x="3.5"
        y="3.5"
      />
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="17.2" cy="6.8" fill="currentColor" r="1.15" />
    </svg>
  );
}

export function SocialPopup() {
  const [open, setOpen] = useState(false);

  const items: SocialItem[] = [];
  const whatsapp = sanitizeHttpsUrl(process.env.NEXT_PUBLIC_WHATSAPP_URL);
  const messenger = sanitizeHttpsUrl(process.env.NEXT_PUBLIC_MESSENGER_URL);
  const facebook = sanitizeHttpsUrl(process.env.NEXT_PUBLIC_FACEBOOK_URL);
  const instagram = sanitizeHttpsUrl(process.env.NEXT_PUBLIC_INSTAGRAM_URL);

  if (whatsapp) {
    items.push({
      id: "whatsapp",
      label: "Chat on WhatsApp (opens in a new tab)",
      tooltip: "WhatsApp",
      href: whatsapp,
      icon: <WhatsAppIcon />,
    });
  }
  if (messenger) {
    items.push({
      id: "messenger",
      label: "Chat on Messenger (opens in a new tab)",
      tooltip: "Messenger",
      href: messenger,
      icon: <MessengerIcon />,
    });
  }
  if (facebook) {
    items.push({
      id: "facebook",
      label: "Visit Facebook (opens in a new tab)",
      tooltip: "Facebook",
      href: facebook,
      icon: <FacebookIcon />,
    });
  }
  if (instagram) {
    items.push({
      id: "instagram",
      label: "Visit Instagram (opens in a new tab)",
      tooltip: "Instagram",
      href: instagram,
      icon: <InstagramIcon />,
    });
  }

  if (items.length === 0) {
    return null;
  }

  return (
    <div
      className="fixed z-[95]"
      style={{
        bottom: "calc(18px + env(safe-area-inset-bottom))",
        right: "calc(18px + env(safe-area-inset-right))",
      }}
    >
      <Popover onOpenChange={setOpen} open={open}>
        <PopoverTrigger asChild>
          <button
            aria-label="Open social and chat links"
            className="inline-flex size-12 items-center justify-center rounded-full border border-brand-rose-gold/55 bg-shop-brown/90 text-brand-ivory shadow-[0_12px_30px_-10px_rgba(0,0,0,0.8)] backdrop-blur-md transition-transform duration-200 hover:-translate-y-0.5 hover:border-brand-rose-gold hover:bg-brand-rose-gold/20 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand-ivory motion-reduce:transition-none"
            title="Connect with us"
            type="button"
          >
            <ChatTriggerIcon />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="w-auto border-brand-rose-gold/50 bg-shop-brown/95 text-brand-ivory backdrop-blur-md"
          side="top"
          sideOffset={12}
        >
          <div
            aria-label="Social links"
            className="flex items-center gap-2"
            role="group"
          >
            {items.map((item) => (
              <a
                aria-label={item.label}
                className="inline-flex size-11 items-center justify-center rounded-xl border border-brand-rose-gold/40 bg-brand-ivory/6 text-brand-ivory transition-colors hover:border-brand-rose-gold hover:bg-brand-rose-gold/22 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ivory motion-reduce:transition-none"
                href={item.href}
                key={item.id}
                onClick={() => setOpen(false)}
                rel="noopener noreferrer"
                target="_blank"
                title={item.tooltip}
              >
                {item.icon}
              </a>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

export default SocialPopup;
