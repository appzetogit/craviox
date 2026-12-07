import { prisma } from '../../../../config/prisma.js';
import { AuthError, ValidationError } from '../../../../core/auth/errors.js';
import { uploadImageBuffer } from '../../../../services/cloudinary.service.js';

const parseIsoDateOrNull = (value) => {
    if (value === undefined) return undefined;
    if (value === null || value === '') return null;
    const d = new Date(`${String(value)}T00:00:00.000Z`);
    // Keep null for invalid; validation is handled by DTO, but be defensive.
    return Number.isNaN(d.getTime()) ? null : d;
};

const requireUser = async (userId) => {
    const user = await prisma.foodUser.findUnique({ where: { id: String(userId) } });
    if (!user) throw new AuthError('Profile not found');
    return user;
};

export const getCurrentUserProfile = async (userId) => ({ user: await requireUser(userId) });

export const updateCurrentUserProfile = async (userId, body) => {
    const user = await requireUser(userId);
    const data = {};

    if (body.phone !== undefined) {
        const nextPhone = String(body.phone || '').trim();
        const currentPhone = String(user.phone || '').trim();
        // OTP login is phone-based in this project; don't allow changing it from profile edit.
        if (nextPhone && nextPhone !== currentPhone) {
            throw new ValidationError('Phone number cannot be changed');
        }
    }

    if (body.name !== undefined) data.name = String(body.name || '').trim();

    if (body.email !== undefined) {
        const nextEmail = String(body.email || '').trim().toLowerCase();
        if (nextEmail) {
            const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
            if (!EMAIL_REGEX.test(nextEmail)) {
                throw new ValidationError('Invalid email format');
            }
            const domainParts = nextEmail.split('@')[1].split('.');
            for (let i = 0; i < domainParts.length - 1; i++) {
                if (domainParts[i] === domainParts[i + 1] && domainParts[i].length > 0) {
                    throw new ValidationError('Invalid email domain structure (e.g., .com.com)');
                }
            }
            if (nextEmail.includes('..')) {
                throw new ValidationError('Email cannot contain consecutive dots');
            }
        }
        data.email = nextEmail;
    }

    if (body.profileImage !== undefined) data.profileImage = String(body.profileImage || '').trim();

    if (body.gender !== undefined) {
        // The Postgres enum names the hyphenated Mongo value `prefer_not_to_say`
        // and empty string `unset`; clients still send the original spellings.
        const raw = String(body.gender || '').trim();
        const GENDERS = { '': 'unset', male: 'male', female: 'female', other: 'other', 'prefer-not-to-say': 'prefer_not_to_say' };
        const mapped = GENDERS[raw] ?? GENDERS[raw.replace(/_/g, '-')];
        if (mapped === undefined) throw new ValidationError('Invalid gender');
        data.gender = mapped;
    }

    const dob = parseIsoDateOrNull(body.dateOfBirth);
    if (dob !== undefined) data.dateOfBirth = dob;
    const ann = parseIsoDateOrNull(body.anniversary);
    if (ann !== undefined) data.anniversary = ann;

    return { user: await prisma.foodUser.update({ where: { id: user.id }, data }) };
};

export const uploadCurrentUserProfileImage = async (userId, file) => {
    if (!file || !file.buffer) throw new ValidationError('File is required');
    const user = await requireUser(userId);

    const url = await uploadImageBuffer(file.buffer, 'food/users/profile');
    const updated = await prisma.foodUser.update({
        where: { id: user.id },
        data: { profileImage: String(url || '').trim() },
    });

    return { profileImage: updated.profileImage, user: updated };
};

/**
 * Delete a customer's account.
 *
 * The row itself stays: orders, payments and refunds reference it and are billing
 * records. Everything that identifies the person is wiped, and the phone is
 * released so the same number can sign up again as a new customer.
 */
export const deleteCurrentUserAccount = async (userId) => {
    const user = await requireUser(userId);
    const mine = { where: { userId: user.id } };

    await prisma.$transaction([
        prisma.wallet.deleteMany({ where: { entityType: 'user', entityId: user.id } }),
        prisma.userAddress.deleteMany(mine),
        prisma.foodUserCart.deleteMany(mine),
        prisma.foodUserFavorite.deleteMany(mine),
        prisma.foodRefreshToken.deleteMany(mine),
        prisma.foodUser.update({
            where: { id: user.id },
            data: {
                // Unique and at most 20 characters.
                phone: `del_${user.id.slice(-16)}`,
                name: null,
                email: null,
                profileImage: '',
                googleUid: null,
                passwordHash: null,
                passwordUpdatedAt: null,
                fcmTokens: [],
                fcmTokenMobile: [],
                dateOfBirth: null,
                anniversary: null,
                gender: 'unset',
                referralCode: null,
                isActive: false,
                isVerified: false,
                tokenVersion: { increment: 1 },
            },
        }),
    ]);

    return { success: true };
};
