"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Link2, Share2 } from "lucide-react";
import { SHORT_LINK_MAX, shortLink } from "@/lib/short-link";

/** Link curto do produto (no domínio da loja, até 75 caracteres): um link só, para divulgar em qualquer lugar. */
export function ProductShortLink({ productId }: { productId: string }) {
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(typeof navigator.share === "function"), []);

  const url = shortLink(productId);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const field = document.getElementById("pf-short-link") as HTMLInputElement | null;
      field?.select();
      document.execCommand("copy");
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <section className="pf-share" aria-label="Link curto do produto">
      <div className="pf-share-row">
        <Link2 aria-hidden="true" className="pf-share-icon" />
        <input id="pf-short-link" readOnly value={url} aria-label="Link curto do produto (funciona com ele publicado)" title="Link curto: leva à página do produto (funciona com ele publicado)" onFocus={(e) => e.currentTarget.select()} />
        <span className="pf-share-count" title={`Caracteres do link (máximo ${SHORT_LINK_MAX})`}>{url.length}/{SHORT_LINK_MAX}</span>
        <button type="button" className="gd-primary" onClick={copy}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied ? "Copiado" : "Copiar"}
        </button>
        {canShare && (
          <button type="button" className="gd-secondary" onClick={() => navigator.share({ url }).catch(() => undefined)}>
            <Share2 aria-hidden="true" />Compartilhar
          </button>
        )}
        <a className="gd-icon-button" href={url} target="_blank" rel="noopener noreferrer" title="Abrir o link" aria-label="Abrir o link"><ExternalLink aria-hidden="true" /></a>
      </div>
    </section>
  );
}
