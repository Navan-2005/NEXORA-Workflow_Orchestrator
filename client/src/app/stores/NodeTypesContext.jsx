import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { getNodeTypes } from '../api/nodeTypes.js';

const NodeTypesContext = createContext({ nodeTypes: [], getNodeType: () => undefined });

export function NodeTypesProvider({ children }) {
	const [nodeTypes, setNodeTypes] = useState(null);
	const [error, setError] = useState('');

	useEffect(() => {
		getNodeTypes()
			.then(setNodeTypes)
			.catch((err) => setError(err.message));
	}, []);

	const value = useMemo(
		() => ({
			nodeTypes: nodeTypes || [],
			getNodeType: (type) => (nodeTypes || []).find((item) => item.type === type),
		}),
		[nodeTypes],
	);

	if (error) return <p className="error">{error}</p>;
	if (!nodeTypes) return <p>Loading…</p>;
	return <NodeTypesContext.Provider value={value}>{children}</NodeTypesContext.Provider>;
}

export const useNodeTypes = () => useContext(NodeTypesContext);
