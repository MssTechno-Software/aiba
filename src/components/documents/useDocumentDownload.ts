import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useToast } from "~/hooks/use-toast";
import { DOCUMENT_TYPES, downloadFileName, type DocKey } from "~/lib/document-types";
import {
	brdSrdLinksKey,
	downloadDocument,
	fileNameFromLink,
	getBrdSrdLinks,
	getErrorMessage,
	type BrdSrdLinks,
} from "~/services";

/**
 * Downloads the latest saved Word file of a project's BRD or SRS.
 *
 * Uses the links the app already holds (updated by every save with the link
 * the backend returned), otherwise asks GET /documentation/BRD-SRD, which
 * rebuilds both files from the latest saved content.
 */
export function useDocumentDownload(projectId: string | undefined) {
	const { toast } = useToast();
	const queryClient = useQueryClient();
	const [downloading, setDownloading] = useState<DocKey | null>(null);

	const download = async (docKey: DocKey) => {
		const info = DOCUMENT_TYPES[docKey];
		if (!projectId || downloading || !info.backendType) return;
		setDownloading(docKey);
		try {
			const key = brdSrdLinksKey(projectId);
			let links = queryClient.getQueryData<BrdSrdLinks | null>(key);
			if (!links) {
				links = await getBrdSrdLinks(projectId);
				queryClient.setQueryData(key, links);
			}
			// The backend calls the SRS "SRD".
			const link = docKey === "brd" ? links.brdDownloadLink : links.srdDownloadLink;
			await downloadDocument(link, downloadFileName(docKey, fileNameFromLink(link)));
			toast({
				title: `${info.short} is downloading`,
				description: `The latest saved ${info.title} is being downloaded.`,
			});
		} catch (error) {
			toast({
				title: `Couldn't download the ${info.short}`,
				description: getErrorMessage(error),
				variant: "destructive",
			});
		} finally {
			setDownloading(null);
		}
	};

	return { download, downloading };
}
