import { SocialPopup } from "@/components/shop/social-popup";
import { MorphingScrollNavbar } from "@/components/ui/morphing-scroll-navbar";
import type { ReactNode } from "react";

export default function ShopLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <div
      className="min-h-screen bg-shop-brown text-brand-ivory"
      style={{
        paddingBottom: "calc(84px + env(safe-area-inset-bottom))",
      }}
    >
      <MorphingScrollNavbar />
      {children}
      <SocialPopup />
    </div>
  );
}
