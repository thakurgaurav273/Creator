import { z } from 'zod';

// GET /api/v1/public/reference — reference lists for forms and directory filters (BUILD_SPEC §6 reference data).
// Labels are the exact UI strings; slugs are stable identifiers used in URLs and API inputs.

const Slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const ReferenceOption = z.object({ slug: Slug, label: z.string() }).meta({ id: 'ReferenceOption' });
export type ReferenceOption = z.infer<typeof ReferenceOption>;

export const ReferenceCategory = ReferenceOption.extend({ subcategories: z.array(ReferenceOption) }).meta({
  id: 'ReferenceCategory',
});

export const ReferenceLanguage = z
  .object({ code: z.string(), label: z.string(), nativeLabel: z.string() })
  .meta({ id: 'ReferenceLanguage' });

export const ReferenceCountry = z
  .object({ code: z.string().regex(/^[A-Z]{2}$/), name: z.string() })
  .meta({ id: 'ReferenceCountry' });

export const ReferenceState = z
  .object({
    /** Two-digit GST state code, e.g. "22" for Chhattisgarh. */
    gstStateCode: z.string().regex(/^[0-9]{2}$/),
    name: z.string(),
    countryCode: z.string().regex(/^[A-Z]{2}$/),
  })
  .meta({ id: 'ReferenceState' });

export const ReferenceDistrict = z
  .object({
    slug: Slug,
    name: z.string(),
    /** Devanagari name from the official Hindi source; null when the source has none. */
    nameHi: z.string().nullable(),
    gstStateCode: z.string().regex(/^[0-9]{2}$/),
  })
  .meta({ id: 'ReferenceDistrict' });

export const ReferenceResponse = z
  .object({
    categories: z.array(ReferenceCategory),
    formats: z.array(ReferenceOption),
    collabTypes: z.array(ReferenceOption),
    contentPlatforms: z.array(ReferenceOption),
    socialPlatforms: z.array(ReferenceOption),
    industries: z.array(ReferenceOption),
    budgetRanges: z.array(ReferenceOption),
    timelines: z.array(ReferenceOption),
    languages: z.array(ReferenceLanguage),
    countries: z.array(ReferenceCountry),
    states: z.array(ReferenceState),
    /** Only districts that staff mark "Shown in forms" (admin Settings). */
    districts: z.array(ReferenceDistrict),
  })
  .meta({ id: 'ReferenceResponse' });
export type ReferenceResponse = z.infer<typeof ReferenceResponse>;

export const HealthResponse = z
  .object({ status: z.literal('ok'), version: z.string() })
  .meta({ id: 'HealthResponse' });

export const ReadinessResponse = z
  .object({
    status: z.enum(['ready', 'not_ready']),
    checks: z.object({
      database: z.enum(['ok', 'unreachable']),
      migrations: z.enum(['ok', 'pending', 'unknown']),
    }),
  })
  .meta({ id: 'ReadinessResponse' });
export type ReadinessResponse = z.infer<typeof ReadinessResponse>;
