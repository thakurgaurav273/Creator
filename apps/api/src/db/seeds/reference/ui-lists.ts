import { CATEGORIES, CONTENT_PLATFORMS, FORMATS, OPEN_TO } from '@grovyn/contracts';

// Reference lists whose canonical source is the UI (FRONTEND_CONTRACT §5). Labels are the exact UI strings,
// imported from @grovyn/contracts so the forms and the database cannot drift. Slugs are stable identifiers;
// changing a label later keeps the slug.

export interface Option {
  slug: string;
  label: string;
}

/** Lower-case ASCII slug for the plain English labels used here. */
export const slugOf = (label: string): string =>
  label
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const fromLabels = (labels: readonly string[]): Option[] => labels.map((label) => ({ slug: slugOf(label), label }));

/** The 18 categories (landing L675). */
export const CATEGORY_OPTIONS = fromLabels(CATEGORIES);

/** Q32 default: only the 6 subcategories that exist in the admin settings (initialData.ts L526–532). */
export const SUBCATEGORIES: Record<string, readonly string[]> = {
  'Food and Culinary': ['Recipes', 'Street food', 'Restaurant reviews'],
  Photography: ['Weddings', 'Portraits', 'Product'],
};

/** Workspace formats (WS L1428) plus "Editing" (Q32 default: it appears in the samples). */
export const FORMAT_OPTIONS = fromLabels([...FORMATS, 'Editing']);

/** "Open to" collaboration types (WS L1427). */
export const COLLAB_TYPE_OPTIONS = fromLabels(OPEN_TO);

/** Content platforms (WS PLATFORMS). */
export const CONTENT_PLATFORM_OPTIONS = fromLabels(CONTENT_PLATFORMS);

/** Q23 default: social platforms for profile links. */
export const SOCIAL_PLATFORM_OPTIONS = fromLabels(['Instagram', 'YouTube', 'Facebook', 'X', 'LinkedIn', 'Website', 'Other']);

/** Brand industries (landing L678). Explicit slugs: the labels contain commas and "or". */
export const INDUSTRY_OPTIONS: Option[] = [
  { slug: 'restaurant-cafe', label: 'Restaurant or café' },
  { slug: 'hotel-travel-tourism', label: 'Hotel, travel or tourism' },
  { slug: 'fashion-retail', label: 'Fashion or retail' },
  { slug: 'beauty-wellness', label: 'Beauty or wellness' },
  { slug: 'food-fmcg', label: 'Food or FMCG brand' },
  { slug: 'education', label: 'Education' },
  { slug: 'events', label: 'Events' },
  { slug: 'real-estate', label: 'Real estate' },
  { slug: 'agency', label: 'Agency' },
  { slug: 'other', label: 'Other' },
];

/** Budget ranges (landing L679). Explicit slugs: the labels are rupee amounts. */
export const BUDGET_RANGE_OPTIONS: Option[] = [
  { slug: 'under-25k', label: 'Under ₹25,000' },
  { slug: '25k-to-1l', label: '₹25,000 to ₹1,00,000' },
  { slug: '1l-to-5l', label: '₹1,00,000 to ₹5,00,000' },
  { slug: 'above-5l', label: 'Above ₹5,00,000' },
  { slug: 'barter', label: 'Barter or product exchange' },
  { slug: 'not-sure', label: 'Not sure yet' },
];

/** Brand timelines (landing L680). */
export const TIMELINE_OPTIONS: Option[] = [
  { slug: 'this-month', label: 'This month' },
  { slug: '1-to-3-months', label: 'In 1 to 3 months' },
  { slug: 'later', label: 'Later' },
  { slug: 'just-exploring', label: 'Just exploring' },
];

/**
 * Q23 default: languages with ISO 639 codes (639-1 where one exists, else 639-3: hne Chhattisgarhi, hlb Halbi,
 * gon Gondi). Native names in their own script.
 */
export const LANGUAGES: readonly { code: string; label: string; nativeLabel: string }[] = [
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी' },
  { code: 'hne', label: 'Chhattisgarhi', nativeLabel: 'छत्तीसगढ़ी' },
  { code: 'hlb', label: 'Halbi', nativeLabel: 'हल्बी' },
  { code: 'gon', label: 'Gondi', nativeLabel: 'गोंडी' },
  { code: 'or', label: 'Odia', nativeLabel: 'ଓଡ଼ିଆ' },
  { code: 'bn', label: 'Bengali', nativeLabel: 'বাংলা' },
  { code: 'mr', label: 'Marathi', nativeLabel: 'मराठी' },
  { code: 'ur', label: 'Urdu', nativeLabel: 'اردو' },
  { code: 'other', label: 'Other', nativeLabel: 'Other' },
];
