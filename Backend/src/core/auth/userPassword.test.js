import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../../config/prisma.js';
import { hashAdminPassword } from './adminPassword.util.js';
import { partnerLogin } from './partnerPassword.service.js';

const stamp = String(Date.now()).slice(-9);
const email = `pw${stamp}@example.test`;
let userId;

after(async () => {
    if (userId) {
        await prisma.foodRefreshToken.deleteMany({ where: { userId } });
        await prisma.foodUser.delete({ where: { id: userId } });
    }
});

test('a customer logs in with email or mobile and never gets the hash back', async () => {
    const user = await prisma.foodUser.create({ data: { phone: `7${stamp}`, email } });
    userId = user.id;

    await assert.rejects(
        partnerLogin('user', { identifier: email, password: 'secret-pass' }),
        (e) => e.errorCode === 'PASSWORD_NOT_SET',
    );

    await prisma.foodUser.update({
        where: { id: userId },
        data: { passwordHash: await hashAdminPassword('secret-pass') },
    });

    for (const identifier of [email, `7${stamp}`]) {
        const session = await partnerLogin('user', { identifier, password: 'secret-pass' });
        assert.ok(session.accessToken);
        assert.equal(session.user.passwordHash, undefined);
    }
    await assert.rejects(partnerLogin('user', { identifier: email, password: 'wrong-pass' }));
    assert.equal((await prisma.foodUser.findUnique({ where: { id: userId } })).passwordHash, undefined);
});
