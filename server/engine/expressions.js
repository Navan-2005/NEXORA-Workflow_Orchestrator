const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');
const { Worker, MessageChannel, receiveMessageOnPort } = require('node:worker_threads');

const MAX_DEPTH = 20;
const MAX_EXPRESSION_CHARS = 2000;
const MAX_EXPRESSIONS = 200;
const MAX_DATA_CHARS = 1000000;
const BATCH_TIMEOUT_MS = 1000;
const START_TIMEOUT_MS = 5000;

const PLACEHOLDER = /\{\{([\s\S]+?)\}\}/g;
const SINGLE = /^\s*\{\{([\s\S]+?)\}\}\s*$/;
const SIMPLE_PATH = /^\s*\$json((?:\.[\w$]+|\[\d+\])*)\s*$/;
const BLOCK_REF = /\$\(\s*(['"])(.*?)\1\s*\)/g;

// The engine sets the scope for the blocks that run. A scope has input (items) and block(name) -> items.
const scopes = new AsyncLocalStorage();
const withScope = (scope, run) => scopes.run(scope, run);

function getPath(json, pathText) {
	let current = json;
	for (const [, key, index] of pathText.matchAll(/\.([\w$]+)|\[(\d+)\]/g)) {
		if (current === null || typeof current !== 'object') return undefined;
		const name = key ?? Number(index);
		if (!Object.hasOwn(current, name)) return undefined;
		current = current[name];
	}
	return current;
}

// One worker thread runs all expressions. The main thread waits for the answer, so resolve() stays synchronous.
let sandbox = null;

function startSandbox() {
	const { port1, port2 } = new MessageChannel();
	const signal = new SharedArrayBuffer(8);
	const worker = new Worker(path.join(__dirname, 'expressionWorker.js'), {
		workerData: { port: port2, signal },
		transferList: [port2],
		resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16 },
	});
	worker.unref();
	const next = { worker, port: port1, flags: new Int32Array(signal), dead: false };
	worker.on('exit', () => {
		next.dead = true;
	});
	worker.on('error', () => {
		next.dead = true;
	});
	return next;
}

function stopSandbox() {
	if (!sandbox) return;
	sandbox.dead = true;
	sandbox.worker.terminate();
	sandbox.port.close();
	sandbox = null;
}

function runInSandbox(payload) {
	if (!sandbox || sandbox.dead) {
		stopSandbox();
		sandbox = startSandbox();
	}
	const current = sandbox;
	if (Atomics.wait(current.flags, 1, 0, START_TIMEOUT_MS) === 'timed-out') {
		stopSandbox();
		throw new Error('The expression engine did not start');
	}
	Atomics.store(current.flags, 0, 0);
	current.port.postMessage(payload);
	if (Atomics.wait(current.flags, 0, 0, BATCH_TIMEOUT_MS) === 'timed-out') {
		// The worker cannot be trusted after a time-out, so it is replaced.
		stopSandbox();
		throw new Error('The expressions took too long');
	}
	const reply = receiveMessageOnPort(current.port)?.message;
	if (!reply) {
		stopSandbox();
		throw new Error('The expression engine gave no answer');
	}
	if (reply.failure) throw new Error(reply.failure);
	return reply.results;
}

// Runs the expressions for one item. Returns a Map from expression text to its value.
function evaluateAll(expressions, json) {
	if (expressions.length > MAX_EXPRESSIONS) {
		throw new Error(`A block can use ${MAX_EXPRESSIONS} expressions at most`);
	}
	for (const expression of expressions) {
		if (expression.length > MAX_EXPRESSION_CHARS) {
			throw new Error(`An expression can have ${MAX_EXPRESSION_CHARS} characters at most`);
		}
	}
	const scope = scopes.getStore();
	const joined = expressions.join('\n');
	const blocks = {};
	if (scope) {
		for (const [, , name] of joined.matchAll(BLOCK_REF)) {
			const items = scope.block(name);
			if (items) blocks[name] = items;
		}
	}
	const raw = JSON.stringify({
		json: json ?? null,
		input: scope && joined.includes('$input') ? scope.input : [],
		blocks,
		vars: scope?.vars && joined.includes('$vars') ? scope.vars : {},
		now: Date.now(),
	});
	if (raw.length > MAX_DATA_CHARS) throw new Error('The data for the expressions is too large');

	const results = runInSandbox({ expressions, raw });
	const values = new Map();
	expressions.forEach((expression, index) => {
		const result = results[index];
		if (result.error) throw new Error(`Expression {{ ${expression.trim()} }}: ${result.error}`);
		values.set(expression, result.undef ? undefined : result.value);
	});
	return values;
}

// Expressions that are only a path of $json are read directly, without the sandbox.
function collect(value, found, depth = 0) {
	if (depth > MAX_DEPTH) return;
	if (typeof value === 'string') {
		if (!value.includes('{{')) return;
		for (const [, inner] of value.matchAll(PLACEHOLDER)) {
			if (!SIMPLE_PATH.test(inner)) found.add(inner);
		}
	} else if (Array.isArray(value)) {
		for (const entry of value) collect(entry, found, depth + 1);
	} else if (value && typeof value === 'object') {
		for (const entry of Object.values(value)) collect(entry, found, depth + 1);
	}
}

const textOf = (found) => {
	if (found === undefined || found === null) return '';
	return typeof found === 'object' ? JSON.stringify(found) : String(found);
};

function fill(value, json, values, depth = 0) {
	if (depth > MAX_DEPTH) return value;
	if (typeof value === 'string') {
		if (!value.includes('{{')) return value;
		const valueOf = (inner) => {
			const simple = inner.match(SIMPLE_PATH);
			return simple ? getPath(json, simple[1]) : values.get(inner);
		};
		// A string that is only one placeholder keeps the type of the value.
		const single = value.match(SINGLE);
		if (single && !single[1].includes('{{') && !single[1].includes('}}')) return valueOf(single[1]);
		return value.replace(PLACEHOLDER, (_, inner) => textOf(valueOf(inner)));
	}
	if (Array.isArray(value)) return value.map((entry) => fill(entry, json, values, depth + 1));
	if (value && typeof value === 'object') {
		return Object.fromEntries(
			Object.entries(value).map(([key, entry]) => [key, fill(entry, json, values, depth + 1)]),
		);
	}
	return value;
}

// Replaces {{ expression }} placeholders. An expression is JavaScript with $json, $input, $vars, $('Block name'), $now, $today and $if.
// A string that is only one placeholder keeps its type.
function resolve(value, json) {
	const found = new Set();
	collect(value, found);
	const values = found.size ? evaluateAll([...found], json) : new Map();
	return fill(value, json, values);
}

module.exports = { resolve, withScope };
