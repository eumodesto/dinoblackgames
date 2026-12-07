-- Regras de preço do modelo de variação: desconto e desconto no Pix (porcentagem ou valor fixo) e parcelas
-- (seguir o Mercado Pago ou máximo e "sem juros" próprios). O admin digita só o preço base de cada combinação;
-- preço de venda, preço riscado e preço no Pix são calculados a partir destas regras.
-- pricing = {"discount": {"mode": "pct"|"fixed", "value": n}, "pix": {...}, "installments": {"mode": "gateway"|"custom", "max": n, "interestFree": n}}
alter table variant_templates
  add column if not exists pricing jsonb not null default '{}'::jsonb;
alter table variant_templates drop constraint if exists variant_templates_pricing_check;
alter table variant_templates
  add constraint variant_templates_pricing_check check (jsonb_typeof(pricing) = 'object');
