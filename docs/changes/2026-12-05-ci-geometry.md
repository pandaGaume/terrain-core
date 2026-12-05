# CI builds geometry_ts before 3d-tiles-core

Date: 5 December 2026. Branch `fix/ci-geometry`, from `main`.

## Change impact

**Request.** The user asked to put the tested fixes on `main` of terrain-core, 3d-tiles-core and spacexr-rendering. The CI of terrain-core then failed at "Build core".

**Cause.** `main` of 3d-tiles-core now depends on `@spacexr/geometry` (`"file:../../geometry_ts"` in `node/package.json`), which its own CI checks out and builds. The CI of terrain-core checked out 3d-tiles-core and spacexr-tiling only, so the declarations of `@spacexr/runtime` could not find `@spacexr/geometry` (`TS2307` in `src/spatial/ecef.ts`).

**Components.** `.github/workflows/ci.yml` only: it checks out `pandaGaume/geometry_ts` next to the other repositories and builds it before 3d-tiles-core, as the CI of 3d-tiles-core does. No source, package or component documentation changes. `SPX-DEM-001` is not touched.

**Costs.** One more checkout and build in each CI run: `COST_NOT_ISOLATED`, not measured.

## Verification

The run on the branch must pass "Build core" and "Check terrain".
