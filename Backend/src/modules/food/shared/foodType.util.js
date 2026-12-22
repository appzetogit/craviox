/**
 * FoodType's Prisma name for 'Non-Veg' is NonVeg — the hyphen is a `@map`, so
 * the value on the wire and the value in the client differ and have to be
 * translated in both directions. Getting this wrong does not throw; it silently
 * marks a dish as the wrong diet, which is why it lives in one place.
 *
 * Egg is its own type. Apps released before it existed treat anything that is
 * not 'Veg' as non-veg, so an egg dish still shows correctly on them.
 */

/**
 * The food types a restaurant can pick, in display order. The restaurant app
 * reads this list from the server, so a new type here needs no app update.
 */
export const FOOD_TYPES = Object.freeze([
    { value: 'Veg', label: 'Veg', color: '#16A34A', vegetarian: true },
    { value: 'Egg', label: 'Egg', color: '#CA8A04', vegetarian: false },
    { value: 'Non-Veg', label: 'Non-Veg', color: '#DC2626', vegetarian: false },
]);

const clean = (value) => String(value || '').trim().toLowerCase().replace(/[\s_-]/g, '');

/** Client value → Prisma enum member. */
export const toFoodTypeColumn = (value) => {
    const v = clean(value);
    if (v === 'veg') return 'Veg';
    if (v === 'egg') return 'Egg';
    return 'NonVeg';
};

/** Prisma enum member (or a client value) → the form the apps read. */
export const fromFoodTypeColumn = (value) => {
    const v = clean(value);
    if (v === 'veg') return 'Veg';
    if (v === 'egg') return 'Egg';
    return 'Non-Veg';
};

/**
 * The food type an edit should leave on a dish, in the apps' form.
 *
 * Apps released before Egg existed only offer Veg and Non-Veg, and send the
 * whole form back on every edit, so an egg dish would turn Non-Veg the first
 * time an old app touched its price. Those apps do not send
 * `foodTypeAware`; for them a 'Non-Veg' on an egg dish means "unchanged".
 */
export const nextFoodType = (body = {}, existingColumn) => {
    const current = fromFoodTypeColumn(existingColumn);
    if (body.foodType === undefined) return current;
    const incoming = fromFoodTypeColumn(body.foodType);
    const aware = body.foodTypeAware === true || body.foodTypeAware === 'true';
    if (current === 'Egg' && incoming === 'Non-Veg' && !aware) return current;
    return incoming;
};
