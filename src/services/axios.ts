import axios from "axios";
import { ENV } from "~/config";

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

const apiClient = axios.create({
	baseURL: ENV.API_URL,
});

apiClient.interceptors.request.use((config) => {
	const token = localStorage.getItem("token");

	if (token) {
		config.headers.Authorization = `Bearer ${token}`;
	}

	// Transform request data if it exists
	if (config.data) {
		config.data = transformKeysToPascal(config.data);
	}

	// Transform query params if they exist
	if (config.params) {
		config.params = transformKeysToPascal(config.params);
	}

	return config;
});

apiClient.interceptors.response.use((response) => {
	const transformedData = transformKeys(response.data);

	return transformedData;
});

export default apiClient;
