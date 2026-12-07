import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../../../../config/prisma.js';
import { deleteCurrentUserAccount } from './userProfile.service.js';

const phone = `6${String(Date.now()).slice(-9)}`;
const ids = [];

after(async () => {
    await prisma.foodSupportTicket.deleteMany({ where: { userId: { in: ids } } });
    await prisma.foodUser.deleteMany({ where: { id: { in: ids } } });
});

test('an account with history is wiped, not removed, and the number is free again', async () => {
    const user = await prisma.foodUser.create({
        data: { phone, name: 'A Person', email: 'a@example.test', googleUid: `g-${phone}` },
    });
    ids.push(user.id);
    // Any record that blocks a hard delete, as an order does.
    await prisma.foodSupportTicket.create({ data: { userId: user.id, type: 'other', issueType: 'x' } });

    await deleteCurrentUserAccount(user.id);

    const left = await prisma.foodUser.findUnique({ where: { id: user.id } });
    assert.equal(left.isActive, false);
    assert.deepEqual([left.name, left.email, left.googleUid], [null, null, null]);
    assert.notEqual(left.phone, phone);

    const again = await prisma.foodUser.create({ data: { phone } });
    ids.push(again.id);
});
