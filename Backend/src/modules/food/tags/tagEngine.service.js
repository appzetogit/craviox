/**
 * Tag engine: Bestseller, Trending and Top rated, worked out from real orders,
 * plus admin overrides and the restaurant's own Recommended dishes.
 *
 * Four independent tags:
 *   bestseller  automatic: weighted score over genuine orders, ranked within a
 *               zone (restaurants) or within the restaurant (dishes)
 *   trending    automatic: recent window vs the window before it
 *   top_rated   automatic: rating with a minimum review count
 *   recommended manual: a restaurant's own pick for a dish (food_items.isRecommended),
 *               or an admin's pick for a restaurant
 *
 * Storage:
 *   food_tag_assignments  one row per (entity, tag, source). `auto` rows belong to
 *                         the scheduled run; `manual` rows are admin overrides and
 *                         win until they expire or are removed (active=false is a
 *                         forced removal).
 *   food_tag_history      every change, automatic or manual.
 *   food_restaurants.tags / highlightBadge, food_items.tags
 *                         the effective result, copied onto the rows so customer
 *                         listings read it with no join.
 *
 * Genuine order: orderStatus 'delivered' and not refunded. Cancelled orders
 * never count towards sales; they only feed the completion and cancellation
 * rates. Each customer's orders are capped per window (maxOrdersPerCustomer), so
 * one account cannot order a kitchen into the list.
 */
import { prisma } from '../../../config/prisma.js';
import { ValidationError } from '../../../core/auth/errors.js';
import { isId } from '../../../utils/helpers.js';
import { logger } from '../../../utils/logger.js';
import { invalidateCache } from '../../../middleware/cache.js';

/** Customer responses that carry tags. */
const clearTagCaches = () =>
    Promise.all(['restaurants:*', 'restaurant_detail:*', 'restaurant_menu:*', 'public_foods:*', 'search_unified:*']
        .map((k) => invalidateCache(k).catch(() => {})));

export const TAGS = Object.freeze({
    BESTSELLER: 'bestseller',
    TRENDING: 'trending',
    TOP_RATED: 'top_rated',
    RECOMMENDED: 'recommended',
});
export const AUTO_TAGS = [TAGS.BESTSELLER, TAGS.TRENDING, TAGS.TOP_RATED];
/** Order a card shows a single badge in: the strongest signal first. */
export const TAG_PRIORITY = [TAGS.BESTSELLER, TAGS.TOP_RATED, TAGS.TRENDING, TAGS.RECOMMENDED];
const RESTAURANT_TAGS = [...AUTO_TAGS, TAGS.RECOMMENDED];
const DISH_TAGS = [...AUTO_TAGS, TAGS.RECOMMENDED];

const DEFAULT_WEIGHTS = {
    orders7: 0.25, orders30: 0.25, rating: 0.15, repeat: 0.1,
    completion: 0.1, cancellation: 0.1, growth: 0.05,
};
const WEIGHT_KEYS = Object.keys(DEFAULT_WEIGHTS);

/** Bayesian prior so one 5-star review does not outrank a hundred 4.6s. */
const RATING_PRIOR = 3.5;
const RATING_PRIOR_WEIGHT = 10;
/** Growth beyond +300% counts as +300%: a jump from 1 order to 9 is noise. */
const GROWTH_CAP = 3;

const RESTAURANT_CANCELLED = ['cancelled_by_restaurant', 'cancelled_by_admin'];
const ALL_CANCELLED = ['cancelled_by_user', ...RESTAURANT_CANCELLED];

// ---------------------------------------------------------------- settings

const INT_SETTINGS = {
    shortWindowDays: [1, 60], longWindowDays: [2, 365], maxOrdersPerCustomer: [1, 100],
    restaurantMinOrders: [0, 100000], restaurantTopN: [1, 1000],
    dishMinOrders: [0, 100000], dishTopN: [1, 100],
    trendingMinGrowthPct: [1, 10000], trendingMinRecentOrders: [0, 100000],
    dishTrendingMinRecentOrders: [0, 100000],
    topRatedMinReviews: [0, 1000000], dishTopRatedMinReviews: [0, 1000000],
};

const toPlainSettings = (row) => ({
    ...row,
    topRatedMinRating: Number(row.topRatedMinRating),
    weights: { ...DEFAULT_WEIGHTS, ...(row.weights || {}) },
});

export async function getTagSettings() {
    const row = await prisma.foodTagSettings.upsert({
        where: { id: 'default' },
        create: { id: 'default' },
        update: {},
    });
    return toPlainSettings(row);
}

export async function updateTagSettings(body = {}) {
    const data = {};
    if (body.autoEnabled !== undefined) data.autoEnabled = body.autoEnabled === true || body.autoEnabled === 'true';
    if (body.timezone !== undefined) {
        const tz = String(body.timezone).trim();
        try {
            new Intl.DateTimeFormat('en-US', { timeZone: tz });
        } catch {
            throw new ValidationError('timezone must be an IANA name such as Asia/Kolkata');
        }
        data.timezone = tz;
    }
    for (const [key, [min, max]] of Object.entries(INT_SETTINGS)) {
        if (body[key] === undefined) continue;
        const n = Number(body[key]);
        if (!Number.isInteger(n) || n < min || n > max) {
            throw new ValidationError(`${key} must be a whole number from ${min} to ${max}`);
        }
        data[key] = n;
    }
    if (body.topRatedMinRating !== undefined) {
        const n = Number(body.topRatedMinRating);
        if (!(n >= 1 && n <= 5)) throw new ValidationError('topRatedMinRating must be between 1 and 5');
        data.topRatedMinRating = Math.round(n * 10) / 10;
    }
    if (body.weights !== undefined) {
        const w = {};
        for (const key of WEIGHT_KEYS) {
            const n = Number(body.weights?.[key] ?? DEFAULT_WEIGHTS[key]);
            if (!(n >= 0 && n <= 1)) throw new ValidationError(`weights.${key} must be between 0 and 1`);
            w[key] = n;
        }
        data.weights = w;
    }
    const current = await getTagSettings();
    const next = { ...current, ...data };
    if (next.longWindowDays < next.shortWindowDays) {
        throw new ValidationError('longWindowDays must be at least shortWindowDays');
    }
    const row = await prisma.foodTagSettings.update({ where: { id: 'default' }, data });
    return toPlainSettings(row);
}

// ----------------------------------------------------------------- windows

/** Milliseconds the zone is ahead of UTC at [date]. */
const tzOffsetMs = (date, timeZone) => {
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat('en-US', {
            timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit',
        }).formatToParts(date).map((p) => [p.type, p.value]),
    );
    const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    return asUtc - Math.floor(date.getTime() / 1000) * 1000;
};

/** The instant local midnight began today in [timeZone]. */
export const startOfLocalDay = (now, timeZone) => {
    const local = new Date(now.getTime() + tzOffsetMs(now, timeZone));
    const midnightAsUtc = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
    return new Date(midnightAsUtc - tzOffsetMs(new Date(midnightAsUtc), timeZone));
};

/**
 * Whole local days ending at the start of today, so every run on the same day
 * sees the same numbers: short [end-S, end), long [end-L, end) and the short
 * window before it, prev [end-2S, end-S), for growth.
 */
export const tagWindows = (settings, now = new Date()) => {
    const end = startOfLocalDay(now, settings.timezone);
    const day = 24 * 60 * 60 * 1000;
    const shortStart = new Date(end.getTime() - settings.shortWindowDays * day);
    const longStart = new Date(end.getTime() - settings.longWindowDays * day);
    const prevStart = new Date(end.getTime() - 2 * settings.shortWindowDays * day);
    return { end, shortStart, longStart, prevStart, from: new Date(Math.min(longStart, prevStart)) };
};

// ------------------------------------------------------------- aggregation

/**
 * Per-restaurant order statistics for the windows, in one query. Sales are
 * capped per customer; rates use every terminal order.
 */
async function restaurantOrderStats(w, cap) {
    const rows = await prisma.$queryRaw`
        WITH o AS (
            SELECT id, "restaurantId", "userId", "orderStatus"::text AS status,
                   "refundStatus"::text AS refund, "createdAt", "restaurantRating"
            FROM food_orders
            WHERE "createdAt" >= ${w.from} AND "createdAt" < ${w.end}
        ),
        per_customer AS (
            SELECT "restaurantId", "userId",
                   COUNT(*) FILTER (WHERE "createdAt" >= ${w.shortStart}) AS s,
                   COUNT(*) FILTER (WHERE "createdAt" >= ${w.longStart}) AS l,
                   COUNT(*) FILTER (WHERE "createdAt" >= ${w.prevStart} AND "createdAt" < ${w.shortStart}) AS p
            FROM o
            WHERE status = 'delivered' AND refund <> 'processed'
            GROUP BY 1, 2
        ),
        sales AS (
            SELECT "restaurantId",
                   SUM(LEAST(s, ${cap}))::int AS orders_short,
                   SUM(LEAST(l, ${cap}))::int AS orders_long,
                   SUM(LEAST(p, ${cap}))::int AS orders_prev,
                   COUNT(*) FILTER (WHERE l > 0)::int AS customers,
                   COUNT(*) FILTER (WHERE l >= 2)::int AS repeat_customers
            FROM per_customer GROUP BY 1
        ),
        outcomes AS (
            SELECT "restaurantId",
                   COUNT(*) FILTER (WHERE status = 'delivered')::int AS delivered,
                   COUNT(*) FILTER (WHERE status = ANY(${ALL_CANCELLED}))::int AS cancelled,
                   COUNT(*) FILTER (WHERE status = ANY(${RESTAURANT_CANCELLED}))::int AS restaurant_cancelled,
                   COUNT(*) FILTER (WHERE refund = 'processed')::int AS refunded
            FROM o WHERE "createdAt" >= ${w.longStart}
            GROUP BY 1
        )
        SELECT COALESCE(s."restaurantId", x."restaurantId") AS "restaurantId",
               COALESCE(orders_short, 0) AS "ordersShort", COALESCE(orders_long, 0) AS "ordersLong",
               COALESCE(orders_prev, 0) AS "ordersPrev", COALESCE(customers, 0) AS customers,
               COALESCE(repeat_customers, 0) AS "repeatCustomers",
               COALESCE(delivered, 0) AS delivered, COALESCE(cancelled, 0) AS cancelled,
               COALESCE(restaurant_cancelled, 0) AS "restaurantCancelled", COALESCE(refunded, 0) AS refunded
        FROM sales s FULL OUTER JOIN outcomes x ON x."restaurantId" = s."restaurantId"`;
    return new Map(rows.map((r) => [String(r.restaurantId), r]));
}

/** Per-dish statistics: orders containing the dish, capped per customer. */
async function dishOrderStats(w, cap) {
    const rows = await prisma.$queryRaw`
        WITH o AS (
            SELECT id, "userId", "orderStatus"::text AS status, "refundStatus"::text AS refund, "createdAt"
            FROM food_orders
            WHERE "createdAt" >= ${w.from} AND "createdAt" < ${w.end}
        ),
        lines AS (
            SELECT DISTINCT oi."itemId", o.id, o."userId", o.status, o.refund, o."createdAt"
            FROM food_order_items oi JOIN o ON o.id = oi."orderId"
        ),
        per_customer AS (
            SELECT "itemId", "userId",
                   COUNT(*) FILTER (WHERE "createdAt" >= ${w.shortStart}) AS s,
                   COUNT(*) FILTER (WHERE "createdAt" >= ${w.longStart}) AS l,
                   COUNT(*) FILTER (WHERE "createdAt" >= ${w.prevStart} AND "createdAt" < ${w.shortStart}) AS p
            FROM lines
            WHERE status = 'delivered' AND refund <> 'processed'
            GROUP BY 1, 2
        ),
        sales AS (
            SELECT "itemId",
                   SUM(LEAST(s, ${cap}))::int AS orders_short,
                   SUM(LEAST(l, ${cap}))::int AS orders_long,
                   SUM(LEAST(p, ${cap}))::int AS orders_prev,
                   COUNT(*) FILTER (WHERE l > 0)::int AS customers,
                   COUNT(*) FILTER (WHERE l >= 2)::int AS repeat_customers
            FROM per_customer GROUP BY 1
        ),
        outcomes AS (
            SELECT "itemId",
                   COUNT(*) FILTER (WHERE status = 'delivered')::int AS delivered,
                   COUNT(*) FILTER (WHERE status = ANY(${ALL_CANCELLED}))::int AS cancelled,
                   COUNT(*) FILTER (WHERE refund = 'processed')::int AS refunded
            FROM lines WHERE "createdAt" >= ${w.longStart}
            GROUP BY 1
        )
        SELECT COALESCE(s."itemId", x."itemId") AS "itemId",
               COALESCE(orders_short, 0) AS "ordersShort", COALESCE(orders_long, 0) AS "ordersLong",
               COALESCE(orders_prev, 0) AS "ordersPrev", COALESCE(customers, 0) AS customers,
               COALESCE(repeat_customers, 0) AS "repeatCustomers",
               COALESCE(delivered, 0) AS delivered, COALESCE(cancelled, 0) AS cancelled,
               COALESCE(refunded, 0) AS refunded
        FROM sales s FULL OUTER JOIN outcomes x ON x."itemId" = s."itemId"`;
    return new Map(rows.map((r) => [String(r.itemId), r]));
}

// ----------------------------------------------------------------- scoring

const EMPTY_STATS = {
    ordersShort: 0, ordersLong: 0, ordersPrev: 0, customers: 0, repeatCustomers: 0,
    delivered: 0, cancelled: 0, restaurantCancelled: 0, refunded: 0,
};

const adjustedRating = (rating, count) =>
    (Number(rating || 0) * count + RATING_PRIOR * RATING_PRIOR_WEIGHT) / (count + RATING_PRIOR_WEIGHT);

const growthOf = (s) => (s.ordersShort - s.ordersPrev) / Math.max(s.ordersPrev, 1);

/**
 * Weighted score for every candidate in one comparison group (a zone, or one
 * restaurant's dishes). Order counts are scaled against the group's best, so
 * a score only means something next to its neighbours.
 */
export function scoreGroup(candidates, weights) {
    const maxShort = Math.max(1, ...candidates.map((c) => c.stats.ordersShort));
    const maxLong = Math.max(1, ...candidates.map((c) => c.stats.ordersLong));
    for (const c of candidates) {
        const s = c.stats;
        const terminal = s.delivered + s.cancelled;
        const completion = terminal ? s.delivered / terminal : 1;
        const cancellation = terminal ? ((s.restaurantCancelled ?? s.cancelled) + s.refunded) / terminal : 0;
        const repeat = s.customers ? s.repeatCustomers / s.customers : 0;
        const growth = Math.min(Math.max(growthOf(s), 0), GROWTH_CAP) / GROWTH_CAP;
        const rating = adjustedRating(c.rating, c.ratingCount) / 5;
        const score =
            weights.orders7 * (s.ordersShort / maxShort) +
            weights.orders30 * (s.ordersLong / maxLong) +
            weights.rating * rating +
            weights.repeat * repeat +
            weights.completion * completion -
            weights.cancellation * Math.min(cancellation, 1) +
            weights.growth * growth;
        c.score = Math.round(score * 10000) / 10000;
        c.rates = {
            completion: Math.round(completion * 1000) / 10,
            cancellation: Math.round(cancellation * 1000) / 10,
            repeat: Math.round(repeat * 1000) / 10,
            growthPct: Math.round(growthOf(s) * 1000) / 10,
        };
    }
    return candidates;
}

/**
 * Bestseller / Trending / Top rated decisions for one group. Pure, so the
 * rules can be tested without a database.
 */
export function decideGroup(candidates, rules, groupLabel) {
    scoreGroup(candidates, rules.weights);
    const decisions = [];

    const eligible = candidates
        .filter((c) => c.stats.ordersLong >= rules.minOrders && c.stats.ordersLong > 0)
        .sort((a, b) => b.score - a.score || b.stats.ordersLong - a.stats.ordersLong);
    const rankOf = new Map(eligible.map((c, i) => [c.id, i + 1]));

    const trendingPool = candidates
        .filter((c) => c.stats.ordersShort >= Math.max(rules.trendingMinRecent, 1)
            && growthOf(c.stats) * 100 >= rules.trendingMinGrowthPct)
        .sort((a, b) => growthOf(b.stats) - growthOf(a.stats) || b.stats.ordersShort - a.stats.ordersShort);
    const trendRankOf = new Map(trendingPool.map((c, i) => [c.id, i + 1]));

    for (const c of candidates) {
        const s = c.stats;
        const stats = { ...s, ...c.rates, rating: Number(c.rating || 0), ratingCount: c.ratingCount };

        const rank = rankOf.get(c.id) ?? null;
        let reason;
        if (s.ordersLong < rules.minOrders || s.ordersLong === 0) {
            reason = `Needs ${rules.minOrders} completed orders in ${rules.longDays} days; has ${s.ordersLong}`;
        } else if (rank > rules.topN) {
            reason = `Ranked ${rank} of ${eligible.length} ${groupLabel}; only the top ${rules.topN} qualify`;
        } else {
            reason = `Ranked ${rank} of ${eligible.length} ${groupLabel} (score ${c.score}, ${s.ordersLong} orders in ${rules.longDays} days)`;
        }
        decisions.push({ c, tag: TAGS.BESTSELLER, active: rank !== null && rank <= rules.topN, score: c.score, rank, stats, reason });

        const tRank = trendRankOf.get(c.id) ?? null;
        const growthPct = Math.round(growthOf(s) * 100);
        decisions.push({
            c, tag: TAGS.TRENDING,
            active: tRank !== null && tRank <= rules.topN,
            score: Math.round(growthOf(s) * 10000) / 10000, rank: tRank, stats,
            reason: tRank === null
                ? `Needs ${rules.trendingMinRecent} orders in the last ${rules.shortDays} days and +${rules.trendingMinGrowthPct}% growth; has ${s.ordersShort} orders, ${growthPct >= 0 ? '+' : ''}${growthPct}%`
                : tRank > rules.topN
                    ? `Growth +${growthPct}% ranked ${tRank}; only the top ${rules.topN} qualify`
                    : `+${growthPct}% orders vs the previous ${rules.shortDays} days (${s.ordersPrev} → ${s.ordersShort})`,
        });

        const rated = Number(c.rating || 0) >= rules.topRatedMinRating && c.ratingCount >= rules.topRatedMinReviews;
        decisions.push({
            c, tag: TAGS.TOP_RATED, active: rated,
            score: Number(c.rating || 0), rank: null, stats,
            reason: rated
                ? `Rated ${Number(c.rating).toFixed(1)} from ${c.ratingCount} reviews`
                : `Needs ${rules.topRatedMinRating}+ from ${rules.topRatedMinReviews} reviews; has ${Number(c.rating || 0).toFixed(1)} from ${c.ratingCount}`,
        });
    }
    return decisions;
}

// --------------------------------------------------------------- run / persist

/** Comparison group for a restaurant: its zone, else its city. */
const groupKeyOf = (r) =>
    r.zoneId ? `zone:${r.zoneId}` : r.city ? `city:${String(r.city).trim().toLowerCase()}` : 'unzoned';

async function persistAutoDecisions(entityType, decisions, runAt) {
    const existing = await prisma.foodTagAssignment.findMany({
        where: { entityType, source: 'auto' },
        select: { id: true, entityId: true, tag: true, active: true, score: true, rank: true, reason: true },
    });
    const byKey = new Map(existing.map((e) => [`${e.entityId}:${e.tag}`, e]));
    const creates = [];
    const updates = [];
    const history = [];
    const seen = new Set();

    for (const d of decisions) {
        const key = `${d.c.id}:${d.tag}`;
        seen.add(key);
        const prev = byKey.get(key);
        // Rows are kept only for entities that have something to show or explain:
        // an active tag, an existing row, or sales in the window.
        if (!prev && !d.active && !d.c.stats.ordersLong && d.tag !== TAGS.TOP_RATED) continue;
        if (!prev && !d.active && d.tag === TAGS.TOP_RATED && !d.c.ratingCount) continue;
        const row = {
            restaurantId: d.c.restaurantId, zoneId: d.c.zoneId || null,
            active: d.active, score: d.score, rank: d.rank, stats: d.stats, reason: d.reason,
        };
        if (!prev) {
            creates.push({ entityType, entityId: d.c.id, tag: d.tag, source: 'auto', ...row });
        } else {
            updates.push({ id: prev.id, data: row });
        }
        if ((prev?.active ?? false) !== d.active) {
            history.push({
                entityType, entityId: d.c.id, restaurantId: d.c.restaurantId, tag: d.tag, source: 'auto',
                action: d.active ? 'granted' : 'revoked', score: d.score, reason: d.reason, createdAt: runAt,
            });
        }
    }

    // Entities that dropped out of the data entirely (deleted, unapproved).
    const gone = existing.filter((e) => !seen.has(`${e.entityId}:${e.tag}`));
    for (const e of gone.filter((g) => g.active)) {
        history.push({
            entityType, entityId: e.entityId, restaurantId: '', tag: e.tag, source: 'auto',
            action: 'revoked', reason: 'No longer listed', createdAt: runAt,
        });
    }

    // ponytail: one UPDATE per changed row inside a transaction; fine for tens
    // of thousands of rows a run. Switch to an UPDATE ... FROM jsonb_to_recordset
    // batch if runs start taking minutes.
    const BATCH = 500;
    for (let i = 0; i < creates.length; i += BATCH) {
        await prisma.foodTagAssignment.createMany({ data: creates.slice(i, i + BATCH), skipDuplicates: true });
    }
    for (let i = 0; i < updates.length; i += BATCH) {
        await prisma.$transaction(
            updates.slice(i, i + BATCH).map((u) => prisma.foodTagAssignment.update({ where: { id: u.id }, data: u.data })),
        );
    }
    if (gone.length) {
        await prisma.foodTagAssignment.deleteMany({ where: { id: { in: gone.map((g) => g.id) } } });
    }
    for (let i = 0; i < history.length; i += BATCH) {
        await prisma.foodTagHistory.createMany({ data: history.slice(i, i + BATCH) });
    }
    return { created: creates.length, updated: updates.length, removed: gone.length, changes: history.length };
}

/** Drop overrides whose expiry has passed, logging each. */
async function expireOverrides(now) {
    const expired = await prisma.foodTagAssignment.findMany({
        where: { source: 'manual', expiresAt: { lte: now } },
    });
    if (!expired.length) return [];
    await prisma.$transaction([
        prisma.foodTagAssignment.deleteMany({ where: { id: { in: expired.map((e) => e.id) } } }),
        prisma.foodTagHistory.createMany({
            data: expired.map((e) => ({
                entityType: e.entityType, entityId: e.entityId, restaurantId: e.restaurantId,
                tag: e.tag, source: 'manual', action: 'override_expired', reason: e.reason, actorId: e.actorId,
            })),
        }),
    ]);
    return expired;
}

/**
 * Recompute the effective tags of the given entities (all when [ids] is null)
 * and copy them onto food_restaurants / food_items: a live manual override
 * decides its tag, otherwise the automatic result does.
 */
export async function refreshEffectiveTags(entityType, ids = null, now = new Date()) {
    const where = {
        entityType,
        ...(ids ? { entityId: { in: ids } } : {}),
        // A restaurant's own Bestseller pick counts like an automatic tag, so an
        // admin override still beats it.
        OR: [{ source: 'auto', active: true }, { source: 'partner', active: true }, { source: 'manual' }],
    };
    const rows = await prisma.foodTagAssignment.findMany({
        where, select: { entityId: true, tag: true, source: true, active: true, expiresAt: true },
    });
    const manual = new Map();
    const auto = new Map();
    for (const r of rows) {
        if (r.source === 'manual') {
            if (r.expiresAt && r.expiresAt <= now) continue;
            manual.set(`${r.entityId}:${r.tag}`, r.active);
        } else {
            auto.set(`${r.entityId}:${r.tag}`, true);
        }
    }
    const allowed = entityType === 'restaurant' ? RESTAURANT_TAGS : AUTO_TAGS;
    const entityIds = new Set(rows.map((r) => r.entityId));
    const table = entityType === 'restaurant' ? prisma.foodRestaurant : prisma.foodItem;

    // Entities currently carrying tags must be included so a lost tag is cleared.
    const current = await table.findMany({
        where: ids ? { id: { in: ids } } : { tags: { isEmpty: false } },
        select: { id: true, tags: true },
    });
    for (const c of current) entityIds.add(c.id);
    const currentTags = new Map(current.map((c) => [c.id, c.tags || []]));

    const changes = [];
    for (const id of entityIds) {
        const tags = TAG_PRIORITY.filter((tag) => allowed.includes(tag)).filter((tag) => {
            const key = `${id}:${tag}`;
            return manual.has(key) ? manual.get(key) : auto.has(key);
        });
        const before = currentTags.get(id);
        if (before === undefined && !ids && !tags.length) continue;
        if (before && before.length === tags.length && before.every((t, i) => t === tags[i])) continue;
        changes.push({ id, tags, badge: tags[0] || null });
    }
    if (!changes.length) return 0;

    const json = JSON.stringify(changes);
    if (entityType === 'restaurant') {
        await prisma.$executeRaw`
            UPDATE food_restaurants r SET tags = v.tags, "highlightBadge" = v.badge
            FROM jsonb_to_recordset(${json}::jsonb) AS v(id text, tags text[], badge text)
            WHERE r.id = v.id`;
    } else {
        await prisma.$executeRaw`
            UPDATE food_items f SET tags = v.tags
            FROM jsonb_to_recordset(${json}::jsonb) AS v(id text, tags text[])
            WHERE f.id = v.id`;
    }
    await clearTagCaches();
    return changes.length;
}

let running = null;

/**
 * The scheduled job. Safe to call often: windows are whole days, so repeat
 * runs on the same day change nothing unless an override or setting did.
 */
export function runTagEngine(now = new Date()) {
    // One run at a time per process; a manual "recalculate" during a scheduled
    // run waits for it instead of racing it.
    if (!running) {
        running = runTagEngineOnce(now).finally(() => {
            running = null;
        });
    }
    return running;
}

async function runTagEngineOnce(now) {
    const started = Date.now();
    const settings = await getTagSettings();
    const expired = await expireOverrides(now);
    let summary;

    if (!settings.autoEnabled) {
        const active = await prisma.foodTagAssignment.findMany({ where: { source: 'auto', active: true } });
        if (active.length) {
            await prisma.$transaction([
                prisma.foodTagAssignment.updateMany({ where: { source: 'auto', active: true }, data: { active: false, reason: 'Automatic calculation is turned off' } }),
                prisma.foodTagHistory.createMany({
                    data: active.map((a) => ({
                        entityType: a.entityType, entityId: a.entityId, restaurantId: a.restaurantId, tag: a.tag,
                        source: 'auto', action: 'revoked', reason: 'Automatic calculation is turned off',
                    })),
                }),
            ]);
        }
        summary = { autoEnabled: false, revoked: active.length };
    } else {
        const w = tagWindows(settings, now);
        const cap = settings.maxOrdersPerCustomer;
        const [restaurants, dishes, rStats, dStats] = await Promise.all([
            prisma.foodRestaurant.findMany({
                where: { status: 'approved' },
                select: { id: true, zoneId: true, city: true, rating: true, totalRatings: true },
            }),
            prisma.foodItem.findMany({
                where: { approvalStatus: 'approved' },
                select: { id: true, restaurantId: true, rating: true, totalRatings: true },
            }),
            restaurantOrderStats(w, cap),
            dishOrderStats(w, cap),
        ]);
        const zoneOf = new Map(restaurants.map((r) => [r.id, r.zoneId]));

        const baseRules = {
            weights: settings.weights, longDays: settings.longWindowDays, shortDays: settings.shortWindowDays,
            trendingMinGrowthPct: settings.trendingMinGrowthPct, topRatedMinRating: settings.topRatedMinRating,
        };

        // Restaurants: compared only within their own zone (else city).
        const rGroups = new Map();
        for (const r of restaurants) {
            const key = groupKeyOf(r);
            if (!rGroups.has(key)) rGroups.set(key, []);
            rGroups.get(key).push({
                id: r.id, restaurantId: r.id, zoneId: r.zoneId,
                rating: Number(r.rating || 0), ratingCount: r.totalRatings || 0,
                stats: { ...EMPTY_STATS, ...(rStats.get(r.id) || {}) },
            });
        }
        const rDecisions = [];
        for (const [key, group] of rGroups) {
            rDecisions.push(...decideGroup(group, {
                ...baseRules, minOrders: settings.restaurantMinOrders, topN: settings.restaurantTopN,
                trendingMinRecent: settings.trendingMinRecentOrders, topRatedMinReviews: settings.topRatedMinReviews,
            }, key.startsWith('zone:') ? 'in this zone' : 'in this city'));
        }

        // Dishes: compared only with other dishes of the same restaurant, and each
        // needs its own minimum, so a busy kitchen cannot lift a slow dish.
        const dGroups = new Map();
        for (const d of dishes) {
            if (!zoneOf.has(d.restaurantId)) continue;
            if (!dGroups.has(d.restaurantId)) dGroups.set(d.restaurantId, []);
            dGroups.get(d.restaurantId).push({
                id: d.id, restaurantId: d.restaurantId, zoneId: zoneOf.get(d.restaurantId),
                rating: Number(d.rating || 0), ratingCount: d.totalRatings || 0,
                stats: { ...EMPTY_STATS, ...(dStats.get(d.id) || {}) },
            });
        }
        const dDecisions = [];
        for (const group of dGroups.values()) {
            dDecisions.push(...decideGroup(group, {
                ...baseRules, minOrders: settings.dishMinOrders, topN: settings.dishTopN,
                trendingMinRecent: settings.dishTrendingMinRecentOrders, topRatedMinReviews: settings.dishTopRatedMinReviews,
            }, 'dishes in this restaurant'));
        }

        const rResult = await persistAutoDecisions('restaurant', rDecisions, now);
        const dResult = await persistAutoDecisions('dish', dDecisions, now);
        summary = {
            autoEnabled: true,
            windows: { end: w.end, shortStart: w.shortStart, longStart: w.longStart, prevStart: w.prevStart },
            restaurants: { ...rResult, active: rDecisions.filter((d) => d.active).length },
            dishes: { ...dResult, active: dDecisions.filter((d) => d.active).length },
        };
    }

    const refreshed = {
        restaurants: await refreshEffectiveTags('restaurant', null, now),
        dishes: await refreshEffectiveTags('dish', null, now),
    };
    summary = { ...summary, expiredOverrides: expired.length, refreshed, ms: Date.now() - started };
    await prisma.foodTagSettings.update({ where: { id: 'default' }, data: { lastRunAt: now, lastRunSummary: summary } });
    logger.info(`Tag engine: ${JSON.stringify(summary)}`);
    return summary;
}

// ---------------------------------------------------------- admin overrides

async function entityContext(entityType, entityId) {
    if (!isId(entityId)) throw new ValidationError('Invalid id');
    if (entityType === 'restaurant') {
        const r = await prisma.foodRestaurant.findUnique({ where: { id: entityId }, select: { id: true, zoneId: true } });
        if (!r) throw new ValidationError('Restaurant not found');
        return { restaurantId: r.id, zoneId: r.zoneId };
    }
    if (entityType === 'dish') {
        const d = await prisma.foodItem.findUnique({
            where: { id: entityId }, select: { id: true, restaurantId: true, restaurant: { select: { zoneId: true } } },
        });
        if (!d) throw new ValidationError('Dish not found');
        return { restaurantId: d.restaurantId, zoneId: d.restaurant?.zoneId || null };
    }
    throw new ValidationError("entityType must be 'restaurant' or 'dish'");
}

/**
 * Admin override: force a tag on (active=true) or off (active=false) until
 * [expiresAt] or until removed. A dish's Recommended is its isRecommended flag,
 * so an admin override there writes that flag directly.
 */
export async function setTagOverride(body = {}, actorId = null) {
    const entityType = String(body.entityType || '');
    const entityId = String(body.entityId || '');
    const tag = String(body.tag || '');
    const active = body.active !== false && body.active !== 'false';
    const reason = String(body.reason || '').trim().slice(0, 300);
    const ctx = await entityContext(entityType, entityId);
    const allowed = entityType === 'restaurant' ? RESTAURANT_TAGS : DISH_TAGS;
    if (!allowed.includes(tag)) throw new ValidationError(`tag must be one of: ${allowed.join(', ')}`);

    let expiresAt = null;
    if (body.expiresAt) {
        expiresAt = new Date(body.expiresAt);
        if (Number.isNaN(expiresAt.getTime())) throw new ValidationError('expiresAt is not a valid date');
        if (expiresAt <= new Date()) throw new ValidationError('expiresAt must be in the future');
    }

    if (entityType === 'dish' && tag === TAGS.RECOMMENDED) {
        await prisma.foodItem.update({ where: { id: entityId }, data: { isRecommended: active } });
        await prisma.foodTagHistory.create({
            data: {
                entityType, entityId, restaurantId: ctx.restaurantId, tag, source: 'manual',
                action: active ? 'granted' : 'revoked', reason: reason || 'Set by admin', actorId,
            },
        });
        await clearTagCaches();
        return { entityType, entityId, tag, active, expiresAt: null };
    }

    const row = await prisma.foodTagAssignment.upsert({
        where: { entityType_entityId_tag_source: { entityType, entityId, tag, source: 'manual' } },
        create: { entityType, entityId, tag, source: 'manual', active, expiresAt, reason, actorId, ...ctx },
        update: { active, expiresAt, reason, actorId, ...ctx },
    });
    await prisma.foodTagHistory.create({
        data: {
            entityType, entityId, restaurantId: ctx.restaurantId, tag, source: 'manual',
            action: 'override_set',
            reason: `${active ? 'Forced on' : 'Forced off'}${expiresAt ? ` until ${expiresAt.toISOString()}` : ''}${reason ? `: ${reason}` : ''}`,
            actorId,
        },
    });
    await refreshEffectiveTags(entityType, [entityId]);
    return row;
}

export async function removeTagOverride({ entityType, entityId, tag }, actorId = null) {
    const row = await prisma.foodTagAssignment.findUnique({
        where: { entityType_entityId_tag_source: { entityType, entityId, tag, source: 'manual' } },
    });
    if (!row) throw new ValidationError('No override to remove');
    await prisma.$transaction([
        prisma.foodTagAssignment.delete({ where: { id: row.id } }),
        prisma.foodTagHistory.create({
            data: {
                entityType, entityId, restaurantId: row.restaurantId, tag, source: 'manual',
                action: 'override_removed', reason: 'Back to automatic', actorId,
            },
        }),
    ]);
    await refreshEffectiveTags(entityType, [entityId]);
    return { removed: true };
}

// ------------------------------------------------------------- read models

const pageOf = (q) => {
    const page = Math.max(1, Number.parseInt(q.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, Number.parseInt(q.limit, 10) || 25));
    return { page, limit, skip: (page - 1) * limit };
};

const parseDate = (v, name) => {
    if (!v) return null;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) throw new ValidationError(`${name} is not a valid date`);
    return d;
};

/** Delivered / cancelled / revenue for a custom date range, for admin filters. */
async function rangeSales(entityType, ids, from, to) {
    if (!ids.length || !from || !to) return new Map();
    const rows = entityType === 'restaurant'
        ? await prisma.$queryRaw`
            SELECT "restaurantId" AS id,
                   COUNT(*) FILTER (WHERE "orderStatus" = 'delivered' AND "refundStatus" <> 'processed')::int AS delivered,
                   COUNT(*) FILTER (WHERE "orderStatus"::text = ANY(${ALL_CANCELLED}))::int AS cancelled,
                   COALESCE(SUM(subtotal) FILTER (WHERE "orderStatus" = 'delivered' AND "refundStatus" <> 'processed'), 0)::float AS revenue
            FROM food_orders
            WHERE "restaurantId" = ANY(${ids}) AND "createdAt" >= ${from} AND "createdAt" < ${to}
            GROUP BY 1`
        : await prisma.$queryRaw`
            SELECT oi."itemId" AS id,
                   COUNT(DISTINCT o.id) FILTER (WHERE o."orderStatus" = 'delivered' AND o."refundStatus" <> 'processed')::int AS delivered,
                   COUNT(DISTINCT o.id) FILTER (WHERE o."orderStatus"::text = ANY(${ALL_CANCELLED}))::int AS cancelled,
                   COALESCE(SUM(oi.price * oi.quantity) FILTER (WHERE o."orderStatus" = 'delivered' AND o."refundStatus" <> 'processed'), 0)::float AS revenue
            FROM food_order_items oi JOIN food_orders o ON o.id = oi."orderId"
            WHERE oi."itemId" = ANY(${ids}) AND o."createdAt" >= ${from} AND o."createdAt" < ${to}
            GROUP BY 1`;
    return new Map(rows.map((r) => [String(r.id), r]));
}

const attachAssignments = (rows, assignments) => {
    const byEntity = new Map();
    for (const a of assignments) {
        if (!byEntity.has(a.entityId)) byEntity.set(a.entityId, { auto: {}, overrides: {}, partner: {} });
        const slot = byEntity.get(a.entityId);
        const view = {
            active: a.active, score: a.score, rank: a.rank, stats: a.stats, reason: a.reason,
            expiresAt: a.expiresAt, updatedAt: a.updatedAt,
        };
        if (a.source === 'auto') slot.auto[a.tag] = view;
        else if (a.source === 'partner') slot.partner[a.tag] = view;
        else slot.overrides[a.tag] = view;
    }
    return rows.map((r) => ({ ...r, ...(byEntity.get(r.id) || { auto: {}, overrides: {}, partner: {} }) }));
};

/** Admin list of restaurants with scores, statuses and overrides. */
export async function listRestaurantTags(q = {}) {
    const { page, limit, skip } = pageOf(q);
    const where = { status: 'approved' };
    if (isId(q.zoneId)) where.zoneId = String(q.zoneId);
    if (q.city) where.city = { equals: String(q.city).trim(), mode: 'insensitive' };
    if (isId(q.restaurantId)) where.id = String(q.restaurantId);
    if (q.search) where.restaurantName = { contains: String(q.search).trim(), mode: 'insensitive' };
    if (q.tag) where.tags = { has: String(q.tag) };

    const sortTag = AUTO_TAGS.includes(q.sortTag) ? q.sortTag : TAGS.BESTSELLER;
    // Sorted by the stored score, so the order matches what the job decided.
    const scored = await prisma.foodTagAssignment.findMany({
        where: { entityType: 'restaurant', source: 'auto', tag: sortTag },
        select: { entityId: true, score: true },
    });
    const scoreOf = new Map(scored.map((s) => [s.entityId, s.score]));
    const all = await prisma.foodRestaurant.findMany({
        where,
        select: {
            id: true, restaurantName: true, city: true, zoneId: true, tags: true, highlightBadge: true,
            rating: true, totalRatings: true, zone: { select: { name: true, zoneName: true } },
        },
    });
    all.sort((a, b) => (scoreOf.get(b.id) ?? -1) - (scoreOf.get(a.id) ?? -1) || a.restaurantName.localeCompare(b.restaurantName));
    const pageRows = all.slice(skip, skip + limit);
    const ids = pageRows.map((r) => r.id);
    const [assignments, range] = await Promise.all([
        prisma.foodTagAssignment.findMany({ where: { entityType: 'restaurant', entityId: { in: ids } } }),
        rangeSales('restaurant', ids, parseDate(q.from, 'from'), parseDate(q.to, 'to')),
    ]);
    const rows = attachAssignments(
        pageRows.map((r) => ({
            id: r.id, name: r.restaurantName, city: r.city || '', zoneId: r.zoneId,
            zoneName: r.zone?.name || r.zone?.zoneName || '', tags: r.tags || [],
            rating: Number(r.rating || 0), totalRatings: r.totalRatings || 0,
            rangeSales: range.get(r.id) || null,
        })),
        assignments,
    );
    return { items: rows, total: all.length, page, limit };
}

/** Admin list of dishes with scores, statuses and overrides. */
export async function listDishTags(q = {}) {
    const { page, limit, skip } = pageOf(q);
    const where = { approvalStatus: 'approved' };
    if (isId(q.restaurantId)) where.restaurantId = String(q.restaurantId);
    if (isId(q.categoryId)) where.categoryId = String(q.categoryId);
    if (q.search) where.name = { contains: String(q.search).trim(), mode: 'insensitive' };
    if (q.tag === TAGS.RECOMMENDED) where.isRecommended = true;
    else if (q.tag) where.tags = { has: String(q.tag) };
    const restaurantWhere = {};
    if (isId(q.zoneId)) restaurantWhere.zoneId = String(q.zoneId);
    if (q.city) restaurantWhere.city = { equals: String(q.city).trim(), mode: 'insensitive' };
    if (Object.keys(restaurantWhere).length) where.restaurant = restaurantWhere;

    const sortTag = AUTO_TAGS.includes(q.sortTag) ? q.sortTag : TAGS.BESTSELLER;
    const scored = await prisma.foodTagAssignment.findMany({
        where: { entityType: 'dish', source: 'auto', tag: sortTag },
        select: { entityId: true, score: true },
    });
    const scoreOf = new Map(scored.map((s) => [s.entityId, s.score]));
    const all = await prisma.foodItem.findMany({
        where,
        select: {
            id: true, name: true, restaurantId: true, categoryName: true, tags: true, isRecommended: true,
            rating: true, totalRatings: true, restaurant: { select: { restaurantName: true, city: true, zoneId: true } },
        },
        take: 20000,
    });
    all.sort((a, b) => (scoreOf.get(b.id) ?? -1) - (scoreOf.get(a.id) ?? -1) || a.name.localeCompare(b.name));
    const pageRows = all.slice(skip, skip + limit);
    const ids = pageRows.map((r) => r.id);
    const [assignments, range] = await Promise.all([
        prisma.foodTagAssignment.findMany({ where: { entityType: 'dish', entityId: { in: ids } } }),
        rangeSales('dish', ids, parseDate(q.from, 'from'), parseDate(q.to, 'to')),
    ]);
    const rows = attachAssignments(
        pageRows.map((d) => ({
            id: d.id, name: d.name, restaurantId: d.restaurantId, restaurantName: d.restaurant?.restaurantName || '',
            city: d.restaurant?.city || '', zoneId: d.restaurant?.zoneId || null, categoryName: d.categoryName || '',
            tags: [...(d.tags || []), ...(d.isRecommended ? [TAGS.RECOMMENDED] : [])],
            isRecommended: d.isRecommended, rating: Number(d.rating || 0), totalRatings: d.totalRatings || 0,
            rangeSales: range.get(d.id) || null,
        })),
        assignments,
    );
    return { items: rows, total: all.length, page, limit };
}

export async function listTagHistory(q = {}) {
    const { page, limit, skip } = pageOf(q);
    const where = {};
    if (q.entityType) where.entityType = String(q.entityType);
    if (isId(q.entityId)) where.entityId = String(q.entityId);
    if (isId(q.restaurantId)) where.restaurantId = String(q.restaurantId);
    if (q.tag) where.tag = String(q.tag);
    if (q.source) where.source = String(q.source);
    const from = parseDate(q.from, 'from');
    const to = parseDate(q.to, 'to');
    if (from || to) where.createdAt = { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) };
    const [items, total] = await Promise.all([
        prisma.foodTagHistory.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: limit }),
        prisma.foodTagHistory.count({ where }),
    ]);
    // Names for display, in two queries rather than one per row.
    const rIds = [...new Set(items.filter((i) => i.entityType === 'restaurant').map((i) => i.entityId))];
    const dIds = [...new Set(items.filter((i) => i.entityType === 'dish').map((i) => i.entityId))];
    const [rs, ds] = await Promise.all([
        prisma.foodRestaurant.findMany({ where: { id: { in: rIds } }, select: { id: true, restaurantName: true } }),
        prisma.foodItem.findMany({ where: { id: { in: dIds } }, select: { id: true, name: true } }),
    ]);
    const names = new Map([...rs.map((r) => [r.id, r.restaurantName]), ...ds.map((d) => [d.id, d.name])]);
    return { items: items.map((i) => ({ ...i, entityName: names.get(i.entityId) || '' })), total, page, limit };
}

// ------------------------------------------------------- restaurant partner

/**
 * What a restaurant sees about its own dishes: which are Bestseller / Trending
 * / Top rated and why, the numbers behind it, and its Recommended picks. Read
 * only for the automatic tags.
 */
export async function getRestaurantTagInsights(restaurantId) {
    if (!isId(restaurantId)) throw new ValidationError('Invalid restaurant');
    const [settings, dishes, assignments, history, restaurant] = await Promise.all([
        getTagSettings(),
        prisma.foodItem.findMany({
            where: { restaurantId, approvalStatus: 'approved' },
            select: { id: true, name: true, image: true, price: true, tags: true, isRecommended: true, rating: true, totalRatings: true, categoryName: true },
            orderBy: { name: 'asc' },
        }),
        prisma.foodTagAssignment.findMany({ where: { restaurantId, entityType: 'dish' } }),
        prisma.foodTagHistory.findMany({ where: { restaurantId }, orderBy: { createdAt: 'desc' }, take: 50 }),
        prisma.foodRestaurant.findUnique({ where: { id: restaurantId }, select: { tags: true } }),
    ]);
    const rAssignments = await prisma.foodTagAssignment.findMany({
        where: { entityType: 'restaurant', entityId: restaurantId, source: 'auto' },
    });
    const names = new Map(dishes.map((d) => [d.id, d.name]));
    const rows = attachAssignments(
        dishes.map((d) => ({
            id: d.id, name: d.name, image: d.image || '', price: Number(d.price || 0), categoryName: d.categoryName || '',
            tags: d.tags || [], isRecommended: d.isRecommended,
            rating: Number(d.rating || 0), totalRatings: d.totalRatings || 0,
        })),
        assignments,
    ).map(({ overrides, partner, ...r }) => ({
        ...r,
        isBestsellerPick: Boolean(partner.bestseller),
        adminOverride: Object.keys(overrides).length > 0,
    }));
    // Best sellers first, then by sales.
    rows.sort((a, b) =>
        Number(b.tags.includes(TAGS.BESTSELLER)) - Number(a.tags.includes(TAGS.BESTSELLER))
        || (b.auto.bestseller?.stats?.ordersLong ?? 0) - (a.auto.bestseller?.stats?.ordersLong ?? 0));
    return {
        restaurantTags: restaurant?.tags || [],
        restaurantAuto: Object.fromEntries(rAssignments.map((a) => [a.tag, { active: a.active, reason: a.reason, stats: a.stats, rank: a.rank }])),
        rules: {
            shortWindowDays: settings.shortWindowDays, longWindowDays: settings.longWindowDays,
            dishMinOrders: settings.dishMinOrders, dishTopN: settings.dishTopN,
            trendingMinGrowthPct: settings.trendingMinGrowthPct, dishTrendingMinRecentOrders: settings.dishTrendingMinRecentOrders,
            topRatedMinRating: settings.topRatedMinRating, dishTopRatedMinReviews: settings.dishTopRatedMinReviews,
            autoEnabled: settings.autoEnabled, lastRunAt: settings.lastRunAt,
        },
        dishes: rows,
        history: history.map((h) => ({ ...h, entityName: names.get(h.entityId) || '' })),
    };
}

/** The restaurant's own Recommended pick. The only tag a restaurant can set. */
export async function setDishRecommended(restaurantId, foodId, value) {
    if (!isId(foodId)) throw new ValidationError('Invalid dish');
    const dish = await prisma.foodItem.findFirst({ where: { id: foodId, restaurantId }, select: { id: true, isRecommended: true } });
    if (!dish) throw new ValidationError('Dish not found');
    const next = value === true || value === 'true';
    if (dish.isRecommended !== next) {
        await prisma.$transaction([
            prisma.foodItem.update({ where: { id: foodId }, data: { isRecommended: next } }),
            prisma.foodTagHistory.create({
                data: {
                    entityType: 'dish', entityId: foodId, restaurantId, tag: TAGS.RECOMMENDED,
                    source: 'partner', action: next ? 'granted' : 'revoked', reason: 'Set by the restaurant',
                },
            }),
        ]);
        await clearTagCaches();
    }
    return { id: foodId, isRecommended: next };
}

/**
 * The restaurant marks one of its own dishes Bestseller by hand. Stored as a
 * 'partner' row next to the automatic one, so turning it off falls back to
 * the order-based result, and an admin override still wins over it.
 */
export async function setDishBestseller(restaurantId, foodId, value) {
    if (!isId(foodId)) throw new ValidationError('Invalid dish');
    const dish = await prisma.foodItem.findFirst({
        where: { id: foodId, restaurantId },
        select: { id: true, restaurant: { select: { zoneId: true } } },
    });
    if (!dish) throw new ValidationError('Dish not found');
    const next = value === true || value === 'true';
    const key = { entityType: 'dish', entityId: foodId, tag: TAGS.BESTSELLER, source: 'partner' };
    const existing = await prisma.foodTagAssignment.findUnique({ where: { entityType_entityId_tag_source: key } });
    if (Boolean(existing) !== next) {
        await prisma.$transaction([
            next
                ? prisma.foodTagAssignment.create({
                    data: { ...key, restaurantId, zoneId: dish.restaurant?.zoneId || null, active: true, reason: 'Set by the restaurant' },
                })
                : prisma.foodTagAssignment.delete({ where: { id: existing.id } }),
            prisma.foodTagHistory.create({
                data: {
                    entityType: 'dish', entityId: foodId, restaurantId, tag: TAGS.BESTSELLER,
                    source: 'partner', action: next ? 'granted' : 'revoked', reason: 'Set by the restaurant',
                },
            }),
        ]);
        await refreshEffectiveTags('dish', [foodId]);
    }
    return { id: foodId, isBestsellerPick: next };
}
