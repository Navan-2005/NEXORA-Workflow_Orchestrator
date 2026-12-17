const db = require('../db');
const triggers = require('../services/triggerService');

// Ids of the workflows that a graph runs through Workflow blocks.
const referencedIds = (data) =>
	(Array.isArray(data?.nodes) ? data.nodes : [])
		.filter(
			(node) => node?.data?.nodeType === 'subworkflow' && node.data.params?.workflowId && !node.data.embedded,
		)
		.map((node) => Number(node.data.params.workflowId))
		.filter(Number.isInteger);

// True when the workflow can reach itself through Workflow blocks.
async function hasCycle(userId, workflowId, data) {
	const { rows } = await db.query('SELECT id, data FROM workflows WHERE user_id = $1', [userId]);
	const graph = new Map(rows.map((row) => [row.id, referencedIds(row.data)]));
	graph.set(workflowId, referencedIds(data));
	const seen = new Set();
	const stack = [...graph.get(workflowId)];
	while (stack.length) {
		const current = stack.pop();
		if (current === workflowId) return true;
		if (seen.has(current)) continue;
		seen.add(current);
		stack.push(...(graph.get(current) || []));
	}
	return false;
}

// Pinned output: a block returns this saved output instead of running, in editor test runs.
const MAX_PIN_BYTES = 1_000_000;

const validPinOutputs = (outputs) =>
	outputs !== null &&
	typeof outputs === 'object' &&
	!Array.isArray(outputs) &&
	Object.keys(outputs).length > 0 &&
	Object.values(outputs).every(
		(items) =>
			Array.isArray(items) &&
			items.every(
				(item) =>
					item &&
					typeof item.json === 'object' &&
					item.json !== null &&
					!Array.isArray(item.json) &&
					Object.keys(item).length === 1,
			),
	);

exports.setPin = async (req, res, next) => {
	try {
		const nodeId = String(req.params.nodeId);
		let outputs = req.body?.outputs;
		if (outputs === undefined) {
			const { rows } = await db.query(
				`SELECT results FROM executions WHERE workflow_id = $1 AND owner_id = $2 AND mode = 'manual' ORDER BY id DESC LIMIT 1`,
				[req.params.id, req.user.id],
			);
			const stored = rows[0]?.results?.[nodeId];
			if (!stored || stored.status !== 'success' || !stored.outputs) {
				return res.status(400).json({ error: 'This block has no stored output to pin. Run it first.' });
			}
			outputs = stored.outputs;
		}
		if (!validPinOutputs(outputs)) {
			return res.status(400).json({ error: 'Pinned data must be a list of items like { "json": {...} } for each output' });
		}
		if (JSON.stringify(outputs).length > MAX_PIN_BYTES) {
			return res.status(400).json({ error: 'Pinned data is too large (1 MB at most)' });
		}
		const { rows } = await db.query(
			`UPDATE workflows SET pin_data = jsonb_set(pin_data, ARRAY[$1::text], $2::jsonb, true)
			 WHERE id = $3 AND user_id = $4 RETURNING pin_data`,
			[nodeId, JSON.stringify({ outputs }), req.params.id, req.user.id],
		);
		if (!rows[0]) return res.status(404).json({ error: 'Workflow not found' });
		res.json(rows[0].pin_data);
	} catch (error) {
		next(error);
	}
};

exports.removePin = async (req, res, next) => {
	try {
		const { rows } = await db.query(
			`UPDATE workflows SET pin_data = pin_data - $1::text WHERE id = $2 AND user_id = $3 RETURNING pin_data`,
			[String(req.params.nodeId), req.params.id, req.user.id],
		);
		if (!rows[0]) return res.status(404).json({ error: 'Workflow not found' });
		res.json(rows[0].pin_data);
	} catch (error) {
		next(error);
	}
};

exports.list = async (req, res, next) => {
	try {
		const { rows } = await db.query(
			'SELECT * FROM workflows WHERE user_id = $1 ORDER BY updated_at DESC',
			[req.user.id],
		);
		res.json(rows);
	} catch (error) {
		next(error);
	}
};

exports.get = async (req, res, next) => {
	try {
		const { rows } = await db.query('SELECT * FROM workflows WHERE id = $1 AND user_id = $2', [
			req.params.id,
			req.user.id,
		]);
		if (!rows[0]) return res.status(404).json({ error: 'Workflow not found' });
		res.json(rows[0]);
	} catch (error) {
		next(error);
	}
};

exports.create = async (req, res, next) => {
	try {
		const { name, data = {} } = req.body;
		if (!name) return res.status(400).json({ error: 'Name is required' });
		const { rows } = await db.query(
			'INSERT INTO workflows (user_id, name, data) VALUES ($1, $2, $3) RETURNING *',
			[req.user.id, name, data],
		);
		res.status(201).json(rows[0]);
	} catch (error) {
		next(error);
	}
};

exports.update = async (req, res, next) => {
	try {
		const { name, data } = req.body;
		if (data && (await hasCycle(req.user.id, Number(req.params.id), data))) {
			return res.status(400).json({ error: 'A workflow cannot contain itself, directly or through other workflows' });
		}
		if (data) {
			const current = await db.query('SELECT active FROM workflows WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
			if (current.rows[0]?.active) triggers.checkWebhookPaths({ id: Number(req.params.id), data });
		}
		const { rows } = await db.query(
			`UPDATE workflows
			 SET name = COALESCE($1, name), data = COALESCE($2, data), updated_at = now()
			 WHERE id = $3 AND user_id = $4 RETURNING *`,
			[name ?? null, data ?? null, req.params.id, req.user.id],
		);
		if (!rows[0]) return res.status(404).json({ error: 'Workflow not found' });
		triggers.register(rows[0]);
		res.json(rows[0]);
	} catch (error) {
		if (error.status) return res.status(error.status).json({ error: error.message });
		next(error);
	}
};

// Finds a webhook block of the user's workflow.
async function webhookTrigger(req) {
	const { rows } = await db.query('SELECT id, data FROM workflows WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
	if (!rows[0]) return {};
	const trigger = triggers.listTriggers(rows[0]).find((item) => item.type === 'webhook' && item.nodeId === req.params.nodeId);
	return { workflow: rows[0], trigger };
}

// The editor saves the workflow first, so the test URL matches the saved version.
exports.listenTest = async (req, res, next) => {
	try {
		const { workflow, trigger } = await webhookTrigger(req);
		if (!trigger) return res.status(404).json({ error: 'Webhook block not found. Save the workflow first.' });
		res.json(triggers.listen(workflow, trigger));
	} catch (error) {
		if (error.status) return res.status(error.status).json({ error: error.message });
		next(error);
	}
};

exports.testStatus = async (req, res, next) => {
	try {
		const { rows } = await db.query('SELECT id FROM workflows WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
		if (!rows[0]) return res.status(404).json({ error: 'Workflow not found' });
		res.json(triggers.listenStatus(rows[0].id, req.params.nodeId));
	} catch (error) {
		next(error);
	}
};

exports.stopTest = async (req, res, next) => {
	try {
		const { rows } = await db.query('SELECT id FROM workflows WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
		if (!rows[0]) return res.status(404).json({ error: 'Workflow not found' });
		triggers.stopListening(rows[0].id, req.params.nodeId);
		res.status(204).end();
	} catch (error) {
		next(error);
	}
};

const MAX_IMPORT_NODES = 100;
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const importError = (message) => Object.assign(new Error(message), { status: 400 });

// Keeps only the known fields of a workflow file, so a file cannot add other data.
function cleanImport(file, knownTypes) {
	if (!isPlainObject(file) || !['nexora-workflow', 'auto-workflow'].includes(file.format)) throw importError('This file is not an exported workflow');
	if (file.version !== 1) throw importError('This file version is not supported');
	const rawNodes = Array.isArray(file.nodes) ? file.nodes : [];
	if (!rawNodes.length) throw importError('The file has no blocks');
	if (rawNodes.length > MAX_IMPORT_NODES) throw importError(`A workflow can have ${MAX_IMPORT_NODES} blocks at most`);

	const ids = new Set();
	const unknown = new Set();
	const nodes = rawNodes.map((node) => {
		const data = node?.data;
		if (typeof node?.id !== 'string' || !node.id || ids.has(node.id)) throw importError('Each block needs a unique id');
		if (!isPlainObject(data) || typeof data.nodeType !== 'string') throw importError('A block has no type');
		ids.add(node.id);
		if (!knownTypes.has(data.nodeType)) unknown.add(data.nodeType);
		const x = Number(node.position?.x);
		const y = Number(node.position?.y);
		return {
			id: node.id,
			type: 'custom',
			position: { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 },
			data: {
				label: String(data.label ?? data.nodeType).slice(0, 100),
				nodeType: data.nodeType,
				params: isPlainObject(data.params) ? data.params : {},
				settings: isPlainObject(data.settings) ? data.settings : {},
				...(isPlainObject(data.embedded) ? { embedded: data.embedded } : {}),
			},
		};
	});
	if (unknown.size) throw importError(`Unknown block types: ${[...unknown].join(', ')}. Create these blocks first.`);

	const rawEdges = Array.isArray(file.edges) ? file.edges : [];
	const edges = rawEdges.map((edge, index) => {
		if (!ids.has(edge?.source) || !ids.has(edge?.target)) throw importError('A connection points to a missing block');
		const keep = (value) => (typeof value === 'string' ? value : undefined);
		return {
			id: typeof edge.id === 'string' && edge.id ? edge.id : `edge-${index}`,
			source: edge.source,
			target: edge.target,
			sourceHandle: keep(edge.sourceHandle),
			targetHandle: keep(edge.targetHandle),
		};
	});
	return { nodes, edges };
}

exports.importWorkflow = async (req, res, next) => {
	try {
		const file = req.body;
		const name = String(file?.name || '').trim().slice(0, 100) || 'Imported workflow';
		const { getDefinitions } = require('../engine/blocks');
		const known = new Set((await getDefinitions(req.user.id)).map((definition) => definition.type));
		const data = cleanImport(file, known);
		if (await hasCycle(req.user.id, -1, data)) throw importError('A workflow cannot contain itself');
		const { rows } = await db.query('INSERT INTO workflows (user_id, name, data) VALUES ($1, $2, $3) RETURNING *', [
			req.user.id,
			name,
			data,
		]);
		res.status(201).json(rows[0]);
	} catch (error) {
		if (error.status) return res.status(error.status).json({ error: error.message });
		next(error);
	}
};

exports.setActive = (active) => async (req, res, next) => {
	try {
		const found = await db.query('SELECT * FROM workflows WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
		if (!found.rows[0]) return res.status(404).json({ error: 'Workflow not found' });
		if (active) triggers.validateForActivation(found.rows[0]);
		const { rows } = await db.query('UPDATE workflows SET active = $1 WHERE id = $2 RETURNING *', [active, req.params.id]);
		triggers.register(rows[0]);
		res.json(rows[0]);
	} catch (error) {
		if (error.status) return res.status(error.status).json({ error: error.message });
		next(error);
	}
};

// The blocks that can start the workflow, with the webhook paths.
exports.triggers = async (req, res, next) => {
	try {
		const { rows } = await db.query('SELECT id, data FROM workflows WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
		if (!rows[0]) return res.status(404).json({ error: 'Workflow not found' });
		res.json(triggers.listTriggers(rows[0]).map(({ params, ...trigger }) => trigger));
	} catch (error) {
		next(error);
	}
};

exports.runs = async (req, res, next) => {
	try {
		const { rows } = await db.query(
			`SELECT id, mode, status, error, started_at, finished_at FROM executions
			 WHERE workflow_id = $1 AND owner_id = $2 AND mode <> 'manual' ORDER BY id DESC LIMIT 20`,
			[req.params.id, req.user.id],
		);
		res.json(rows);
	} catch (error) {
		next(error);
	}
};

const HISTORY_MODES = new Set(['all', 'manual', 'automatic', 'webhook', 'schedule']);
const HISTORY_STATUSES = new Set(['all', 'success', 'error']);

// All stored runs of a workflow, newest first. Results are not loaded, so the list stays small.
exports.history = async (req, res, next) => {
	try {
		const mode = String(req.query.mode || 'all');
		const status = String(req.query.status || 'all');
		if (!HISTORY_MODES.has(mode) || !HISTORY_STATUSES.has(status)) {
			return res.status(400).json({ error: 'Unknown filter' });
		}
		const limit = Math.min(Math.max(Math.floor(Number(req.query.limit)) || 20, 1), 50);
		const before = Math.floor(Number(req.query.before));

		const params = [req.params.id, req.user.id];
		const where = ['workflow_id = $1', 'owner_id = $2'];
		if (mode === 'automatic') where.push(`mode <> 'manual'`);
		else if (mode !== 'all') where.push(`mode = $${params.push(mode)}`);
		if (status !== 'all') where.push(`status = $${params.push(status)}`);
		const counts = await db.query(
			`SELECT count(*)::int AS total, (count(*) FILTER (WHERE status = 'error'))::int AS failed
			 FROM executions WHERE ${where.join(' AND ')}`,
			params,
		);
		if (Number.isInteger(before) && before > 0) where.push(`id < $${params.push(before)}`);
		const { rows } = await db.query(
			`SELECT id, mode, status, error, started_at, finished_at,
			        (SELECT count(*)::int FROM jsonb_object_keys(results)) AS blocks
			 FROM executions WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT $${params.push(limit + 1)}`,
			params,
		);
		res.json({ runs: rows.slice(0, limit), hasMore: rows.length > limit, ...counts.rows[0] });
	} catch (error) {
		next(error);
	}
};

exports.deleteRun = async (req, res, next) => {
	try {
		const { rowCount } = await db.query('DELETE FROM executions WHERE id = $1 AND workflow_id = $2 AND owner_id = $3', [
			Number(req.params.runId) || 0,
			req.params.id,
			req.user.id,
		]);
		if (!rowCount) return res.status(404).json({ error: 'Run not found' });
		res.status(204).end();
	} catch (error) {
		next(error);
	}
};

// The latest editor run stays, because "Run from here" and pins read it.
exports.clearHistory = async (req, res, next) => {
	try {
		await db.query(
			`DELETE FROM executions WHERE workflow_id = $1 AND owner_id = $2
			 AND id NOT IN (SELECT id FROM executions WHERE workflow_id = $1 AND owner_id = $2 AND mode = 'manual' ORDER BY id DESC LIMIT 1)`,
			[req.params.id, req.user.id],
		);
		res.status(204).end();
	} catch (error) {
		next(error);
	}
};

// One stored run with the input and output of each block.
exports.runById = async (req, res, next) => {
	try {
		const { rows } = await db.query(
			`SELECT id, mode, status, error, results, order_ids, started_at, finished_at, workflow_snapshot, variables FROM executions
			 WHERE id = $1 AND workflow_id = $2 AND owner_id = $3`,
			[Number(req.params.runId) || 0, req.params.id, req.user.id],
		);
		if (!rows[0]) return res.status(404).json({ error: 'Run not found' });
		const run = rows[0];
		res.json({
			executionId: run.id,
			mode: run.mode,
			status: run.status,
			error: run.error,
			startedAt: run.started_at,
			finishedAt: run.finished_at,
			results: run.results,
			order: run.order_ids,
			snapshot: run.workflow_snapshot,
			variables: run.variables || undefined,
		});
	} catch (error) {
		next(error);
	}
};

exports.remove = async (req, res, next) => {
	try {
		const id = Number(req.params.id);
		const { rows } = await db.query('SELECT id, name, data FROM workflows WHERE user_id = $1', [req.user.id]);
		const user = rows.find((row) => row.id !== id && referencedIds(row.data).includes(id));
		if (user) {
			return res.status(409).json({ error: `This workflow is used inside "${user.name}". Remove it there first.` });
		}
		const { rowCount } = await db.query('DELETE FROM workflows WHERE id = $1 AND user_id = $2', [
			req.params.id,
			req.user.id,
		]);
		if (!rowCount) return res.status(404).json({ error: 'Workflow not found' });
		triggers.unregister(id);
		res.status(204).end();
	} catch (error) {
		next(error);
	}
};
