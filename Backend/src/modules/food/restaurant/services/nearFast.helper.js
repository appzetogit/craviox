import { haversineKm } from '../../shared/geo.utils.js';

/** "Nearby" for the Near & Fast filter, further capped by the delivery radius. */
export const NEAR_FAST_KM = 5;
const DEFAULT_PREP_MINS = 20;
/** City two-wheeler pace (about 20 km/h) on road distance ~1.3x the straight line. */
const MINS_PER_KM = 4;
const PICKUP_BUFFER_MINS = 5;
/** Added when no online rider is close enough to collect promptly. */
const NO_RIDER_PENALTY_MINS = 15;
const RIDER_NEAR_KM = 5;
const STALE_GPS_MS = 45 * 60 * 1000;

/** Kitchen minutes from the restaurant's "30 mins" / "25-30" text or number. */
export const prepMinutes = (r) => {
    const n = Number(r.estimatedDeliveryTimeMinutes)
        || parseInt(String(r.estimatedDeliveryTime || ''), 10);
    return Number.isFinite(n) && n > 0 ? n : DEFAULT_PREP_MINS;
};

export const riderIsNear = (restaurant, riders, now = Date.now()) =>
    riders.some(
        (p) =>
            p.lastLat != null
            && p.lastLng != null
            && p.lastLocationAt
            && now - new Date(p.lastLocationAt).getTime() <= STALE_GPS_MS
            && haversineKm(restaurant.latitude, restaurant.longitude, p.lastLat, p.lastLng) <= RIDER_NEAR_KM,
    );

export const etaMinutes = (restaurant, distanceKm, hasRider) =>
    Math.round(
        prepMinutes(restaurant)
        + distanceKm * MINS_PER_KM
        + PICKUP_BUFFER_MINS
        + (hasRider ? 0 : NO_RIDER_PENALTY_MINS),
    );
