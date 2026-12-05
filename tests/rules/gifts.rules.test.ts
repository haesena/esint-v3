import { readFileSync } from 'node:fs';
import {
	assertFails,
	assertSucceeds,
	initializeTestEnvironment,
	type RulesTestEnvironment
} from '@firebase/rules-unit-testing';
import {
	collection,
	deleteDoc,
	doc,
	getDoc,
	getDocs,
	serverTimestamp,
	setDoc,
	updateDoc,
	writeBatch
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let env: RulesTestEnvironment;

beforeAll(async () => {
	env = await initializeTestEnvironment({
		projectId: 'demo-esint-gifts',
		firestore: { rules: readFileSync('firestore.rules', 'utf8') }
	});
});
afterAll(() => env.cleanup());

// Anna (hA), Lies (hL), Tom (hT). Event e1 is active, e0 is the archived v2 event.
beforeEach(async () => {
	await env.clearFirestore();
	await env.withSecurityRulesDisabled(async (ctx) => {
		const db = ctx.firestore();
		const set = (path: string, data: object) => setDoc(doc(db, path), data);
		await set('groups/g1', {
			name: 'F',
			description: '',
			accounts: { uAnna: 'anna', uLies: 'lies', uTom: 'tom' }
		});
		for (const [id, hid] of [
			['anna', 'hA'],
			['lies', 'hL'],
			['tom', 'hT']
		]) {
			await set(`groups/g1/members/${id}`, {
				displayName: id,
				photoUrl: null,
				role: 'member',
				householdId: hid,
				uid: `u${id[0].toUpperCase()}${id.slice(1)}`
			});
			await set(`groups/g1/households/${hid}`, { name: id, listName: 'L', memberIds: [id] });
		}
		await set('groups/g1/households/hL/wishes/w1', {
			name: 'Plant',
			url: null,
			urlTitle: null,
			createdBy: 'lies'
		});
		await set('groups/g1/households/hA/wishes/a1', {
			name: 'Boek',
			url: null,
			urlTitle: null,
			createdBy: 'anna'
		});
		await set('groups/g1/events/e1', { title: 'Sint 2026', status: 'active' });
		await set('groups/g1/events/e0', { title: 'Archief', status: 'archived' });
	});
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();
type Db = ReturnType<typeof as>;
const E = 'groups/g1/events/e1';

const gift = (over: object = {}) => ({
	buyerHouseholdId: 'hA',
	recipientHouseholdId: 'hL',
	wishId: 'w1',
	name: 'Plant',
	manual: false,
	deletedByOwner: false,
	createdBy: 'anna',
	createdAt: serverTimestamp(),
	...over
});

function take(db: Db, wid = 'w1', recipient = 'hL', event = E, over: object = {}) {
	const b = writeBatch(db);
	b.set(doc(db, `${event}/claims/${wid}`), { recipientHouseholdId: recipient, wishId: wid });
	b.set(
		doc(db, `${event}/gifts/${wid}`),
		gift({ wishId: wid, recipientHouseholdId: recipient, ...over })
	);
	return b.commit();
}

function untake(db: Db, wid = 'w1') {
	const b = writeBatch(db);
	b.delete(doc(db, `${E}/claims/${wid}`));
	b.delete(doc(db, `${E}/gifts/${wid}`));
	return b.commit();
}

describe('taking a wish', () => {
	it("lets you take someone else's wish; others see it taken, the recipient doesn't", async () => {
		await assertSucceeds(take(as('uAnna')));
		await assertSucceeds(getDoc(doc(as('uTom'), `${E}/claims/w1`)));
		await assertFails(getDoc(doc(as('uLies'), `${E}/claims/w1`)));
		await assertSucceeds(getDoc(doc(as('uAnna'), `${E}/gifts/w1`)));
		await assertFails(getDoc(doc(as('uTom'), `${E}/gifts/w1`)));
	});

	it('allows a wish to be taken only once', async () => {
		await assertSucceeds(take(as('uAnna')));
		await assertFails(
			take(as('uTom'), 'w1', 'hL', E, { buyerHouseholdId: 'hT', createdBy: 'tom' })
		);
	});

	it('refuses taking your own wish, a missing wish, or in an archived event', async () => {
		await assertFails(take(as('uAnna'), 'a1', 'hA'));
		await assertFails(take(as('uAnna'), 'nope', 'hL'));
		await assertFails(take(as('uAnna'), 'w1', 'hL', 'groups/g1/events/e0'));
	});

	it('requires claim and gift together, bought by your own household', async () => {
		await assertFails(
			setDoc(doc(as('uAnna'), `${E}/claims/w1`), { recipientHouseholdId: 'hL', wishId: 'w1' })
		);
		await assertFails(setDoc(doc(as('uAnna'), `${E}/gifts/w1`), gift()));
		await assertFails(take(as('uAnna'), 'w1', 'hL', E, { buyerHouseholdId: 'hT' }));
	});
});

describe('untaking', () => {
	beforeEach(() => take(as('uAnna')));

	it('removes gift and claim together', async () => {
		await assertFails(deleteDoc(doc(as('uAnna'), `${E}/claims/w1`)));
		await assertFails(deleteDoc(doc(as('uAnna'), `${E}/gifts/w1`)));
		await assertSucceeds(untake(as('uAnna')));
	});

	it("refuses untaking someone else's gift", async () => {
		await assertFails(untake(as('uTom')));
	});
});

describe('gifts added by hand', () => {
	const manual = (over: object = {}) =>
		gift({ wishId: null, manual: true, name: 'Bloemen', ...over });

	it('can be added for another household, edited and deleted', async () => {
		await assertSucceeds(setDoc(doc(as('uAnna'), `${E}/gifts/m1`), manual()));
		await assertSucceeds(
			updateDoc(doc(as('uAnna'), `${E}/gifts/m1`), { name: 'Tulpen', recipientHouseholdId: 'hT' })
		);
		await assertFails(updateDoc(doc(as('uTom'), `${E}/gifts/m1`), { name: 'Hack' }));
		await assertSucceeds(deleteDoc(doc(as('uAnna'), `${E}/gifts/m1`)));
	});

	it('cannot be for your own household or pretend to be from another one', async () => {
		await assertFails(
			setDoc(doc(as('uAnna'), `${E}/gifts/m1`), manual({ recipientHouseholdId: 'hA' }))
		);
		await assertFails(
			setDoc(doc(as('uAnna'), `${E}/gifts/m1`), manual({ buyerHouseholdId: 'hT' }))
		);
		await assertFails(setDoc(doc(as('uAnna'), `${E}/gifts/m1`), manual({ name: ' ' })));
	});

	it('taken gifts cannot be edited', async () => {
		await take(as('uAnna'));
		await assertFails(updateDoc(doc(as('uAnna'), `${E}/gifts/w1`), { name: 'Iets anders' }));
	});
});

describe('date of pakjesavond', () => {
	const makeAnnaAdmin = () =>
		env.withSecurityRulesDisabled((ctx) =>
			updateDoc(doc(ctx.firestore(), 'groups/g1/members/anna'), { role: 'admin' })
		);

	it('can be set and cleared by an admin of the group', async () => {
		await makeAnnaAdmin();
		await assertSucceeds(
			updateDoc(doc(as('uAnna'), E), { celebrationAt: new Date(2026, 11, 5, 19, 0) })
		);
		await assertSucceeds(updateDoc(doc(as('uAnna'), E), { celebrationAt: null }));
	});

	it('cannot be changed by other members, or be something else than a date', async () => {
		await assertFails(
			updateDoc(doc(as('uLies'), E), { celebrationAt: new Date(2026, 11, 5, 19, 0) })
		);
		await makeAnnaAdmin();
		await assertFails(updateDoc(doc(as('uAnna'), E), { celebrationAt: 'vrijdag' }));
		await assertFails(updateDoc(doc(as('uAnna'), E), { status: 'archived' }));
	});

	it('archivedAt is set by the function only', async () => {
		await makeAnnaAdmin();
		await assertFails(updateDoc(doc(as('uAnna'), E), { archivedAt: new Date() }));
	});
});

describe('renaming a list', () => {
	it('is allowed for your own household, only the list name', async () => {
		const hA = 'groups/g1/households/hA';
		await assertSucceeds(updateDoc(doc(as('uAnna'), hA), { listName: 'Anna & Bob' }));
		await assertFails(updateDoc(doc(as('uAnna'), hA), { listName: '  ' }));
		await assertFails(updateDoc(doc(as('uAnna'), hA), { memberIds: ['anna', 'lies'] }));
		await assertFails(
			updateDoc(doc(as('uAnna'), 'groups/g1/households/hL'), { listName: 'Van Anna' })
		);
	});
});

describe('for whom (optional note)', () => {
	it('is allowed on wishes and manual gifts, up to 60 characters', async () => {
		const wish = (forWhom: unknown) => ({
			name: 'Lego',
			url: null,
			urlTitle: null,
			forWhom,
			createdBy: 'anna',
			createdAt: serverTimestamp(),
			updatedAt: serverTimestamp()
		});
		await assertSucceeds(
			setDoc(doc(as('uAnna'), 'groups/g1/households/hA/wishes/n1'), wish('Lucas'))
		);
		await assertFails(
			setDoc(doc(as('uAnna'), 'groups/g1/households/hA/wishes/n2'), wish('x'.repeat(61)))
		);
		await assertFails(setDoc(doc(as('uAnna'), 'groups/g1/households/hA/wishes/n3'), wish(42)));
		await assertSucceeds(
			updateDoc(doc(as('uAnna'), 'groups/g1/households/hA/wishes/n1'), {
				forWhom: null,
				updatedAt: serverTimestamp()
			})
		);
		await assertSucceeds(
			setDoc(
				doc(as('uAnna'), `${E}/gifts/m2`),
				gift({ wishId: null, manual: true, name: 'Bloemen', forWhom: 'Lucas' })
			)
		);
		await assertSucceeds(updateDoc(doc(as('uAnna'), `${E}/gifts/m2`), { forWhom: 'Mila' }));
		await assertFails(updateDoc(doc(as('uAnna'), `${E}/gifts/m2`), { forWhom: 'x'.repeat(61) }));
	});
});

describe('poems', () => {
	const P = `${E}/poems/p1`;
	const poem = (over: object = {}) => ({
		authorHouseholdId: 'hA',
		recipientHouseholdId: 'hL',
		forWhom: null,
		title: 'Voor Lies',
		text: 'Sinterklaas zat te denken',
		status: 'draft',
		revealAuthor: false,
		updatedBy: 'anna',
		createdAt: serverTimestamp(),
		updatedAt: serverTimestamp(),
		...over
	});

	it('are written and read only by the writing household', async () => {
		await assertSucceeds(setDoc(doc(as('uAnna'), P), poem()));
		await assertSucceeds(getDoc(doc(as('uAnna'), P)));
		// The recipient and others can't read the draft.
		await assertFails(getDoc(doc(as('uLies'), P)));
		await assertFails(getDoc(doc(as('uTom'), P)));
		await assertSucceeds(
			updateDoc(doc(as('uAnna'), P), {
				text: 'Sinterklaas zat te denken\n\nwat hij Lies zou schenken',
				status: 'ready',
				updatedBy: 'anna',
				updatedAt: serverTimestamp()
			})
		);
		await assertFails(
			updateDoc(doc(as('uTom'), P), {
				text: 'hack',
				updatedBy: 'tom',
				updatedAt: serverTimestamp()
			})
		);
		await assertSucceeds(deleteDoc(doc(as('uAnna'), P)));
	});

	it('cannot be for your own household, from another household or in another name', async () => {
		await assertFails(setDoc(doc(as('uAnna'), P), poem({ recipientHouseholdId: 'hA' })));
		await assertFails(setDoc(doc(as('uAnna'), P), poem({ authorHouseholdId: 'hT' })));
		await assertFails(setDoc(doc(as('uAnna'), P), poem({ updatedBy: 'tom' })));
		await assertFails(setDoc(doc(as('uAnna'), P), poem({ status: 'published' })));
	});

	it('go with one of our own gifts for the same household (or none, for older poems)', async () => {
		await env.withSecurityRulesDisabled(async (ctx) => {
			const g = (buyer: string, recipient: string) => ({
				buyerHouseholdId: buyer,
				recipientHouseholdId: recipient,
				wishId: null,
				name: 'Cadeau',
				manual: true,
				deletedByOwner: false
			});
			await setDoc(doc(ctx.firestore(), `${E}/gifts/ours`), g('hA', 'hL'));
			await setDoc(doc(ctx.firestore(), `${E}/gifts/forTom`), g('hA', 'hT'));
			await setDoc(doc(ctx.firestore(), `${E}/gifts/theirs`), g('hT', 'hL'));
		});
		await assertSucceeds(setDoc(doc(as('uAnna'), P), poem({ giftId: 'ours' })));
		await assertSucceeds(setDoc(doc(as('uAnna'), `${E}/poems/old`), poem({ giftId: null })));
		await assertFails(setDoc(doc(as('uAnna'), `${E}/poems/p2`), poem({ giftId: 'theirs' })));
		await assertFails(setDoc(doc(as('uAnna'), `${E}/poems/p3`), poem({ giftId: 'forTom' })));
		await assertFails(setDoc(doc(as('uAnna'), `${E}/poems/p4`), poem({ giftId: 'missing' })));
	});

	it('can have a language (nl, en, de, fr) or none (recognised automatically)', async () => {
		await assertSucceeds(setDoc(doc(as('uAnna'), P), poem({ language: 'de' })));
		await assertSucceeds(setDoc(doc(as('uAnna'), `${E}/poems/auto`), poem({ language: null })));
		await assertFails(setDoc(doc(as('uAnna'), `${E}/poems/x`), poem({ language: 'es' })));
	});

	it('can point to its scan, in its own folder', async () => {
		const original = (path: string) => ({ original: { path, contentType: 'image/jpeg' } });
		await assertSucceeds(
			setDoc(doc(as('uAnna'), P), poem(original('groups/g1/events/e1/poems/p1/original.jpg')))
		);
		await assertFails(
			setDoc(
				doc(as('uAnna'), `${E}/poems/p2`),
				poem(original('groups/g1/events/e1/poems/p1/original.jpg'))
			)
		);
		await assertFails(setDoc(doc(as('uAnna'), P), poem(original('somewhere/else.jpg'))));
	});
});

describe('secret gifts and poems (for someone in your own household)', () => {
	// Anna and Bob share household hA; Bob must not see Anna's secret gift for him.
	const addBob = () =>
		env.withSecurityRulesDisabled(async (ctx) => {
			const db = ctx.firestore();
			await updateDoc(doc(db, 'groups/g1'), { 'accounts.uBob': 'bob' });
			await setDoc(doc(db, 'groups/g1/members/bob'), {
				displayName: 'bob',
				photoUrl: null,
				role: 'member',
				householdId: 'hA',
				uid: 'uBob'
			});
			await updateDoc(doc(db, 'groups/g1/households/hA'), { memberIds: ['anna', 'bob'] });
		});
	const secretGift = (over: object = {}) => ({
		ownerUid: 'uAnna',
		householdId: 'hA',
		name: 'Horloge',
		forWhom: 'Bob',
		createdBy: 'anna',
		createdAt: serverTimestamp(),
		...over
	});
	const G = `${E}/secretGifts/s1`;

	it('only the person who added it can see or change it, not the partner', async () => {
		await addBob();
		await assertSucceeds(setDoc(doc(as('uAnna'), G), secretGift()));
		await assertSucceeds(getDoc(doc(as('uAnna'), G)));
		await assertFails(getDoc(doc(as('uBob'), G)));
		await assertFails(getDoc(doc(as('uLies'), G)));
		await assertFails(updateDoc(doc(as('uBob'), G), { name: 'x' }));
		await assertSucceeds(updateDoc(doc(as('uAnna'), G), { name: 'Mooi horloge' }));
		await assertFails(deleteDoc(doc(as('uBob'), G)));
	});

	it('everyone in the group sees them once an admin revealed the gifts', async () => {
		await addBob();
		await setDoc(doc(as('uAnna'), G), secretGift());
		await setDoc(doc(as('uAnna'), `${E}/gifts/r1`), {
			buyerHouseholdId: 'hA',
			recipientHouseholdId: 'hL',
			wishId: null,
			name: 'Sjaal',
			forWhom: null,
			manual: true,
			deletedByOwner: false,
			createdBy: 'anna',
			createdAt: serverTimestamp()
		}).catch(() => undefined);
		await env.withSecurityRulesDisabled((ctx) =>
			setDoc(doc(ctx.firestore(), `${E}/gifts/r2`), {
				buyerHouseholdId: 'hT',
				recipientHouseholdId: 'hL',
				name: 'Boek'
			})
		);
		await assertFails(getDoc(doc(as('uBob'), G)));
		await assertFails(getDocs(collection(as('uLies'), `${E}/gifts`)));
		// Only admins reveal.
		await assertFails(updateDoc(doc(as('uLies'), E), { giftsRevealed: true }));
		await env.withSecurityRulesDisabled((ctx) =>
			updateDoc(doc(ctx.firestore(), 'groups/g1/members/anna'), { role: 'admin' })
		);
		await assertFails(updateDoc(doc(as('uAnna'), E), { giftsRevealed: 'yes' }));
		await assertSucceeds(updateDoc(doc(as('uAnna'), E), { giftsRevealed: true }));
		await assertSucceeds(getDoc(doc(as('uBob'), G)));
		await assertSucceeds(getDocs(collection(as('uLies'), `${E}/gifts`)));
		await assertSucceeds(getDocs(collection(as('uTom'), `${E}/secretGifts`)));
		// Revealed means readable, not changeable.
		await assertFails(updateDoc(doc(as('uBob'), G), { name: 'x' }));
		await assertSucceeds(updateDoc(doc(as('uAnna'), E), { giftsRevealed: false }));
		await assertFails(getDoc(doc(as('uBob'), G)));
	});

	it('cannot be made in someone else’s name or for another household', async () => {
		await addBob();
		await assertFails(setDoc(doc(as('uAnna'), G), secretGift({ ownerUid: 'uBob' })));
		await assertFails(setDoc(doc(as('uAnna'), G), secretGift({ householdId: 'hL' })));
		await assertFails(setDoc(doc(as('uAnna'), G), secretGift({ createdBy: 'bob' })));
	});

	it('their poems are private to the writer too, and use the writer’s own secret gift', async () => {
		await addBob();
		await setDoc(doc(as('uAnna'), G), secretGift());
		const poem = (over: object = {}) => ({
			ownerUid: 'uAnna',
			authorHouseholdId: 'hA',
			recipientHouseholdId: 'hA',
			giftId: 's1',
			forWhom: 'Bob',
			title: 'Voor Bob',
			text: 'Lieve Bob',
			language: null,
			status: 'draft',
			revealAuthor: false,
			updatedBy: 'anna',
			createdAt: serverTimestamp(),
			updatedAt: serverTimestamp(),
			...over
		});
		const SP = `${E}/secretPoems/sp1`;
		await assertSucceeds(setDoc(doc(as('uAnna'), SP), poem()));
		await assertFails(getDoc(doc(as('uBob'), SP)));
		// Bob can't attach a poem to Anna's secret gift.
		await assertFails(
			setDoc(doc(as('uBob'), `${E}/secretPoems/sp2`), poem({ ownerUid: 'uBob', updatedBy: 'bob' }))
		);
	});
});

describe('poem archive', () => {
	const A = 'groups/g1/archivePoems';
	const entry = (over: object = {}) => ({
		forWhom: 'Tom',
		from: '',
		title: 'Voor Tom',
		text: 'Sinterklaas zat te denken',
		giftName: null,
		language: null,
		addedBy: 'uLies',
		createdAt: serverTimestamp(),
		updatedAt: serverTimestamp(),
		...over
	});
	const makeAnnaAdmin = () =>
		env.withSecurityRulesDisabled((ctx) =>
			updateDoc(doc(ctx.firestore(), 'groups/g1/members/anna'), { role: 'admin' })
		);
	const makeLiesArchivist = () =>
		env.withSecurityRulesDisabled((ctx) =>
			updateDoc(doc(ctx.firestore(), 'groups/g1'), { archivists: ['lies'] })
		);

	it('only admins and chosen members type in poems; everyone in the group reads them', async () => {
		await assertFails(setDoc(doc(as('uLies'), `${A}/a1`), entry()));
		await makeLiesArchivist();
		await assertSucceeds(setDoc(doc(as('uLies'), `${A}/a1`), entry()));
		await assertSucceeds(getDoc(doc(as('uTom'), `${A}/a1`)));
		await assertFails(setDoc(doc(as('uTom'), `${A}/a2`), entry({ addedBy: 'uTom' })));
		await makeAnnaAdmin();
		await assertSucceeds(setDoc(doc(as('uAnna'), `${A}/a3`), entry({ addedBy: 'uAnna' })));
	});

	it('checks the fields', async () => {
		await makeLiesArchivist();
		await assertFails(setDoc(doc(as('uLies'), `${A}/b1`), entry({ forWhom: ' ' })));
		await assertFails(setDoc(doc(as('uLies'), `${A}/b2`), entry({ text: ' ' })));
		await assertFails(setDoc(doc(as('uLies'), `${A}/b3`), entry({ addedBy: 'uTom' })));
		await assertFails(setDoc(doc(as('uLies'), `${A}/b4`), entry({ sourceEventId: 'sint' })));
	});

	it("this year's copies are managed by the function only", async () => {
		await makeLiesArchivist();
		await env.withSecurityRulesDisabled((ctx) =>
			setDoc(doc(ctx.firestore(), `${A}/ev-sint-p1`), {
				...entry(),
				createdAt: new Date(),
				updatedAt: new Date(),
				sourceEventId: 'sint'
			})
		);
		await assertSucceeds(getDoc(doc(as('uTom'), `${A}/ev-sint-p1`)));
		await assertFails(deleteDoc(doc(as('uLies'), `${A}/ev-sint-p1`)));
	});

	it('archivists see all gifts once the evening is over, to link old poems to them', async () => {
		const setDate = (at: Date | null) =>
			env.withSecurityRulesDisabled((ctx) =>
				updateDoc(doc(ctx.firestore(), E), { celebrationAt: at })
			);
		await env.withSecurityRulesDisabled((ctx) =>
			setDoc(doc(ctx.firestore(), `${E}/gifts/old1`), {
				buyerHouseholdId: 'hT',
				recipientHouseholdId: 'hL',
				name: 'Sjaal'
			})
		);
		const gifts = collection(as('uLies'), `${E}/gifts`);
		// Not an archivist, or the evening hasn't happened yet: only your own household's gifts.
		await setDate(new Date(Date.now() - 86400000));
		await assertFails(getDocs(gifts));
		await makeLiesArchivist();
		await setDate(null);
		await assertFails(getDocs(gifts));
		await setDate(new Date(Date.now() + 86400000));
		await assertFails(getDoc(doc(as('uLies'), `${E}/gifts/old1`)));
		// Over: Lies sees them all, also the ones for herself.
		await setDate(new Date(Date.now() - 86400000));
		await assertSucceeds(getDocs(gifts));
		await assertSucceeds(getDoc(doc(as('uLies'), `${E}/gifts/old1`)));
		await assertFails(getDocs(collection(as('uTom'), `${E}/gifts`)));
		// Secret gifts too (for gifts within a household), for archivists only.
		await assertSucceeds(getDocs(collection(as('uLies'), `${E}/secretGifts`)));
		await assertFails(getDocs(collection(as('uTom'), `${E}/secretGifts`)));
	});

	it('an archived poem can be linked to a person and a gift', async () => {
		await makeLiesArchivist();
		await assertSucceeds(
			setDoc(
				doc(as('uLies'), `${A}/linked`),
				entry({ giftId: 'old1', recipientHouseholdId: 'hL', memberId: 'lies', giftName: 'Sjaal' })
			)
		);
		await assertFails(setDoc(doc(as('uLies'), `${A}/bad`), entry({ giftId: 5 })));
	});

	it('admins choose the archivists; others cannot', async () => {
		await assertFails(updateDoc(doc(as('uLies'), 'groups/g1'), { archivists: ['lies'] }));
		await makeAnnaAdmin();
		await assertSucceeds(updateDoc(doc(as('uAnna'), 'groups/g1'), { archivists: ['lies'] }));
		await assertFails(updateDoc(doc(as('uAnna'), 'groups/g1'), { archivists: 'lies' }));
	});
});
