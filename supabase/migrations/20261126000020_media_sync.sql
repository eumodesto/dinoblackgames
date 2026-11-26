-- Galeria: também registra imagens usadas por link externo (ex.: Unsplash) e ganha uma rotina que sincroniza
-- com tudo que o site usa hoje (produtos, variações, categorias, destaques, banners, configurações e o Storage).
ALTER TABLE media_assets ALTER COLUMN bucket DROP NOT NULL;
ALTER TABLE media_assets ALTER COLUMN path DROP NOT NULL;
ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS external_url text UNIQUE;
ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS media_assets_source_chk;
ALTER TABLE media_assets ADD CONSTRAINT media_assets_source_chk CHECK (
  (bucket IS NOT NULL AND path IS NOT NULL AND external_url IS NULL)
  OR (external_url IS NOT NULL AND bucket IS NULL AND path IS NULL)
);

-- Registra o que ainda não está na galeria. Nunca apaga nem altera o que já existe. Devolve quantas entraram.
CREATE OR REPLACE FUNCTION sync_media_assets() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  added integer := 0;
  n integer;
BEGIN
  CREATE TEMP TABLE IF NOT EXISTS _media_found (url text, origin text, ord int) ON COMMIT DROP;
  TRUNCATE _media_found;

  INSERT INTO _media_found
    SELECT url, 'produto', 1 FROM product_media WHERE coalesce(url, '') <> ''
    UNION ALL SELECT image_url, 'produto', 1 FROM product_variants WHERE coalesce(image_url, '') <> ''
    UNION ALL SELECT image_url, 'categoria', 2 FROM categories WHERE coalesce(image_url, '') <> ''
    UNION ALL SELECT image_url, 'destaque', 3 FROM product_highlights WHERE coalesce(image_url, '') <> ''
    UNION ALL SELECT image_url, 'banner', 4 FROM banners WHERE coalesce(image_url, '') <> ''
    UNION ALL SELECT image_mobile_url, 'banner', 4 FROM banners WHERE coalesce(image_mobile_url, '') <> '';

  -- Imagens citadas nas configurações (destaques, banners e afins salvos em JSON). Só links com cara de imagem.
  INSERT INTO _media_found
    SELECT m[1], 'outro', 5
    FROM store_settings s, regexp_matches(s.value::text, '(https?://[^"\s\\]+)', 'g') AS m
    WHERE m[1] ~* '(/storage/v1/object/public/|\.(webp|png|jpe?g|gif|avif)(\?|$)|images\.unsplash\.com/)';

  -- Arquivos do Storage.
  WITH picked AS (
    SELECT DISTINCT ON (bucket, path) bucket, path, origin FROM (
      SELECT (regexp_match(url, '/storage/v1/object/public/([^/?]+)/([^?#]+)'))[1] AS bucket,
             (regexp_match(url, '/storage/v1/object/public/([^/?]+)/([^?#]+)'))[2] AS path,
             origin, ord
      FROM _media_found WHERE url ~ '/storage/v1/object/public/'
    ) x ORDER BY bucket, path, ord
  )
  INSERT INTO media_assets (bucket, path, name, origin)
  SELECT bucket, path, regexp_replace(path, '^.*/', ''), origin FROM picked
  ON CONFLICT (bucket, path) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT; added := added + n;

  -- Links externos.
  WITH picked AS (
    SELECT DISTINCT ON (url) url, origin FROM _media_found WHERE url !~ '/storage/v1/object/public/' ORDER BY url, ord
  )
  INSERT INTO media_assets (external_url, name, origin)
  SELECT url, left(coalesce(nullif(regexp_replace(split_part(url, '?', 1), '^.*/', ''), ''), url), 200), origin FROM picked
  ON CONFLICT (external_url) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT; added := added + n;

  -- Arquivos do Storage que ainda não estão em uso (bancos sem o schema storage pulam esta parte).
  IF to_regclass('storage.objects') IS NOT NULL THEN
    EXECUTE $q$
      INSERT INTO media_assets (bucket, path, name, origin, mime_type, bytes, created_at)
      SELECT o.bucket_id, o.name, regexp_replace(o.name, '^.*/', ''), 'outro', o.metadata ->> 'mimetype', NULLIF(o.metadata ->> 'size', '')::bigint, o.created_at
      FROM storage.objects o
      WHERE o.bucket_id = 'produtos' AND coalesce(o.metadata ->> 'mimetype', '') LIKE 'image/%'
      ON CONFLICT (bucket, path) DO NOTHING
    $q$;
    GET DIAGNOSTICS n = ROW_COUNT; added := added + n;
  END IF;

  RETURN added;
END;
$$;

REVOKE ALL ON FUNCTION sync_media_assets() FROM PUBLIC, anon, authenticated;

SELECT sync_media_assets();
