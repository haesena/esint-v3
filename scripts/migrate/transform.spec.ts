import { describe, expect, it } from 'vitest';
import { EVENT_ID, transformV2, type V2Data } from './transform';

// Made-up family in the exact shape of the v2 Realtime Database.
const v2: V2Data = {
	users: {
		mama: { displayName: 'Mama', photoUrl: 'https://example.com/mama.jpg' },
		papa: { displayName: 'Papa', photoUrl: 'assets/images/user-default.png' },
		alex: { displayName: 'Alex' },
		ex: { displayName: 'Ex-lid', groups: { g1: 'invite' } }
	},
	groups: {
		g1: {
			name: 'Familie',
			description: 'Sint 2017',
			users: { mama: 'creator', papa: 'invite', alex: 'invite' }
		},
		empty: { name: 'Leeg' }
	},
	wishlists: {
		g1: {
			mama: {
				name: 'Mama & Papa',
				sharedWith: { papa: true },
				wishes: {
					w1: { name: 'Boek', linkURL: 'www.boek.be', linkTitle: 'Boekhandel', userId: 'papa' },
					w2: { name: 'Sjaal' }
				},
				wishHistory: { w1: { h1: { name: 'Oud boek', timestamp: '2017-11-01T10:00:00Z' } } }
			},
			papa: { referenceId: 'mama', wishes: { old: { name: 'Verborgen wens' } } },
			alex: { name: "Alex's lijst", wishes: { w3: { name: 'Lego', linkURL: 'https://lego.com' } } },
			ex: { name: 'Weg', wishes: { w9: { name: 'x' } } }
		}
	},
	takenFlag: { g1: { mama: { w1: true, gone: true }, alex: { w3: true } } },
	gifts: {
		g1: {
			alex: {
				gA: { wish: 'w1', user: 'mama' },
				gB: { name: 'Bloemen', user: 'papa', manualAdd: true },
				gF: { wish: 'w1', user: 'mama' }
			},
			papa: {
				gC: { wish: 'w3', user: 'alex' },
				gD: { name: 'Sokken', user: 'alex', deletedByUser: true }
			},
			ex: { gE: { wish: 'w3', user: 'alex' } }
		}
	}
};

const plan = transformV2(v2);
const doc = (path: string) => plan.docs.find((d) => d.path === path)?.data;

describe('transformV2', () => {
	it('keeps v2 ids for groups and members, unlinked', () => {
		expect(doc('groups/g1')).toEqual({
			name: 'Familie',
			description: 'Sint 2017',
			accounts: {},
			legacy: true,
			currentEventId: 'sint'
		});
		expect(doc('groups/g1/members/mama')).toMatchObject({
			role: 'admin',
			uid: null,
			legacyUid: 'mama',
			householdId: 'mama',
			photoUrl: 'https://example.com/mama.jpg'
		});
		expect(doc('groups/g1/members/papa')).toMatchObject({
			role: 'member',
			householdId: 'mama',
			photoUrl: null // relative v2 default image is dropped
		});
	});

	it('turns a shared wishlist into one household', () => {
		expect(doc('groups/g1/households/mama')).toEqual({
			name: 'Mama & Papa',
			listName: 'Mama & Papa',
			memberIds: ['mama', 'papa']
		});
		expect(doc('groups/g1/households/alex')).toMatchObject({ memberIds: ['alex'] });
		expect(doc('groups/g1/households/papa')).toBeUndefined();
		expect(plan.stats.households).toBe(2);
		expect(plan.stats.sharedHouseholds).toBe(1);
	});

	it('migrates wishes with normalised links and history', () => {
		expect(doc('groups/g1/households/mama/wishes/w1')).toEqual({
			name: 'Boek',
			url: 'http://www.boek.be',
			urlTitle: 'Boekhandel',
			createdBy: 'papa'
		});
		expect(doc('groups/g1/households/mama/wishes/w2')).toMatchObject({
			url: null,
			createdBy: 'mama'
		});
		expect(doc('groups/g1/households/mama/wishes/w1/history/h1')).toEqual({
			name: 'Oud boek',
			url: null,
			urlTitle: null,
			changedAt: '2017-11-01T10:00:00Z'
		});
	});

	it("puts gifts in the group's event, owned by the buyer household", () => {
		const base = `groups/g1/events/${EVENT_ID}`;
		expect(doc('groups/g1')).toMatchObject({ currentEventId: EVENT_ID });
		expect(doc(base)).toMatchObject({ status: 'active', celebrationAt: null });
		// Gifts for a wish get the wish id, as in v3.
		expect(doc(`${base}/gifts/gA`)).toBeUndefined();
		expect(doc(`${base}/gifts/w1`)).toEqual({
			buyerHouseholdId: 'alex',
			recipientHouseholdId: 'mama',
			wishId: 'w1',
			name: 'Boek',
			manual: false,
			deletedByOwner: false
		});
		// Papa's gifts now belong to the Mama & Papa household.
		// Same wish bought twice: kept under its own id, no longer tied to the wish.
		expect(doc(`${base}/gifts/gF`)).toMatchObject({ wishId: null, name: 'Boek' });
		expect(doc(`${base}/gifts/w3`)).toMatchObject({
			buyerHouseholdId: 'mama',
			recipientHouseholdId: 'alex'
		});
		expect(doc(`${base}/gifts/gB`)).toMatchObject({
			manual: true,
			name: 'Bloemen',
			recipientHouseholdId: 'mama'
		});
		expect(doc(`${base}/gifts/gD`)).toMatchObject({
			deletedByOwner: true,
			wishId: null,
			name: 'Sokken'
		});
		expect(doc(`${base}/gifts/gE`)).toBeUndefined();
	});

	it('keeps taken flags only for existing wishes', () => {
		const base = `groups/g1/events/${EVENT_ID}/claims`;
		expect(doc(`${base}/w1`)).toEqual({ recipientHouseholdId: 'mama', wishId: 'w1' });
		expect(doc(`${base}/w3`)).toEqual({ recipientHouseholdId: 'alex', wishId: 'w3' });
		expect(doc(`${base}/gone`)).toBeUndefined();
	});

	it('reports problems with ids only, never names', () => {
		expect(plan.warnings).toEqual(
			expect.arrayContaining([
				'group empty: has no members, skipped',
				'group g1: 1 hidden wish(es) on joined list of papa not migrated',
				'group g1: wishlist of non-member ex (1 wishes) not migrated',
				'group g1: 1 gift(s) of non-member ex not migrated'
			])
		);
		expect(plan.warnings.join(' ')).not.toMatch(/Mama|Papa|Alex|Lego|Boek/);
	});

	it('lists the same problems with names for the private report', () => {
		expect(plan.issues).toEqual(
			expect.arrayContaining([
				{
					kind: 'non-member-list',
					groupId: 'g1',
					groupName: 'Familie',
					uid: 'ex',
					userName: 'Ex-lid',
					count: 1,
					inOwnGroupList: true
				},
				expect.objectContaining({ kind: 'hidden-wishes', uid: 'papa', userName: 'Papa', count: 1 }),
				expect.objectContaining({ kind: 'non-member-gifts', uid: 'ex', count: 1 }),
				expect.objectContaining({ kind: 'empty-group', groupName: 'Leeg', uid: null })
			])
		);
		expect(plan.issues).toHaveLength(plan.warnings.length);
	});

	it('summarises each migrated group', () => {
		expect(plan.groups).toEqual([
			{ groupId: 'g1', name: 'Familie', members: 3, households: 2, wishes: 3, gifts: 5 }
		]);
	});

	it('writes parents before children', () => {
		const paths = plan.docs.map((d) => d.path);
		for (const [i, p] of paths.entries()) {
			const parent = p.split('/').slice(0, -2).join('/');
			if (parent) expect(paths.indexOf(parent)).toBeLessThan(i);
		}
	});

	it('handles an empty export', () => {
		expect(transformV2({}).docs).toEqual([]);
	});
});
