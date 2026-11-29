import { describe, expect, it } from "vitest";

import { composeImageLayers } from "../src";

describe("composeImageLayers", () => {
    it("lays layers over an opaque base in order, by their alpha and their opacity", () => {
        const base = { channels: 3, data: [0, 0, 255] };
        const red = { data: [255, 0, 0, 255], opacity: 0.5 };
        const hidden = { data: [0, 255, 0, 0], opacity: 1 };
        expect([...composeImageLayers(1, base, [red, hidden])]).toEqual([128, 0, 128, 255]);
    });

    it("lays layers on transparency without a base, and keeps the alpha of an RGBA base", () => {
        expect([...composeImageLayers(1, undefined, [{ data: [255, 0, 0, 128], opacity: 1 }])]).toEqual([255, 0, 0, 128]);
        expect([...composeImageLayers(1, { channels: 4, data: [10, 20, 30, 40] }, [])]).toEqual([10, 20, 30, 40]);
    });

    it("reads a single-channel base as grey, and skips a layer of no opacity", () => {
        expect([...composeImageLayers(1, { channels: 1, data: [90] }, [{ data: [255, 0, 0, 255], opacity: 0 }])]).toEqual([90, 90, 90, 255]);
    });

    it("refuses a size or a base it cannot read", () => {
        expect(() => composeImageLayers(-1, undefined, [])).toThrow(RangeError);
        expect(() => composeImageLayers(1, { channels: 0, data: [] }, [])).toThrow(RangeError);
    });
});
