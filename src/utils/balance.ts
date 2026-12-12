// Build-time reordering for two-column card grids.
//
// A CSS grid row is as tall as its tallest card, so a short card next to a
// long one is mostly empty space. This keeps the given order (recency) as the
// baseline but lets each card move at most `maxShift` places, choosing the
// order whose rows pair cards of similar height. Heights are estimated from
// text length; they only need to be right relative to each other.
// See docs/notes.md#card-grid-balancing-utilsbalancets-projects_certificatesastro.

export interface CardText {
    title: string;
    body?: string | null;
    subtitle?: string | null;
}

// Rough desktop metrics for Card.astro in a two-column grid (~540px of text
// width): body 0.95rem Inter at line-height 1.6, title 1.25rem at 1.3.
const BODY_CHARS_PER_LINE = 72;
const BODY_LINE_PX = 24;
const TITLE_CHARS_PER_LINE = 44;
const TITLE_LINE_PX = 26;
const SUBTITLE_PX = 40;
const CHROME_PX = 64; // card padding + header margin

export const estimateCardHeight = ({ title, body, subtitle }: CardText): number =>
    CHROME_PX +
    Math.ceil((title?.length ?? 0) / TITLE_CHARS_PER_LINE) * TITLE_LINE_PX +
    (subtitle ? SUBTITLE_PX : 0) +
    Math.ceil((body?.length ?? 0) / BODY_CHARS_PER_LINE) * BODY_LINE_PX;

interface Options {
    columns?: number;
    /** Most places a card may move from its baseline position. */
    maxShift?: number;
    /** Cost, in estimated px of row mismatch, of moving a card one place. */
    shiftPenalty?: number;
}

/**
 * Returns `items` reordered so that cards sharing a grid row have similar
 * estimated heights, with no card more than `maxShift` places from where it
 * started. Exhaustive search over that window: fine for the dozen or so cards
 * a section holds, and it runs once at build time.
 */
export function balanceRows<T>(
    items: T[],
    height: (item: T) => number,
    { columns = 2, maxShift = 2, shiftPenalty = 12 }: Options = {},
): T[] {
    const n = items.length;
    if (n <= columns) return items;

    const h = items.map(height);
    const used = new Array<boolean>(n).fill(false);
    const order: number[] = [];
    let best: number[] = items.map((_, i) => i);
    let bestCost = Infinity;

    const rowCost = (row: number[]) => Math.max(...row.map((i) => h[i])) - Math.min(...row.map((i) => h[i]));

    const search = (cost: number) => {
        if (cost >= bestCost) return;
        const pos = order.length;
        if (pos === n) {
            bestCost = cost;
            best = [...order];
            return;
        }
        // A card still unplaced once the window has passed it can never be placed.
        for (let i = 0; i < n; i++) {
            if (!used[i] && i < pos - maxShift) return;
        }
        for (let i = Math.max(0, pos - maxShift); i <= Math.min(n - 1, pos + maxShift); i++) {
            if (used[i]) continue;
            used[i] = true;
            order.push(i);
            let next = cost + Math.abs(i - pos) * shiftPenalty;
            if ((pos + 1) % columns === 0) next += rowCost(order.slice(pos + 1 - columns));
            search(next);
            order.pop();
            used[i] = false;
        }
    };

    search(0);
    return best.map((i) => items[i]);
}
