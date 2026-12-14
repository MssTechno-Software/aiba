const ENV = {
	API_URL: import.meta.env.VITE_API_URL,
	ENABLE_MOCK_API: import.meta.env.VITE_ENABLE_MOCK_API === "true",
};

export default ENV;
