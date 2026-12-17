const vm = require('node:vm');
const { resolve } = require('./expressions');
const { isObject, toItems, unwrap } = require('./items');
const nodemailer = require('nodemailer');
const { getCredentialData, getCredentialRecord } = require('./credentials');
const { createSmtpTransport, authHeadersFor } = require('./credentialTypes');
const { switchRules, FALLBACK } = require('./ports');
const variables = require('./variables');

const MAX_EMAILS_PER_RUN = 20;
const MAX_WAIT_SECONDS = 60;
const EMAIL_PATTERN = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

let transporter;
function getTransporter() {
	if (!process.env.SMTP_HOST) {
		throw new Error('SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASS in server/.env');
	}
	transporter ??= nodemailer.createTransport({
		host: process.env.SMTP_HOST,
		port: Number(process.env.SMTP_PORT) || 587,
		secure: Number(process.env.SMTP_PORT) === 465,
		auth: process.env.SMTP_USER
			? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
			: undefined,
	});
	return transporter;
}

const HTTP_TIMEOUT_MS = 10000;
const CODE_TIMEOUT_MS = 1000;
const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

function parseJson(text, label, fallback) {
	if (text === undefined || text === null || String(text).trim() === '') return fallback;
	try {
		return JSON.parse(text);
	} catch {
		throw new Error(`${label} must be valid JSON`);
	}
}

// Key/value fields are saved as a list of { key, value }. A JSON string from older workflows also works.
function toObject(value, label) {
	if (Array.isArray(value)) {
		return Object.fromEntries(
			value
				.filter((row) => row && String(row.key ?? '').trim() !== '')
				.map((row) => [String(row.key).trim(), row.value ?? '']),
		);
	}
	const parsed = typeof value === 'string' ? parseJson(value, label, {}) : value;
	return isObject(parsed) ? parsed : {};
}

function compare(operator, left, right) {
	switch (operator) {
		case 'equals':
			return String(left) === String(right);
		case 'notEquals':
			return String(left) !== String(right);
		case 'contains':
			return String(left ?? '').includes(String(right ?? ''));
		case 'greaterThan':
			return Number(left) > Number(right);
		case 'lessThan':
			return Number(left) < Number(right);
		case 'isEmpty':
			return left === undefined || left === null || left === '';
		case 'exists':
			return left !== undefined && left !== null;
		default:
			throw new Error(`Unknown operator "${operator}"`);
	}
}

// Each handler receives (params, items) and returns { <outputHandle>: items }.
const handlers = {
	trigger: async () => ({ main: [{ json: {} }] }),

	schedule: async () => ({ main: [{ json: { timestamp: new Date().toISOString() } }] }),

	webhook: async (params) => {
		const sample = parseJson(params.sampleData, 'Sample data', {});
		// Same shape as a real request, so expressions like $json.body.email work in editor runs.
		const shaped = (value) =>
			value && typeof value === 'object' && !Array.isArray(value) && 'body' in value
				? value
				: { method: params.method || 'POST', headers: {}, query: {}, body: value ?? {} };
		return { main: toItems(Array.isArray(sample) ? sample.map(shaped) : shaped(sample)) };
	},

	http: async (params, items, context = {}) => {
		const method = (params.method || 'GET').toUpperCase();
		if (!HTTP_METHODS.includes(method)) throw new Error(`Unsupported method "${method}"`);
		const headers = toObject(params.headers, 'Headers');
		const body = parseJson(params.body, 'Body', undefined);
		const timeoutMs = Math.min(Math.max(Number(params.timeout) || 10, 1), 60) * 1000;
		const credential = params.credential ? await getCredentialRecord(params.credential, context.userId) : null;

		const output = [];
		for (const item of items) {
			const url = resolve(params.url || '', item.json);
			if (!/^https?:\/\//i.test(url)) throw new Error('URL must start with http:// or https://');
			const hasBody = body !== undefined && method !== 'GET';
			const authHeaders = credential ? authHeadersFor(credential.type, credential.data, url) : {};
			const response = await fetch(url, {
				method,
				headers: {
					...(hasBody ? { 'Content-Type': 'application/json' } : {}),
					...resolve(headers, item.json),
					...authHeaders,
				},
				body: hasBody ? JSON.stringify(resolve(body, item.json)) : undefined,
				// A redirect could move the token to another host, so a request with a credential does not follow it.
				redirect: credential ? 'manual' : 'follow',
				signal: AbortSignal.timeout(timeoutMs),
			});
			const text = await response.text();
			let data = text;
			try {
				data = JSON.parse(text);
			} catch {
				// Keep the raw text when the response is not JSON.
			}
			output.push({ json: { status: response.status, ok: response.ok, data } });
		}
		return { main: output };
	},

	// vm limits run time only. It is not a security boundary.
	code: async (params, items) => {
		const script = new vm.Script(`(function (items) {\n${params.code || 'return items;'}\n})(items)`);
		const result = script.runInNewContext(
			{ items: structuredClone(unwrap(items)) },
			{ timeout: CODE_TIMEOUT_MS },
		);
		if (result === undefined) return { main: [] };
		return { main: toItems(result) };
	},

	wait: async (params, items) => {
		const amount = Number(params.amount);
		if (!Number.isFinite(amount) || amount < 0) throw new Error('Wait: enter a number of 0 or more');
		const seconds = params.unit === 'minutes' ? amount * 60 : amount;
		if (seconds > MAX_WAIT_SECONDS) throw new Error(`Wait: the longest wait is ${MAX_WAIT_SECONDS} seconds`);
		await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
		return { main: items };
	},

	if: async (params, items) => {
		const outputs = { true: [], false: [] };
		for (const item of items) {
			const left = resolve(params.value1 ?? '', item.json);
			const right = resolve(params.value2 ?? '', item.json);
			outputs[compare(params.operator || 'equals', left, right)].push(item);
		}
		return outputs;
	},

	switch: async (params, items) => {
		const rules = switchRules(params);
		const outputs = Object.fromEntries([...rules.map((rule) => [rule.id, []]), [FALLBACK, []]]);
		for (const item of items) {
			const left = resolve(params.value ?? '', item.json);
			const match = rules.find((rule) => compare(rule.operator || 'equals', left, resolve(rule.value ?? '', item.json)));
			outputs[match ? match.id : FALLBACK].push(item);
		}
		return outputs;
	},

	merge: async (params, items, context = {}) => {
		const [first = [], second = []] = context.inputs || [items, []];
		const mode = params.mode || 'append';
		if (mode === 'append') return { main: [...first, ...second] };

		if (mode === 'position') {
			const count = params.unpaired === 'keep' ? Math.max(first.length, second.length) : Math.min(first.length, second.length);
			const main = [];
			for (let i = 0; i < count; i += 1) {
				main.push({ json: { ...first[i]?.json, ...second[i]?.json } });
			}
			return { main };
		}

		if (mode === 'field') {
			const field1 = String(params.field1 || '').trim();
			const field2 = String(params.field2 || field1).trim();
			if (!field1) throw new Error('Merge: enter the field to match on');
			const keyOf = (item, field) => {
				const value = field.split('.').reduce((current, key) => (isObject(current) ? current[key] : undefined), item.json);
				return value === undefined || value === null ? undefined : JSON.stringify(value);
			};
			const lookup = new Map();
			for (const item of second) {
				const key = keyOf(item, field2);
				if (key !== undefined) lookup.set(key, [...(lookup.get(key) || []), item]);
			}
			const main = [];
			for (const item of first) {
				const key = keyOf(item, field1);
				const matches = key === undefined ? undefined : lookup.get(key);
				if (matches) for (const other of matches) main.push({ json: { ...item.json, ...other.json } });
				else if (params.join === 'keep1') main.push(item);
			}
			return { main };
		}

		throw new Error(`Merge: unknown mode "${mode}"`);
	},

	email: async (params, items, context = {}) => {
		if (items.length > MAX_EMAILS_PER_RUN) {
			throw new Error(`At most ${MAX_EMAILS_PER_RUN} emails can be sent in one run`);
		}
		let mailer;
		let from;
		let ownTransport = false;
		if (params.credential) {
			const credential = await getCredentialData(params.credential, context.userId, 'smtp');
			mailer = await createSmtpTransport(credential);
			from = credential.user;
			ownTransport = true;
		} else {
			mailer = getTransporter();
			from = process.env.SMTP_FROM || process.env.SMTP_USER;
		}
		const output = [];
		try {
			for (const item of items) {
				const to = String(resolve(params.to || '', item.json)).trim();
				if (!EMAIL_PATTERN.test(to)) throw new Error(`"${to}" is not a valid email address`);
				const subject = String(resolve(params.subject || '', item.json)).replace(/[\r\n]+/g, ' ');
				const text = String(resolve(params.body || '', item.json));
				const fromAddress = String(resolve(params.from || '', item.json)).trim() || from;
				if (!EMAIL_PATTERN.test(fromAddress)) throw new Error(`"${fromAddress}" is not a valid From email address`);
				const info = await mailer.sendMail({ from: fromAddress, to, subject, text });
				output.push({ json: { ...item.json, emailSent: true, messageId: info.messageId, to } });
			}
		} finally {
			if (ownTransport) mailer.close();
		}
		return { main: output };
	},

	emailjs: async (params, items) => {
		if (items.length > MAX_EMAILS_PER_RUN) {
			throw new Error(`At most ${MAX_EMAILS_PER_RUN} emails can be sent in one run`);
		}
		const publicKey = process.env.EMAILJS_PUBLIC_KEY;
		if (!publicKey) throw new Error('EmailJS is not configured. Set EMAILJS_PUBLIC_KEY in server/.env');
		if (!params.serviceId || !params.templateId) {
			throw new Error('Service ID and Template ID are required');
		}
		const templateParams = toObject(params.templateParams, 'Template parameters');

		const output = [];
		for (const item of items) {
			const response = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					service_id: params.serviceId,
					template_id: params.templateId,
					user_id: publicKey,
					accessToken: process.env.EMAILJS_PRIVATE_KEY || undefined,
					template_params: resolve(templateParams, item.json),
				}),
				signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
			});
			const text = await response.text();
			if (!response.ok) throw new Error(`EmailJS error ${response.status}: ${text}`);
			output.push({ json: { ...item.json, emailSent: true } });
		}
		return { main: output };
	},

	variable: async (params, items, context = {}) => variables.declare(params, items, context),

	setvariable: async (params, items, context = {}) => variables.change(params, items, context),

	set: async (params, items) => {
		const values = toObject(params.values, 'Values');
		return { main: items.map((item) => ({ json: { ...item.json, ...resolve(values, item.json) } })) };
	},
};

// Custom blocks created in the Blocks tab run their stored code here.
// The code gets `items` and `params`. It returns a list of items, or an object keyed by output name.
async function runCustomBlock(definition, params, items) {
	const script = new vm.Script(`(function (items, params) {\n${definition.code}\n})(items, params)`);
	const result = script.runInNewContext(
		{ items: structuredClone(unwrap(items)), params: structuredClone(params) },
		{ timeout: CODE_TIMEOUT_MS },
	);
	if (result === undefined) return { main: [] };
	if (isObject(result) && definition.outputs.some((name) => Object.hasOwn(result, name))) {
		return Object.fromEntries(definition.outputs.map((name) => [name, toItems(result[name] ?? [])]));
	}
	return { [definition.outputs[0]]: toItems(result) };
}

module.exports = { handlers, runCustomBlock, compare };