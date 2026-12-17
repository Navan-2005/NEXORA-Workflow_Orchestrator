// Runs inside a worker thread. Each request gets a new vm context that has no host objects.
// Data enters as one JSON string and results leave as JSON text, so no object crosses the boundary.
const { workerData } = require('node:worker_threads');
const vm = require('node:vm');

const { port, signal } = workerData;
const flags = new Int32Array(signal);
const EXPRESSION_TIMEOUT_MS = 50;
const MAX_RESULT_CHARS = 100000;

const BOOTSTRAP = `
(() => {
	const data = JSON.parse(__raw);
	const wrap = (items) => ({
		json: items[0] ? items[0].json : undefined,
		first: () => items[0],
		last: () => items[items.length - 1],
		all: () => items,
	});
	globalThis.$json = data.json;
	globalThis.$input = wrap(data.input || []);
	globalThis.$vars = data.vars || {};
	globalThis.$ = (name) => {
		const items = data.blocks[String(name)];
		if (!items) throw new Error('The block "' + name + '" has no output here. It must run before this block.');
		return wrap(items);
	};
	globalThis.$now = new Date(data.now);
	globalThis.$today = new Date(new Date(data.now).setHours(0, 0, 0, 0));
	globalThis.$if = (condition, whenTrue, whenFalse) => (condition ? whenTrue : whenFalse);
	globalThis.__ser = (value) => {
		if (value === undefined) return JSON.stringify({ undef: true });
		if (typeof value === 'function' || typeof value === 'symbol' || (value && typeof value.then === 'function')) {
			throw new Error('The result must be text, a number, a boolean, a list or an object');
		}
		const text = JSON.stringify({ value });
		if (text === undefined) return JSON.stringify({ undef: true });
		if (text.length > ${MAX_RESULT_CHARS}) throw new Error('The result is too large');
		return text;
	};
})();
`;

function evaluate({ expressions, raw }) {
	// The global object has no prototype from this realm, and the data is part of the script text.
	const context = vm.createContext(Object.create(null), {
		codeGeneration: { strings: false, wasm: false },
		microtaskMode: 'afterEvaluate',
	});
	vm.runInContext(`const __raw = ${JSON.stringify(raw)};\n${BOOTSTRAP}`, context, { timeout: 1000 });
	return expressions.map((expression) => {
		try {
			const script = new vm.Script(
				`(function () { 'use strict'; try { return __ser((${expression}\n)); } catch (e) { return JSON.stringify({ error: String((e && e.message) || e) }); } })()`,
			);
			const text = script.runInContext(context, { timeout: EXPRESSION_TIMEOUT_MS });
			if (typeof text !== 'string') return { error: 'The expression gave no result' };
			return JSON.parse(text);
		} catch (error) {
			return { error: String(error?.message || error) };
		}
	});
}

// The main thread sends a request, then sleeps until this worker sets flag 0.
port.on('message', (message) => {
	let reply;
	try {
		reply = { results: evaluate(message) };
	} catch (error) {
		reply = { failure: String(error?.message || error) };
	}
	port.postMessage(reply);
	Atomics.store(flags, 0, 1);
	Atomics.notify(flags, 0);
});

Atomics.store(flags, 1, 1);
Atomics.notify(flags, 1);
