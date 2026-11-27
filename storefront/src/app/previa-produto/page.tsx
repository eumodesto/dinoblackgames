import type { Metadata } from "next";
import { PreviewClient } from "./PreviewClient";

export const metadata: Metadata = {
  title: "Prévia do produto · DinoBlack Games",
  robots: { index: false, follow: false },
};

/** Aberta só dentro do modal de prévia do painel: mostra o produto com os dados do formulário, ainda sem salvar. */
export default function ProductPreviewPage() {
  return <PreviewClient />;
}
