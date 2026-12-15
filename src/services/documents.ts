import apiClient from "./axios";

const DOCX_MIME =
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const MIME_BY_EXTENSION: Record<string, string> = {
	docx: DOCX_MIME,
	pdf: "application/pdf",
};

const isLocalHost = (hostname: string) =>
	hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";

/**
 * Downloads a generated document (e.g. the BRD or SRD .docx).
 *
 * The backend returns links like `http://<backend>/static/<file>` — plain HTTP,
 * which redirects to HTTPS. Browsers block downloads whose URL chain contains
 * HTTP ("Insecure download blocked"). Backend files under /static/ are fetched
 * through the same-origin API proxy instead (HTTPS in production, no HTTP hop,
 * auth header included) and saved with the correct MIME type and filename.
 */
export async function downloadDocument(link: string) {
	const url = new URL(link, window.location.href);
	const filename =
		decodeURIComponent(url.pathname.split("/").pop() || "") || "document.docx";
	const extension = filename.split(".").pop()?.toLowerCase() ?? "";

	if (!url.pathname.startsWith("/static/")) {
		// Not a backend file: never follow an insecure link to a remote host.
		if (url.protocol === "http:" && !isLocalHost(url.hostname)) {
			url.protocol = "https:";
		}
		saveFromUrl(url.toString(), filename);
		return;
	}

	const blob = (await apiClient.get(url.pathname, {
		responseType: "blob",
		timeout: 2 * 60_000,
	})) as unknown as Blob;

	const file = new Blob([blob], {
		type: MIME_BY_EXTENSION[extension] ?? (blob.type || "application/octet-stream"),
	});
	const objectUrl = URL.createObjectURL(file);

	try {
		saveFromUrl(objectUrl, filename);
	} finally {
		// Give the browser time to start the download before releasing the file.
		setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
	}
}

function saveFromUrl(href: string, filename: string) {
	const link = document.createElement("a");
	link.href = href;
	link.download = filename;
	link.rel = "noopener";
	document.body.appendChild(link);
	link.click();
	link.remove();
}
