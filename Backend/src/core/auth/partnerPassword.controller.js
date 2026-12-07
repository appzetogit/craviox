import { partnerLogin, partnerForgotPassword, partnerResetPassword } from './partnerPassword.service.js';
import {
    validatePartnerLoginDto,
    validatePartnerForgotPasswordDto,
    validatePartnerResetPasswordDto,
} from '../../dtos/auth/partnerPassword.dto.js';
import { sendResponse } from '../../utils/response.js';

const handle = (fn) => async (req, res, next) => {
    try {
        await fn(req, res);
    } catch (error) {
        next(error);
    }
};

export const partnerLoginController = (type) => handle(async (req, res) => {
    const result = await partnerLogin(type, validatePartnerLoginDto(req.body));
    sendResponse(res, 200, 'Login successful', result);
});

export const partnerForgotPasswordController = (type) => handle(async (req, res) => {
    const { identifier } = validatePartnerForgotPasswordDto(req.body);
    await partnerForgotPassword(type, identifier);
    sendResponse(res, 200, 'If an account exists, an OTP has been sent to its registered mobile number.', { success: true });
});

export const partnerResetPasswordController = (type) => handle(async (req, res) => {
    await partnerResetPassword(type, validatePartnerResetPasswordDto(req.body));
    sendResponse(res, 200, 'Password set successfully. Please log in.', { success: true });
});
