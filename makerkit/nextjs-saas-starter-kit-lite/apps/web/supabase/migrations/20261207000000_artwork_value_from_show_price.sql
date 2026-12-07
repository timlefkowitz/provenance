-- A price entered when a show was created (checklist or artist upload) is the
-- work's value everywhere in the app. Those prices used to be kept only in
-- metadata.exhibition_list_price, so the Value field stayed blank. Copy them
-- into value for works that have none; a value someone typed is never changed.
-- The price was listed publicly in the show, so the value is public too.
update public.artworks
set value = btrim(metadata->>'exhibition_list_price'),
    value_is_public = true
where (value is null or btrim(value) = '')
  and nullif(btrim(metadata->>'exhibition_list_price'), '') is not null;
