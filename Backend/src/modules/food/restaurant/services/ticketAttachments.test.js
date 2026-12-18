import test from 'node:test';
import assert from 'node:assert/strict';
import { toAttachments } from './restaurantSupportTicket.service.js';

test('own upload paths and https urls are accepted, the rest rejected', () => {
    assert.deepEqual(toAttachments(['/uploads/food/a-1.webp', 'https://x.test/a.png']), ['/uploads/food/a-1.webp', 'https://x.test/a.png']);
    for (const bad of ['http://x.test/a.png', '/uploads/../etc/passwd', '//evil.test/a.png', 'javascript:alert(1)']) {
        assert.throws(() => toAttachments([bad]), /Invalid image URL/);
    }
});
