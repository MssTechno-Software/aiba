import axios, { type AxiosError } from "axios";
import {
	ApiError,
	invalidResponseError,
	reportApiError,
	toApiError,
} from "./errors";
import { ENV } from "~/config";

declare module "axios" {
	interface AxiosRequestConfig {
		/**
		 * Send and receive the body exactly as-is, without the PascalCase /
		 * camelCase key conversion. Needed for free-form documents (BRD, SRS)
		 * whose keys are section titles such as "Business Objectives".
		 */
		preserveKeys?: boolean;
	}
}

const toCamelCase = (str: string) => {
	const snakeCaseConverted = str.replace(/_([a-z])/g, (_, p1) =>
		p1.toUpperCase(),
	);

	return (
		snakeCaseConverted.charAt(0).toLowerCase() + snakeCaseConverted.slice(1)
	);
};

const toPascalCase = (str: string) => {
	// Capitalize first letter and keep the rest as is
	return str.charAt(0).toUpperCase() + str.slice(1);
};

const transformKeys = (data: any): any => {
	if (Array.isArray(data)) {
		return data.map(transformKeys);
	}

	if (data !== null && typeof data === "object") {
		return Object.entries(data).reduce((acc, [key, value]) => {
			const camelKey = toCamelCase(key);
			acc[camelKey] = transformKeys(value);
			return acc;
		}, {} as Record<string, any>);
	}

	return data;
};

const transformKeysToPascal = (data: any): any => {
	if (typeof data === "object" && data?.disableKeyTransform) {
		const { disableKeyTransform, ...rest } = data;

		return rest;
	}

	if (Array.isArray(data)) {
		return data.map(transformKeysToPascal);
	}

	if (data !== null && typeof data === "object") {
		return Object.entries(data).reduce((acc, [key, value]) => {
			const pascalKey = toPascalCase(key);
			acc[pascalKey] = transformKeysToPascal(value);
			return acc;
		}, {} as Record<string, any>);
	}

	return data;
};

// Default timeout for ordinary calls. Slow AI endpoints override this per request.
export const DEFAULT_TIMEOUT_MS = 60_000;

const apiClient = axios.create({
	baseURL: ENV.API_URL,
	timeout: DEFAULT_TIMEOUT_MS,
});

apiClient.interceptors.request.use((config) => {
	// Request start time, used only in developer diagnostics.
	(config as { metadata?: { startedAt: number } }).metadata = {
		startedAt: performance.now(),
	};

	const token = localStorage.getItem("token");

	if (token) {
		config.headers.Authorization = `Bearer ${token}`;
	}

	// Transform request data if it exists
	if (config.data && !(config.data instanceof FormData) && !config.preserveKeys) {
		config.data = transformKeysToPascal(config.data);
	}

	// Transform query params if they exist
	if (config.params && !config.preserveKeys) {
		config.params = transformKeysToPascal(config.params);
	}

	return config;
});

apiClient.interceptors.response.use(
	(response) => {
		const { data } = response;

		// File downloads: pass the binary through untouched, unless the server
		// sent an HTML page (e.g. a login or error page) instead of the file.
		if (response.config.responseType === "blob") {
			if (data instanceof Blob && !data.type.includes("text/html") && data.size > 0) {
				return data;
			}
			const error = invalidResponseError(
				response.config,
				response.status,
				`${data?.type ?? typeof data} (${data?.size ?? 0} bytes)`,
				"Expected a file but received HTML or an empty body",
			);
			reportApiError(error);
			return Promise.reject(error);
		}

		// Every backend endpoint returns a JSON object. Anything else (an HTML
		// page from a proxy, an empty body) is reported instead of crashing the UI.
		if (!data || typeof data !== "object" || Array.isArray(data)) {
			const error = invalidResponseError(
				response.config,
				response.status,
				data,
				data === "" || data === undefined || data === null
					? "Empty response body"
					: "Response body is not a JSON object",
			);
			reportApiError(error);
			return Promise.reject(error);
		}

		return response.config.preserveKeys ? data : transformKeys(data);
	},
	(error: AxiosError | ApiError) => {
		if (error instanceof ApiError) return Promise.reject(error);

		const apiError = toApiError(error);
		reportApiError(apiError);

		return Promise.reject(apiError);
	},
);

export default apiClient;
