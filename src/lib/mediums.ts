/**
 * Catalog of common art mediums, used to suggest values as people type in a
 * medium field. Free text is still allowed: this list only feeds suggestions.
 * Ordered roughly by how often they come up, so the most likely matches rank
 * first when several match equally well.
 */
export const COMMON_MEDIUMS: readonly string[] = [
  // Painting
  'Oil on canvas',
  'Acrylic on canvas',
  'Oil on linen',
  'Oil on panel',
  'Oil on wood panel',
  'Oil on board',
  'Oil on paper',
  'Oil on copper',
  'Oil on aluminum',
  'Acrylic on panel',
  'Acrylic on wood panel',
  'Acrylic on paper',
  'Acrylic on linen',
  'Acrylic on board',
  'Oil and acrylic on canvas',
  'Acrylic and oil on canvas',
  'Oil stick on canvas',
  'Oil stick on paper',
  'Watercolor on paper',
  'Gouache on paper',
  'Watercolor and gouache on paper',
  'Tempera on panel',
  'Egg tempera on panel',
  'Encaustic on panel',
  'Encaustic',
  'Casein on panel',
  'Enamel on canvas',
  'Enamel on aluminum',
  'Enamel on steel',
  'Spray paint on canvas',
  'Aerosol on canvas',
  'Spray paint on panel',
  'Latex paint on canvas',
  'Alkyd on canvas',
  'Ink on paper',
  'India ink on paper',
  'Sumi ink on paper',
  'Ink and watercolor on paper',
  'Ink wash on paper',
  'Fresco',
  'Mural',
  'Oil and mixed media on canvas',
  'Acrylic and mixed media on canvas',
  'Mixed media on canvas',
  'Mixed media on panel',
  'Mixed media on paper',
  'Mixed media',
  'Acrylic and collage on canvas',
  'Oil and collage on canvas',
  'Collage on paper',
  'Collage on canvas',
  'Collage',
  'Painting',

  // Drawing
  'Graphite on paper',
  'Pencil on paper',
  'Colored pencil on paper',
  'Charcoal on paper',
  'Compressed charcoal on paper',
  'Conté crayon on paper',
  'Pastel on paper',
  'Soft pastel on paper',
  'Oil pastel on paper',
  'Chalk on paper',
  'Crayon on paper',
  'Marker on paper',
  'Pen and ink on paper',
  'Ballpoint pen on paper',
  'Silverpoint on prepared paper',
  'Graphite and watercolor on paper',
  'Charcoal and pastel on paper',
  'Drawing',
  'Works on paper',

  // Printmaking
  'Screenprint',
  'Silkscreen',
  'Screenprint on paper',
  'Lithograph',
  'Offset lithograph',
  'Etching',
  'Etching and aquatint',
  'Aquatint',
  'Drypoint',
  'Engraving',
  'Mezzotint',
  'Woodcut',
  'Wood engraving',
  'Linocut',
  'Relief print',
  'Monotype',
  'Monoprint',
  'Intaglio',
  'Letterpress',
  'Risograph',
  'Giclée print',
  'Archival pigment print',
  'Inkjet print',
  'Digital print',
  'Cyanotype',
  'Collagraph',
  'Chine-collé',
  'Print',

  // Photography
  'Archival inkjet print',
  'Chromogenic print',
  'C-print',
  'Gelatin silver print',
  'Platinum print',
  'Palladium print',
  'Platinum-palladium print',
  'Albumen print',
  'Dye transfer print',
  'Dye sublimation print on aluminum',
  'Pigment print',
  'Polaroid',
  'Instant film',
  'Tintype',
  'Daguerreotype',
  'Ambrotype',
  'Salt print',
  'Photogram',
  'Digital photograph',
  'Photograph',
  'Photography',

  // Sculpture
  'Bronze',
  'Cast bronze',
  'Bronze with patina',
  'Marble',
  'Carrara marble',
  'Alabaster',
  'Limestone',
  'Granite',
  'Soapstone',
  'Stone',
  'Wood',
  'Carved wood',
  'Steel',
  'Stainless steel',
  'Corten steel',
  'Painted steel',
  'Welded steel',
  'Aluminum',
  'Cast aluminum',
  'Iron',
  'Cast iron',
  'Copper',
  'Brass',
  'Silver',
  'Gold leaf',
  'Resin',
  'Epoxy resin',
  'Cast resin',
  'Fiberglass',
  'Plaster',
  'Concrete',
  'Wax',
  'Found objects',
  'Assemblage',
  'Sculpture',

  // Ceramics & glass
  'Ceramic',
  'Glazed ceramic',
  'Stoneware',
  'Glazed stoneware',
  'Porcelain',
  'Earthenware',
  'Terracotta',
  'Raku',
  'Clay',
  'Glass',
  'Blown glass',
  'Cast glass',
  'Fused glass',
  'Stained glass',
  'Neon',

  // Textile & fiber
  'Textile',
  'Fiber',
  'Tapestry',
  'Woven textile',
  'Embroidery',
  'Embroidery on fabric',
  'Quilt',
  'Felt',
  'Wool',
  'Cotton',
  'Silk',
  'Thread on canvas',
  'Fabric collage',
  'Macramé',
  'Natural dye on fabric',
  'Batik',

  // Paper & book
  'Cut paper',
  'Paper',
  "Artist's book",
  'Zine',
  'Papier-mâché',
  'Handmade paper',

  // Digital, media & time-based
  'Digital',
  'Digital painting',
  'Digital illustration',
  'Digital collage',
  'NFT',
  'Generative art',
  'AI-generated image',
  '3D render',
  'Video',
  'Single-channel video',
  'Multi-channel video installation',
  'Video installation',
  'Animation',
  'Film',
  '16mm film',
  'Sound',
  'Sound installation',
  'Light installation',
  'Projection',
  'Virtual reality',
  'Augmented reality',
  'Software',
  'Performance',
  'Performance documentation',

  // Installation & other
  'Installation',
  'Site-specific installation',
  'Mixed media installation',
  'Kinetic sculpture',
  'Readymade',
  'Mosaic',
  'Lacquer',
  'Jewelry',
  'Furniture',
  'Design object',
  'Tattoo',
  'Street art',
];

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

function words(s: string): string[] {
  return normalize(s)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Score how well `candidate` matches `query`. Returns null for no match.
 * Lower is better. Every word typed must start some word in the candidate, so
 * "oil lin" finds "Oil on linen" and "acr pan" finds "Acrylic on panel".
 */
export function scoreMedium(candidate: string, query: string): number | null {
  const q = normalize(query).trim();
  if (!q) return 0;
  const c = normalize(candidate);
  if (c === q) return 0;
  if (c.startsWith(q)) return 1;

  const qWords = words(q);
  const cWords = words(c);
  if (qWords.length === 0) return null;
  const allWordsMatch = qWords.every((qw) => cWords.some((cw) => cw.startsWith(qw)));
  if (allWordsMatch) return 2;
  if (c.includes(q)) return 3;
  return null;
}

/**
 * Rank and filter mediums for a query. `extra` values (such as mediums this
 * user has used before) are listed ahead of catalog values that match equally
 * well. Results are de-duplicated case-insensitively.
 */
export function suggestMediums(
  query: string,
  { extra = [], limit = 12 }: { extra?: readonly string[]; limit?: number } = {},
): string[] {
  const seen = new Set<string>();
  const scored: Array<{ value: string; score: number; order: number }> = [];
  let order = 0;
  for (const value of [...extra, ...COMMON_MEDIUMS]) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    const key = normalize(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    const score = scoreMedium(trimmed, query);
    if (score === null) continue;
    scored.push({ value: trimmed, score, order: order++ });
  }
  scored.sort((a, b) => a.score - b.score || a.order - b.order);
  return scored.slice(0, limit).map((s) => s.value);
}
