import test from 'node:test';
import assert from 'node:assert/strict';

import { prisma } from '../../../../config/prisma.js';
import { testPatch } from '../../../../utils/testGeo.js';
import { uniquePhone, uniqueTag } from '../../../../utils/testIds.js';
import { createRestaurantByAdmin } from './adminRestaurantWrite.service.js';
import { approveRestaurant } from './adminRestaurantLifecycle.service.js';

const HERE = testPatch(8);
const made = { restaurants: [], zones: [] };

test.after(async () => {
    await prisma.foodRestaurantOutletTimings.deleteMany({ where: { restaurantId: { in: made.restaurants } } });
    await prisma.foodRestaurant.deleteMany({ where: { id: { in: made.restaurants } } });
    await prisma.foodZone.deleteMany({ where: { id: { in: made.zones } } });
    await prisma.$disconnect();
});

test('approving a restaurant with no zone places it in the zone containing its pin', async () => {
    const zone = await prisma.foodZone.create({
        data: { name: `Approve Zone ${uniqueTag('Z')}`, coordinates: HERE.ring },
    });
    made.zones.push(zone.id);

    const r = await createRestaurantByAdmin({
        restaurantName: `Zoneless ${uniqueTag('R')}`,
        ownerName: 'Owner',
        ownerPhone: uniquePhone('9'),
        location: { coordinates: [HERE.lng, HERE.lat] },
    });
    made.restaurants.push(r.id);
    assert.equal(r.zoneId, null);

    await approveRestaurant(r.id);
    const after = await prisma.foodRestaurant.findUnique({ where: { id: r.id } });
    assert.equal(after.zoneId, zone.id);
    assert.equal(after.status, 'approved');
});
