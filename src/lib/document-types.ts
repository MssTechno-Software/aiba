/*
 * The three project documents RAISE manages, and how each maps to the backend.
 *
 * The UI always says SRS (Software Requirements Specification). The backend's
 * internal document type for the same document is "SRC"
 * (GET/PUT /documentation/edit/SRC/{id}, `src_download_link`), so the mapping
 * lives here and nowhere else.
 */

export type DocKey = "brd" | "srs" | "estimation";

export type DocumentTypeInfo = {
	key: DocKey;
	/** Short label used in tabs and buttons. */
	short: string;
	/** Full document name. */
	title: string;
	description: string;
	/**
	 * Document type in the backend's edit API, or null when the backend has no
	 * support for this document yet.
	 */
	backendType: "BRD" | "SRC" | null;
	/** Prefix of the downloaded Word file name. */
	filePrefix: string;
};

export const DOCUMENT_TYPES: Record<DocKey, DocumentTypeInfo> = {
	brd: {
		key: "brd",
		short: "BRD",
		title: "Business Requirements Document",
		description:
			"Business objectives, stakeholders, business requirements and rules, scope, risks and success metrics.",
		backendType: "BRD",
		filePrefix: "BRD",
	},
	srs: {
		key: "srs",
		short: "SRS",
		title: "Software Requirements Specification",
		description:
			"Functional and non-functional requirements, data requirements, system interfaces and dependencies.",
		backendType: "SRC",
		filePrefix: "SRS",
	},
	estimation: {
		key: "estimation",
		short: "Estimation",
		title: "Project Estimation Document",
		description: "Effort, cost and timeline estimates derived from the project requirements.",
		// The RAISE server has no estimation generation or edit endpoint yet.
		backendType: null,
		filePrefix: "Estimation",
	},
};

export const DOC_KEYS: DocKey[] = ["brd", "srs", "estimation"];

export const isDocKey = (value: unknown): value is DocKey =>
	typeof value === "string" && (DOC_KEYS as string[]).includes(value);

/**
 * Word file name shown to the user. The backend names SRS files "SRC_…docx" (older files "SRD_…docx");
 * the download is saved under the SRS name instead.
 */
export function downloadFileName(docKey: DocKey, backendFileName: string): string {
	const info = DOCUMENT_TYPES[docKey];
	return backendFileName.replace(/^(BRD|SRC|SRD|SRS)(?=[_\-.])/i, info.filePrefix);
}
