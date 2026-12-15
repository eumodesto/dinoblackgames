import type { Metadata, Viewport } from "next";
import { CartProvider } from "@/components/cart-provider";
import { ThemeProvider } from "@/components/theme-provider";
import { SiteHeader } from "@/components/header/SiteHeader";
import { SiteFooter } from "@/components/footer/SiteFooter";
import { SiteChrome } from "@/components/site-chrome";
import { Suspense } from "react";
import { CouponLinkCapture } from "@/components/CouponLinkCapture";
import { AnalyticsTracker } from "@/components/AnalyticsTracker";
import { MobileZoomLock } from "@/components/MobileZoomLock";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { TrackingScripts } from "@/components/TrackingScripts";
import { getPublicTracking } from "@/lib/server/tracking-settings";
import "./globals.css";
import { StoreCategoriesProvider, type StoreCategory } from "@/components/header/useStoreCategories";
import { getStoreCategories } from "@/lib/server/storefront-data";

export const metadata: Metadata = {
  title: "DinoBlack Games e Informática",
  description:
    "Loja DinoBlack — Consoles, PC Gamer, Retro e Notebooks. Novos e seminovos.",
  icons: {
    icon: "/icon.svg",
    shortcut: "/icon.svg",
  },
};

// Trava o zoom por pinça e por toque duplo no celular; a página não é ampliada nem deslocada.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  minimumScale: 1,
  maximumScale: 1,
  userScalable: false,
};

/** Categorias do cabeçalho, do cache do catálogo. Falhou: lista vazia e o cabeçalho busca sozinho no navegador. */
async function loadHeaderCategories(): Promise<StoreCategory[]> {
  try {
    const list = await getStoreCategories();
    return list.map((c) => ({ id: c.id, name: c.name, slug: c.slug, href: c.href, parentId: c.parentId }));
  } catch {
    return [];
  }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [tracking, categories] = await Promise.all([getPublicTracking(), loadHeaderCategories()]);
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem("dinoblack-theme-v2");if(t!=="dark"){t="light"}document.documentElement.classList.toggle("dark",t==="dark")}catch(e){}})();`,
          }}
        />
      </head>
      <body
        className="min-h-screen bg-[#f1f3f6] antialiased dark:bg-[#050507]"
        suppressHydrationWarning
      >
        <ThemeProvider>
          <CartProvider>
            <StoreCategoriesProvider items={categories}>
              <SiteChrome header={<SiteHeader />} footer={<SiteFooter />} scripts={<TrackingScripts config={tracking} />}>
                {children}
              </SiteChrome>
            </StoreCategoriesProvider>
            <MobileZoomLock />
            <CouponLinkCapture />
            <Suspense fallback={null}><AnalyticsTracker /></Suspense>
          </CartProvider>
          {/* Core Web Vitals de visitantes reais (fase 5). Só envia dados no deploy da Vercel com Speed Insights ligado. */}
          <SpeedInsights />
        </ThemeProvider>
      </body>
    </html>
  );
}
