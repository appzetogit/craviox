import { prisma } from '../../../../config/prisma.js';
import { ForbiddenError } from '../../../../core/auth/errors.js';

/**
 * Once a restaurant is approved, its owner may change only these profile
 * fields: the restaurant name, basic details and opening hours. Everything
 * else (bank/UPI, PAN/GST/FSSAI and their documents, address/location/zone,
 * cuisines, photos, delivery time) is edited by Craviox admins; the owner asks
 * for a change by raising a support ticket.
 *
 * Restaurants still onboarding (pending/rejected) fill in everything themselves.
 */
export const OWNER_EDITABLE_PROFILE_FIELDS = Object.freeze([
    'name',
    'restaurantName',
    'ownerName',
    'ownerEmail',
    'ownerPhone',
    'primaryContactNumber',
    'pureVegRestaurant',
    'openingTime',
    'closingTime',
    'openDays',
]);

export const ADMIN_ONLY_ERROR_CODE = 'ADMIN_ONLY_FIELD';

const adminOnlyError = (what) => {
    const err = new ForbiddenError(
        `Only Craviox can change ${what}. Raise a ticket from Help & support (you can attach a screenshot) and our team will update it.`,
    );
    err.errorCode = ADMIN_ONLY_ERROR_CODE;
    return err;
};

/**
 * Locked once approved. An owner edit to the name or basic details sends an
 * approved restaurant back to review (status pending); adminManagedProfile is
 * set in that same update so the lock keeps holding meanwhile.
 */
export const isOwnerProfileLocked = (restaurant) =>
    restaurant?.status === 'approved' || restaurant?.adminManagedProfile === true;

/** The body keys this owner may not send; [] when the request is allowed. */
export const lockedProfileKeys = (restaurant, body = {}) => {
    if (!isOwnerProfileLocked(restaurant)) return [];
    return Object.keys(body || {}).filter(
        (key) => body[key] !== undefined && !OWNER_EDITABLE_PROFILE_FIELDS.includes(key),
    );
};

export const assertOwnerMayUpdateProfile = (restaurant, body) => {
    const locked = lockedProfileKeys(restaurant, body);
    if (locked.length) throw adminOnlyError("these details");
};

/** Route guard for the outlet photo uploads, which write to the restaurant directly. */
export const requireOutletPhotosEditable = async (req, res, next) => {
    try {
        const restaurant = await prisma.foodRestaurant.findUnique({
            where: { id: String(req.user?.userId || '') },
            select: { status: true, adminManagedProfile: true },
        });
        if (isOwnerProfileLocked(restaurant)) throw adminOnlyError('outlet photos');
        next();
    } catch (error) {
        next(error);
    }
};
