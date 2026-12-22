import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../../../config/prisma.js';
import { FOOD_TYPES, fromFoodTypeColumn, nextFoodType, toFoodTypeColumn } from './foodType.util.js';

test('Egg is its own type both ways; anything unknown stays non-veg', () => {
    assert.equal(toFoodTypeColumn('Egg'), 'Egg');
    assert.equal(toFoodTypeColumn('egg'), 'Egg');
    assert.equal(toFoodTypeColumn('Veg'), 'Veg');
    assert.equal(toFoodTypeColumn('Non-Veg'), 'NonVeg');
    assert.equal(toFoodTypeColumn('nonsense'), 'NonVeg');
    assert.equal(fromFoodTypeColumn('Egg'), 'Egg');
    assert.equal(fromFoodTypeColumn('NonVeg'), 'Non-Veg');
    assert.deepEqual(FOOD_TYPES.map((t) => t.value), ['Veg', 'Egg', 'Non-Veg']);
});

test('an old app cannot turn an egg dish Non-Veg; a new app can', () => {
    assert.equal(nextFoodType({ foodType: 'Non-Veg' }, 'Egg'), 'Egg');
    assert.equal(nextFoodType({ foodType: 'Non-Veg', foodTypeAware: true }, 'Egg'), 'Non-Veg');
    assert.equal(nextFoodType({ foodType: 'Veg' }, 'Egg'), 'Veg', 'a deliberate change to Veg goes through');
    assert.equal(nextFoodType({ foodType: 'Egg' }, 'NonVeg'), 'Egg');
    assert.equal(nextFoodType({}, 'Egg'), 'Egg');
    assert.equal(nextFoodType({ foodType: 'Non-Veg' }, 'Veg'), 'Non-Veg');
});

test('the database stores Egg', async () => {
    const r = await prisma.foodRestaurant.create({ data: { restaurantName: `egg-test-${Date.now()}`, ownerName: 't' } });
    try {
        const f = await prisma.foodItem.create({ data: { restaurantId: r.id, name: 'Omelette', price: 50, foodType: 'Egg' } });
        assert.equal(f.foodType, 'Egg');
        assert.equal(fromFoodTypeColumn(f.foodType), 'Egg');
    } finally {
        await prisma.foodRestaurant.delete({ where: { id: r.id } });
        await prisma.$disconnect();
    }
});
