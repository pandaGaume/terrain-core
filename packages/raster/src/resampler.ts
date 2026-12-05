// Component: SPX-DEM-001; documentation: ../../dem/COMPONENT.md
import { TileNeighbor } from "@spacexr/tiles";

import { allocateLike, type IRasterGrid } from "./raster-grid";
import { generateChildRaster, interpolateLattice, type LatticeSampler, type RasterInterpolation } from "./resampling";

/**
 * Resampling method: how a value between the samples of a raster level is interpolated. Any implementation can replace
 * the built-in ones, such as a kernel of its own or a learned refinement.
 */
export interface IResamplingMethod {
    readonly name: string;
    /**
     * Value at a continuous position of a sample lattice, in sample units: `(x, y)` lies between samples `floor(x)` and
     * `floor(x) + 1`. `sample` returns `NaN` for a missing sample.
     */
    interpolate(sample: LatticeSampler, x: number, y: number): number;
}

/** A built-in method, one of the {@link RasterInterpolation} kernels; `cubic` takes a faster path giving the same values. */
export function resamplingMethod(interpolation: RasterInterpolation): IResamplingMethod & { readonly interpolation: RasterInterpolation } {
    return { name: interpolation, interpolation, interpolate: (sample, x, y) => interpolateLattice(sample, x, y, interpolation) };
}

/** What a strategy receives to make one child of a raster tile. */
export interface IResamplingInput<TData extends IRasterGrid["data"] = IRasterGrid["data"]> {
    /** The parent at `TileNeighbor.C` and the neighbours the strategy asked for, indexed by {@link TileNeighbor}. */
    neighborhood: readonly (IRasterGrid<TData> | undefined)[];
    /** Column of the child in its parent, 0 west and 1 east. */
    column: number;
    /** Row of the child in its parent, 0 north and 1 south. */
    row: number;
    /**
     * How the parent holds its samples: `point`, `(w + 1) x (h + 1)` samples with its shared edges; `lattice`, `w x h`
     * samples of the corner lattice, as tiles generated from an `area` source; `pixels`, `w x h` pixels of an `area`
     * source. The child holds samples like the parent, `lattice` for a `pixels` parent.
     */
    samples: "point" | "lattice" | "pixels";
}

/**
 * Resampling strategy: which rasters a generated tile is made from, and how its samples are placed on theirs. It
 * resamples with any {@link IResamplingMethod}.
 */
export interface IResamplingStrategy {
    readonly name: string;
    /** Neighbours of the parent the strategy reads besides the parent; a missing one is passed as `undefined`. */
    readonly neighbors: readonly TileNeighbor[];
    /** Makes the child of the parent at `column`, `row`. */
    resample<TData extends IRasterGrid["data"]>(input: IResamplingInput<TData>, method: IResamplingMethod): IRasterGrid<TData>;
}

/** A strategy and a method: how a raster pyramid makes the tiles below its source. */
export interface IRasterResampling {
    strategy: IResamplingStrategy;
    method: IResamplingMethod;
}

const NEIGHBORS: readonly TileNeighbor[] = [TileNeighbor.NW, TileNeighbor.N, TileNeighbor.NE, TileNeighbor.W, TileNeighbor.E, TileNeighbor.SW, TileNeighbor.S, TileNeighbor.SE];

/**
 * Reads the parent alone. A child of a `point` parent places its samples on the lattice of the parent, `(c * w + i) / 2`;
 * the samples of an edge only read that edge of the parent, so neighbouring children keep identical edges without their
 * neighbours, across any topology. Suited to `point` sources, such as the faces of a cube.
 */
export const PARENT_RESAMPLING: IResamplingStrategy = {
    name: "parent",
    neighbors: [],
    resample<TData extends IRasterGrid["data"]>(input: IResamplingInput<TData>, method: IResamplingMethod): IRasterGrid<TData> {
        const parent = input.neighborhood[TileNeighbor.C];
        if (!parent) throw new RangeError("The parent is required.");
        if (input.samples !== "point") return NEIGHBORHOOD_RESAMPLING.resample({ ...input, neighborhood: [undefined, undefined, undefined, undefined, parent] }, method);
        const { width, height, channels } = parent;
        const cellsX = width - 1;
        const cellsY = height - 1;
        const data = allocateLike(parent.data, parent.data.length);
        for (let channel = 0; channel < channels; channel++) {
            const sample: LatticeSampler = (x, y) => (x < 0 || y < 0 || x > cellsX || y > cellsY ? Number.NaN : parent.data[(y * width + x) * channels + channel]!);
            for (let j = 0; j < height; j++) {
                const y = (input.row * cellsY + j) / 2;
                const onEdgeY = j === 0 || j === cellsY;
                for (let i = 0; i < width; i++) {
                    const x = (input.column * cellsX + i) / 2;
                    // A sample of an edge reads that edge alone: the neighbour across it computes the same value.
                    const onEdgeX = i === 0 || i === cellsX;
                    const value = onEdgeY
                        ? method.interpolate((sx) => sample(sx, y), x, 0)
                        : onEdgeX
                          ? method.interpolate((_sx, sy) => sample(x, sy), 0, y)
                          : method.interpolate(sample, x, y);
                    data[(j * width + i) * channels + channel] = value;
                }
            }
        }
        return { width, height, channels, data };
    },
};

/**
 * Reads the parent and its eight neighbours as one lattice, so that children of neighbouring parents interpolate the
 * same samples and agree along their edges, smooth across them. Missing neighbours repeat the edges of the parent. Suited
 * to `area` sources on a pyramid with one lattice, such as Web Mercator.
 */
export const NEIGHBORHOOD_RESAMPLING: IResamplingStrategy = {
    name: "neighborhood",
    neighbors: NEIGHBORS,
    resample<TData extends IRasterGrid["data"]>(input: IResamplingInput<TData>, method: IResamplingMethod): IRasterGrid<TData> {
        if (input.samples === "point") return PARENT_RESAMPLING.resample(input, method);
        return generateChildRaster(input.neighborhood, input.column, input.row, method, input.samples === "pixels" ? "pixels" : "lattice");
    },
};
