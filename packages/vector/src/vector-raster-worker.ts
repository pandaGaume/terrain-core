import type { ITileAddress } from "@spacexr/tiles";
import type { IRgbaImage } from "@spacexr/raster";
import type { IVectorGeoLayer, IVectorStyle } from "./types";

/** Tile metrics of a vector source as plain numbers: the worker builds its metrics from them. */
export interface IVectorRasterMetricsSpec {
    minLOD: number;
    maxLOD: number;
    tileSize: number;
}

/** Everything a worker needs to rasterize a vector source, structured-cloneable. */
export interface IVectorRasterDescription {
    metrics: IVectorRasterMetricsSpec;
    layers: readonly IVectorGeoLayer[];
    style: IVectorStyle;
    /** See `IVectorRasterSourceOptions.styleLOD`. */
    styleLOD?: number;
    /** See `IShapeCollectionOptions.tolerancePixels`. */
    tolerancePixels?: number;
    /** Tiles the worker keeps for this source, default 256. */
    cacheEntries?: number;
}

/** Request sent to a vector raster worker. */
export type VectorRasterRequest =
    | { type: "open"; source: number; description: IVectorRasterDescription }
    | { type: "load"; id: number; source: number; address: ITileAddress }
    | { type: "close"; source: number };

/** Response of a vector raster worker. `data`, RGBA, is transferred. */
export type VectorRasterResponse = { id: number; width: number; height: number; data: Uint8ClampedArray } | { id: number; empty: true } | { id: number; error: string };

/** Worker, or any port exchanging {@link VectorRasterRequest} and {@link VectorRasterResponse} messages. */
export interface IVectorRasterWorkerEndpoint {
    postMessage(message: VectorRasterRequest, transfer: Transferable[]): void;
    addEventListener(type: "message", listener: (event: MessageEvent<VectorRasterResponse>) => void): void;
    addEventListener(type: "error", listener: (event: Event) => void): void;
    /** Present on `MessagePort`, which only delivers messages once started. */
    start?(): void;
    terminate?(): void;
}

/** A vector source rasterized in a worker. */
export interface IWorkerVectorRaster {
    readonly tileSize: number;
    readonly maxLOD: number;
    readonly registration: "area";
    /** The transparent RGBA tile of an address, undefined when the worker gives none. */
    load(address: ITileAddress, signal?: AbortSignal): Promise<IRgbaImage | undefined>;
    /** Releases the source in its worker; later loads are refused. */
    close(): void;
}

interface IPendingTile {
    resolve: (image: IRgbaImage | undefined) => void;
    reject: (reason: unknown) => void;
    signal: AbortSignal | undefined;
    onAbort: () => void;
}

interface IWorkerState {
    endpoint: IVectorRasterWorkerEndpoint;
    pending: Map<number, IPendingTile>;
    sources: number;
}

/**
 * Rasterizes vector sources in a pool of workers running `installVectorRasterWorker` (from `@spacexr/vector/browser`).
 *
 * Each source opened goes to the worker holding the fewest sources, which keeps its geometry and its cache of tiles;
 * its tiles are drawn there and transferred back without copying. Aborting a load settles it immediately; the worker
 * still draws the tile, which stays in its cache. A worker error rejects every load pending on that worker.
 */
export class WorkerVectorRasterizer {
    private readonly workers: IWorkerState[];
    private nextId = 1;
    private nextSource = 1;

    public constructor(workers: IVectorRasterWorkerEndpoint | readonly IVectorRasterWorkerEndpoint[]) {
        const endpoints = Array.isArray(workers) ? [...(workers as readonly IVectorRasterWorkerEndpoint[])] : [workers as IVectorRasterWorkerEndpoint];
        if (endpoints.length === 0) throw new RangeError("WorkerVectorRasterizer requires at least one worker.");
        this.workers = endpoints.map((endpoint) => {
            const state: IWorkerState = { endpoint, pending: new Map(), sources: 0 };
            endpoint.addEventListener("message", (event: MessageEvent<VectorRasterResponse>) => this.settle(state, event.data));
            endpoint.addEventListener("error", (event: Event) => this.failAll(state, event));
            endpoint.start?.();
            return state;
        });
    }

    /** Number of loads waiting for a worker response. */
    public get pendingCount(): number {
        return this.workers.reduce((count, state) => count + state.pending.size, 0);
    }

    /** Sends a vector source to a worker. Its geometry is copied there once; the description is not kept here. */
    public open(description: IVectorRasterDescription): IWorkerVectorRaster {
        const state = this.workers.reduce((best, candidate) => (candidate.sources < best.sources ? candidate : best));
        const source = this.nextSource++;
        state.sources++;
        state.endpoint.postMessage({ type: "open", source, description }, []);
        let closed = false;
        return {
            tileSize: description.metrics.tileSize,
            maxLOD: description.metrics.maxLOD,
            registration: "area",
            load: (address, signal) => {
                if (closed) return Promise.reject(new Error("The vector raster source is closed."));
                return this.load(state, source, address, signal);
            },
            close: () => {
                if (closed) return;
                closed = true;
                state.sources--;
                state.endpoint.postMessage({ type: "close", source }, []);
            },
        };
    }

    /** Rejects pending loads and terminates the workers that support it. */
    public terminate(): void {
        for (const state of this.workers) {
            this.failAll(state, new Error("WorkerVectorRasterizer was terminated."));
            state.endpoint.terminate?.();
        }
    }

    private load(state: IWorkerState, source: number, address: ITileAddress, signal: AbortSignal | undefined): Promise<IRgbaImage | undefined> {
        if (signal?.aborted) return Promise.reject(signal.reason);
        const id = this.nextId++;
        return new Promise<IRgbaImage | undefined>((resolve, reject) => {
            const onAbort = (): void => {
                state.pending.delete(id);
                reject(signal!.reason);
            };
            state.pending.set(id, { resolve, reject, signal, onAbort });
            signal?.addEventListener("abort", onAbort, { once: true });
            state.endpoint.postMessage({ type: "load", id, source, address: { ...address } }, []);
        });
    }

    private settle(state: IWorkerState, response: VectorRasterResponse): void {
        const pending = state.pending.get(response.id);
        if (!pending) return;
        state.pending.delete(response.id);
        pending.signal?.removeEventListener("abort", pending.onAbort);
        if ("error" in response) pending.reject(new Error(response.error));
        else if ("empty" in response) pending.resolve(undefined);
        else pending.resolve({ width: response.width, height: response.height, channels: 4, data: response.data });
    }

    private failAll(state: IWorkerState, reason: unknown): void {
        const error = reason instanceof Error ? reason : new Error("A vector raster worker failed.", { cause: reason });
        for (const pending of state.pending.values()) {
            pending.signal?.removeEventListener("abort", pending.onAbort);
            pending.reject(error);
        }
        state.pending.clear();
    }
}
