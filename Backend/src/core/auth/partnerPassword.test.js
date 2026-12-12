import test from 'node:test';
import assert from 'node:assert/strict';

import app from '../../app.js';
import { prisma } from '../../config/prisma.js';
import { uniquePhone } from '../../utils/testIds.js';
import { adminSetPartnerPassword } from './partnerPassword.service.js';
import { validateAdminSetPartnerPasswordDto } from '../../dtos/auth/partnerPassword.dto.js';

/** Restaurant / delivery password login and set-password, over HTTP. USE_DEFAULT_OTP: code is 1234. */

let server;
let base;
const phones = [];
const phone = () => { const p = uniquePhone('66').slice(-10); phones.push(p); return p; };

const call = async (path, body, token) => {
    const res = await fetch(`${base}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: {
            'content-type': 'application/json',
            // Own rate-limit bucket per run.
            'x-forwarded-for': `10.9.${process.pid % 250}.1`,
            ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, ...(await res.json()) };
};

// The code is issued without being awaited by the request.
const waitForOtp = async (key) => {
    for (let i = 0; i < 50; i++) {
        if (await prisma.foodOtp.findUnique({ where: { phone: key } })) return;
        await new Promise((r) => setTimeout(r, 20));
    }
    assert.fail(`no OTP row ${key}`);
};

const setPassword = async (type, identifier, key, newPassword) => {
    assert.equal((await call(`/${type}/forgot-password/request-otp`, { identifier })).status, 200);
    await waitForOtp(key);
    return call(`/${type}/forgot-password/reset`, { identifier, otp: '1234', newPassword });
};

test.before(async () => {
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}/api/v1/food/auth`;
});

test.after(async () => {
    await prisma.foodRestaurant.deleteMany({ where: { ownerPhone: { in: phones } } });
    await prisma.foodDeliveryPartner.deleteMany({ where: { phone: { in: phones } } });
    await prisma.foodOtp.deleteMany({ where: { OR: phones.map((p) => ({ phone: { startsWith: p } })) } });
    server.close();
    await prisma.$disconnect();
});

test('restaurant: existing account sets a password, logs in by mobile, email and id', async () => {
    const p = phone();
    const email = `own_er${p}@Example.com`;
    const r = await prisma.foodRestaurant.create({
        data: { restaurantName: `Pwd ${p}`, ownerName: 'Owner', ownerPhone: p, ownerEmail: email, status: 'approved' },
    });

    const unset = await call('/restaurant/login', { identifier: p, password: 'whatever1' });
    assert.equal(unset.status, 403);
    assert.equal(unset.code, 'PASSWORD_NOT_SET');

    assert.equal((await setPassword('restaurant', p, `${p}#rp`, 'short')).status, 400);
    assert.equal((await setPassword('restaurant', p, `${p}#rp`, 'secret-pass-1')).status, 200);

    for (const identifier of [`+91 ${p}`, email.toLowerCase(), r.id]) {
        const ok = await call('/restaurant/login', { identifier, password: 'secret-pass-1' });
        assert.equal(ok.status, 200, `${identifier}: ${ok.message}`);
        assert.ok(ok.data.accessToken && ok.data.refreshToken);
        assert.equal(ok.data.needsRegistration, false);
        assert.equal(ok.data.user.passwordHash, undefined);
    }
    // % and _ must not act as wildcards.
    assert.equal((await call('/restaurant/login', { identifier: `own%er${p}@example.com`, password: 'secret-pass-1' })).status, 401);
    assert.equal((await call('/restaurant/login', { identifier: p, password: 'wrong-pass' })).status, 401);
    // Roles are separate: a restaurant credential is not a delivery one.
    assert.equal((await call('/delivery/login', { identifier: p, password: 'secret-pass-1' })).status, 401);

    const row = await prisma.foodRestaurant.findUnique({ where: { id: r.id }, omit: { passwordHash: false } });
    assert.ok(row.passwordHash.startsWith('$2'));
    assert.ok(row.passwordUpdatedAt);
    assert.equal((await prisma.foodRestaurant.findUnique({ where: { id: r.id } })).passwordHash, undefined);

    // A reset ends the old session.
    const session = (await call('/restaurant/login', { identifier: p, password: 'secret-pass-1' })).data;
    assert.equal((await call('/me', null, session.accessToken)).status, 200);
    assert.equal((await setPassword('restaurant', email, `${p}#rp`, 'secret-pass-2')).status, 200);
    assert.equal((await call('/me', null, session.accessToken)).status, 401);
    assert.equal((await call('/refresh-token', { refreshToken: session.refreshToken })).status, 401);
    assert.equal((await call('/restaurant/login', { identifier: p, password: 'secret-pass-1' })).status, 401);
    assert.equal((await call('/restaurant/login', { identifier: p, password: 'secret-pass-2' })).status, 200);

    // OTP login still works for released apps.
    await call('/restaurant/request-otp', { phone: p });
    assert.equal((await call('/restaurant/verify-otp', { phone: p, otp: '1234' })).status, 200);

    await prisma.foodRestaurant.update({ where: { id: r.id }, data: { status: 'rejected' } });
    const rejected = await call('/restaurant/login', { identifier: p, password: 'secret-pass-2' });
    assert.equal(rejected.status, 401);
    assert.match(rejected.message, /rejected/);
});

test('restaurant: admin sets the login password directly', async () => {
    const p = phone();
    const email = `admin_set${p}@example.com`;
    const r = await prisma.foodRestaurant.create({
        data: { restaurantName: `AdminPwd ${p}`, ownerName: 'Owner', ownerPhone: p, ownerEmail: email, status: 'approved' },
    });
    await call('/restaurant/request-otp', { phone: p });
    const otpSession = (await call('/restaurant/verify-otp', { phone: p, otp: '1234' })).data;
    assert.equal((await call('/me', null, otpSession.accessToken)).status, 200);

    const out = await adminSetPartnerPassword('restaurant', r.id, 'admin-set-pass-1', 'test-admin');
    assert.deepEqual(out, { id: r.id, email, phone: p });

    assert.equal((await call('/restaurant/login', { identifier: email, password: 'admin-set-pass-1' })).status, 200);
    assert.equal((await call('/restaurant/login', { identifier: p, password: 'admin-set-pass-1' })).status, 200);
    // Existing sessions end, as with a self-service reset.
    assert.equal((await call('/me', null, otpSession.accessToken)).status, 401);

    await assert.rejects(adminSetPartnerPassword('restaurant', '0'.repeat(24), 'admin-set-pass-1'), /not found/i);
    assert.throws(() => validateAdminSetPartnerPasswordDto({ newPassword: 'short' }), /at least 8/);
});

test('delivery: pending partner gets the same answer as OTP login', async () => {
    const p = phone();
    await prisma.foodDeliveryPartner.create({ data: { name: 'Rider', phone: p } });
    assert.equal((await setPassword('delivery', p, `${p}#dp`, 'rider-pass-1')).status, 200);

    const pending = await call('/delivery/login', { identifier: p, password: 'rider-pass-1' });
    assert.equal(pending.status, 200);
    assert.equal(pending.data.pendingApproval, true);
    assert.equal(pending.data.accessToken, undefined);

    await prisma.foodDeliveryPartner.updateMany({ where: { phone: p }, data: { status: 'approved' } });
    const ok = await call('/delivery/login', { identifier: p, password: 'rider-pass-1' });
    assert.ok(ok.data.accessToken);
    assert.equal(ok.data.user.passwordHash, undefined);
});

test('unknown identifiers look like known ones, and OTP guesses are capped', async () => {
    const unknown = phone();
    const asked = await call('/delivery/forgot-password/request-otp', { identifier: unknown });
    assert.equal(asked.status, 200);
    assert.equal(asked.data.otp, undefined);
    assert.equal(await prisma.foodOtp.count({ where: { phone: { startsWith: unknown } } }), 0);
    const reset = await call('/delivery/forgot-password/reset', { identifier: unknown, otp: '1234', newPassword: 'long-enough' });
    assert.equal(reset.status, 401);

    const p = phone();
    await prisma.foodDeliveryPartner.create({ data: { name: 'Rider', phone: p } });
    await call('/delivery/forgot-password/request-otp', { identifier: p });
    await waitForOtp(`${p}#dp`);
    const guess = (otp) => call('/delivery/forgot-password/reset', { identifier: p, otp, newPassword: 'long-enough' });
    for (let i = 0; i < 5; i++) assert.equal((await guess('0000')).message, reset.message);
    assert.equal((await guess('1234')).status, 401, 'right code after the cap');
});
