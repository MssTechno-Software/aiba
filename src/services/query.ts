import { QueryClient } from "@tanstack/react-query";

import { isRetryableError } from "./errors";

export const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			refetchOnWindowFocus: false,
			// Retry once for network/timeout/5xx failures; 4xx errors will not change on retry.
			retry: (failureCount, error) =>
				isRetryableError(error) && failureCount < 1,
		},
	},
});
