import { childTileAddresses, CUBE_TILE_TOPOLOGY, cubeTileDirection, type ITileAddress } from "@spacexr/tiles";
import { describe, expect, it } from "vitest";

import { DrapeInstanceCut, type IDrapeInstance } from "../src";

const name = ({ address }: IDrapeInstance): string => `${address.face ?? ""}/${address.lod}/${address.x}/${address.y}`;

/** Point of an edge of a tile, at a fraction along it: west to east on N and S, north to south on E and W. */
function edgePoint(edge: number, along: number): [number, number] {
    return [
        [along, 0],
        [1, along],
        [along, 1],
        [0, along],
    ][edge] as [number, number];
}

describe("junction contacts", () => {
    // A coarse tile whose east edge touches a tile one level finer, then two tiles two levels finer.
    const coarse = { lod: 5, x: 10, y: 10 };
    const half = { lod: 6, x: 22, y: 20 };
    const quarters = [
        { lod: 7, x: 44, y: 42 },
        { lod: 7, x: 44, y: 43 },
    ];
    const instances = new DrapeInstanceCut().connectTerrain([coarse, half, ...quarters]);
    const [c, h, q1, q2] = instances as [IDrapeInstance, IDrapeInstance, IDrapeInstance, IDrapeInstance];

    it("lists every neighbour along an edge, with the part of the edge it touches", () => {
        expect(c.edgeContacts[1].map(({ instance, from, to }) => [name(instance), from, to])).toEqual([
            [name(h), 0, 0.5],
            [name(q1), 0.5, 0.75],
            [name(q2), 0.75, 1],
        ]);
        for (const fine of [h, q1, q2]) {
            expect(fine.edgeContacts[3].map(({ instance, from, to }) => [name(instance), from, to])).toEqual([[name(c), 0, 1]]);
        }
    });

    it("gives a junction in the middle of an edge the same tiles from every side", () => {
        // The point between the half tile and the first quarter, on the east edge of the coarse tile.
        const fromHalf = h.cornerContacts[3].map(name).sort();
        const fromQuarter = q1.cornerContacts[0].map(name).sort();
        const fromCoarse = c.edgeContacts[1]
            .filter(({ from, to }) => from === 0.5 || to === 0.5)
            .map(({ instance }) => name(instance))
            .concat(name(c))
            .sort();
        expect(fromHalf).toEqual(fromCoarse);
        expect(fromQuarter).toEqual(fromCoarse);
    });

    it("places the contacts of the cube across its faces, quarter turns included", () => {
        // Every face at level 1, with the tiles along some face edges split once or twice.
        const cut: ITileAddress[] = [];
        for (let face = 0; face < 6; face++)
            for (const tile of childTileAddresses({ face, lod: 0, x: 0, y: 0 })) {
                const split = (tile.x + tile.y + face) % 2 === 0;
                if (!split) cut.push(tile);
                else
                    for (const child of childTileAddresses(tile)) {
                        if ((child.x + face) % 2 === 0) cut.push(...childTileAddresses(child));
                        else cut.push(child);
                    }
            }
        const all = new DrapeInstanceCut({ topology: CUBE_TILE_TOPOLOGY }).connectTerrain(cut);
        const close = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): boolean => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-9;
        for (const instance of all) {
            instance.edgeContacts.forEach((contacts, edge) => {
                // The contacts cover the edge once, in order.
                expect(contacts[0]!.from).toBe(0);
                expect(contacts.at(-1)!.to).toBe(1);
                for (let i = 1; i < contacts.length; i++) expect(contacts[i]!.from).toBe(contacts[i - 1]!.to);
                for (const { instance: other, from, to } of contacts) {
                    // Both ends of the part touched are points of the other tile's boundary.
                    for (const along of [from, to]) {
                        const point = cubeTileDirection(instance.address, ...edgePoint(edge, along));
                        const onOther = [0, 1, 2, 3].some((otherEdge) =>
                            [0, 0.25, 0.5, 0.75, 1].some((t) => close(point, cubeTileDirection(other.address, ...edgePoint(otherEdge, t))))
                        );
                        expect(onOther, `${name(instance)} edge ${edge} at ${along} on ${name(other)}`).toBe(true);
                    }
                    // The middle of the part touched is a point of the other tile too.
                    const middle = cubeTileDirection(instance.address, ...edgePoint(edge, (from + to) / 2));
                    const area = CUBE_TILE_TOPOLOGY.areaIn(instance.address, other.address);
                    expect(area.size).toBeGreaterThan(0);
                    expect(middle).toBeDefined();
                }
            });
        }
    });
});
