import type { Metadata } from "next";
import { Inter, Inter_Tight } from "next/font/google";
import "./globals.css";
import { themeScript } from "@/lib/theme";
import { brand } from "@/lib/brand";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
// Al Jindi Advisory's website uses Inter Tight; each brand gets its own typeface under the same variable.
const interTight = Inter_Tight({ variable: "--font-inter", subsets: ["latin"] });
const font = brand.key === "aljindi" ? interTight : inter;

export const metadata: Metadata = {
  title: { default: brand.appName, template: `%s · ${brand.appName}` },
  icons: { icon: brand.key === "tpm" ? "/icon.png" : `/brand/${brand.key}-icon.svg` },
  description: brand.description,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme="dark" data-brand={brand.key} suppressHydrationWarning className={`${font.variable} h-full antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
