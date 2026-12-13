import type { ReferenceResponse } from '@grovyn/contracts';
import type { ReferenceRepo } from './repo';

// Maps reference rows to the public DTO. Explicit field-by-field mapping (public serializers are allowlists).
// char(2) columns are trimmed defensively; Postgres pads char(n) only when the value is shorter.

export function createReferenceService(repo: Pick<ReferenceRepo, 'load'>) {
  return {
    async get(): Promise<ReferenceResponse> {
      const r = await repo.load();
      const opt = (rows: { slug: string; label: string }[]) => rows.map((x) => ({ slug: x.slug, label: x.label }));
      return {
        categories: r.categories.map((c) => ({
          slug: c.slug,
          label: c.label,
          subcategories: opt(r.subcategories.filter((s) => s.category_id === c.id)),
        })),
        formats: opt(r.options.formats),
        collabTypes: opt(r.options.collab_types),
        contentPlatforms: opt(r.options.content_platforms),
        socialPlatforms: opt(r.options.social_platforms),
        industries: opt(r.options.industries),
        budgetRanges: opt(r.options.budget_ranges),
        timelines: opt(r.options.timelines),
        languages: r.languages.map((l) => ({ code: l.code, label: l.label, nativeLabel: l.native_label })),
        countries: r.countries.map((c) => ({ code: c.code.trim(), name: c.name })),
        states: r.states.map((s) => ({ gstStateCode: s.gst_state_code.trim(), name: s.name, countryCode: s.country_code.trim() })),
        districts: r.districts.map((d) => ({
          slug: d.slug,
          name: d.name,
          nameHi: d.name_hi,
          gstStateCode: d.gst_state_code.trim(),
        })),
      };
    },
  };
}
export type ReferenceService = ReturnType<typeof createReferenceService>;
