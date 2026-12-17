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

// One stored run with the input and output of each block.
exports.runById = async (req, res, next) => {
	try {
		const { rows } = await db.query(
			`SELECT id, mode, status, error, results, order_ids, finished_at FROM executions
			 WHERE id = $1 AND workflow_id = $2 AND owner_id = $3`,
			[req.params.runId, req.params.id, req.user.id],
		);
		if (!rows[0]) return res.status(404).json({ error: 'Run not found' });
		const run = rows[0];
		res.json({
			executionId: run.id,
			mode: run.mode,
			status: run.status,
			error: run.error,
			finishedAt: run.finished_at,
			results: run.results,
			order: run.order_ids,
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
