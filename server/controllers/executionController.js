const db = require('../db');
const { executeWorkflow } = require('../engine');
const { latestManualRun: latestRun, saveRun } = require('../services/runService');

exports.execute = async (req, res, next) => {
	try {
		const { rows } = await db.query('SELECT data, pin_data FROM workflows WHERE id = $1 AND user_id = $2', [
			req.params.id,
			req.user.id,
		]);
		if (!rows[0]) return res.status(404).json({ error: 'Workflow not found' });

		// Run the unsaved graph from the editor when it is sent, otherwise the stored one.
		const graph = req.body?.nodes ? req.body : rows[0].data;
		const overrides = {};
		for (const [key, value] of Object.entries(req.body?.subWorkflows || {})) {
			if (Array.isArray(value?.nodes) && Array.isArray(value?.edges)) overrides[key] = value;
		}

		const startNodeId = req.body?.startNodeId;
		if (startNodeId !== undefined && typeof startNodeId !== 'string') {
			return res.status(400).json({ error: 'startNodeId must be a block id' });
		}
		const previous = await latestRun(req.params.id, req.user.id);
		const startedAt = new Date();

		const result = await executeWorkflow(
			{ nodes: graph.nodes, edges: graph.edges },
			{
				userId: req.user.id,
				overrides,
				stack: [Number(req.params.id)],
				startNodeId,
				stored: startNodeId !== undefined ? previous?.results || {} : {},
				dryRun: req.body?.dryRun === true,
				pins: rows[0].pin_data || {},
			},
		);
		if (result.status === 'plan') return res.json(result);

		// A run from a middle block keeps the stored output of the blocks that did not run now.
		const ids = new Set((graph.nodes || []).map((node) => node.id));
		const merged = {};
		for (const [id, value] of Object.entries(previous?.results || {})) if (ids.has(id)) merged[id] = value;
		// A block that was skipped in this run keeps its last successful output.
		for (const [id, value] of Object.entries(result.results)) {
			if (value.status === 'skipped' && merged[id]?.status === 'success') continue;
			merged[id] = value;
		}

		const executionId = await saveRun({
			workflowId: req.params.id,
			userId: req.user.id,
			mode: 'manual',
			status: result.status,
			results: merged,
			order: result.order,
			error: result.error,
			startedAt,
			graph,
			variables: result.variables,
		});
		res.json({ ...result, executionId });
	} catch (error) {
		if (error.status) return res.status(error.status).json({ error: error.message });
		next(error);
	}
};

// The last run of a workflow, so the editor can show the stored output after a page reload.
exports.latest = async (req, res, next) => {
	try {
		const { rows } = await db.query('SELECT 1 FROM workflows WHERE id = $1 AND user_id = $2', [
			req.params.id,
			req.user.id,
		]);
		if (!rows[0]) return res.status(404).json({ error: 'Workflow not found' });
		const run = await latestRun(req.params.id, req.user.id);
		if (!run) return res.json(null);
		res.json({
			executionId: run.id,
			status: run.status,
			error: run.error,
			finishedAt: run.finished_at,
			results: run.results,
			order: run.order_ids,
			variables: run.variables || undefined,
		});
	} catch (error) {
		next(error);
	}
};
