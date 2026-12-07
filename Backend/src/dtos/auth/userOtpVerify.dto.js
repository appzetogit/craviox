import { z } from "zod";
import { ValidationError } from "../../core/auth/errors.js";
import { normalizePlatform } from "../../utils/platform.js";

const schema = z.object({
  phone: z
    .string()
    .min(1, "Phone is required")
    .regex(/^\d+$/, "Phone must contain only digits")
    .min(8, "Phone must be at least 8 digits")
    .max(15, "Phone must be at most 15 digits"),
  otp: z
    .string()
    .length(4, "OTP must be exactly 4 digits")
    .regex(/^\d{4}$/, "OTP must be numeric and exactly 4 digits"),
  ref: z.string().trim().max(64).optional().or(z.literal("")),
  fcmToken: z.string().optional(),
  platform: z.preprocess(
    (value) => normalizePlatform(value, { allowUndefined: true }),
    z.enum(["web", "mobile"]).optional(),
  ),
  googleToken: z.string().max(2048).optional(),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(254).optional(),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    // bcrypt silently ignores everything past 72 bytes.
    .refine((v) => Buffer.byteLength(v) <= 72, "Password is too long")
    .optional(),
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100).optional(),
});

export const validateUserOtpVerifyDto = (body) => {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new ValidationError(result.error.errors[0].message);
  }
  return result.data;
};
