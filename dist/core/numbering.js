function naturalKey(value) {
    const key = [];
    for (const part of value.trim().split(/(\d+)/)) {
        if (part === "")
            continue;
        if (/^\d+$/.test(part))
            key.push(parseInt(part, 10));
        else
            key.push(part.toLowerCase());
    }
    return key.length > 0 ? key : [0];
}
/** Sorts hino numbers the way people read them: 2 before 10, 12 before "12a". */
export function compareNatural(a, b) {
    const ka = naturalKey(a);
    const kb = naturalKey(b);
    const n = Math.max(ka.length, kb.length);
    for (let i = 0; i < n; i += 1) {
        const x = ka[i];
        const y = kb[i];
        if (x === undefined)
            return -1;
        if (y === undefined)
            return 1;
        if (typeof x === "number" && typeof y === "number") {
            if (x !== y)
                return x - y;
        }
        else {
            const sx = String(x);
            const sy = String(y);
            if (sx !== sy)
                return sx < sy ? -1 : 1;
        }
    }
    return 0;
}
/**
 * After a reorder, position decides the number: the numbers the hinário already has
 * are dealt out again in list order. The SET is kept, so an hinário that starts at 0,
 * carries a "12a" or a duplicate (many do) survives being reordered.
 */
export function dealNumbers(hinos) {
    const numbers = hinos.map((hino) => hino.hnumero).sort(compareNatural);
    return hinos.map((hino, index) => hino.hnumero === numbers[index] ? hino : { ...hino, hnumero: numbers[index] });
}
/** Numbers the hinos 1 to n in list order. */
export function renumberSequential(hinos) {
    return hinos.map((hino, index) => {
        const hnumero = String(index + 1);
        return hino.hnumero === hnumero ? hino : { ...hino, hnumero };
    });
}
/** The number a hino added after `index` gets: one past the highest plain number. */
export function nextNumber(hinos) {
    let max = 0;
    for (const hino of hinos) {
        const n = /^\d+$/.test(hino.hnumero.trim()) ? parseInt(hino.hnumero, 10) : NaN;
        if (Number.isFinite(n) && n > max)
            max = n;
    }
    return String(max + 1);
}
