import type { NextConfig } from "next";
import bundleAnalyzer from "@next/bundle-analyzer";

// `npm run analyze` liga o relatório de tamanho dos pacotes (fase 5). Fora dele não muda nada no build.
const withBundleAnalyzer = bundleAnalyzer({ enabled: process.env.ANALYZE === "true", openAnalyzer: false });

const nextConfig: NextConfig = {
  // Pasta de build configurável: permite subir uma segunda instância (testes) sem pisar na .next do servidor principal.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Pacotes de servidor que carregam binários/wasm: não entram no bundle.
  serverExternalPackages: ["@electric-sql/pglite", "postgres"],
  // Inclui migrations/seed do monorepo no bundle das rotas de API (CHECKOUT_DB=local).
  outputFileTracingIncludes: {
    "/api/**/*": ["../supabase/migrations/**/*", "../supabase/seed.sql"],
  },
  images: {
    // AVIF primeiro (20% a 30% menor que WebP); quem não suporta recebe WebP.
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        // Imagens dos produtos (bucket público "produtos" do Supabase Storage)
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
  // Cabeçalhos de segurança em todas as respostas. A CSP aqui só trava o que não quebra scripts de terceiros
  // (Mercado Pago, Google, Meta, Clarity): objetos/plugins, troca da base dos links e o site dentro de frame
  // de outro domínio (clickjacking). A prévia de produto do painel abre em frame do próprio site: segue liberada.
  // Prévia do painel mudou de /produto/x?preview=1 para /produto/x/previa (a página pública agora é ISR e não lê a query).
  async redirects() {
    return [
      {
        source: "/produto/:slug",
        has: [{ type: "query", key: "preview", value: "1" }],
        destination: "/produto/:slug/previa",
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
          {
            key: "Content-Security-Policy",
            // upgrade-insecure-requests só em produção: no localhost (http) quebraria os arquivos do próprio servidor.
            value: `base-uri 'self'; object-src 'none'; frame-ancestors 'self'${process.env.NODE_ENV === "production" ? "; upgrade-insecure-requests" : ""}`,
          },
        ],
      },
    ];
  },
};

export default withBundleAnalyzer(nextConfig);
