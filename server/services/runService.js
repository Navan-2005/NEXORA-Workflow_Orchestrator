const db = require('../db');
const { executeWorkflow } = require('../engine');

const KEEP_MANUAL_RUNS = 5;
const KEEP_AUTOMATIC_RUNS = 100;
const MAX_STORED_BYTES = 1_000_000;
const RUN_TIMEOUT_MS = Number(process.env.AUTOMATIC_RUN_TIMEOUT_MS) || 5 * 60 * 1000;
const MAX_PARALLEL_RUNS = 5;
const MAX_WAITING_RUNS = 50;

// A block with a very large output keeps its status but not its data. A later run from a later block runs it again.
const shrink = (results) =>
	Object.fromEntries(
		Object.entries(results).map(([id, result]) =>
			JSON.stringify(result).length > MAX_STORED_BYTES
				? [id, { ...result, items: [], input: [], outputs: undefined, children: undefined, truncated: true }]
				: [id, result],
		),
	);

// Only editor runs feed "Run from here" and pins, so automatic runs never replace them.
async function latestManualRun(workflowId, userId) {
	const { rows } = await db.query(
		`SELECT id, status, results, order_ids, error, finished_at FROM executions
		 WHERE workflow_id = $1 AND owner_id = $2 AND mode = 'manual' ORDER BY id DESC LIMIT 1`,
		[workflowId, userId],
	);
	return rows[0] || null;
}

async function saveRun({ workflowId, userId, mode, status, results, order, error, startedAt }) {
	const saved = await db.query(
		`INSERT INTO executions (workflow_id, owner_id, status, results, order_ids, error, started_at, mode)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
		[workflowId, userId, status, JSON.stringify(shrink(results)), JSON.stringify(order || []), error || null, startedAt, mode],
	);
	await db.query(
		`DELETE FROM executions WHERE workflow_id = $1 AND owner_id = $2 AND mode = $3
		 AND id NOT IN (SELECT id FROM executions WHERE workflow_id = $1 AND owner_id = $2 AND mode = $3 ORDER BY id DESC LIMIT $4)`,
		[workflowId, userId, mode, mode === 'manual' ? KEEP_MANUAL_RUNS : KEEP_AUTOMATIC_RUNS],
	);
	return saved.rows[0].id;
}

// Limits how many automatic runs happen at the same time. More runs wait in a short queue.
let running = 0;
const waiting = [];

function acquire() {
	if (running < MAX_PARALLEL_RUNS) {
		running += 1;
		return Promise.resolve();
	}
	if (waiting.length >= MAX_WAITING_RUNS) {
		return Promise.reject(Object.assign(new Error('Too many runs are waiting'), { status: 429 }));
	}
	return new Promise((resolve) => waiting.push(resolve));
}

function release() {
	const next = waiting.shift();
	if (next) next();
	else running -= 1;
}

function withTimeout(promise) {
	let timer;
	const timeout = new Promise((resolve) => {
		timer = setTimeout(
			() => resolve({ status: 'error', error: `The run took more than ${Math.round(RUN_TIMEOUT_MS / 1000)} seconds`, results: {}, order: [] }),
			RUN_TIMEOUT_MS,
		);
	});
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Runs the saved version of a workflow without a user in the editor. Pins do not apply.
async function runAutomatic(workflow, { mode, nodeId, items }) {
	await acquire();
	const startedAt = new Date();
	try {
		const graph = workflow.data || {};
		let result;
		try {
			result = await withTimeout(
				executeWorkflow(
					{ nodes: graph.nodes || [], edges: graph.edges || [] },
					{ userId: workflow.user_id, stack: [Number(workflow.id)], triggerData: { nodeId, items } },
				),
			);
		} catch (error) {
			result = { status: 'error', error: error.message, results: {}, order: [] };
		}
		const executionId = await saveRun({
			workflowId: workflow.id,
			userId: workflow.user_id,
			mode,
			status: result.status,
			results: result.results,
			order: result.order,
			error: result.error,
			startedAt,
		});
		return { ...result, executionId };
	} finally {
		release();
	}
}

module.exports = { latestManualRun, saveRun, runAutomatic };
