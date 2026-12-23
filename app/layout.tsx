import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { env } from "@/lib/env";
import "./globals.css";

// Same typefaces as the Phase 1 website and client workspace.
const body = Inter({ variable: "--font-body", subsets: ["latin"], display: "swap" });
const display = Plus_Jakarta_Sans({
  variable: "--font-display-face",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: env.appName, template: `%s | ${env.appName}` },
  description: "RingFlow platform administration.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#1B274A",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${body.variable} ${display.variable} h-full`}>
      {/* Browser extensions often add attributes to <body> before React loads. */}
      <body suppressHydrationWarning className="flex min-h-full flex-col bg-canvas text-navy">
        {children}
      </body>
    </html>
  );
}
