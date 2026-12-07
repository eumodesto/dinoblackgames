"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Box, ChevronRight, Images, Layers, LayoutDashboard, LogOut, Moon, Search, Settings, ShoppingBag, Store, Sun, Tag, Ticket, UserRound, Users, X, type LucideIcon } from "lucide-react";
import "@fontsource-variable/manrope";
import "@/app/admin/admin-glass.css";
import { GROUPS } from "./AdminSidebar";
import { canAccess, type Access } from "@/lib/admin-permissions";

// Atalhos principais do dock. O menu completo (todas as seções) abre pela busca da barra superior.
// Item com `children` é um grupo: o ícone leva ao primeiro subitem permitido e, na barra lateral, abre o submenu.
type DockItem = { href: string; label: string; short: string; icon: LucideIcon; children?: { href: string; label: string; icon?: LucideIcon }[] };
const DOCK: DockItem[] = [
  { href: "/admin", label: "Dashboard", short: "Início", icon: LayoutDashboard },
  { href: "/admin/pedidos", label: "Pedidos", short: "Pedidos", icon: ShoppingBag },
  {
    href: "/admin/produtos", label: "Produtos", short: "Produtos", icon: Box, children: [
      { href: "/admin/produtos", label: "Produtos", icon: Box }, { href: "/admin/variacoes", label: "Modelos de variação", icon: Layers },
      { href: "/admin/categorias", label: "Categorias", icon: Tag }, { href: "/admin/cupons", label: "Cupons", icon: Ticket },
    ],
  },
  { href: "/admin/galeria", label: "Galeria", short: "Galeria", icon: Images },
  { href: "/admin/usuarios", label: "Usuários", short: "Usuários", icon: Users, children: [{ href: "/admin/usuarios", label: "Equipe do painel" }, { href: "/admin/clientes", label: "Clientes" }, { href: "/admin/leads", label: "Leads" }] },
  { href: "/admin/configuracoes", label: "Configurações", short: "Config.", icon: Settings },
];

/** Subitens que o perfil pode abrir; destino do ícone; se algum está aberto. Sem permissão em nada, o item some. */
function dockEntries(access: Access, pathname: string) {
  return DOCK.flatMap((item) => {
    const children = (item.children ?? []).filter((c) => canAccess(access, c.href));
    if (item.children ? children.length === 0 : !canAccess(access, item.href)) return [];
    const href = item.children ? children[0].href : item.href;
    const active = item.children ? children.some((c) => isActive(pathname, c.href)) : isActive(pathname, item.href);
    return [{ ...item, href, active, children }];
  });
}

const STORAGE_KEY = "dino-admin-theme";

function isActive(pathname: string, href: string) {
  return href === "/admin" ? pathname === href : pathname.startsWith(href);
}

// Barra lateral de ícones (desktop): atalhos principais, com dica ao passar o mouse.
function SideDock({ pathname, access }: { pathname: string; access: Access }) {
  return (
    <nav className="gd-dock gd-dock-side" aria-label="Atalhos do admin">
      {dockEntries(access, pathname).map(({ href, label, icon: Icon, active, children }) => children.length > 1 ? (
        <div key={label} className="gd-dock-group">
          <Link href={href} aria-label={label} aria-current={active ? "page" : undefined} aria-haspopup="true">
            <Icon aria-hidden="true" />
          </Link>
          <div className="gd-dock-sub" role="group" aria-label={label}>
            {children.map(({ href: to, label: name, icon: SubIcon }) => (
              <Link key={to} href={to} aria-current={isActive(pathname, to) ? "page" : undefined}>
                {SubIcon && <SubIcon aria-hidden="true" />}{name}
              </Link>
            ))}
          </div>
        </div>
      ) : (
        <Link key={href} href={href} aria-label={label} aria-current={active ? "page" : undefined}>
          <Icon aria-hidden="true" />
          <span className="gd-dock-tip" aria-hidden="true">{label}</span>
        </Link>
      ))}
      {/* Espaço para ações da página atual (ex.: "Ver prévia" na edição de produto), preenchido por portal. */}
      <div id="admin-dock-slot" className="gd-dock-slot" />
    </nav>
  );
}

// Dock inferior: no celular desliza com o dedo; no desktop também rola com a roda do mouse e arrasta com o mouse.
function Dock({ pathname, access }: { pathname: string; access: Access }) {
  const nav = useRef<HTMLElement>(null);
  const drag = useRef({ active: false, moved: false, startX: 0, startScroll: 0 });

  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    // Roda do mouse (vertical) vira rolagem horizontal quando o dock tem o que rolar.
    const onWheel = (event: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      el.scrollLeft += event.deltaY;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Mantém o item atual visível ao trocar de página. Rola só a barra, na horizontal: scrollIntoView também
  // rolava a página até a barra (no computador ela fica no fim da página), e toda tela abria lá embaixo.
  useEffect(() => {
    const bar = nav.current;
    const item = bar?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!bar || !item) return;
    const b = bar.getBoundingClientRect(), i = item.getBoundingClientRect();
    const left = bar.scrollLeft + (i.left - b.left) - (bar.clientWidth - i.width) / 2;
    bar.scrollTo({ left: Math.max(0, left) });
  }, [pathname]);

  function onPointerDown(event: React.PointerEvent<HTMLElement>) {
    if (event.pointerType !== "mouse" || event.button !== 0 || !nav.current) return;
    drag.current = { active: true, moved: false, startX: event.clientX, startScroll: nav.current.scrollLeft };
  }
  function onPointerMove(event: React.PointerEvent<HTMLElement>) {
    const state = drag.current;
    if (!state.active || !nav.current) return;
    const dx = event.clientX - state.startX;
    if (!state.moved && Math.abs(dx) > 5) {
      state.moved = true;
      nav.current.setPointerCapture(event.pointerId);
      nav.current.dataset.dragging = "true";
    }
    if (state.moved) nav.current.scrollLeft = state.startScroll - dx;
  }
  function endDrag(event: React.PointerEvent<HTMLElement>) {
    const el = nav.current;
    if (el && drag.current.moved) {
      el.releasePointerCapture?.(event.pointerId);
      delete el.dataset.dragging;
    }
    drag.current.active = false;
  }

  return (
    <nav ref={nav} className="gd-dock gd-dock-bottom" aria-label="Navegação do admin"
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}
      // Depois de arrastar, o clique que o navegador gera ao soltar não deve abrir um link.
      onClickCapture={(event) => { if (drag.current.moved) { event.preventDefault(); event.stopPropagation(); drag.current.moved = false; } }}>
      {dockEntries(access, pathname).map(({ href, label, short, icon: Icon, active }) => (
        <Link key={label} href={href} aria-label={label} draggable={false} aria-current={active ? "page" : undefined}>
          <Icon aria-hidden="true" />
          <span className="gd-dock-text" aria-hidden="true">{label}</span>
          <span className="gd-dock-short" aria-hidden="true">{short}</span>
        </Link>
      ))}
    </nav>
  );
}

type Anchor = { top: number; left: number; width: number };
type QuickProduct = { id: string; name: string; sku: string; status: string; image: string | null };
const STATUS_LABEL: Record<string, string> = { draft: "Rascunho", scheduled: "Agendado", archived: "Arquivado" };

// Abre o menu "Ir para" logo abaixo da barra de busca (mesma largura), como um menu suspenso.
function QuickNav({ close, anchor, access }: { close: () => void; anchor: () => Anchor; access: Access }) {
  const ref = useRef<HTMLDialogElement>(null);
  const label = useId();
  const [query, setQuery] = useState("");
  const [pos, setPos] = useState<Anchor>(anchor);
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);

  useEffect(() => {
    ref.current?.showModal();
    ref.current?.querySelector("input")?.focus();
    const reposition = () => setPos(anchor());
    window.addEventListener("resize", reposition);
    return () => window.removeEventListener("resize", reposition);
  }, [anchor]);

  // Produtos pelo nome ou SKU (quem pode abrir Produtos): busca no servidor com uma pausa curta entre teclas.
  const canProducts = canAccess(access, "/admin/produtos");
  const [products, setProducts] = useState<QuickProduct[]>([]);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const q = query.trim();
    if (!canProducts || q.length < 2) { setProducts([]); setSearching(false); return; }
    const ctrl = new AbortController();
    setSearching(true);
    const t = window.setTimeout(() => {
      fetch(`/api/admin/products/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { products: [] }))
        .then((data) => { setProducts(data.products ?? []); setSearching(false); })
        .catch(() => { if (!ctrl.signal.aborted) { setProducts([]); setSearching(false); } });
    }, 220);
    return () => { window.clearTimeout(t); ctrl.abort(); };
  }, [query, canProducts]);

  const groups = GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => canAccess(access, item.href) && terms.every((term) => `${group.label} ${item.label}`.toLowerCase().includes(term))),
  })).filter((group) => group.items.length > 0);

  return (
    <dialog className="gd-dialog gd-dialog-drop" ref={ref} aria-labelledby={label} onClose={close}
      style={{ top: pos.top, left: pos.left, width: pos.width, maxHeight: `calc(100svh - ${pos.top}px - 16px)` }}
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <section className="gd-dialog-inner">
        <header>
          <h2 id={label}>Ir para</h2>
          <button type="button" className="gd-icon-button" aria-label="Fechar" onClick={() => ref.current?.close()}><X aria-hidden="true" /></button>
        </header>
        <label className="gd-search"><Search aria-hidden="true" />
          <input type="search" aria-label="Buscar seção ou produto do admin" placeholder={canProducts ? "Buscar seções ou produtos (nome ou SKU)…" : "Buscar pedidos, produtos, integrações…"} value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <div className="gd-quick-list">
          {groups.map((group) => (
            <div key={group.label}>
              <p className="gd-dialog-group">{group.label}</p>
              {group.items.map((item) => (
                <Link key={item.href} href={item.href} onClick={() => ref.current?.close()}>
                  <div style={{ flex: 1 }}><strong>{item.label}</strong></div><ChevronRight aria-hidden="true" />
                </Link>
              ))}
            </div>
          ))}
          {products.length > 0 && (
            <div>
              <p className="gd-dialog-group">Produtos</p>
              {products.map((p) => (
                <Link key={p.id} href={`/admin/produtos/${p.id}`} onClick={() => ref.current?.close()} className="gd-quick-product">
                  {p.image
                    // eslint-disable-next-line @next/next/no-img-element -- miniatura do painel
                    ? <img src={p.image} alt="" loading="lazy" />
                    : <span className="gd-quick-thumb" aria-hidden="true"><Box /></span>}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <strong className="gd-quick-name">{p.name}</strong>
                    <small>{p.sku}{p.status !== "published" ? ` · ${STATUS_LABEL[p.status] ?? p.status}` : ""}</small>
                  </div>
                  <ChevronRight aria-hidden="true" />
                </Link>
              ))}
            </div>
          )}
          {searching && products.length === 0 && <p className="gd-empty" role="status">Buscando produtos…</p>}
          {!searching && groups.length === 0 && products.length === 0 && (
            <p className="gd-empty" role="status">{canProducts && query.trim().length >= 2 ? "Nenhuma seção ou produto encontrado." : "Nenhuma seção encontrada."}</p>
          )}
        </div>
      </section>
    </dialog>
  );
}

export function AdminShell({ children, access, me }: { children: ReactNode; access: Access; me: { name: string; staff: boolean } }) {
  const pathname = usePathname();
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [search, setSearch] = useState(false);
  const askRef = useRef<HTMLButtonElement>(null);
  const searchAnchor = useCallback((): Anchor => {
    const rect = askRef.current?.getBoundingClientRect();
    if (!rect) return { top: 80, left: 16, width: 400 };
    const width = Math.min(Math.max(rect.width, 360), window.innerWidth - 24);
    return { top: rect.bottom + 8, left: Math.max(12, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 12)), width };
  }, []);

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

  const current = DOCK.flatMap((item) => item.children ?? [item]).reverse().find((item) => isActive(pathname, item.href));
  const themeLabel = theme === "light" ? "Usar tema escuro" : "Usar tema claro";

  return (
    <div className="gd-app" data-theme={theme}>
      <div className="gd-surround">
        <header className="gd-top">
          <Link href="/admin" className="gd-brand" aria-label="DinoBlack Games — painel administrativo">
            <Image src="/brand/logo.png" alt="" width={92} height={46} priority className="gd-logo-img" />
            <div className="gd-brand-text"><strong>Painel</strong><small>Administrativo</small></div>
          </Link>
          <button type="button" ref={askRef} className="gd-ask" aria-label="Buscar seção do admin" onClick={() => setSearch(true)}>
            <span className="gd-orb" aria-hidden="true" />
            <span className="gd-prompt">{current ? `${current.label} · ir para…` : "Ir para uma seção…"}</span>
            <Search aria-hidden="true" className="gd-ask-search" />
          </button>
          <div className="gd-top-actions">
            <button type="button" className="gd-icon-button" title={themeLabel} aria-label={themeLabel} onClick={toggleTheme}>
              {theme === "light" ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
            </button>
            {me.staff && <Link href="/admin/minha-conta" className="gd-icon-button" title={`Minha conta · ${me.name}`} aria-label={`Minha conta: ${me.name}`}><UserRound aria-hidden="true" /></Link>}
            <Link href="/" className="gd-icon-button" title="Abrir a loja" aria-label="Abrir a loja"><Store aria-hidden="true" /></Link>
            <form method="post" action="/api/admin/logout" style={{ display: "contents" }}>
              <button type="submit" className="gd-icon-button" title="Sair" aria-label="Sair"><LogOut aria-hidden="true" /></button>
            </form>
          </div>
        </header>

        <div className="gd-stage-wrap">
          <main className="gd-stage">
            <div className="gd-stage-scroll">{children}</div>
          </main>
          {/* Trilho da altura do palco: a barra lateral gruda na mesma posição da tela ao rolar a página. */}
          <div className="gd-dock-rail"><SideDock pathname={pathname} access={access} /></div>
          <Dock pathname={pathname} access={access} />
        </div>
        <footer className="gd-footer"><span>DinoBlack Games e Informática</span></footer>
      </div>
      {search && <QuickNav close={() => setSearch(false)} anchor={searchAnchor} access={access} />}
    </div>
  );
}
