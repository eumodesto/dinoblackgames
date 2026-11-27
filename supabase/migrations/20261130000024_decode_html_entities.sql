-- Nomes importados do WooCommerce ficaram com entidades HTML (ex.: "DualSense&#x2122;" em vez de "DualSense™").
-- A listagem da loja decodificava só na exibição; a página do produto, o painel, a busca e o retrato dos pedidos
-- recebiam o código cru. Aqui o texto gravado é corrigido; os importadores já decodificam antes de gravar.
-- Os slugs NÃO mudam (ex.: dualsense-x2122-cosmic-red): trocar quebraria links já indexados e compartilhados.

create or replace function _decode_html_entities(t text) returns text language plpgsql immutable as $$
declare
  m text[];
  r text := t;
  guard int := 0;
begin
  if r is null then return null; end if;
  -- Hexadecimais (&#x2122;) e decimais (&#8482;); o guarda evita laço infinito em código inválido.
  loop
    m := regexp_match(r, '(&#[xX]([0-9a-fA-F]{1,5});)');
    exit when m is null or guard > 200;
    r := replace(r, m[1], chr(('x' || lpad(m[2], 8, '0'))::bit(32)::int));
    guard := guard + 1;
  end loop;
  loop
    m := regexp_match(r, '(&#([0-9]{1,6});)');
    exit when m is null or guard > 400;
    r := replace(r, m[1], chr(m[2]::int));
    guard := guard + 1;
  end loop;
  r := replace(replace(replace(replace(replace(r, '&quot;', '"'), '&apos;', ''''), '&lt;', '<'), '&gt;', '>'), '&nbsp;', ' ');
  r := replace(replace(replace(replace(r, '&reg;', '®'), '&trade;', '™'), '&ndash;', '–'), '&mdash;', '—');
  -- &amp; por último, para não decodificar duas vezes.
  return replace(r, '&amp;', '&');
end $$;

update products set name = _decode_html_entities(name)
 where name ~ '&(#[xX]?[0-9a-fA-F]+|quot|apos|lt|gt|nbsp|reg|trade|ndash|mdash|amp);';

update product_media set alt = _decode_html_entities(alt)
 where alt ~ '&(#[xX]?[0-9a-fA-F]+|quot|apos|lt|gt|nbsp|reg|trade|ndash|mdash|amp);';

-- Pedidos guardam o nome na hora da compra: corrige os que já saíram com o código.
update order_items set snapshot = jsonb_set(snapshot, '{name}', to_jsonb(_decode_html_entities(snapshot ->> 'name')))
 where snapshot ->> 'name' ~ '&(#[xX]?[0-9a-fA-F]+|quot|apos|lt|gt|nbsp|reg|trade|ndash|mdash|amp);';

drop function _decode_html_entities(text);
