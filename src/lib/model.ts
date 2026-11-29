// Shapes of the Firestore documents (see docs §11–12 and scripts/migrate/transform.ts).

export interface Group {
	id: string;
	name: string;
	description: string;
	accounts: Record<string, string>;
	legacy?: boolean;
	/** The group's event (one per group; gifts and claims live there); set by ensureCurrentEvent. */
	currentEventId?: string;
}

export interface Member {
	id: string;
	groupId: string;
	displayName: string;
	photoUrl: string | null;
	role: 'admin' | 'member';
	householdId: string;
	uid: string | null;
	legacyUid?: string;
}

export interface Household {
	id: string;
	name: string;
	listName: string;
	memberIds: string[];
}

export interface LinkPreview {
	title: string | null;
	image: string | null;
	siteName: string | null;
}

export interface Wish {
	id: string;
	name: string;
	url: string | null;
	urlTitle: string | null;
	/** Optional: for whom it really is (a child, one of a couple). */
	forWhom?: string | null;
	createdBy: string;
	/** Filled in by the wishWritten Cloud Function; missing while it's being fetched. */
	preview?: LinkPreview;
	/** Number of earlier versions (kept by the function); missing on migrated v2 wishes. */
	historyCount?: number;
}

export interface WishVersion {
	id: string;
	name: string;
	url: string | null;
	urlTitle: string | null;
	changedAt: string | null;
}

/** The group's Sinterklaas evening (one per group). */
export interface SintEvent {
	id: string;
	title: string;
	/** Date and time of pakjesavond; null = not set yet. */
	celebrationAt: Date | null;
	/** Admins share the finished poems with the whole group (after the evening). */
	poemsShared: boolean;
}

export interface Gift {
	id: string;
	buyerHouseholdId: string;
	recipientHouseholdId: string;
	wishId: string | null;
	name: string;
	/** Optional: for whom it really is (copied from the wish, or typed for a manual gift). */
	forWhom?: string | null;
	/** Secret gift for someone in your own household: only you see it (secretGifts). */
	secret?: boolean;
	manual: boolean;
	deletedByOwner: boolean;
}

/** A poem being written by your household (private until pakjesavond). */
export interface Poem {
	id: string;
	authorHouseholdId: string;
	recipientHouseholdId: string;
	/** The gift the poem goes with (one of ours); null on poems from before gifts were linked. */
	giftId: string | null;
	forWhom: string | null;
	title: string;
	text: string;
	/** Language of the poem, chosen by the writers; null = recognised from the text. */
	language: 'nl' | 'en' | 'de' | 'fr' | null;
	status: 'draft' | 'ready';
	/** Show the writers' names once published (otherwise signed "Sint"). */
	revealAuthor: boolean;
	updatedBy: string;
	updatedAt: Date | null;
}

/** A finished poem, readable by the whole group from pakjesavond on. */
export interface PublishedPoem {
	id: string;
	recipientHouseholdId: string;
	/** Name of the gift the poem went with (null when none was chosen). */
	giftName: string | null;
	forWhom: string | null;
	title: string;
	text: string;
	/** Writer's name for a revealed secret poem (from one partner to the other). */
	authorName?: string | null;
	/** null = signed "Sint". */
	authorHouseholdId: string | null;
}

export interface Account {
	uid: string;
	displayName: string;
	photoUrl: string | null;
}
