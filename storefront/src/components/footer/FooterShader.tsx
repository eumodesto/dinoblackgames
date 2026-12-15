/**
 * "Vidro canelado" do painel do rodapé, em CSS puro.
 *
 * Antes era o FlutedGlass do @paper-design/shaders-react (WebGL): ~81 KB comprimidos de JavaScript e um contexto
 * WebGL em toda página, só para desenhar faixas verticais estáticas. Este gradiente reproduz o mesmo desenho medido
 * na tela (sombra leve que aumenta ao longo de cada faixa e some num filete de 2 px), sem JavaScript.
 * Faixas de 44 px no celular e 34 px a partir do md, como o shader desenhava em cada tamanho.
 */
export function FooterShader() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 z-0 [--flute:44px] md:[--flute:34px]"
      style={{
        backgroundImage: `repeating-linear-gradient(90deg,
          rgba(0,0,0,0) 0px,
          rgba(0,0,0,0) 2px,
          rgba(0,0,0,0.022) 3px,
          rgba(0,0,0,0.03) calc(var(--flute) * 0.35),
          rgba(0,0,0,0.045) calc(var(--flute) * 0.6),
          rgba(0,0,0,0.07) calc(var(--flute) * 0.85),
          rgba(0,0,0,0.09) var(--flute))`,
      }}
    />
  );
}
