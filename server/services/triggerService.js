const crypto = require('node:crypto');
const { Cron } = require('croner');
const db = require('../db');
const { runAutomatic } = require('./runService');

const WEBHOOK_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const HIDDEN_HEADERS = ['authorization', 'cookie', 'proxy-authorization'];
const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60 * 1000;

const bad = (message) => Object.assign(new Error(message), { status: 400 });

// The URL token comes from the workflow id, the block id and a server secret, so nobody can guess it.
// The URL version changes the token. A user raises it to replace a URL that is no longer secret.
function webhookToken(workflowId, nodeId, version = 0, kind = 'webhook') {
	const secret = process.env.WEBHOOK_SECRET || process.env.JWT_SECRET || 'dev-secret';
	const suffix = version > 0 ? `:v${version}` : '';
	return crypto.createHmac('sha256', secret).update(`${kind}:${workflowId}:${nodeId}${suffix}`).digest('hex').slice(0, 32);
}

const urlVersionOf = (params) => Math.min(Math.max(Math.floor(Number(params?.urlVersion)) || 0, 0), 1_000_000);

// A custom path replaces the secret token in the URL. It must be unique among the active workflows.
function customPathOf(params) {
	const path = String(params?.path || '').trim();
	if (!path) return '';
	if (!/^[A-Za-z0-9][A-Za-z0-9_-]{2,59}$/.test(path) || /^[a-f0-9]{32}$/i.test(path)) {
		throw bad('The webhook path needs 3 to 60 letters, numbers, "-" or "_", and cannot look like a token');
	}
	return path;
}

// Turns the settings of a Schedule block into a cron pattern.
function schedulePattern(params = {}) {
	const mode = params.mode || 'daily';
	if (mode === 'cron') {
		const pattern = String(params.cron || '').trim();
		if (pattern.split(/\s+/).length !== 5) throw bad('Cron text must have five fields, for example 0 9 * * 1-5');
		return pattern;
	}
	if (mode === 'minutes' || mode === 'hours') {
		const every = Math.floor(Number(params.every));
		const max = mode === 'minutes' ? 59 : 23;
		if (!Number.isFinite(every) || every < 1 || every > max) {
			throw bad(`"Every N" must be a number from 1 to ${max}`);
		}
		return mode === 'minutes' ? `*/${every} * * * *` : `0 */${every} * * *`;
	}
	if (mode === 'daily') {
		const match = /^(\d{1,2}):(\d{2})$/.exec(String(params.time || '09:00').trim());
		if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) throw bad('Time must look like 09:30');
		return `${Number(match[2])} ${Number(match[1])} * * *`;
	}
	throw bad(`Unknown schedule mode "${mode}"`);
}

function checkSchedule(params) {
	const pattern = schedulePattern(params);
	const timezone = String(params?.timezone || '').trim() || undefined;
	try {
		new Cron(pattern, { timezone, paused: true }).stop();
	} catch (error) {
		throw bad(`Invalid schedule: ${error.message}`);
	}
	return { pattern, timezone };
}

// The blocks of a workflow that can start it by themselves.
function listTriggers(workflow) {
	const nodes = Array.isArray(workflow.data?.nodes) ? workflow.data.nodes : [];
	const found = [];
	for (const node of nodes) {
		const type = node.data?.nodeType;
		const params = node.data?.params || {};
		const label = node.data?.label || type;
		if (type === 'webhook') {
			const method = String(params.method || 'POST').toUpperCase();
			let customPath = '';
			let pathError;
			try {
				customPath = customPathOf(params);
			} catch (error) {
				pathError = error.message;
			}
			const version = urlVersionOf(params);
			found.push({
				nodeId: node.id,
				type,
				label,
				method,
				respond: params.respond === 'last' ? 'last' : 'immediately',
				customPath,
				pathError,
				token: customPath || webhookToken(workflow.id, node.id, version),
				path: `/api/hook/${customPath || webhookToken(workflow.id, node.id, version)}`,
				testPath: `/api/hook-test/${webhookToken(workflow.id, node.id, version, 'webhook-test')}`,
			});
		} else if (type === 'schedule') {
			found.push({ nodeId: node.id, type, label, params });
		}
	}
	return found;
}

// Throws when a custom path is invalid or another active workflow already uses it.
function checkWebhookPaths(workflow) {
	const seen = new Set();
	for (const trigger of listTriggers(workflow)) {
		if (trigger.type !== 'webhook') continue;
		if (trigger.pathError) throw bad(`The block "${trigger.label}": ${trigger.pathError}`);
		if (!trigger.customPath) continue;
		const owner = webhooks.get(trigger.customPath);
		if (seen.has(trigger.customPath) || (owner && owner.workflowId !== workflow.id)) {
			throw bad(`The webhook path "${trigger.customPath}" is already in use. Choose another path.`);
		}
		seen.add(trigger.customPath);
	}
}

// Checks that an active workflow can start by itself. Throws a 400 error with a clear text.
function validateForActivation(workflow) {
	const triggers = listTriggers(workflow);
	if (!triggers.length) {
		throw bad('Add a Webhook or Schedule block before you activate this workflow.');
	}
	checkWebhookPaths(workflow);
	for (const trigger of triggers) {
		if (trigger.type === 'webhook' && !WEBHOOK_METHODS.includes(trigger.method)) {
			throw bad(`The block "${trigger.label}" has an unsupported HTTP method`);
		}
		if (trigger.type === 'schedule') {
			try {
				checkSchedule(trigger.params);
			} catch (error) {
				throw bad(`The block "${trigger.label}": ${error.message}`);
			}
		}
	}
}

const webhooks = new Map();
const jobs = new Map();
const rates = new Map();

function unregister(workflowId) {
	for (const [token, entry] of webhooks) if (entry.workflowId === workflowId) webhooks.delete(token);
	for (const job of jobs.get(workflowId) || []) job.stop();
	jobs.delete(workflowId);
}

// Makes the registry match the saved workflow. An inactive workflow has no entries.
function register(workflow) {
	unregister(workflow.id);
	if (!workflow.active) return;
	const created = [];
	for (const trigger of listTriggers(workflow)) {
		if (trigger.type === 'webhook') {
			if (trigger.pathError) {
				console.error(`Webhook of workflow ${workflow.id} was not started: ${trigger.pathError}`);
				continue;
			}
			const owner = webhooks.get(trigger.token);
			if (owner && owner.workflowId !== workflow.id) {
				console.error(`Webhook path "${trigger.token}" of workflow ${workflow.id} is used by another workflow`);
				continue;
			}
			webhooks.set(trigger.token, {
				workflowId: workflow.id,
				nodeId: trigger.nodeId,
				method: trigger.method,
				respond: trigger.respond,
			});
			continue;
		}
		try {
			const { pattern, timezone } = checkSchedule(trigger.params);
			created.push(
				new Cron(pattern, { timezone, protect: true }, () => {
					fire(workflow.id, trigger.nodeId).catch((error) => console.error('Scheduled run failed', error.message));
				}),
			);
		} catch (error) {
			console.error(`Schedule of workflow ${workflow.id} was not started: ${error.message}`);
		}
	}
	if (created.length) jobs.set(workflow.id, created);
}

// Always reads the saved workflow, so a run uses the version that was saved last.
async function fire(workflowId, nodeId, request) {
	const { rows } = await db.query('SELECT id, user_id, data, active FROM workflows WHERE id = $1', [workflowId]);
	const workflow = rows[0];
	if (!workflow || !workflow.active) return null;
	const json = request || { timestamp: new Date().toISOString() };
	return runAutomatic(workflow, {
		mode: request ? 'webhook' : 'schedule',
		nodeId,
		items: [{ json }],
	});
}

function allowRequest(token) {
	const now = Date.now();
	const entry = rates.get(token);
	if (!entry || entry.resetAt <= now) {
		rates.set(token, { count: 1, resetAt: now + RATE_WINDOW_MS });
		return true;
	}
	entry.count += 1;
	return entry.count <= RATE_LIMIT;
}

const RESPONSE_WAIT_MS = 30 * 1000;

// Public route. It needs no login, because the secret token is in the URL.
async function handleWebhook(req, res, next) {
	try {
		const entry = webhooks.get(req.params.token);
		if (!entry || entry.method !== req.method) return res.status(404).json({ error: 'Not found' });
		if (!allowRequest(req.params.token)) return res.status(429).json({ error: 'Too many requests' });

		const request = requestOf(req);
		if (entry.respond !== 'last') {
			res.status(202).json({ ok: true, message: 'Workflow started' });
			fire(entry.workflowId, entry.nodeId, request).catch((error) =>
				console.error('Webhook run failed', error.message),
			);
			return;
		}

		// The caller gets the output of the last block. A long run does not keep the caller waiting.
		let timer;
		const run = fire(entry.workflowId, entry.nodeId, request).then(
			(result) => ({ result }),
			(error) => {
				console.error('Webhook run failed', error.message);
				return { failed: true };
			},
		);
		const late = new Promise((resolve) => {
			timer = setTimeout(() => resolve({ late: true }), RESPONSE_WAIT_MS);
		});
		const outcome = await Promise.race([run, late]).finally(() => clearTimeout(timer));
		if (outcome.late) return res.status(202).json({ ok: true, message: 'The workflow is still running' });
		const { result } = outcome;
		if (outcome.failed || result?.status === 'error') {
			return res.status(500).json({ error: 'The workflow failed', runId: result?.executionId });
		}
		if (!result) return res.status(404).json({ error: 'Not found' });
		const last = result.order.length ? result.results[result.order[result.order.length - 1]] : null;
		const items = (last?.items || []).map((item) => item.json);
		res.status(200).json(items.length === 1 ? items[0] : items);
	} catch (error) {
		next(error);
	}
}

function requestOf(req) {
	const headers = Object.fromEntries(Object.entries(req.headers).filter(([key]) => !HIDDEN_HEADERS.includes(key)));
	return { method: req.method, headers, query: req.query, body: req.body ?? {} };
}

// "Listen for test event": the editor waits for one request on the test URL. The request does not start the workflow.
const LISTEN_MS = 2 * 60 * 1000;
const MAX_LISTENERS = 100;
const listeners = new Map();

function sweepListeners() {
	const now = Date.now();
	for (const [token, entry] of listeners) if (entry.expiresAt <= now) listeners.delete(token);
}

function listen(workflow, trigger) {
	sweepListeners();
	for (const [token, entry] of listeners) {
		if (entry.workflowId === workflow.id && entry.nodeId === trigger.nodeId) listeners.delete(token);
	}
	if (listeners.size >= MAX_LISTENERS) throw Object.assign(new Error('Too many test listeners'), { status: 429 });
	const token = trigger.testPath.split('/').pop();
	const expiresAt = Date.now() + LISTEN_MS;
	listeners.set(token, { workflowId: workflow.id, nodeId: trigger.nodeId, method: trigger.method, expiresAt, request: null });
	return { testPath: trigger.testPath, method: trigger.method, expiresAt };
}

// A received request is given once.
function listenStatus(workflowId, nodeId) {
	sweepListeners();
	for (const [token, entry] of listeners) {
		if (entry.workflowId !== workflowId || entry.nodeId !== nodeId) continue;
		if (!entry.request) return { status: 'waiting', expiresAt: entry.expiresAt };
		listeners.delete(token);
		return { status: 'received', request: entry.request };
	}
	return { status: 'stopped' };
}

function stopListening(workflowId, nodeId) {
	for (const [token, entry] of listeners) {
		if (entry.workflowId === workflowId && entry.nodeId === nodeId) listeners.delete(token);
	}
}

// Public route for the test URL.
function handleTest(req, res) {
	sweepListeners();
	const entry = listeners.get(req.params.token);
	if (!entry || entry.method !== req.method || entry.request) return res.status(404).json({ error: 'Not found' });
	if (!allowRequest(req.params.token)) return res.status(429).json({ error: 'Too many requests' });
	entry.request = requestOf(req);
	res.json({ ok: true, message: 'Test event received. Go back to the editor.' });
}

async function start() {
	const { rows } = await db.query('SELECT id, user_id, data, active FROM workflows WHERE active = true');
	for (const workflow of rows) register(workflow);
	console.log(`Triggers ready for ${rows.length} active workflow(s)`);
}

module.exports = {
	start,
	register,
	unregister,
	listTriggers,
	validateForActivation,
	checkWebhookPaths,
	handleWebhook,
	handleTest,
	listen,
	listenStatus,
	stopListening,
};
