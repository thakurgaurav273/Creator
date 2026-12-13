// Reference lists shown by the landing page and forms (FRONTEND_CONTRACT §1.4).
// These are the UI labels used until GET /public/reference exists (P1). The database seed for
// districts must come from an official source (BUILD_SPEC §6), not from this list.

export const CATEGORIES = [
  'Food and Culinary',
  'Travel and Tourism',
  'Photography',
  'Film and Production',
  'Videography',
  'Fashion and Style',
  'Beauty',
  'Fitness and Wellness',
  'Lifestyle',
  'Music',
  'Art and Illustration',
  'Comedy and Entertainment',
  'Education',
  'Technology',
  'Gaming',
  'Business',
  'Culture and Community',
  'Other Creative Fields',
] as const;

export const CG_DISTRICTS_UI = [
  'Balod',
  'Baloda Bazar-Bhatapara',
  'Balrampur-Ramanujganj',
  'Bastar',
  'Bemetara',
  'Bijapur',
  'Bilaspur',
  'Dantewada',
  'Dhamtari',
  'Durg',
  'Gariaband',
  'Gaurela-Pendra-Marwahi',
  'Janjgir-Champa',
  'Jashpur',
  'Kabirdham',
  'Kanker',
  'Khairagarh-Chhuikhadan-Gandai',
  'Kondagaon',
  'Korba',
  'Koriya',
  'Mahasamund',
  'Manendragarh-Chirmiri-Bharatpur',
  'Mohla-Manpur-Ambagarh Chowki',
  'Mungeli',
  'Narayanpur',
  'Raigarh',
  'Raipur',
  'Rajnandgaon',
  'Sakti',
  'Sarangarh-Bilaigarh',
  'Sukma',
  'Surajpur',
  'Surguja',
] as const;

export const LOCATION_OTHER = ['Elsewhere in India', 'Outside India'] as const;
export const FINDER_CITIES = [
  'Raipur',
  'Bhilai',
  'Durg',
  'Bilaspur',
  'Jagdalpur',
  'Korba',
  'Raigarh',
  'Ambikapur',
  'Rajnandgaon',
] as const;

export const INDUSTRIES = [
  'Restaurant or café',
  'Hotel, travel or tourism',
  'Fashion or retail',
  'Beauty or wellness',
  'Food or FMCG brand',
  'Education',
  'Events',
  'Real estate',
  'Agency',
  'Other',
] as const;

export const BUDGET_RANGES = [
  'Under ₹25,000',
  '₹25,000 to ₹1,00,000',
  '₹1,00,000 to ₹5,00,000',
  'Above ₹5,00,000',
  'Barter or product exchange',
  'Not sure yet',
] as const;

export const TIMELINES = ['This month', 'In 1 to 3 months', 'Later', 'Just exploring'] as const;
export const CREATOR_CATEGORY_NOT_SURE = 'Not sure, please suggest';

export const CONSENT_VERSION = '2026-11-v1';
export const CONTACT_EMAIL = 'contact@grovyn.in';
export const PUBLIC_PROFILE_BASE = 'https://creator.grovyn.in/creators/';
