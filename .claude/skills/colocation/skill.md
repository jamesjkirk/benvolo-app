---
name: project-organization-colocation
description: Enforces feature-based colocation for React + Node/Express applications and limits shared folders to truly reusable cross-feature code. Use when planning or implementing folder structure changes, creating new feature domains, moving components/controllers/services/types, reviewing architecture, when the user asks for colocation guidance, or when /project-organization-colocation is invoked.
---

# Project Organization and Colocation (React + Node + Express)

## Objective

Organize code by feature ownership, not by file type or technical layer.

- Prefer feature-level colocation across both client and server.
- Use top-level shared folders only for cross-feature code.
- Make sharing an explicit decision, not the default.
- Preserve clear ownership boundaries between domains.

---

## Core Rule

If code belongs to one feature domain (e.g., organizations or grants), colocate it inside that feature folder.

If code is used by multiple domains, move it to a shared root location.

---

## When to Apply

Apply this skill when:

- Creating a new domain (e.g., organizations, grants)
- Adding React components, hooks, API routes, controllers, or services
- Refactoring folder structures
- Reviewing PRs for architectural coupling
- Deciding whether code belongs to a feature vs shared layer
- Removing features and cleaning dead code

---

# Feature-First Structure

Each feature owns its full stack surface area.

## Client Structure

```
client/
  features/
    organizations/
      components/
        OrganizationCard.tsx
        OrganizationForm.tsx
      hooks/
        useOrganizations.ts
      pages/
        OrganizationsPage.tsx
      types/
        organization.types.ts
      api/
        organizations.api.ts

    grants/
      components/
        GrantCard.tsx
        GrantFilters.tsx
      hooks/
        useGrants.ts
      pages/
        GrantsPage.tsx
      types/
        grant.types.ts
      api/
        grants.api.ts

  shared/
    components/
      Button.tsx
      Modal.tsx
    hooks/
      useDebounce.ts
    utils/
      formatCurrency.ts
```

## Server Structure

```
server/
  features/
    organizations/
      organizations.routes.ts
      organizations.controller.ts
      organizations.service.ts
      organizations.repository.ts
      organizations.schema.ts
      organizations.types.ts

    grants/
      grants.routes.ts
      grants.controller.ts
      grants.service.ts
      grants.repository.ts
      grants.schema.ts
      grants.types.ts

  shared/
    middleware/
      auth.middleware.ts
    utils/
      logger.ts
    database/
      db.ts
```

---

# Shared Folders (Client & Server)

Use shared folders only when reuse is confirmed across multiple domains.

Client shared/:
- components/ → reusable UI primitives
- hooks/ → multi-feature hooks
- utils/ → general utilities
- types/ → global domain types

Server shared/:
- middleware/ → authentication, error handling
- utils/ → logging, helpers
- database/ → connection setup
- services/ → truly cross-domain services

Do not place feature-specific logic in shared folders.

---

# Decision Framework

For every new file:

1. Identify the owning domain (organizations, grants, etc.).
2. Determine whether it is used by more than one domain.
3. If single-domain → place inside that feature.
4. If multi-domain → promote to shared root.
5. Update imports to respect domain boundaries.
6. Never import across sibling feature folders.

---

# Ownership Boundaries

Allowed:

organizations → shared  
grants → shared  
organizations → organizations subtree  

Not allowed:

organizations → grants/*  
grants → organizations/*  

If cross-domain reuse is needed, extract to shared/.

---

# PR Review Checklist

- [ ] Files are grouped by feature ownership, not by technical layer.
- [ ] React components are colocated with their feature domain.
- [ ] Express routes/controllers/services live inside their feature folder.
- [ ] Shared folders contain only multi-domain code.
- [ ] No cross-feature imports between organizations and grants.
- [ ] Features can be removed by deleting one subtree in both client and server.
- [ ] Folder decisions reduce merge conflicts across teams.

---

# Refactor Workflow

1. Select one feature (e.g., organizations).
2. Move its React components, hooks, API layer, and types into client/features/organizations.
3. Move its routes/controllers/services into server/features/organizations.
4. Keep only proven shared logic in shared/.
5. Update imports incrementally.
6. Run lint/tests after each move.
7. Remove orphaned files and stale exports.

---

# Expected Review Output Format

### Findings
- critical: placement that breaks feature ownership or introduces cross-domain coupling
- warning: likely premature promotion to shared or unclear reuse scope
- ok: correctly colocated and ownership-aligned

### Suggested Moves
- Source path → Target path
- One-line justification tied to ownership or reuse scope

### Final Verdict
- pass → ownership boundaries are respected
- revise → feature isolation is violated or reuse assumptions are unclear