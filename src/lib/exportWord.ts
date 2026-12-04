/**
 * Word export of finished poems: one poem per page, laid out like the printed version ("Voor …",
 * title, stanzas, "Sint"). Made in the browser; the docx library is only loaded when exporting.
 */

export interface WordPoem {
	title: string;
	text: string;
	/** e.g. "Voor Lucas" */
	heading: string;
	/** e.g. "Sint" */
	signature: string;
}

const FONT = 'Georgia';
/** Sizes in half points. */
const SIZE = { text: 26, title: 36, small: 22 };

export async function exportPoemsToWord(poems: WordPoem[], fileName: string) {
	const { AlignmentType, Document, Packer, Paragraph, TextRun } = await import('docx');

	const para = (
		text: string,
		opts: { size?: number; italics?: boolean; right?: boolean; after?: number } = {}
	) =>
		new Paragraph({
			alignment: opts.right ? AlignmentType.RIGHT : AlignmentType.LEFT,
			spacing: { after: opts.after ?? 0, line: 300 },
			children: [
				new TextRun({ text, font: FONT, size: opts.size ?? SIZE.text, italics: opts.italics })
			]
		});

	const sections = poems.map((p) => {
		const children = [];
		if (p.heading) children.push(para(p.heading, { size: SIZE.small, italics: true, after: 200 }));
		if (p.title) children.push(para(p.title, { size: SIZE.title, after: 300 }));
		const lines = p.text.replace(/\r\n/g, '\n').replace(/\s+$/, '').split('\n');
		for (const line of lines) children.push(para(line));
		children.push(new Paragraph({ spacing: { before: 400 }, children: [] }));
		children.push(para(p.signature, { italics: true, right: true }));
		return {
			// A4 with 2 cm margins (1 cm = 567 twips).
			properties: {
				page: {
					size: { width: 11906, height: 16838 },
					margin: { top: 1134, bottom: 1134, left: 1701, right: 1701 }
				}
			},
			children
		};
	});

	const blob = await Packer.toBlob(new Document({ sections }));
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = fileName;
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A safe file name, e.g. "Gedichten Familie.docx". */
export const wordFileName = (base: string) =>
	`${base.replace(/[\\/:*?"<>|]+/g, '').trim() || 'Gedichten'}.docx`;
