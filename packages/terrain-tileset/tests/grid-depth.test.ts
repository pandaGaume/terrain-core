import { GeodeticSystem } from "@spacexr/geodesy";
import { CubeTileSurface, ReferenceSurface } from "@spacexr/tiles";
import { describe, expect, it } from "vitest";

import { cubeTiling, gridMaxLOD, terrainDepth, webMercatorTiling } from "../src";

const cellOf = (tiling: { rootSpan: number }, cells: number, lod: number) => tiling.rootSpan / (cells * 2 ** lod);

describe("gridMaxLOD", () => {
    it("goes down to the first level whose cells reach the finest size, from the size of the body and its projection", () => {
        const earth = webMercatorTiling(GeodeticSystem.WGS84);
        const moon = cubeTiling(new CubeTileSurface(ReferenceSurface.sphere(1_737_400)));
        for (const tiling of [earth, moon]) {
            const lod = gridMaxLOD(tiling, { cells: 64, finestCellMeters: 1 });
            expect(cellOf(tiling, 64, lod)).toBeLessThanOrEqual(1);
            expect(cellOf(tiling, 64, lod - 1)).toBeGreaterThan(1);
        }
        // The Earth is larger than the Moon: its grids go deeper for the same cells.
        expect(gridMaxLOD(earth, { cells: 64, finestCellMeters: 1 })).toBe(20);
        expect(gridMaxLOD(moon, { cells: 64, finestCellMeters: 1 })).toBe(16);
        // Finer cells, one level deeper per halving.
        expect(gridMaxLOD(moon, { cells: 64, finestCellMeters: 0.5 })).toBe(17);
    });

    it("gives every body the depths of its grids and of its DEM, resampled below the source", () => {
        const moon = cubeTiling(new CubeTileSurface(ReferenceSurface.sphere(1_737_400)));
        // DEM tiles of 256 cells to level 12, grids of 64 cells: the grids reach 1 m at level 16, the DEM is resampled to 14.
        expect(terrainDepth(moon, { cells: 64, demTileCells: 256, sourceMaxLOD: 12, finestCellMeters: 1 })).toEqual({
            levelsPerDemTile: 2,
            gridMaxLOD: 16,
            demMaxLOD: 14,
        });
        // A source finer than 1 m is drawn to its deepest samples, without resampling.
        expect(terrainDepth(moon, { cells: 64, demTileCells: 256, sourceMaxLOD: 17, finestCellMeters: 1 })).toEqual({
            levelsPerDemTile: 2,
            gridMaxLOD: 19,
            demMaxLOD: 17,
        });
    });

    it("never cuts data finer than the finest size", () => {
        const moon = cubeTiling(new CubeTileSurface(ReferenceSurface.sphere(1_737_400)));
        expect(gridMaxLOD(moon, { cells: 64, finestCellMeters: 1, dataMaxLOD: 19 })).toBe(19);
        expect(gridMaxLOD(moon, { cells: 64, finestCellMeters: 1, dataMaxLOD: 12 })).toBe(16);
        expect(() => gridMaxLOD(moon, { cells: 64, finestCellMeters: 0 })).toThrow(RangeError);
    });
});
