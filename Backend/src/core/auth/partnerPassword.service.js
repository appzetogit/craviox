import { prisma } from '../../config/prisma.js';
import { logger } from '../../utils/logger.js';
import { createOrUpdateOtp, verifyOtp } from '../otp/otp.service.js';
import { AuthError, ForbiddenError, NotFoundError } from './errors.js';
// The helpers are plain bcrypt; the "Admin" in their names is history.
import { hashAdminPassword as hashPassword, compareAdminPassword as comparePassword } from './adminPassword.util.js';
import { startRestaurantSession, startDeliverySession, startUserSession } from './auth.service.js';

/** Password login + forgot/set password for customers and partners. */

const KINDS = {
    user: {
        delegate: () => prisma.foodUser,
        emailField: 'email',
        phoneFields: ['phone'],
        where: {},
        startSession: startUserSession,
        otpPurpose: 'up',
    },
    restaurant: {
        delegate: () => prisma.foodRestaurant,
        emailField: 'ownerEmail',
        phoneFields: ['ownerPhone', 'primaryContactNumber'],
        where: {},
        startSession: startRestaurantSession,
        otpPurpose: 'rp',
    },
    delivery: {
        delegate: () => prisma.foodDeliveryPartner,
        emailField: 'email',
        phoneFields: ['phone'],
        where: { deletedAt: null },
        startSession: startDeliverySession,
        otpPurpose: 'dp',
    },
};

const last10 = (value) => String(value || '').replace(/\D/g, '').slice(-10);

const classify = (identifier) => {
    const value = String(identifier || '').trim();
    if (value.includes('@')) return { email: value.toLowerCase() };
    if (/^[a-f0-9]{24}$/i.test(value)) return { id: value.toLowerCase() };
    const digits = value.replace(/\D/g, '');
    if (/^[+\d\s()-]+$/.test(value) && digits.length >= 8 && digits.length <= 15) {
        return { phone: digits.slice(-10) };
    }
    return null;
};

/** Several restaurants can share an owner's phone or email, hence a list. */
const findAccounts = async (kind, identifier) => {
    const by = classify(identifier);
    if (!by) return { by, accounts: [] };

    let match;
    if (by.id) match = { id: by.id };
    else if (by.email) match = { [kind.emailField]: { equals: by.email, mode: 'insensitive' } };
    else match = { OR: kind.phoneFields.map((f) => ({ [f]: { endsWith: by.phone } })) };

    let accounts = await kind.delegate().findMany({
        where: { ...kind.where, ...match },
        omit: { passwordHash: false },
        orderBy: { createdAt: 'asc' },
        take: 10,
    });
    // Insensitive equals is ILIKE underneath, where _ and % are wildcards.
    if (by.email) {
        accounts = accounts.filter((a) => String(a[kind.emailField]).toLowerCase() === by.email);
    }
    return { by, accounts };
};

/** The registered mobile a reset code goes to: the one typed, else the owner's. */
const otpPhone = (kind, by, account) => {
    const registered = kind.phoneFields.map((f) => last10(account[f])).filter((p) => p.length >= 8);
    return registered.find((p) => p === by.phone) || registered[0] || null;
};

// Compared against when no account matches, so response time does not reveal it.
const dummyHash = hashPassword('no-such-account');

export const partnerLogin = async (type, { identifier, password, fcmToken, platform }) => {
    const kind = KINDS[type];
    const { accounts } = await findAccounts(kind, identifier);
    const withPassword = accounts.filter((a) => a.passwordHash);

    if (accounts.length && !withPassword.length) {
        const error = new ForbiddenError('Please set your password to continue. Use "Forgot / Set password".');
        error.errorCode = 'PASSWORD_NOT_SET';
        throw error;
    }

    if (!withPassword.length) await comparePassword(password, await dummyHash);
    for (const { passwordHash, ...account } of withPassword) {
        if (await comparePassword(password, passwordHash)) {
            return kind.startSession(account, fcmToken, platform);
        }
    }
    throw new AuthError('Invalid credentials');
};

/** Always resolves the same way, whether or not the account exists. */
export const partnerForgotPassword = async (type, identifier) => {
    const kind = KINDS[type];
    const { by, accounts } = await findAccounts(kind, identifier);
    const phone = accounts.length ? otpPhone(kind, by, accounts[0]) : null;
    if (phone) {
        // Not awaited: SMS latency and the per-phone quota error would both tell
        // a caller that this account exists.
        createOrUpdateOtp(phone, kind.otpPurpose).catch((err) =>
            logger.warn(`Password reset OTP not issued: ${err.message}`),
        );
    }
};

/**
 * Admin sets a partner's login password directly (no OTP). Signs the partner
 * out everywhere, like a self-service reset. Returns where they can sign in.
 */
export const adminSetPartnerPassword = async (type, id, newPassword, adminId = null) => {
    const kind = KINDS[type];
    const account = await kind.delegate().findFirst({
        where: { ...kind.where, id: String(id || '') },
        select: { id: true, [kind.emailField]: true, ...Object.fromEntries(kind.phoneFields.map((f) => [f, true])) },
    });
    if (!account) throw new NotFoundError(`${type === 'restaurant' ? 'Restaurant' : 'Account'} not found`);

    const passwordHash = await hashPassword(newPassword);
    await prisma.$transaction([
        kind.delegate().update({
            where: { id: account.id },
            data: { passwordHash, passwordUpdatedAt: new Date(), tokenVersion: { increment: 1 } },
            select: { id: true },
        }),
        prisma.foodRefreshToken.deleteMany({ where: { userId: account.id } }),
    ]);
    logger.info(`Admin ${adminId || 'unknown'} set the login password of ${type} ${account.id}`);

    return {
        id: account.id,
        email: account[kind.emailField] || null,
        phone: kind.phoneFields.map((f) => account[f]).find(Boolean) || null,
    };
};

export const partnerResetPassword = async (type, { identifier, otp, newPassword }) => {
    const kind = KINDS[type];
    const { by, accounts } = await findAccounts(kind, identifier);
    const phone = accounts.length ? otpPhone(kind, by, accounts[0]) : null;
    const valid = phone && (await verifyOtp(`${phone}#${kind.otpPurpose}`, otp)).valid;
    if (!valid) throw new AuthError('Invalid or expired OTP');

    // A mobile number proves ownership of every account registered to it; an
    // email or user ID only names the one account the code was sent for.
    const ids = (by.phone ? accounts : accounts.slice(0, 1)).map((a) => a.id);
    const passwordHash = await hashPassword(newPassword);
    await prisma.$transaction([
        ...ids.map((id) =>
            kind.delegate().update({
                where: { id },
                // The version bump rejects every access token already issued.
                data: { passwordHash, passwordUpdatedAt: new Date(), tokenVersion: { increment: 1 } },
                select: { id: true },
            }),
        ),
        prisma.foodRefreshToken.deleteMany({ where: { userId: { in: ids } } }),
    ]);
};
