import type { LucideIcon } from "lucide-react";
import {
  Boxes,
  LayoutDashboard,
  MessageSquareQuote,
  Package,
  Receipt,
  ShoppingBag,
  Users,
} from "lucide-react";

export interface AdminNavItem {
  href: string;
  label: string;
  short: string;
  description: string;
  prompt: string;
  icon: LucideIcon;
}

export const ADMIN_NAV_ITEMS: readonly [AdminNavItem, ...AdminNavItem[]] = [
  {
    href: "/admin",
    label: "Dashboard",
    short: "Home",
    description:
      "Monthly sales, daily orders, COD due, and payments waiting for verification.",
    prompt: "Show me what needs attention today.",
    icon: LayoutDashboard,
  },
  {
    href: "/admin/orders",
    label: "Orders",
    short: "Orders",
    description:
      "Track storefront, social, and quick-sale orders, payments, and deliveries.",
    prompt: "Find orders waiting for payment review.",
    icon: ShoppingBag,
  },
  {
    href: "/admin/products",
    label: "Products",
    short: "Products",
    description: "Manage perfumes, 15 ml variants, pricing, and bundles.",
    prompt: "Browse perfume catalog and pricing.",
    icon: Package,
  },
  {
    href: "/admin/stock",
    label: "Stock",
    short: "Stock",
    description: "Monitor batch inventory, reserved stock, and low-stock alerts.",
    prompt: "Which variants are running low on stock?",
    icon: Boxes,
  },
  {
    href: "/admin/customers",
    label: "Customers",
    short: "Clients",
    description: "Review customer profiles, order history, and due balances.",
    prompt: "Look up customer order history.",
    icon: Users,
  },
  {
    href: "/admin/expenses",
    label: "Expenses",
    short: "Expenses",
    description: "Record business expenses, courier charges, and partner payouts.",
    prompt: "Review this month's shop expenses.",
    icon: Receipt,
  },
  {
    href: "/admin/reviews",
    label: "Reviews",
    short: "Reviews",
    description: "Manage storefront testimonials, publish status, and demo reviews.",
    prompt: "Review published testimonials and demo items.",
    icon: MessageSquareQuote,
  },
] as const;

export function findAdminNavItem(pathname: string): AdminNavItem {
  const exact = ADMIN_NAV_ITEMS.find((item) => item.href === pathname);
  if (exact) return exact;

  const nested = ADMIN_NAV_ITEMS.find(
    (item) => item.href !== "/admin" && pathname.startsWith(`${item.href}/`),
  );
  return nested ?? ADMIN_NAV_ITEMS[0];
}
