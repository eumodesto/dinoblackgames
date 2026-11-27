"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Headset, LayoutDashboard, LogOut, MessageCircle, Moon, ShoppingBag, Store, Sun, UserRound, type LucideIcon } from "lucide-react";
import "@fontsource-variable/manrope";
import "@/app/admin/admin-glass.css";

// Mesma estrutura visual do painel (gd-*): palco central, dock lateral no desktop e inferior no celular.
type NavItem = { href: string; label: string; short: string; icon: LucideIcon };
const NAV: NavItem[] = [
  { href: "/conta", label: "Visão geral", short: "Início", icon: LayoutDashboard },
  { href: "/conta/pedidos", label: "Meus pedidos", short: "Pedidos", icon: ShoppingBag },
  { href: "/conta/suporte", label: "Suporte", short: "Suporte", icon: Headset },
  { href: "/conta/dados", label: "Meus dados", short: "Dados", icon: UserRound },
];

const STORAGE_KEY = "dino-account-theme";

function isActive(pathname: string, href: string) {
  return href === "/conta" ? pathname === href : pathname.startsWith(href);
}

export function CustomerShell({ children, me, whatsapp }: { children: ReactNode; me: { name: string; email: string }; whatsapp: string | null }) {
  const pathname = usePathname() ?? "/conta";
  const router = useRouter();
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "dark" || saved === "light") setTheme(saved);
      else if (window.matchMedia("(prefers-color-scheme: dark)").matches) setTheme("dark");
    } catch { /* sem armazenamento: usa o tema padrão */ }
  }, []);

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignora */ }
  }

  async function logout() {
    setLeaving(true);
    await fetch("/api/account/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/minhaconta");
    router.refresh();
  }

  const current = [...NAV].reverse().find((item) => isActive(pathname, item.href));
  const themeLabel = theme === "light" ? "Usar tema escuro" : "Usar tema claro";
  const first = (me.name || me.email).split(/[\s@]/)[0];

  return (
    <div className="gd-app" data-theme={theme}>
      <div className="gd-surround">
        <header className="gd-top">
          <Link href="/conta" className="gd-brand" aria-label="DinoBlack Games — área do cliente">
            <Image src="/brand/logo.png" alt="" width={92} height={46} priority className="gd-logo-img" />
            <div className="gd-brand-text"><strong>Minha conta</strong><small>Área do cliente</small></div>
          </Link>
          {whatsapp ? (
            <a href={whatsapp} target="_blank" rel="noreferrer" className="gd-ask" aria-label="Falar com a loja pelo WhatsApp">
              <span className="gd-orb" aria-hidden="true" />
              <span className="gd-prompt">{current && current.href !== "/conta" ? `${current.label} · ` : `Olá, ${first} · `}precisa de ajuda? Fale com a loja</span>
              <MessageCircle aria-hidden="true" className="gd-ask-search" />
            </a>
          ) : (
            <Link href="/conta/suporte" className="gd-ask">
              <span className="gd-orb" aria-hidden="true" />
              <span className="gd-prompt">Olá, {first} · precisa de ajuda?</span>
              <Headset aria-hidden="true" className="gd-ask-search" />
            </Link>
          )}
          <div className="gd-top-actions">
            <button type="button" className="gd-icon-button" title={themeLabel} aria-label={themeLabel} onClick={toggleTheme}>
              {theme === "light" ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
            </button>
            <Link href="/" className="gd-icon-button" title="Voltar para a loja" aria-label="Voltar para a loja"><Store aria-hidden="true" /></Link>
            <button type="button" className="gd-icon-button" title="Sair" aria-label="Sair da conta" onClick={logout} disabled={leaving}><LogOut aria-hidden="true" /></button>
          </div>
        </header>

        <div className="gd-stage-wrap">
          <main className="gd-stage">
            <div className="gd-stage-scroll">{children}</div>
          </main>
          <div className="gd-dock-rail">
            <nav className="gd-dock gd-dock-side" aria-label="Área do cliente">
              {NAV.map(({ href, label, icon: Icon }) => (
                <Link key={href} href={href} aria-label={label} aria-current={isActive(pathname, href) ? "page" : undefined}>
                  <Icon aria-hidden="true" />
                  <span className="gd-dock-tip" aria-hidden="true">{label}</span>
                </Link>
              ))}
            </nav>
          </div>
          <nav className="gd-dock gd-dock-bottom" aria-label="Navegação da área do cliente">
            {NAV.map(({ href, label, short, icon: Icon }) => (
              <Link key={href} href={href} aria-label={label} aria-current={isActive(pathname, href) ? "page" : undefined}>
                <Icon aria-hidden="true" />
                <span className="gd-dock-text" aria-hidden="true">{label}</span>
                <span className="gd-dock-short" aria-hidden="true">{short}</span>
              </Link>
            ))}
          </nav>
        </div>
        <footer className="gd-footer"><span>DinoBlack Games e Informática</span></footer>
      </div>
    </div>
  );
}
