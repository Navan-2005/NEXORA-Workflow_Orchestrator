import { request } from './client.js';

export const listBlocks = () => request('/blocks');
export const createBlock = (block) => request('/blocks', { method: 'POST', body: block });
export const updateBlock = (type, block) => request(`/blocks/${type}`, { method: 'PUT', body: block });
export const deleteBlock = (type) => request(`/blocks/${type}`, { method: 'DELETE' });
export const resetBlock = (type) => request(`/blocks/${type}/reset`, { method: 'POST' });
export const testBlock = (block) => request('/blocks/test', { method: 'POST', body: block });
