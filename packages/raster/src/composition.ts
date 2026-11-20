/** Pixels of an image to lay layers over: `channels` values per texel, the first three read as colour. */
export interface IComposedBase {
    channels: number;
    data: ArrayLike<number>;
}

/** An RGBA layer, not premultiplied, laid with an opacity from 0 to 1. */
export interface IComposedLayer {
    data: ArrayLike<number>;
    opacity: number;
}

/**
 * Lays RGBA layers over an image of `size` by `size` texels, in order, the last on top: each layer is blended by its
 * alpha times its opacity. A base of one to three channels is opaque; without a base the layers lie on transparency.
 * Returns RGBA, not premultiplied.
 */
export function composeImageLayers(size: number, base: IComposedBase | undefined, layers: readonly IComposedLayer[]): Uint8ClampedArray {
    if (!Number.isInteger(size) || size < 0) throw new RangeError("The composed size must be a non-negative integer.");
    const texels = size * size;
    const out = new Uint8ClampedArray(texels * 4);
    if (base) {
        if (base.channels < 1) throw new RangeError("The base must have at least one channel.");
        for (let texel = 0; texel < texels; texel++) {
            const from = texel * base.channels,
                to = texel * 4;
            out[to] = base.data[from]!;
            out[to + 1] = base.data[from + Math.min(1, base.channels - 1)]!;
            out[to + 2] = base.data[from + Math.min(2, base.channels - 1)]!;
            out[to + 3] = base.channels >= 4 ? base.data[from + 3]! : 255;
        }
    }
    for (const layer of layers) {
        if (layer.opacity <= 0) continue;
        for (let texel = 0; texel < texels; texel++) {
            const at = texel * 4,
                alpha = (layer.data[at + 3]! / 255) * layer.opacity;
            if (alpha <= 0) continue;
            const under = out[at + 3]! / 255,
                total = alpha + under * (1 - alpha);
            for (let channel = 0; channel < 3; channel++) out[at + channel] = (layer.data[at + channel]! * alpha + out[at + channel]! * under * (1 - alpha)) / total;
            out[at + 3] = total * 255;
        }
    }
    return out;
}
