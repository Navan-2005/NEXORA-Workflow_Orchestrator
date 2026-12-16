const TOKEN_KEY = 'token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (token) => localStorage.setItem(TOKEN_KEY, token);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

export async function request(path, { method = 'GET', body } = {}) {
	const headers = { 'Content-Type': 'application/json' };
	const token = getToken();
	if (token) headers.Authorization = `Bearer ${token}`;

	const response = await fetch(`/api${path}`, {
		method,
		headers,
		body: body ? JSON.stringify(body) : undefined,
	});

	if (response.status === 204) return null;
	const data = await response.json().catch(() => ({}));
	if (!response.ok) {
		const error = new Error(data.error || 'Request failed');
		error.status = response.status;
		throw error;
	}
	return data;
}
