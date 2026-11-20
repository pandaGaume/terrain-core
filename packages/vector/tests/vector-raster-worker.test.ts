import { describe, expect, it, vi } from "vitest";
import type { ITileMetrics } from "@spacexr/tiles";
import { VectorTileGeomType, WorkerVectorRasterizer, type IVectorGeoLayer, type IVectorRasterDescription, type IVectorRasterWorkerEndpoint } from "../src/index";
import { installVectorRasterWorker, type IVectorRasterWorkerScope } from "../src/browser";

const fakeMetrics = (spec: { minLOD: number; maxLOD: number; tileSize: number }): ITileMetrics =>
    ({
        ...spec,
        mapSize: (lod: number) => spec.tileSize * 2 ** lod,
        getLatLonToPointXY: (latitude: number, longitude: number, lod: number) => ({ x: longitude * 2 ** lod, y: latitude * 2 ** lod }),
        getTileXYToPointXY: (x: number, y: number) => ({ x: x * spec.tileSize, y: y * spec.tileSize }),
    }) as ITileMetrics;

const roads: IVectorGeoLayer[] = [
    {
        name: "roads",
        features: [
            {
                id: "road",
                type: VectorTileGeomType.LINESTRING,
                geometry: [
                    [
                        { longitude: 5, latitude: 5 },
                        { longitude: 25, latitude: 25 },
                    ],
                ],
            },
        ],
    },
];

const description = (overrides: Partial<IVectorRasterDescription> = {}): IVectorRasterDescription => ({
    metrics: { minLOD: 0, maxLOD: 4, tileSize: 256 },
    layers: roads,
    style: { layers: [{ sourceLayer: "roads", type: "line", color: "red", width: 3 }] },
    ...overrides,
});

/** A canvas whose pixels are all the value of the stroke count, so that each drawing is seen. */
function countingCanvas(): { createCanvas: (size: number) => OffscreenCanvas; strokes: () => number } {
    let strokes = 0;
    const createCanvas = (size: number) => {
        const context = {
            save: () => {},
            restore: () => {},
            resetTransform: () => {},
            clearRect: () => {},
            beginPath: () => {},
            rect: () => {},
            clip: () => {},
            setLineDash: () => {},
            moveTo: () => {},
            lineTo: () => {},
            stroke: () => void strokes++,
            getImageData: () => ({ data: new Uint8ClampedArray(size * size * 4).fill(strokes) }),
        };
        return { width: size, height: size, getContext: () => context } as unknown as OffscreenCanvas;
    };
    return { createCanvas, strokes: () => strokes };
}

/** A worker emulated by a MessageChannel, running installVectorRasterWorker on the other port. */
function channelWorker(createCanvas: (size: number) => OffscreenCanvas): { endpoint: IVectorRasterWorkerEndpoint; close: () => void } {
    const channel = new MessageChannel();
    installVectorRasterWorker(channel.port1 as unknown as IVectorRasterWorkerScope, { createMetrics: fakeMetrics, createCanvas });
    return {
        endpoint: channel.port2 as unknown as IVectorRasterWorkerEndpoint,
        close: () => {
            channel.port1.close();
            channel.port2.close();
        },
    };
}

describe("WorkerVectorRasterizer", () => {
    it("draws the tiles of a source in its worker, once each, and transfers them back", async () => {
        const canvas = countingCanvas();
        const worker = channelWorker(canvas.createCanvas);
        const rasterizer = new WorkerVectorRasterizer(worker.endpoint);
        const source = rasterizer.open(description());
        expect(source.tileSize).toBe(256);
        expect(source.maxLOD).toBe(4);
        const address = { lod: 1, x: 0, y: 0 };
        const a = await source.load(address);
        expect(a?.channels).toBe(4);
        expect(a?.width).toBe(256);
        expect(a?.data).toHaveLength(256 * 256 * 4);
        expect(a?.data[0]).toBe(1);
        // The second load comes from the cache of the worker: nothing drawn again.
        const b = await source.load(address);
        expect(b?.data[0]).toBe(1);
        expect(canvas.strokes()).toBe(1);
        expect(rasterizer.pendingCount).toBe(0);
        worker.close();
    });

    it("reports the errors of the worker on the load they concern", async () => {
        const worker = channelWorker(countingCanvas().createCanvas);
        const rasterizer = new WorkerVectorRasterizer(worker.endpoint);
        await expect(rasterizer.open(description()).load({ lod: 9, x: 0, y: 0 })).rejects.toThrow(/maxLOD/);
        await expect(rasterizer.open(description({ styleLOD: 99 })).load({ lod: 1, x: 0, y: 0 })).rejects.toThrow(/styleLOD/);
        worker.close();
    });

    it("refuses the loads of a source closed, and settles an aborted load at once", async () => {
        const worker = channelWorker(countingCanvas().createCanvas);
        const rasterizer = new WorkerVectorRasterizer(worker.endpoint);
        const source = rasterizer.open(description());
        const aborted = new AbortController();
        const loading = source.load({ lod: 1, x: 1, y: 1 }, aborted.signal);
        aborted.abort(new Error("cancelled"));
        await expect(loading).rejects.toThrow("cancelled");
        expect(rasterizer.pendingCount).toBe(0);
        source.close();
        await expect(source.load({ lod: 1, x: 0, y: 0 })).rejects.toThrow(/closed/);
        worker.close();
    });

    it("spreads the sources over its workers, and rejects pending loads when terminated", async () => {
        const posted: number[] = [];
        const endpoint = (index: number): IVectorRasterWorkerEndpoint => ({
            postMessage: () => void posted.push(index),
            addEventListener: () => {},
            terminate: vi.fn(),
        });
        const endpoints = [endpoint(0), endpoint(1)];
        const rasterizer = new WorkerVectorRasterizer(endpoints);
        rasterizer.open(description());
        rasterizer.open(description());
        expect(posted).toEqual([0, 1]);
        const pending = rasterizer.open(description()).load({ lod: 0, x: 0, y: 0 });
        rasterizer.terminate();
        await expect(pending).rejects.toThrow(/terminated/);
        expect(endpoints[0]!.terminate).toHaveBeenCalled();
        expect(() => new WorkerVectorRasterizer([])).toThrow(RangeError);
    });
});
