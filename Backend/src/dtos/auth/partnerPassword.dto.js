import { z } from 'zod';
import { ValidationError } from '../../core/auth/errors.js';
import { normalizePlatform } from '../../utils/platform.js';

const identifier = z
    .string({ required_error: 'Mobile number, email or user ID is required' })
    .trim()
    .min(1, 'Mobile number, email or user ID is required')
    .max(254, 'Invalid identifier');

const parse = (schema) => (body) => {
    const result = schema.safeParse(body ?? {});
    if (!result.success) throw new ValidationError(result.error.errors[0].message);
    return result.data;
};

export const validatePartnerLoginDto = parse(z.object({
    identifier,
    password: z.string({ required_error: 'Password is required' }).min(1, 'Password is required').max(128),
    fcmToken: z.string().optional().nullable(),
    platform: z.preprocess(
        (value) => normalizePlatform(value, { allowUndefined: true }),
        z.enum(['web', 'mobile']).optional().default('web')
    ),
}));

export const validatePartnerForgotPasswordDto = parse(z.object({ identifier }));

const newPassword = z
    .string({ required_error: 'Password is required' })
    .min(8, 'Password must be at least 8 characters')
    // bcrypt silently ignores everything past 72 bytes.
    .refine((v) => Buffer.byteLength(v) <= 72, 'Password is too long');

export const validatePartnerResetPasswordDto = parse(z.object({
    identifier,
    otp: z.string({ required_error: 'OTP is required' }).trim().min(4, 'OTP must be 4-6 digits').max(6, 'OTP must be 4-6 digits'),
    newPassword,
}));

/** Admin panel: set a partner's password directly. */
export const validateAdminSetPartnerPasswordDto = parse(z.object({ newPassword }));
