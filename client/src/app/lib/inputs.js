// Helpers for the Input data panel: which blocks feed a block, and the expression text for a field.

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

export const isObject = (value) => value !== null && typeof value === 'object';

// Builds `{{ $json.user.emails[0] }}` from a path of keys and indexes.
export function expressionFor(base, path) {
	let text = base;
	for (const key of path) {
		if (typeof key === 'number') text += `[${key}]`;
		else if (IDENTIFIER.test(key)) text += `.${key}`;
		else text += `[${JSON.stringify(key)}]`;
	}
	return `{{ ${text} }}`;
}

const REFERENCE = /^\{\{\s*(\$json|\$\('(?:[^'\\]|\\.)*'\)\.json)((?:\.[A-Za-z_$][\w$]*|\[\d+\]|\["(?:[^"\\]|\\.)*"\])*)\s*\}\}$/;

// True when the text is exactly one field reference, as the Dynamic picker writes it.
export const isFieldReference = (text) => REFERENCE.test(String(text ?? '').trim());

// A readable name for a field reference, for example "Bob's > user.email". The raw text is the fallback.
export function describeReference(text, sources) {
	const match = REFERENCE.exec(String(text ?? '').trim());
	if (!match) return String(text ?? '');
	const source = sources.find((item) => item.base === match[1]);
	const path = match[2].replace(/^\./, '');
	return `${source ? source.name : match[1]}${path ? ` › ${path}` : ''}`;
}

// Every field of the first item as a flat list, for the search in the Dynamic picker.
export function flattenFields(value, path = [], out = [], depth = 0) {
	const entries = !isObject(value) ? [] : Array.isArray(value) ? value.slice(0, 5).map((child, index) => [index, child]) : Object.entries(value);
	if (entries.length > 0 && depth < 4) {
		for (const [key, child] of entries) flattenFields(child, [...path, key], out, depth + 1);
	} else {
		out.push({ path, value });
	}
	return out;
}

const blockRef = (name) => `$('${String(name).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}').json`;

function itemsOf(node, edge, execution, pins) {
	const pinned = pins?.[node.id]?.outputs;
	const result = execution?.results?.[node.id];
	const outputs = pinned || (result?.status === 'success' ? result.outputs : null);
	if (outputs) {
		const list = edge?.sourceHandle ? outputs[edge.sourceHandle] : Object.values(outputs)[0];
		if (Array.isArray(list)) return list;
	}
	if (!pinned && result?.status === 'success' && Array.isArray(result.items)) return result.items;
	// A Webhook block without a run uses its sample data.
	if (node.data?.nodeType === 'webhook' && node.data.params?.sampleData) {
		try {
			return [{ json: JSON.parse(node.data.params.sampleData) }];
		} catch {
			return [];
		}
	}
	return [];
}

// The blocks before a block, nearest first. Each one has the sample items and the expression base that reaches its data.
export function inputSourcesOf(nodeId, nodes, edges, execution, pins) {
	// A block in an expanded Workflow copy only sees the blocks of that copy. Its results are in the run of the Workflow block.
	const scope = nodes.find((node) => node.id === nodeId)?.data?.subOf;
	if (scope) {
		const prefix = `sub:${scope}:`;
		const sub = execution?.results?.[scope]?.children?.results;
		const view = sub ? { results: Object.fromEntries(Object.entries(sub).map(([id, result]) => [prefix + id, result])) } : null;
		return collect(nodeId, nodes, edges, view, null, scope);
	}
	return collect(nodeId, nodes, edges, execution, pins, undefined);
}

function collect(nodeId, nodes, edges, execution, pins, scope) {
	const inScope = (item) => (item.data?.subOf || undefined) === scope;
	const byId = new Map(nodes.filter((node) => inScope(node) && !node.data?.isFrame).map((node) => [node.id, node]));
	const into = (id) => edges.filter((edge) => edge.target === id && (edge.data?.subOf || undefined) === scope);
	const direct = into(nodeId);
	// $json is the input of the block, so it is only right when one block feeds it.
	const single = new Set(direct.map((edge) => edge.source)).size === 1;
	const seen = new Set([nodeId]);
	const queue = direct.map((edge) => ({ edge, hops: 1 }));
	const sources = [];
	while (queue.length) {
		const { edge, hops } = queue.shift();
		if (seen.has(edge.source)) continue;
		seen.add(edge.source);
		const node = byId.get(edge.source);
		if (!node) continue;
		const name = node.data?.label || node.data?.nodeType;
		sources.push({
			id: node.id,
			name,
			base: hops === 1 && single ? '$json' : blockRef(name),
			items: itemsOf(node, edge, execution, pins),
			direct: hops === 1,
		});
		for (const next of into(node.id)) queue.push({ edge: next, hops: hops + 1 });
	}
	return sources;
}
