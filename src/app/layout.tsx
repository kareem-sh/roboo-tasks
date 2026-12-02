import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/500.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "@fontsource/ibm-plex-sans-arabic/700.css";
import "@fontsource-variable/inter";
import "./globals.css";

export const metadata: Metadata = {
  title: "Roboo — مساحة عمل الفريق",
  description: "مساحة واحدة لإدارة المهام والمشاريع والتقويم لفريق Roboo.",
  icons: { icon: "/roboo-mark.svg" },
};
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="ar" dir="rtl" suppressHydrationWarning><body>{children}</body></html>;
}
