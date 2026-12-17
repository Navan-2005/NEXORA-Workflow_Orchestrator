// Runs inside a worker thread. User code runs in a vm context that has no host objects.
// The only way out is the guarded fetch below. Data crosses the boundary as JSON text.
const { parentPort, workerData } = require('node:worker_threads');
const vm = require('node:vm');
const { resolvePublic } = require('./netGuard');

const FETCH_TIMEOUT_MS = 10000;
const MAX_BYTES = 1000000;
const MAX_REDIRECTS = 3;

async function assertPublic(url) {
	if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('URL must start with http:// or https://');
	try {
		await resolvePublic(url.hostname);
	} catch {
		throw new Error('Requests to private addresses are not allowed');
	}
}

async function readLimited(response) {
	const reader = response.body?.getReader();
	if (!reader) return '';
	const chunks = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.length;
		if (size > MAX_BYTES) {
			await reader.cancel();
			throw new Error('The response is too large');
		}
		chunks.push(value);
	}
	return Buffer.concat(chunks).toString('utf8');
}

// Takes and returns JSON text. It never rejects, so no host error object reaches user code.
async function bridgeFetch(input) {
	try {
		const [rawUrl, options = {}] = JSON.parse(input);
		let url = new URL(rawUrl);
		let method = String(options.method || 'GET').toUpperCase();
		let body = options.body;
		const headers = Object.fromEntries(
			Object.entries(options.headers || {}).map(([key, value]) => [key, String(value)]),
		);
		for (let hop = 0; ; hop += 1) {
			await assertPublic(url);
			const response = await fetch(url, {
				method,
				headers,
				body: method === 'GET' || method === 'HEAD' ? undefined : body,
				redirect: 'manual',
				signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
			});
			const location = response.headers.get('location');
			if (response.status >= 300 && response.status < 400 && location) {
				if (hop >= MAX_REDIRECTS) throw new Error('Too many redirects');
				url = new URL(location, url);
				if ([301, 302, 303].includes(response.status)) {
					method = 'GET';
					body = undefined;
				}
				continue;
			}
			return JSON.stringify({
				status: response.status,
				ok: response.ok,
				statusText: response.statusText,
				headers: Object.fromEntries(response.headers),
				text: await readLimited(response),
			});
		}
	} catch (error) {
		return JSON.stringify({ error: String(error?.cause?.message || error?.message || error) });
	}
}

const BOOTSTRAP = `
((bridge, maxSize) => {
	globalThis.fetch = async function fetch(url, opts) {
		const o = opts || {};
		const body = o.body === undefined || typeof o.body === 'string' ? o.body : JSON.stringify(o.body);
		const r = JSON.parse(await bridge(JSON.stringify([String(url), { method: o.method, headers: o.headers, body }])));
		if (r.error) throw new Error(r.error);
		return {
			status: r.status, ok: r.ok, statusText: r.statusText, headers: r.headers,
			text: async () => r.text, json: async () => JSON.parse(r.text),
		};
	};
	globalThis.__call = async function (name, argsJson) {
		try {
			const fn = globalThis[name];
			if (typeof fn !== 'function') throw new Error('Function "' + name + '" was not found');
			const text = JSON.stringify({ value: (await fn(...JSON.parse(argsJson))) ?? null });
			if (text.length > maxSize) throw new Error('The result is too large');
			return text;
		} catch (e) {
			return JSON.stringify({ error: String((e && e.message) || e) });
		}
	};
})(__bridge, ${MAX_BYTES});
delete globalThis.__bridge;
`;

(async () => {
	try {
		const { code, fnName, calls } = workerData;
		// The global object has no prototype from this realm.
		const sandbox = Object.create(null);
		sandbox.__bridge = bridgeFetch;
		const context = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } });
		vm.runInContext(BOOTSTRAP, context);
		new vm.Script(code).runInContext(context, { timeout: 1000 });
		const call = vm.runInContext('__call', context);
		const results = [];
		for (const args of calls) {
			const out = JSON.parse(await call(fnName, JSON.stringify(args)));
			if (out.error) throw new Error(out.error);
			results.push(out.value);
		}
		parentPort.postMessage({ results });
	} catch (error) {
		parentPort.postMessage({ error: String(error?.message || error) });
	}
})();
