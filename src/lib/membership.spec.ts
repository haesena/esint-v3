import { describe, expect, it, vi } from 'vitest';

vi.mock('./firebase', () => ({ db: {} }));
const { isUsable } = await import('./membership');

const base = {
	id: 'i',
	groupId: 'g',
	groupName: 'G',
	memberId: null,
	memberName: null,
	createdBy: 'u',
	createdByName: 'U',
	revoked: false
};

describe('isUsable', () => {
	const now = new Date('2026-11-28T12:00:00Z');
	it('accepts an active invite', () => {
		expect(isUsable({ ...base, expiresAt: new Date('2026-12-01') }, now)).toBe(true);
	});
	it('rejects expired or revoked invites', () => {
		expect(isUsable({ ...base, expiresAt: new Date('2026-11-01') }, now)).toBe(false);
		expect(isUsable({ ...base, revoked: true, expiresAt: new Date('2026-12-01') }, now)).toBe(
			false
		);
	});
});
