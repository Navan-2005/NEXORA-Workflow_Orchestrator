import { request } from './client.js';

export const getNodeTypes = () => request('/node-types');
