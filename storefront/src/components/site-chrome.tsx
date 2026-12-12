"use client";

import { usePathname } from "next/navigation";

// O painel (/admin), o login (/admin-login) e a área do cliente (/conta e a prévia /previa-pedido) têm layout
// próprio, sem o cabeçalho e o rodapé da loja.
export function SiteChrome({
  header,
  footer,
  scripts,
  children,
}: {
  header: React.ReactNode;
  footer: React.ReactNode;
  /** Tags de medição: só carregam na loja, nunca no painel. */
  scripts?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  if (pathname.startsWith("/admin") || pathname === "/conta" || pathname.startsWith("/conta/") || pathname === "/previa-pedido") {
    return <main className="min-h-screen w-full">{children}</main>;
  }
  return (
    <div className="store-shell flex min-h-screen flex-col">
      {scripts}
      {header}
      <main className="w-full flex-grow pb-16 transition-colors duration-300 lg:pb-0">{children}</main>
      {footer}
    </div>
  );
}
