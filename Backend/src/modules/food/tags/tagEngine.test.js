import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../../../config/prisma.js';
import {
    getTagSettings, updateTagSettings, runTagEngine, tagWindows, startOfLocalDay,
    setTagOverride, removeTagOverride, setDishRecommended, setDishBestseller, decideGroup,
} from './tagEngine.service.js';

const DAY = 24 * 60 * 60 * 1000;
const tag = `tagtest${Date.now()}`;
const made = { zones: [], restaurants: [], users: [] };
let savedSettings;
let end;

const zone = async (name) => {
    const square = [[0, 0], [0, 1], [1, 1], [1, 0]].map(([la, lo]) => ({ latitude: 10 + la, longitude: 70 + lo }));
    const z = await prisma.foodZone.create({ data: { name: `${tag}-${name}`, coordinates: square } });
    made.zones.push(z.id);
    return z;
};
const restaurant = async (name, zoneId, extra = {}) => {
    const r = await prisma.foodRestaurant.create({
        data: { restaurantName: `${tag}-${name}`, ownerName: 'Test', status: 'approved', zoneId, ...extra },
    });
    made.restaurants.push(r.id);
    return r;
};
const dish = (restaurantId, name) =>
    prisma.foodItem.create({ data: { restaurantId, name: `${tag}-${name}`, price: 100 } });
let phone = 0;
const user = async () => {
    const u = await prisma.foodUser.create({ data: { phone: `9${String(Date.now()).slice(-6)}${String(phone++).padStart(3, '0')}` } });
    made.users.push(u.id);
    return u.id;
};
const order = async (r, userId, daysAgo, items, status = 'delivered', refund = 'none') => {
    const at = new Date(end.getTime() - daysAgo * DAY + 60 * 60 * 1000);
    const [{ id }] = await prisma.$queryRaw`
        INSERT INTO food_orders ("userId","restaurantId","zoneId","addrStreet","addrCity","addrState",subtotal,total,
                                 "paymentMethod","orderStatus","refundStatus","createdAt","updatedAt")
        VALUES (${userId}, ${r.id}, ${r.zoneId}, 'x', 'x', 'x', 100, 100, 'cash'::"OrderPaymentMethod",
                ${status}::"OrderStatus", ${refund}::"OrderRefundStatus", ${at}, now())
        RETURNING id`;
    for (const item of items) {
        await prisma.$executeRaw`
            INSERT INTO food_order_items ("orderId","itemId",name,price,quantity) VALUES (${id}, ${item.id}, ${item.name}, 100, 1)`;
    }
};
const tagsOf = async (id) => (await prisma.foodRestaurant.findUnique({ where: { id }, select: { tags: true } })).tags;
const dishTags = async (id) => (await prisma.foodItem.findUnique({ where: { id }, select: { tags: true } })).tags;

const S = {};

test.before(async () => {
    savedSettings = await getTagSettings();
    await updateTagSettings({
        autoEnabled: true, timezone: 'Asia/Kolkata', shortWindowDays: 7, longWindowDays: 30, maxOrdersPerCustomer: 3,
        restaurantMinOrders: 5, restaurantTopN: 1, dishMinOrders: 3, dishTopN: 1,
        trendingMinGrowthPct: 50, trendingMinRecentOrders: 3, dishTrendingMinRecentOrders: 3,
        topRatedMinRating: 4.3, topRatedMinReviews: 20, dishTopRatedMinReviews: 10,
    });
    end = tagWindows(await getTagSettings()).end;

    const a = await zone('A');
    const b = await zone('B');
    S.r1 = await restaurant('busy', a.id);
    S.r2 = await restaurant('rising', a.id);
    S.r3 = await restaurant('small', b.id, { rating: 4.6, totalRatings: 25 });
    S.r4 = await restaurant('one-customer', b.id);
    S.r5 = await restaurant('refunded', b.id);
    S.d1 = await dish(S.r1.id, 'biryani');
    S.d2 = await dish(S.r1.id, 'raita');
    S.d3 = await dish(S.r3.id, 'dosa');

    // R1: steady, 30 orders from 15 regulars across the month.
    for (let i = 0; i < 15; i++) {
        const u = await user();
        await order(S.r1, u, 1 + i, [S.d1]);
        await order(S.r1, u, 15 + i, i < 4 ? [S.d1, S.d2] : [S.d1]);
    }
    // R2: new this week (trending), but half its orders cancelled by the kitchen.
    for (let i = 0; i < 10; i++) {
        const u = await user();
        await order(S.r2, u, 1 + (i % 6), []);
        await order(S.r2, u, 1 + (i % 6), [], 'cancelled_by_restaurant');
    }
    // R3: few orders, but the best in its own zone.
    for (let i = 0; i < 6; i++) await order(S.r3, await user(), 10 + i, [S.d3]);
    // R4: one account ordering 30 times — capped to 3.
    const spammer = await user();
    for (let i = 0; i < 30; i++) await order(S.r4, spammer, 1 + (i % 25), []);
    // R5: delivered but refunded — not genuine.
    for (let i = 0; i < 8; i++) await order(S.r5, await user(), 2 + i, [], 'delivered', 'processed');

    await runTagEngine();
});

test.after(async () => {
    const ids = made.restaurants;
    await prisma.foodTagHistory.deleteMany({ where: { restaurantId: { in: ids } } });
    await prisma.foodTagAssignment.deleteMany({ where: { restaurantId: { in: ids } } });
    await prisma.$executeRaw`DELETE FROM food_orders WHERE "restaurantId" = ANY(${ids})`;
    await prisma.foodRestaurant.deleteMany({ where: { id: { in: ids } } });
    await prisma.foodUser.deleteMany({ where: { id: { in: made.users } } });
    await prisma.foodZone.deleteMany({ where: { id: { in: made.zones } } });
    const { id, createdAt, updatedAt, lastRunAt, lastRunSummary, ...rest } = savedSettings;
    await updateTagSettings(rest);
    await prisma.$disconnect();
});

test('windows are whole local days in the configured timezone', () => {
    // 01:30 on 23 Dec in India is 20:00 on 22 Dec UTC; that day began 18:30 UTC.
    assert.equal(startOfLocalDay(new Date('2026-12-22T20:00:00Z'), 'Asia/Kolkata').toISOString(), '2026-12-22T18:30:00.000Z');
    assert.equal(startOfLocalDay(new Date('2026-12-22T10:00:00Z'), 'UTC').toISOString(), '2026-12-22T00:00:00.000Z');
});

test('restaurants are ranked only against their own zone', async () => {
    assert.ok((await tagsOf(S.r1.id)).includes('bestseller'), 'top of zone A');
    assert.ok(!(await tagsOf(S.r2.id)).includes('bestseller'), 'second in zone A with top N = 1');
    assert.ok((await tagsOf(S.r3.id)).includes('bestseller'), 'top of zone B despite fewer orders than R2');
    const r3 = await prisma.foodRestaurant.findUnique({ where: { id: S.r3.id }, select: { highlightBadge: true, tags: true } });
    assert.deepEqual(r3.tags, ['bestseller', 'top_rated']);
    assert.equal(r3.highlightBadge, 'bestseller');
});

test('one customer cannot order a restaurant into the list, refunds do not count', async () => {
    assert.deepEqual(await tagsOf(S.r4.id), []);
    const a = await prisma.foodTagAssignment.findFirst({ where: { entityId: S.r4.id, tag: 'bestseller', source: 'auto' } });
    assert.equal(a.stats.ordersLong, 3);
    assert.match(a.reason, /has 3/);
    assert.deepEqual(await tagsOf(S.r5.id), []);
});

test('trending is growth over the previous window; steady sales are not', async () => {
    assert.ok((await tagsOf(S.r2.id)).includes('trending'));
    assert.ok(!(await tagsOf(S.r1.id)).includes('trending'));
});

test('dishes are ranked within their restaurant', async () => {
    assert.deepEqual(await dishTags(S.d1.id), ['bestseller']);
    assert.deepEqual(await dishTags(S.d2.id), []);
    assert.deepEqual(await dishTags(S.d3.id), ['bestseller']);
});

test('a second run on the same day changes nothing', async () => {
    const before = await prisma.foodTagHistory.count({ where: { restaurantId: { in: made.restaurants } } });
    await runTagEngine();
    assert.equal(await prisma.foodTagHistory.count({ where: { restaurantId: { in: made.restaurants } } }), before);
});

test('admin overrides win until they expire or are removed', async () => {
    await setTagOverride({ entityType: 'restaurant', entityId: S.r1.id, tag: 'bestseller', active: false, reason: 'quality issue' }, null);
    assert.ok(!(await tagsOf(S.r1.id)).includes('bestseller'));
    await runTagEngine();
    assert.ok(!(await tagsOf(S.r1.id)).includes('bestseller'), 'the job does not undo an override');

    await prisma.foodTagAssignment.updateMany({
        where: { entityId: S.r1.id, source: 'manual' }, data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await runTagEngine();
    assert.ok((await tagsOf(S.r1.id)).includes('bestseller'), 'automatic result back after expiry');
    assert.equal(await prisma.foodTagHistory.count({ where: { entityId: S.r1.id, action: 'override_expired' } }), 1);

    await setTagOverride({
        entityType: 'restaurant', entityId: S.r2.id, tag: 'bestseller', active: true,
        expiresAt: new Date(Date.now() + DAY).toISOString(),
    }, null);
    assert.deepEqual(await tagsOf(S.r2.id), ['bestseller', 'trending']);
    await removeTagOverride({ entityType: 'restaurant', entityId: S.r2.id, tag: 'bestseller' }, null);
    assert.deepEqual(await tagsOf(S.r2.id), ['trending']);

    await assert.rejects(setTagOverride({ entityType: 'restaurant', entityId: S.r2.id, tag: 'bestseller', expiresAt: '2020-01-01' }));
    await assert.rejects(setTagOverride({ entityType: 'dish', entityId: S.d1.id, tag: 'popular' }));
});

test('a restaurant sets only its own Recommended dishes', async () => {
    await assert.rejects(setDishRecommended(S.r3.id, S.d1.id, true), /not found/);
    await setDishRecommended(S.r1.id, S.d1.id, true);
    const d = await prisma.foodItem.findUnique({ where: { id: S.d1.id }, select: { isRecommended: true, tags: true } });
    assert.equal(d.isRecommended, true);
    assert.deepEqual(d.tags, ['bestseller'], 'recommended does not touch engine tags');
});

test('a restaurant can mark its own dish Bestseller; an admin can still hide it', async () => {
    await assert.rejects(setDishBestseller(S.r3.id, S.d2.id, true), /not found/);
    await setDishBestseller(S.r1.id, S.d2.id, true);
    assert.deepEqual(await dishTags(S.d2.id), ['bestseller']);
    await runTagEngine();
    assert.deepEqual(await dishTags(S.d2.id), ['bestseller'], 'the hourly job keeps the pick');

    await setTagOverride({ entityType: 'dish', entityId: S.d2.id, tag: 'bestseller', active: false }, null);
    assert.deepEqual(await dishTags(S.d2.id), [], 'admin override wins');
    await removeTagOverride({ entityType: 'dish', entityId: S.d2.id, tag: 'bestseller' }, null);
    assert.deepEqual(await dishTags(S.d2.id), ['bestseller']);

    await setDishBestseller(S.r1.id, S.d2.id, false);
    assert.deepEqual(await dishTags(S.d2.id), [], 'back to the order-based result');
    assert.equal(await prisma.foodTagHistory.count({ where: { entityId: S.d2.id, source: 'partner' } }), 2);
});

test('turning automatic off clears automatic tags but keeps overrides', async () => {
    await setTagOverride({ entityType: 'restaurant', entityId: S.r2.id, tag: 'recommended', active: true }, null);
    await updateTagSettings({ autoEnabled: false });
    await runTagEngine();
    assert.deepEqual(await tagsOf(S.r1.id), []);
    assert.deepEqual(await dishTags(S.d1.id), []);
    assert.deepEqual(await tagsOf(S.r2.id), ['recommended']);
    await updateTagSettings({ autoEnabled: true });
    await runTagEngine();
    assert.ok((await tagsOf(S.r1.id)).includes('bestseller'));
});

test('scoring: cancellations pull a busier kitchen below a cleaner one', () => {
    const base = { ordersPrev: 0, customers: 10, repeatCustomers: 0, refunded: 0, restaurantCancelled: 0 };
    const group = [
        { id: 'messy', rating: 4, ratingCount: 50, stats: { ...base, ordersShort: 11, ordersLong: 11, delivered: 11, cancelled: 20, restaurantCancelled: 20 } },
        { id: 'clean', rating: 4, ratingCount: 50, stats: { ...base, ordersShort: 10, ordersLong: 10, delivered: 10, cancelled: 0 } },
    ];
    const rules = {
        weights: { orders7: 0.25, orders30: 0.25, rating: 0.15, repeat: 0.1, completion: 0.1, cancellation: 0.1, growth: 0.05 },
        minOrders: 5, topN: 1, longDays: 30, shortDays: 7, trendingMinRecent: 3, trendingMinGrowthPct: 50,
        topRatedMinRating: 4.3, topRatedMinReviews: 20,
    };
    const best = decideGroup(group, rules, 'here').filter((d) => d.tag === 'bestseller' && d.active);
    assert.deepEqual(best.map((d) => d.c.id), ['clean']);
});
