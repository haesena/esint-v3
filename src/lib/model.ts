// Shapes of the Firestore documents (see docs §11–12 and scripts/migrate/transform.ts).

export interface Group {
	id: string;
	name: string;
	description: string;
	accounts: Record<string, string>;
	legacy?: boolean;
	/** The group's event (one per group; gifts and claims live there); set by ensureCurrentEvent. */
	currentEventId?: string;
	/** Members (ids) the admin chose to type in poems of earlier years (besides the admins). */
	archivists?: string[];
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
	/** When an admin put this year's finished poems in the archive (null = not yet). */
	archivedAt: Date | null;
	/** After the evening: everyone in the group sees who gave what (admins switch it on). */
	giftsRevealed: boolean;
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
	/** Secret gift: the member who gave it (shown once the gifts are revealed). */
	givenBy?: string | null;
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
	/** Scan of the poem written on paper (Storage, private like the poem). */
	original: { path: string; contentType: 'image/jpeg' | 'application/pdf' } | null;
	updatedBy: string;
	updatedAt: Date | null;
}

/** A poem in the group's archive: typed in from earlier years, or this year's after the evening. */
export interface ArchivePoem {
	id: string;
	groupId: string;
	forWhom: string;
	/** Who signed it; empty = "Sint". */
	from: string;
	title: string;
	text: string;
	giftName: string | null;
	/** The gift, person and household it was for, when linked (old groups: chosen by the archivist). */
	giftId: string | null;
	memberId: string | null;
	recipientHouseholdId: string | null;
	language: 'nl' | 'en' | 'de' | 'fr' | null;
	/** The scan of the printed poem (photo or PDF) in Storage, to see the original layout. */
	original: { path: string; contentType: 'image/jpeg' | 'application/pdf' } | null;
	/** Set on copies of this year's poems (managed by the archivePoems function). */
	sourceEventId: string | null;
	addedBy: string;
}

export interface Account {
	uid: string;
	displayName: string;
	photoUrl: string | null;
}
