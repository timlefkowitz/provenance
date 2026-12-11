/**
 * Shared types for the creator-site feature (served at /sites/<handle> via middleware rewrite).
 */

import type { QuestionnaireEntry } from '~/lib/profile-questionnaire';

export type TemplateId =
  | 'editorial'
  | 'studio'
  | 'atelier'
  | 'whitecube'
  | 'vitrine'
  | 'salon'
  | 'pavilion'
  | 'cabinet'
  | 'folio'
  | 'index'
  | 'concrete'
  | 'lightbox'
  | 'noir'
  | 'manifesto'
  | 'billboard'
  | 'shopfront'
  | 'poster'
  | 'annum'
  | 'chronicle'
  | 'ledger'
  | 'broadside'
  | 'marginalia';

export type TemplateCategory = 'original' | 'museum' | 'minimal' | 'photography' | 'statement' | 'archive';

export type SiteTemplateMeta = {
  id: TemplateId;
  name: string;
  description: string;
  bestFor: string;
  category: TemplateCategory;
};

export const TEMPLATE_CATEGORY_LABELS: Record<TemplateCategory, string> = {
  original: 'Classics',
  museum: 'Museum',
  minimal: 'Minimal',
  photography: 'Photography',
  statement: 'Statement',
  archive: 'Archive',
};

export const TEMPLATE_CATEGORY_ORDER: TemplateCategory[] = [
  'original',
  'museum',
  'minimal',
  'photography',
  'statement',
  'archive',
];

export const SITE_TEMPLATES: SiteTemplateMeta[] = [
  {
    id: 'editorial',
    name: 'Editorial',
    description: 'Magazine-style. Large hero, serif typography.',
    bestFor: 'Galleries & institutions',
    category: 'original',
  },
  {
    id: 'atelier',
    name: 'Atelier',
    description: 'Single-page narrative scroll. Story-driven.',
    bestFor: 'Collectors & curators',
    category: 'original',
  },
  {
    id: 'whitecube',
    name: 'Whitecube',
    description: 'White-cube gallery. Vast whitespace, one work per wall.',
    bestFor: 'Contemporary artists',
    category: 'museum',
  },
  {
    id: 'pavilion',
    name: 'Pavilion',
    description: 'Biennale poster typography. Exhibitions take center stage.',
    bestFor: 'Galleries & fairs',
    category: 'museum',
  },
  {
    id: 'cabinet',
    name: 'Cabinet',
    description: 'Curatorial catalog. Roman-numeral plates, dotted-leader table of contents, warm serif typography.',
    bestFor: 'Estates & catalogued archives',
    category: 'museum',
  },
  {
    id: 'folio',
    name: 'Folio',
    description: 'Narrow centered column. One work after another, book-like.',
    bestFor: 'Printmakers & illustrators',
    category: 'minimal',
  },
  {
    id: 'concrete',
    name: 'Concrete',
    description: 'Brutalist grid. Hairline borders, uniform square crops.',
    bestFor: 'Bold visual artists',
    category: 'minimal',
  },
  {
    id: 'lightbox',
    name: 'Lightbox',
    description: 'Edge-to-edge photo grid. One column on mobile, tiled on desktop.',
    bestFor: 'Photographers',
    category: 'photography',
  },
  {
    id: 'noir',
    name: 'Noir',
    description: 'Darkroom portfolio. Full-bleed frames on pure black.',
    bestFor: 'Photographers',
    category: 'photography',
  },
  // Statement templates — Contino-inspired
  {
    id: 'billboard',
    name: 'Billboard',
    description: 'Bold color blocks, oversized headlines, two-column work grid.',
    bestFor: 'Artists & creative studios',
    category: 'statement',
  },
  // Statement templates — Shrig Shop-inspired
  {
    id: 'shopfront',
    name: 'Shopfront',
    description: 'Product-card grid, sale prices and sold badges. Shop-feel.',
    bestFor: 'Artists selling work directly',
    category: 'statement',
  },
  // Archive templates — James Jean-inspired
  {
    id: 'annum',
    name: 'Annum',
    description: 'Fixed sidebar of years, minimal canvas, anchor-jump to each year\'s works.',
    bestFor: 'Established artists with deep archives',
    category: 'archive',
  },
  {
    id: 'chronicle',
    name: 'Chronicle',
    description: 'Horizontal year tabs, dense uniform thumbnail grid per year.',
    bestFor: 'Painters & photographers',
    category: 'archive',
  },
  {
    id: 'ledger',
    name: 'Ledger',
    description: 'Ultra-minimal text list of works with inline hover thumbnail reveal.',
    bestFor: 'Archives & estates',
    category: 'archive',
  },
  // Statement templates — Contino "Bad Medicine" broadsheet-inspired
  {
    id: 'broadside',
    name: 'Broadside',
    description: 'Zine/broadsheet energy — running ticker, offset asymmetric plates, footnote-style press.',
    bestFor: 'Artists & galleries with an editorial voice',
    category: 'statement',
  },
  {
    id: 'marginalia',
    name: 'Marginalia',
    description: 'Annotated manuscript — sticky running head, drop caps, footnote-numbered plates, margin notes.',
    bestFor: 'Painters, writers & literary archives',
    category: 'museum',
  },
];

export type SiteTheme = {
  /** Tailwind color key or hex. Constrained to the palette in SITE_ACCENTS. */
  accent: string;
  /** Key from SITE_FONT_PAIRINGS */
  font_pairing: string;
  /** Optional hex override for body/heading text color. Null = use surface default. */
  text_color?: string | null;
};

export type SiteSections = {
  bio: boolean;
  artworks: boolean;
  exhibitions: boolean;
  press: boolean;
  /** Profile questionnaire (Q&A) */
  questionnaire: boolean;
  cv: boolean;
  contact: boolean;
};

/** Keys for the orderable content sections (cv excluded — no template renders it yet). */
export type SiteSectionKey = 'bio' | 'artworks' | 'exhibitions' | 'press' | 'questionnaire' | 'contact';

export const ORDERABLE_SECTION_KEYS: SiteSectionKey[] = [
  'bio',
  'artworks',
  'exhibitions',
  'press',
  'questionnaire',
  'contact',
];

export const DEFAULT_SECTION_ORDER: SiteSectionKey[] = [
  'bio',
  'artworks',
  'exhibitions',
  'press',
  'questionnaire',
  'contact',
];

export const SECTION_LABELS: Record<SiteSectionKey, string> = {
  bio: 'About',
  artworks: 'Works',
  exhibitions: 'Exhibitions',
  press: 'Press',
  questionnaire: 'Q&A',
  contact: 'Contact',
};

/**
 * Complete a saved section order with any keys it is missing (e.g. sections
 * added after the order was saved), each inserted after its default predecessor.
 */
export function withAllSectionKeys(order: SiteSectionKey[] | null | undefined): SiteSectionKey[] {
  if (!order || order.length === 0) return [...DEFAULT_SECTION_ORDER];
  const full = [...new Set(order)];
  DEFAULT_SECTION_ORDER.forEach((key, i) => {
    if (full.includes(key)) return;
    const prev = DEFAULT_SECTION_ORDER.slice(0, i).reverse().find((k) => full.includes(k));
    full.splice(prev ? full.indexOf(prev) + 1 : 0, 0, key);
  });
  return full;
}

export type SiteCta = {
  label: string;
  url: string;
};

export type CertificateTypeKey = 'authenticity' | 'ownership' | 'show';

export type SiteArtworkFilters = {
  certificate_types: CertificateTypeKey[];
  /** Only show artworks carrying at least one of these tag ids. Empty = no tag filtering. */
  tag_ids?: string[];
};

export type SiteArtwork = {
  id: string;
  title: string;
  artist_name: string | null;
  image_url: string | null;
  created_at: string;
  certificate_number: string;
  for_sale?: boolean;
  sale_price?: number | null;
  sale_currency?: string | null;
  sold_at?: string | null;
  /** Extra fields loaded for quick-view / lightbox popups */
  description?: string | null;
  dimensions?: string | null;
  inquire_enabled?: boolean;
  stripe_price_id?: string | null;
  account_id?: string | null;
};

export type SiteExhibition = {
  id: string;
  title: string;
  start_date: string;
  end_date: string | null;
  location: string | null;
  image_url: string | null;
};

export type SitePress = {
  title: string;
  url: string;
  publication_name?: string;
  date?: string;
};

export type SiteData = {
  handle: string;
  template_id: TemplateId;
  theme: SiteTheme;
  sections: SiteSections;
  cta: SiteCta | null;
  published_at: string | null;
  /** Optional hero/banner image (separate from profile picture) */
  hero_image_url: string | null;
  /** Optional tagline displayed under the site name */
  tagline: string | null;
  /** From user_profiles — the canonical profile name */
  name: string;
  /** Optional site-specific display name override (e.g. "FLIGHT" instead of "Fl!ght") */
  display_name: string | null;
  /** Optional logo image — replaces the text name in hero / nav */
  logo_image_url: string | null;
  bio: string | null;
  location: string | null;
  website: string | null;
  picture_url: string | null;
  medium: string | null;
  role: string;
  artworks: SiteArtwork[];
  exhibitions: SiteExhibition[];
  press: SitePress[];
  /** Profile questionnaire answers (already sanitized) */
  questionnaire: QuestionnaireEntry[];
  /** Constrained surface color key */
  surface_color: string | null;
  /** custom domain if verified */
  custom_domain: string | null;
  /** When true, no Provenance navbar or powered-by footer (paid/trial) */
  is_white_label: boolean;
  /** Ordered array of section keys. null = template default order. */
  section_order: SiteSectionKey[] | null;
  /** Ordered array of exhibition UUIDs pinned by the site owner. Empty = auto. */
  featured_exhibition_ids: string[];
  /** What happens when a visitor clicks an artwork thumbnail. */
  artwork_click_behavior: 'page' | 'modal' | 'lightbox';
  /** Whether the site owner has Stripe selling fully enabled (subscription + charges_enabled). */
  selling_enabled: boolean;
};

/** Constrained accent color palette for site theming */
export const SITE_ACCENTS: { key: string; label: string; value: string }[] = [
  { key: 'wine',    label: 'Wine',    value: '#4A2F25' },
  { key: 'slate',   label: 'Slate',   value: '#3D4B5C' },
  { key: 'forest',  label: 'Forest',  value: '#2D4A3E' },
  { key: 'sand',    label: 'Sand',    value: '#8B7355' },
  { key: 'midnight',label: 'Midnight',value: '#1A1A2E' },
  { key: 'rose',    label: 'Rose',    value: '#8B4558' },
  { key: 'copper',  label: 'Copper',  value: '#9C5C38' },
];

/** Font pairing options — applied via CSS vars on published/preview sites */
export type SiteFontPairingMeta = {
  key: string;
  label: string;
  description: string;
  /** Google Font family names to load (empty = template default, no override) */
  googleFamilies: string[];
  heading: string | null;
  body: string | null;
};

export const SITE_FONT_PAIRINGS: SiteFontPairingMeta[] = [
  {
    key: 'default',
    label: 'Template default',
    description: 'Each template’s built-in type',
    googleFamilies: [],
    heading: null,
    body: null,
  },
  {
    key: 'editorial',
    label: 'Editorial',
    description: 'Playfair Display + Source Sans 3',
    googleFamilies: ['Playfair Display', 'Source Sans 3'],
    heading: 'Playfair Display',
    body: 'Source Sans 3',
  },
  {
    key: 'modern',
    label: 'Modern',
    description: 'Inter throughout',
    googleFamilies: ['Inter'],
    heading: 'Inter',
    body: 'Inter',
  },
  {
    key: 'classic',
    label: 'Classic',
    description: 'Cormorant Garamond + Inter',
    googleFamilies: ['Cormorant Garamond', 'Inter'],
    heading: 'Cormorant Garamond',
    body: 'Inter',
  },
  {
    key: 'gallery',
    label: 'Gallery',
    description: 'Libre Baskerville + Karla',
    googleFamilies: ['Libre Baskerville', 'Karla'],
    heading: 'Libre Baskerville',
    body: 'Karla',
  },
  {
    key: 'archive',
    label: 'Archive',
    description: 'Space Mono + Inter',
    googleFamilies: ['Space Mono', 'Inter'],
    heading: 'Space Mono',
    body: 'Inter',
  },
];

export const DEFAULT_THEME: SiteTheme = {
  accent: 'wine',
  font_pairing: 'default',
};

export const DEFAULT_SECTIONS: SiteSections = {
  bio: true,
  artworks: true,
  exhibitions: true,
  press: true,
  questionnaire: true,
  cv: false,
  contact: true,
};

/** Surface (background) tone presets — paired well with each accent */
export const SITE_SURFACES: { key: string; label: string; bg: string; ink: string }[] = [
  { key: 'parchment', label: 'Parchment', bg: '#F5F1E8', ink: '#111111' },
  { key: 'cream',     label: 'Cream',     bg: '#FAF7F0', ink: '#1A1A1A' },
  { key: 'white',     label: 'White',     bg: '#FFFFFF', ink: '#111111' },
  { key: 'slate',     label: 'Slate',     bg: '#F1F4F7', ink: '#0F1419' },
  { key: 'charcoal',  label: 'Charcoal',  bg: '#1A1A1A', ink: '#F5F5F5' },
  { key: 'ink',       label: 'Ink',       bg: '#0F0F12', ink: '#F0EBE0' },
];

export const DEFAULT_SURFACE = 'parchment';

export const DEFAULT_ARTWORK_FILTERS: SiteArtworkFilters = {
  certificate_types: ['authenticity', 'ownership', 'show'],
};

export const CERTIFICATE_TYPE_LABELS: Record<CertificateTypeKey, { label: string; description: string }> = {
  authenticity: {
    label: 'Certificate of Authenticity',
    description: 'Works you created or claimed as the artist',
  },
  ownership: {
    label: 'Certificate of Ownership',
    description: 'Works in your collection',
  },
  show: {
    label: 'Certificate of Show',
    description: 'Works exhibited by your gallery or institution',
  },
};
