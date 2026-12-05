# Junction contacts of the instance cut

Date: 5 December 2026. Branch `fix/junction-contacts`, from `main`.

## Change impact

**Request.** The user saw steps along tile junctions of the Moon terrain (one side higher than the other, T shapes where the corner of a fine tile lies in the middle of a coarse edge), the same with and without the runtime fix of `3d-tiles-core`. The user asked that both sides of a junction read the same data, as the SpaceXR renderer of 2024 did (`webmap.vertex.glsl`: neighbour DEM layers passed to the shader in `demIds`, one owner per shared sample), with the coarse side adapting to the finer one, and the CPU passing neighbour indices instead of choosing data.

**Cause.** `connect` gives each instance one terrain tile per edge, the coarsest among the instance and the instances across that edge. The choice is not shared: a coarse instance compares all its neighbours along an edge, each fine neighbour compares only itself and the coarse instance. When the data levels along one edge differ (a provisional tile, or a DEM tile above the tile with stepwise elevation), two sides of the same segment read two different DEM tiles.

**Components.** `@spacexr/raster`, `drape-instances.ts`. `IDrapeInstance` gains `edgeContacts` (instances across each edge, with the fractions `from` and `to` of the edge each touches, ordered along the edge in the frame of the instance, from `ITileTopology.areaIn`, so quarter turns across cube faces are included) and `cornerContacts` (instances touching each corner point, the instance included, without duplicates). `edgeTerrain`, `cornerTerrain`, `coarserEdgeLevels` and the legacy `update` path are unchanged: existing renderers get the same values. `SPX-DEM-001` is not touched. The federated component index (`../atmosphere-core-r1-7-1/docs/architecture/COMPONENT_INDEX.md`) is not present in this workspace and could not be read.

**Execution path.** In `connect`, for each edge, the leaves found by `acrossEdge` are mapped to their area in the frame of the instance and clipped to the edge; for each corner, the leaves found by `atCorner` are kept. The renderer (spacexr-rendering, GPU terrain engine) reads each edge and corner point from the finest data among the instances touching it.

**Invariants.** The contacts of an edge cover it once, from 0 to 1, in order. A point in the middle of a coarse edge where two finer instances meet has the same set of instances from the coarse side (its two contacts and itself) and from each finer side (its corner contacts).

**Costs.** One `areaIn` per contact of each edge, at each `connect`: `COST_NOT_ISOLATED`, not measured.

## Verification

`junction-contacts.test.ts`: the contacts of a coarse edge with neighbours one and two levels finer, the same set of instances at a T junction from the three sides, and on the cube, with tiles split along face edges, contacts that cover each edge once and whose ends are boundary points of the neighbour (3D directions compared). 100 tests of the package pass.
