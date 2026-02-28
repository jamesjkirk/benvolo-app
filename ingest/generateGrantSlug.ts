/**
 * Slug generation utilities for the grant ingestion pipeline.
 *
 * Rules:
 *  - Slugs are stable: generated once at insert and NEVER updated.
 *  - Slugs include a source-specific suffix for global uniqueness.
 *  - Grants.gov:         {funder-slug}-{title-slug}-{opportunityId}
 *  - Simpler.Grants.gov: {funder-slug}-{title-slug}-{first8ofUUID}
 */

/** Convert arbitrary text to a URL-safe slug segment (max 60 chars). */
function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '') // strip non-alphanumeric except spaces/hyphens
    .trim()
    .replace(/\s+/g, '-')         // spaces → hyphens
    .replace(/-+/g, '-')          // collapse consecutive hyphens
    .slice(0, 60)
    .replace(/-+$/g, '');         // trim trailing hyphens
}

/**
 * Build a slug for a Grants.gov opportunity.
 * Uses the integer OpportunityID as the unique suffix.
 *
 * Example: "national-institutes-of-health-mechanisms-of-gene-regulation-350085"
 */
export function generateGrantsGovSlug(
  funder: string,
  title: string,
  opportunityId: string | number
): string {
  const parts = [slugify(funder), slugify(title), String(opportunityId)]
    .filter(Boolean);
  return parts.join('-');
}

/**
 * Build a slug for a Simpler.Grants.gov opportunity.
 * Uses the first 8 characters of the UUID opportunity_id as the unique suffix.
 *
 * Example: "dept-of-energy-community-solar-pilot-a3f2b1c0"
 */
export function generateSimplerGovSlug(
  funder: string,
  title: string,
  opportunityUuid: string
): string {
  const suffix = opportunityUuid.replace(/-/g, '').slice(0, 8);
  const parts = [slugify(funder), slugify(title), suffix].filter(Boolean);
  return parts.join('-');
}

/**
 * Generic slug builder for any source that provides a stable ID suffix.
 */
export function buildGrantSlug(
  funder: string,
  title: string,
  idSuffix: string
): string {
  const parts = [slugify(funder), slugify(title), idSuffix].filter(Boolean);
  return parts.join('-');
}
