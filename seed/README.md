# seed/

Raw external data files used by the Sprint 5+ ingestion pipeline.

**All data files in this directory are gitignored.** Place files here locally
for seeding or testing adapters — do not commit them.

## What goes here

| File | Source | Used by |
|---|---|---|
| `GrantsDBExtract*.zip` | https://www.grants.gov/xml-extract.html (download latest) | `GrantsGovAdapter` seed mode |
| `grants-search-*.csv` | Simpler.Grants.gov export | Reference / adapter dev |

## Notes
- The Grants.gov XML ZIP is ~76 MB compressed, ~500 MB unzipped. SAX-parse only — do NOT load into memory.
- Download a fresh ZIP before each seed run: the extract is updated daily.
- In production, the `GrantsGovAdapter` will fetch the ZIP directly from grants.gov. Local files are for dev/testing only.
