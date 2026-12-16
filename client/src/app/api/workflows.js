import { request } from './client.js';

export const getWorkflows = () => request('/workflows');
export const getWorkflow = (id) => request(`/workflows/${id}`);
export const createWorkflow = (payload) => request('/workflows', { method: 'POST', body: payload });
export const updateWorkflow = (id, payload) =>
	request(`/workflows/${id}`, { method: 'PATCH', body: payload });
export const deleteWorkflow = (id) => request(`/workflows/${id}`, { method: 'DELETE' });
export const executeWorkflow = (id, graph) =>
	request(`/workflows/${id}/execute`, { method: 'POST', body: graph });
export const getLatestExecution = (id) => request(`/workflows/${id}/executions/latest`);
// Without outputs, the server pins the output of the last run of the block.
export const pinNode = (id, nodeId, outputs) =>
	request(`/workflows/${id}/pins/${encodeURIComponent(nodeId)}`, { method: 'PUT', body: outputs ? { outputs } : {} });
export const unpinNode = (id, nodeId) =>
	request(`/workflows/${id}/pins/${encodeURIComponent(nodeId)}`, { method: 'DELETE' });
