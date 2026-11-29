import type { ITileMetrics } from "@spacexr/tiles";
import { ShapeCollection } from "./shape-collection";
import { VectorRasterSource } from "./vector-raster-source";
import type { IVectorRasterMetricsSpec, VectorRasterRequest, VectorRasterResponse } from "./vector-raster-worker";

/** Message endpoint of a worker scope, such as `self` in a dedicated worker. */
export interface IVectorRasterWorkerScope {
    addEventListener(type: "message", listener: (event: MessageEvent<VectorRasterRequest>) => void): void;
    postMessage(message: VectorRasterResponse, transfer: Transferable[]): void;
    /** Present on `MessagePort`, which only delivers messages once started. */
    start?(): void;
}

export interface IVectorRasterWorkerOptions {
    /** The tile metrics of a source, with the geodetic system of the application: the worker has no default one. */
    createMetrics(spec: IVectorRasterMetricsSpec): ITileMetrics;
    /** Overrides OffscreenCanvas allocation, as `IVectorRasterSourceOptions.createCanvas`. */
    createCanvas?: (size: number) => HTMLCanvasElement | OffscreenCanvas;
}

/**
 * Serves vector raster requests inside a worker, for a `WorkerVectorRasterizer`.
 *
 * Call it from the worker module of the application, for example
 * `installVectorRasterWorker(self, { createMetrics: (spec) => new WebMercatorTileMetrics(spec, WGS84) })`. Each source
 * opened keeps its prepared geometry and its tiles until it is closed; a tile is copied out of the cache and
 * transferred back.
 */
export function installVectorRasterWorker(scope: IVectorRasterWorkerScope, options: IVectorRasterWorkerOptions): void {
    const sources = new Map<number, VectorRasterSource | Error>();
    const fail = (id: number, error: unknown): void => scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) }, []);
    const open = (request: Extract<VectorRasterRequest, { type: "open" }>): VectorRasterSource | Error => {
        const { metrics, layers, style, styleLOD, tolerancePixels, cacheEntries } = request.description;
        try {
            const collection = new ShapeCollection(options.createMetrics(metrics), layers, tolerancePixels === undefined ? {} : { tolerancePixels });
            return new VectorRasterSource({
                collection,
                style,
                ...(styleLOD === undefined ? {} : { styleLOD }),
                ...(cacheEntries === undefined ? {} : { cacheEntries }),
                ...(options.createCanvas ? { createCanvas: options.createCanvas } : {}),
            });
        } catch (error) {
            return error instanceof Error ? error : new Error(String(error));
        }
    };
    scope.addEventListener("message", (event) => {
        const request = event.data;
        if (request.type === "close") return void sources.delete(request.source);
        if (request.type === "open") return void sources.set(request.source, open(request));
        const source = sources.get(request.source);
        if (!source) return fail(request.id, new Error("Unknown or closed vector raster source."));
        if (source instanceof Error) return fail(request.id, source);
        source.load(request.address).then(
            (image) => {
                if (!image) return scope.postMessage({ id: request.id, empty: true }, []);
                // The cache of the worker keeps its tile: a copy is transferred.
                const data = new Uint8ClampedArray(image.data);
                scope.postMessage({ id: request.id, width: image.width, height: image.height, data }, [data.buffer]);
            },
            (error: unknown) => fail(request.id, error)
        );
    });
    scope.start?.();
}
