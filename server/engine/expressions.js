const MAX_DEPTH = 20;
const SINGLE = /^\s*\{\{\s*\$json((?:\.[\w$]+|\[\d+\])*)\s*\}\}\s*$/;
const INLINE = /\{\{\s*\$json((?:\.[\w$]+|\[\d+\])*)\s*\}\}/g;

function getPath(json, path) {
	let current = json;
	for (const [, key, index] of path.matchAll(/\.([\w$]+)|\[(\d+)\]/g)) {
		if (current === null || typeof current !== 'object') return undefined;
		const name = key ?? Number(index);
		if (!Object.hasOwn(current, name)) return undefined;
		current = current[name];
	}
	return current;
}

// Replaces {{ $json.path }} placeholders. A string that is only one placeholder keeps its type.
function resolve(value, json, depth = 0) {
	if (depth > MAX_DEPTH) return value;
	if (typeof value === 'string') {
		const single = value.match(SINGLE);
		if (single) return getPath(json, single[1]);
		return value.replace(INLINE, (_, path) => {
			const found = getPath(json, path);
			if (found === undefined || found === null) return '';
			return typeof found === 'object' ? JSON.stringify(found) : String(found);
		});
	}
	if (Array.isArray(value)) return value.map((entry) => resolve(entry, json, depth + 1));
	if (value && typeof value === 'object') {
		return Object.fromEntries(
			Object.entries(value).map(([key, entry]) => [key, resolve(entry, json, depth + 1)]),
		);
	}
	return value;
}

module.exports = { resolve };
