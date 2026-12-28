import { ShopBagProvider } from "@/components/shop/shop-bag-provider";
import { SocialPopup } from "@/components/shop/social-popup";
import { MorphingScrollNavbar } from "@/components/ui/morphing-scroll-navbar";
import type { ReactNode } from "react";

export default function ShopLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <ShopBagProvider>
      <div
        className="relative isolate min-h-dvh bg-shop-brown text-brand-ivory"
        style={{
          paddingBottom: "calc(84px + env(safe-area-inset-bottom))",
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 -z-10 bg-shop-brown"
        />
        <MorphingScrollNavbar />
        {children}
        <SocialPopup />
      </div>
    </ShopBagProvider>
  );
}
