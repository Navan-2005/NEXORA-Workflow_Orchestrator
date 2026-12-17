const db = require('../db');
const { executeWorkflow } = require('../engine');

const KEEP_MANUAL_RUNS = 5;
const KEEP_AUTOMATIC_RUNS = 200;
const MAX_STORED_BYTES = 1_000_000;
const MAX_SNAPSHOT_BYTES = 300_000;
const RUN_TIMEOUT_MS = Number(process.env.AUTOMATIC_RUN_TIMEOUT_MS) || 5 * 60 * 1000;
const MAX_PARALLEL_RUNS = 5;
const MAX_WAITING_RUNS = 50;

// A block with a very large output keeps its status but not its data. A later run from a later block runs it again.
const shrink = (results) =>
	Object.fromEntries(
		Object.entries(results).map(([id, result]) =>
			JSON.stringify(result).length > MAX_STORED_BYTES
				? [id, { ...result, items: [], input: [], inputs: undefined, outputs: undefined, children: undefined, truncated: true }]
				: [id, result],
		),
	);

// Only editor runs feed "Run from here" and pins, so automatic runs never replace them.
async function latestManualRun(workflowId, userId) {
	const { rows } = await db.query(
		`SELECT id, status, results, order_ids, error, finished_at, variables FROM executions
		 WHERE workflow_id = $1 AND owner_id = $2 AND mode = 'manual' ORDER BY id DESC LIMIT 1`,
		[workflowId, userId],
	);
	return rows[0] || null;
}

// The blocks and connections of a workflow as they were during a run. Copies of embedded workflows are left out.
function snapshotOf(graph) {
	const snapshot = {
		nodes: (graph?.nodes || []).map((node) => ({
			id: node.id,
			type: 'custom',
			position: node.position || { x: 0, y: 0 },
			data: {
				label: node.data?.label,
				nodeType: node.data?.nodeType,
				params: node.data?.params || {},
				...(node.data?.settings && { settings: node.data.settings }),
			},
		})),
		edges: (graph?.edges || []).map((edge) => ({
			id: edge.id || `${edge.source}-${edge.sourceHandle || ''}-${edge.target}-${edge.targetHandle || ''}`,
			source: edge.source,
			target: edge.target,
			sourceHandle: edge.sourceHandle ?? null,
			targetHandle: edge.targetHandle ?? null,
		})),
	};
	return JSON.stringify(snapshot).length > MAX_SNAPSHOT_BYTES ? null : snapshot;
}

async function saveRun({ workflowId, userId, mode, status, results, order, error, startedAt, graph, variables }) {
	const saved = await db.query(
		`INSERT INTO executions (workflow_id, owner_id, status, results, order_ids, error, started_at, mode, workflow_snapshot, variables)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
		[
			workflowId,
			userId,
			status,
			JSON.stringify(shrink(results)),
			JSON.stringify(order || []),
			error || null,
			startedAt,
			mode,
			graph ? JSON.stringify(snapshotOf(graph)) : null,
			variables ? JSON.stringify(variables) : null,
		],
	);
	// Editor runs and automatic runs (webhook and schedule) have separate limits.
	const manual = mode === 'manual';
	await db.query(
		`DELETE FROM executions WHERE workflow_id = $1 AND owner_id = $2 AND (mode = 'manual') = $3
		 AND id NOT IN (SELECT id FROM executions WHERE workflow_id = $1 AND owner_id = $2 AND (mode = 'manual') = $3 ORDER BY id DESC LIMIT $4)`,
		[workflowId, userId, manual, manual ? KEEP_MANUAL_RUNS : KEEP_AUTOMATIC_RUNS],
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
			graph,
			variables: result.variables,
		});
		return { ...result, executionId };
	} finally {
		release();
	}
}

module.exports = { latestManualRun, saveRun, runAutomatic };
