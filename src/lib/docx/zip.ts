/*
 * Minimal ZIP reader for .docx files (which are ZIP archives).
 *
 * Uses the browser's built-in DecompressionStream("deflate-raw"), so no extra
 * dependency is needed. Supports the two compression methods Word files use:
 * 0 (stored) and 8 (deflate). Only reads; never writes.
 */

export type ZipArchive = {
	/** Entry names, e.g. "word/document.xml". */
	names: string[];
	bytes(name: string): Promise<Uint8Array | null>;
	text(name: string): Promise<string | null>;
};

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

type Entry = { method: number; compressedSize: number; localOffset: number };

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
	const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readZip(source: Blob | ArrayBuffer): Promise<ZipArchive> {
	const buffer = source instanceof Blob ? await source.arrayBuffer() : source;
	const view = new DataView(buffer);
	const bytes = new Uint8Array(buffer);

	// End of central directory: within the last 64 KiB (+22 bytes) of the file.
	let eocd = -1;
	for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
		if (view.getUint32(i, true) === EOCD_SIGNATURE) {
			eocd = i;
			break;
		}
	}
	if (eocd < 0) throw new Error("The file is not a valid Word document (ZIP directory not found).");

	const count = view.getUint16(eocd + 10, true);
	let offset = view.getUint32(eocd + 16, true);
	const decoder = new TextDecoder();
	const entries = new Map<string, Entry>();

	for (let i = 0; i < count; i++) {
		if (view.getUint32(offset, true) !== CENTRAL_SIGNATURE) {
			throw new Error("The file is not a valid Word document (damaged ZIP directory).");
		}
		const method = view.getUint16(offset + 10, true);
		const compressedSize = view.getUint32(offset + 20, true);
		const nameLength = view.getUint16(offset + 28, true);
		const extraLength = view.getUint16(offset + 30, true);
		const commentLength = view.getUint16(offset + 32, true);
		const localOffset = view.getUint32(offset + 42, true);
		const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
		entries.set(name, { method, compressedSize, localOffset });
		offset += 46 + nameLength + extraLength + commentLength;
	}

	const readBytes = async (name: string) => {
		const entry = entries.get(name);
		if (!entry) return null;
		const at = entry.localOffset;
		if (view.getUint32(at, true) !== LOCAL_SIGNATURE) {
			throw new Error(`The Word document is damaged (${name}).`);
		}
		const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
		const data = bytes.subarray(start, start + entry.compressedSize);
		if (entry.method === 0) return data.slice();
		if (entry.method === 8) return inflateRaw(data);
		throw new Error(`Unsupported compression in the Word document (${name}).`);
	};

	return {
		names: [...entries.keys()],
		bytes: readBytes,
		text: async (name) => {
			const data = await readBytes(name);
			return data ? new TextDecoder().decode(data) : null;
		},
	};
}
