"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

/**
 * `image`: foto própria da variação escolhida (exceção). `photoValue`: valor escolhido da opção que comanda as
 * fotos (ex.: "Rosa"); a galeria mostra as fotos desse valor e depois as compartilhadas.
 */
type Value = { image: string | null; setImage: (src: string | null) => void; photoValue: string | null; setPhotoValue: (value: string | null) => void };
const Ctx = createContext<Value>({ image: null, setImage: () => undefined, photoValue: null, setPhotoValue: () => undefined });

/**
 * Liga a escolha de variação (caixa de compra) à galeria: a variação escolhida define a foto principal.
 * Fora do provedor, galeria e caixa de compra continuam funcionando sozinhas.
 */
export function VariantImageProvider({ children }: { children: ReactNode }) {
  const [image, setImage] = useState<string | null>(null);
  const [photoValue, setPhotoValue] = useState<string | null>(null);
  const value = useMemo(() => ({ image, setImage, photoValue, setPhotoValue }), [image, photoValue]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useVariantImage = () => useContext(Ctx);
