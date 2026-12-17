const { resolve } = require('./expressions');

const TYPES = ['string', 'number', 'boolean', 'object', 'array', 'any'];
const MAX_VARIABLES = 50;
const MAX_STORE_CHARS = 500000;
const NAME = /^[A-Za-z_$][\w$]*$/;
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
const EMPTY = { string: '', number: 0, boolean: false, object: {}, array: [], any: null };
const MAX_LOGGED_CHANGES = 200;
const MAX_LOGGED_CHARS = 2000;

// Variables live for one run. `values` is read by expressions as $vars. `decls` maps a Variable block id to its name and type.
// `log` keeps the changes for the run history.
function createStore() {
	return { values: Object.create(null), decls: new Map(), log: [], logTruncated: false };
}

// A copy of a value for the history. A very large value is replaced by a note.
const shown = (value) => (JSON.stringify(value ?? null).length > MAX_LOGGED_CHARS ? '(too large to show)' : structuredClone(value ?? null));

function record(store, entry) {
	if (store.log.length >= MAX_LOGGED_CHANGES) {
		store.logTruncated = true;
		return;
	}
	store.log.push({ ...entry, before: shown(entry.before), after: shown(entry.after) });
}

// The final values and the changes of a run. It is stored with the run in the history.
function summary(store) {
	if (!store || store.decls.size === 0) return null;
	const types = new Map([...store.decls.values()].map((item) => [item.name, item.type]));
	return {
		values: Object.entries(store.values).map(([name, value]) => ({ name, type: types.get(name), value: shown(value) })),
		changes: store.log,
		...(store.logTruncated && { changesTruncated: true }),
	};
}

const plainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isEmptyText = (value) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

function parseJson(text, label) {
	try {
		return JSON.parse(text);
	} catch {
		throw new Error(`${label} must be valid JSON`);
	}
}

// Checks that a value fits the variable type. Fixed text from the editor is always text, so it is read as the type needs.
function coerce(type, value, label) {
	switch (type) {
		case 'string':
			if (typeof value === 'string') return value;
			if (typeof value === 'number' || typeof value === 'boolean') return String(value);
			break;
		case 'number': {
			if (typeof value === 'number' && Number.isFinite(value)) return value;
			if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
			break;
		}
		case 'boolean':
			if (typeof value === 'boolean') return value;
			if (value === 'true' || value === 'false') return value === 'true';
			break;
		case 'object': {
			const found = typeof value === 'string' ? parseJson(value, label) : value;
			if (plainObject(found)) return found;
			break;
		}
		case 'array': {
			const found = typeof value === 'string' ? parseJson(value, label) : value;
			if (Array.isArray(found)) return found;
			break;
		}
		case 'any':
			if (value === undefined) break;
			return value;
		default:
			throw new Error(`Unknown variable type "${type}"`);
	}
	const shown = typeof value === 'string' ? `"${value.slice(0, 40)}"` : typeof value;
	throw new Error(`${label} must be ${type === 'any' ? 'a value' : `a ${type}`}, but got ${shown}`);
}

// The value of a field. Fixed text is not an expression, so it is not changed. An "any" value in fixed text is read as JSON when it can be.
function valueOf(param, type, json) {
	const text = typeof param === 'string' ? param : undefined;
	const fixed = text !== undefined && !text.includes('{{');
	const found = text === undefined ? param : resolve(param, json);
	if (type === 'any' && fixed) {
		try {
			return JSON.parse(text);
		} catch {
			return text;
		}
	}
	return found;
}

function save(store, name, value) {
	store.values[name] = value;
	if (JSON.stringify(store.values).length > MAX_STORE_CHARS) {
		throw new Error('The variables are too large');
	}
}

function declare(params, items, context) {
	const { store, nodeId } = context;
	if (!store) throw new Error('Variables are not available here');
	const name = String(params.name ?? '').trim();
	const type = params.varType || 'string';
	if (!NAME.test(name) || RESERVED.has(name)) {
		throw new Error('Variable: the name must start with a letter, "_" or "$", and use letters, digits, "_" or "$" only');
	}
	if (!TYPES.includes(type)) throw new Error(`Unknown variable type "${type}"`);
	const same = [...store.decls.entries()].find(([, item]) => item.name === name);
	if (same && same[0] !== nodeId) throw new Error(`Variable: the name "${name}" is already used by another Variable block`);
	// A Variable block that runs again (for example in a loop) keeps the current value.
	if (!same) {
		if (store.decls.size >= MAX_VARIABLES) throw new Error(`A run can have ${MAX_VARIABLES} variables at most`);
		const json = items[0]?.json;
		const raw = isEmptyText(params.value) ? EMPTY[type] : valueOf(params.value, type, json);
		const value = isEmptyText(params.value) ? structuredClone(EMPTY[type]) : coerce(type, raw, `Variable "${name}"`);
		store.decls.set(nodeId, { name, type });
		save(store, name, value);
		record(store, { block: context.blockName, name, operation: 'declare', before: null, after: value });
	}
	return { main: items };
}

const OPERATIONS = {
	set: ['string', 'number', 'boolean', 'object', 'array', 'any'],
	add: ['number'],
	subtract: ['number'],
	append: ['string'],
	push: ['array'],
};

function change(params, items, context) {
	const { store } = context;
	if (!store) throw new Error('Variables are not available here');
	const declared = store.decls.get(params.variable);
	if (!params.variable) throw new Error('Set Variable: select a variable');
	if (!declared) {
		throw new Error('Set Variable: the variable is not declared yet. Its Variable block must run before this block');
	}
	const { name, type } = declared;
	const operation = params.operation || 'set';
	if (!OPERATIONS[operation]) throw new Error(`Unknown operation "${operation}"`);
	if (!OPERATIONS[operation].includes(type)) {
		throw new Error(`Set Variable: "${operation}" does not work with ${type} variable "${name}"`);
	}
	const label = `The value for "${name}"`;
	const json = items[0]?.json;
	const current = store.values[name];
	if (isEmptyText(params.value) && !(operation === 'set' && type === 'string')) {
		throw new Error('Set Variable: enter a value');
	}
	const raw = isEmptyText(params.value) ? '' : valueOf(params.value, operation === 'push' ? 'any' : type, json);
	let next;
	if (operation === 'set') next = coerce(type, raw, label);
	else if (operation === 'add') next = current + coerce('number', raw, label);
	else if (operation === 'subtract') next = current - coerce('number', raw, label);
	else if (operation === 'append') next = current + coerce('string', raw, label);
	else next = [...current, coerce('any', raw, label)];
	save(store, name, next);
	record(store, { block: context.blockName, name, operation, before: current, after: next });
	return { main: items };
}

module.exports = { createStore, declare, change, summary, TYPES };
