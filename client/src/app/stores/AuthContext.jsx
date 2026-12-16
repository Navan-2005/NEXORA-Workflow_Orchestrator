import { createContext, useContext, useEffect, useState } from 'react';
import * as authApi from '../api/auth.js';
import { clearToken, getToken, setToken } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
	const [user, setUser] = useState(null);
	const [loading, setLoading] = useState(Boolean(getToken()));

	useEffect(() => {
		if (!getToken()) return;
		authApi
			.getCurrentUser()
			.then((data) => setUser(data.user))
			.catch(() => clearToken())
			.finally(() => setLoading(false));
	}, []);

	const authenticate = (fn) => async (email, password) => {
		const data = await fn(email, password);
		setToken(data.token);
		setUser(data.user);
	};

	const value = {
		user,
		loading,
		login: authenticate(authApi.login),
		register: authenticate(authApi.register),
		logout: () => {
			clearToken();
			setUser(null);
		},
	};

	return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
