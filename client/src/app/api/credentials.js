import { request } from './client.js';

export const listCredentialTypes = () => request('/credentials/types');
export const listCredentials = () => request('/credentials');
export const getCredential = (id) => request(`/credentials/${id}`);
export const createCredential = (credential) => request('/credentials', { method: 'POST', body: credential });
export const updateCredential = (id, credential) => request(`/credentials/${id}`, { method: 'PUT', body: credential });
export const deleteCredential = (id) => request(`/credentials/${id}`, { method: 'DELETE' });
export const testCredential = (body) => request('/credentials/test', { method: 'POST', body });
