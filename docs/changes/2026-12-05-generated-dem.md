# Generated DEM levels read their exact parent and neighbours

Date: 5 December 2026. Branch `fix/generated-dem`, from `main`.

## Change impact

**Request.** The user saw vertical walls between terrain tiles of the Earth at the deepest zoom, worldwide. They vanished with `dem.generatedLevels: 0` (spacexr-rendering), which located the fault in the DEM levels generated below the source. The user asked to fix the generation.

**Cause.** With `tileCells` and `demTileCells` (64 and 256 cells for Mapzen), `DemPyramid` gives the `RasterPyramid` a `servingLevel` two levels up, which it passed to its `TilePyramid`. `generate` and `loadWithEdges` load the parent of a generated tile and the eight neighbours of the parent through `TilePyramid.load`, which applied that `servingLevel` too: each returned its ancestor two levels up, and `generateChildRaster` interpolated it as the parent or a neighbour. The generated heights came from another area, thousands of metres off.

**Components.** `@spacexr/raster`, `raster-pyramid.ts`, component `SPX-DEM-001` (`packages/dem/COMPONENT.md`, history entry added). The `TilePyramid` of a `RasterPyramid` no longer receives `servingLevel`; `RasterPyramid` applies it itself in `areaOf`, `load`, `retain`, `release` and `sampleAt` (through `levelAt`). Public signatures are unchanged. The federated component index (`../atmosphere-core-r1-7-1/docs/architecture/COMPONENT_INDEX.md`) is not present in this workspace and could not be read.

**Execution path.** A caller asking for a tile gets the raster serving it, as before. A tile generated below the source loads its exact parent and the exact neighbours of the parent, generated themselves level after level.

**Invariants.** The raster serving a tile is unchanged for callers. Generated rasters depend only on the source, not on `tileCells`.

**Costs.** No extra load expected; `COST_NOT_ISOLATED`, not measured.

**Possible regression.** A sparse source (dataset `servingLevel`) whose undeclared tile is generated with `loadWithEdges` now interpolates its exact parent instead of the ancestor serving that parent.

## Verification

`packages/dem/tests/dem-pyramid.test.ts`: a smooth surface, source to level 3, generation to level 6, terrain tiles of 4 cells over DEM tiles of 16 cells. The generated DEM tiles at level 6 stay within 20 m of the surface; before the change the error reached 3775 m. Whole terrain-core suite: 330 tests pass. Not yet checked visually on the Earth.
