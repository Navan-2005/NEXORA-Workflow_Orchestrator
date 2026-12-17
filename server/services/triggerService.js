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
function webhookToken(workflowId, nodeId) {
	const secret = process.env.WEBHOOK_SECRET || process.env.JWT_SECRET || 'dev-secret';
	return crypto.createHmac('sha256', secret).update(`webhook:${workflowId}:${nodeId}`).digest('hex').slice(0, 32);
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
			found.push({
				nodeId: node.id,
				type,
				label,
				method,
				path: `/api/hook/${webhookToken(workflow.id, node.id)}`,
			});
		} else if (type === 'schedule') {
			found.push({ nodeId: node.id, type, label, params });
		}
	}
	return found;
}

// Checks that an active workflow can start by itself. Throws a 400 error with a clear text.
function validateForActivation(workflow) {
	const triggers = listTriggers(workflow);
	if (!triggers.length) {
		throw bad('Add a Webhook or Schedule block before you activate this workflow.');
	}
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
			webhooks.set(webhookToken(workflow.id, trigger.nodeId), {
				workflowId: workflow.id,
				nodeId: trigger.nodeId,
				method: trigger.method,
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

// Public route. It needs no login, because the secret token is in the URL.
async function handleWebhook(req, res, next) {
	try {
		const entry = webhooks.get(req.params.token);
		if (!entry || entry.method !== req.method) return res.status(404).json({ error: 'Not found' });
		if (!allowRequest(req.params.token)) return res.status(429).json({ error: 'Too many requests' });

		const headers = Object.fromEntries(Object.entries(req.headers).filter(([key]) => !HIDDEN_HEADERS.includes(key)));
		const request = { method: req.method, headers, query: req.query, body: req.body ?? {} };
		res.status(202).json({ ok: true, message: 'Workflow started' });
		fire(entry.workflowId, entry.nodeId, request).catch((error) =>
			console.error('Webhook run failed', error.message),
		);
	} catch (error) {
		next(error);
	}
}

async function start() {
	const { rows } = await db.query('SELECT id, user_id, data, active FROM workflows WHERE active = true');
	for (const workflow of rows) register(workflow);
	console.log(`Triggers ready for ${rows.length} active workflow(s)`);
}

module.exports = { start, register, unregister, listTriggers, validateForActivation, handleWebhook };
