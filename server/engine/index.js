const crypto = require('crypto');
const db = require('../db');
const { handlers, runCustomBlock, compare } = require('./nodes');
const { resolve, withScope } = require('./expressions');
const { getDefinitions } = require('./blocks');
const { validateOutputs } = require('./items');
const { portsOf, portLabels } = require('./ports');
const { runFunctionBlock } = require('./functionBlock');
const { createStore, summary } = require('./variables');

const MAX_NODES = 100;
const MAX_DEPTH = 3;
const MAX_TOTAL_NODES = 300;
const MAX_RETRIES = 3;
const MAX_RETRY_WAIT_S = 5;
const MAX_LOOP_ROUNDS = 100;
const LOOP_START_ID = '__loop_start';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const errorText = (error) =>
	error.cause?.message ? `${error.message} (${error.cause.message})` : error.message;

// Ids of the blocks that can be reached from the given start blocks.
function reachable(startIds, edges) {
	const seen = new Set();
	const stack = [...startIds];
	while (stack.length) {
		const id = stack.pop();
		if (seen.has(id)) continue;
		seen.add(id);
		for (const edge of edges) if (edge.source === id) stack.push(edge.target);
	}
	return seen;
}

// A short hash of what a block does. If it changes, the stored output of the block is old.
const signature = (node) =>
	crypto
		.createHash('sha1')
		.update(JSON.stringify([node.data?.nodeType, node.data?.params || {}, node.data?.embedded || null]))
		.digest('hex');

// Decides which blocks run when a run starts at one block.
// The plan walks back from the start block. A block before it is reused when its own stored output is still
// valid (same settings). The blocks before a reused block do not run. Blocks after the start block always run.
function planStart(nodes, edges, startId, stored) {
	if (!nodes.some((node) => node.id === startId)) throw fail('The start block was not found');
	const ids = new Set(nodes.map((node) => node.id));
	const valid = edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target));
	const nodeById = new Map(nodes.map((node) => [node.id, node]));

	const usable = (id) => {
		const old = stored[id];
		return old?.status === 'success' && old.outputs && !old.truncated && old.sig === signature(nodeById.get(id));
	};

	const before = new Set();
	const reuse = new Set();
	const stack = [startId];
	while (stack.length) {
		const id = stack.pop();
		for (const edge of valid) {
			if (edge.target !== id) continue;
			if (edge.source === startId) throw fail('The workflow contains a loop');
			if (before.has(edge.source)) continue;
			before.add(edge.source);
			if (usable(edge.source)) reuse.add(edge.source);
			else stack.push(edge.source);
		}
	}
	const after = reachable([startId], valid);
	const include = new Set([...before, ...after]);
	return { include, reuse, before, willRun: [...include].filter((id) => !reuse.has(id)) };
}

// The blocks on the "loop" output of a Loop block run once for each round.
function loopBody(loopId, edges) {
	const first = edges.filter((e) => e.source === loopId && e.sourceHandle === 'loop').map((e) => e.target);
	const body = reachable(first, edges);
	if (body.has(loopId)) throw new Error('The blocks on the loop output cannot connect back to the Loop block');
	const afterDone = reachable(
		edges.filter((e) => e.source === loopId && e.sourceHandle !== 'loop').map((e) => e.target),
		edges,
	);
	for (const id of body) {
		if (afterDone.has(id)) throw new Error('A block cannot be on both the loop output and the done output');
	}
	return body;
}

// Loads another workflow of the same user. An unsaved graph from the editor wins over the stored one.
async function loadSubWorkflow(workflowId, ctx) {
	const id = Number(workflowId);
	if (!Number.isInteger(id)) throw new Error('Select a workflow in the Workflow block');
	const { rows } = await db.query('SELECT data FROM workflows WHERE id = $1 AND user_id = $2', [
		id,
		ctx.userId,
	]);
	if (!rows[0]) throw new Error('The selected workflow was not found');
	const override = ctx.overrides?.[id];
	const graph = Array.isArray(override?.nodes) && Array.isArray(override?.edges) ? override : rows[0].data;
	return { id, graph: { nodes: graph?.nodes || [], edges: graph?.edges || [] } };
}

async function runSubWorkflow(node, params, incoming, ctx) {
	if (ctx.depth >= MAX_DEPTH) throw new Error(`Workflows can be nested at most ${MAX_DEPTH} levels deep`);
	// A block keeps its own copy of the workflow. Older blocks still point to the original by id.
	const copy = node.data?.embedded;
	let id;
	let graph;
	if (Array.isArray(copy?.nodes) && Array.isArray(copy?.edges)) {
		graph = { nodes: copy.nodes, edges: copy.edges };
	} else {
		({ id, graph } = await loadSubWorkflow(params.workflowId, ctx));
		if (ctx.stack.includes(id)) throw new Error('A workflow cannot run itself');
	}

	const result = await executeWorkflow(graph, {
		...ctx,
		depth: ctx.depth + 1,
		stack: id ? [...ctx.stack, id] : ctx.stack,
		seedItems: incoming,
	});
	const last = result.order.length ? result.results[result.order[result.order.length - 1]] : null;
	const children = { status: result.status, error: result.error, results: result.results, order: result.order };
	if (result.status === 'error') {
		throw Object.assign(new Error(result.error || 'The workflow failed'), { children });
	}
	return { outputs: { main: last?.items || [] }, children };
}

async function executeWorkflow({ nodes, edges }, ctx = {}) {
	ctx = {
		userId: ctx.userId,
		overrides: ctx.overrides || {},
		depth: ctx.depth || 0,
		stack: ctx.stack || [],
		seedItems: ctx.seedItems,
		isBody: ctx.isBody || false,
		counter: ctx.counter || { count: 0 },
		startNodeId: ctx.startNodeId,
		stored: ctx.stored || {},
		dryRun: ctx.dryRun || false,
		pins: ctx.pins || {},
		triggerData: ctx.triggerData,
		vars: ctx.vars || createStore(),
	};
	const definitions = new Map((await getDefinitions(ctx.userId)).map((item) => [item.type, item]));
	const START_TYPES = new Set(
		[...definitions.values()].filter((item) => item.trigger).map((item) => item.type),
	);
	if (!Array.isArray(nodes) || !Array.isArray(edges)) {
		throw fail('Workflow must contain nodes and edges');
	}
	if (nodes.length > MAX_NODES) {
		throw fail(`Workflow can have at most ${MAX_NODES} nodes`);
	}

	const allNodes = nodes;
	const allEdges = edges.filter(
		(edge) => allNodes.some((n) => n.id === edge.source) && allNodes.some((n) => n.id === edge.target),
	);

	// Runs the blocks on the loop output of one Loop block for one round.
	async function runRound(loopId, body, seed) {
		const startType = [...START_TYPES][0];
		const result = await executeWorkflow(
			{
				nodes: [
					{ id: LOOP_START_ID, data: { label: 'Loop', nodeType: startType, params: {} } },
					...allNodes.filter((n) => body.has(n.id)),
				],
				edges: [
					...allEdges
						.filter((e) => e.source === loopId && e.sourceHandle === 'loop')
						.map((e) => ({ source: LOOP_START_ID, target: e.target, sourceHandle: 'main' })),
					...allEdges.filter((e) => body.has(e.source) && body.has(e.target)),
				],
			},
			{ ...ctx, seedItems: seed, isBody: true },
		);
		const last = result.order.length ? result.results[result.order[result.order.length - 1]] : null;
		return { result, items: last?.items || [] };
	}

	async function runLoop(node, params, incoming) {
		const body = loopBody(node.id, allEdges);
		const mode = params.mode || 'each';
		const limit = Math.min(Math.max(Math.floor(Number(params.maxRounds)) || 50, 1), MAX_LOOP_ROUNDS);
		const children = { status: 'success', results: {}, order: [] };
		let round = 0;

		const play = async (seed) => {
			round += 1;
			if (round > limit) throw new Error(`The loop needs more than ${limit} rounds`);
			const { result, items } = await runRound(node.id, body, seed);
			for (const id of result.order.filter((item) => item !== LOOP_START_ID)) {
				const key = `r${round}:${id}`;
				children.results[key] = { ...result.results[id], nodeId: key, name: `Round ${round}: ${result.results[id].name}` };
				children.order.push(key);
			}
			if (result.status === 'error') {
				children.status = 'error';
				children.error = result.error;
				throw Object.assign(new Error(result.error || 'A round failed'), { children });
			}
			return items;
		};

		let done = [];
		if (mode === 'each') {
			const size = Math.max(Math.floor(Number(params.batchSize)) || 1, 1);
			for (let i = 0; i < incoming.length; i += size) {
				done = done.concat(await play(incoming.slice(i, i + size)));
			}
		} else if (mode === 'times') {
			const count = Math.floor(Number(params.count));
			if (!Number.isFinite(count) || count < 0) throw new Error('Rounds must be a number of 0 or more');
			done = incoming;
			for (let i = 0; i < count; i += 1) done = await play(done);
		} else if (mode === 'until') {
			done = incoming;
			for (;;) {
				done = await play(done);
				const item = done[0];
				if (!item) break;
				if (compare(params.operator || 'equals', resolve(params.value1 ?? '', item.json), resolve(params.value2 ?? '', item.json))) {
					break;
				}
			}
		} else {
			throw new Error(`Unknown loop mode "${mode}"`);
		}
		return { outputs: { loop: [], done }, children };
	}

	// The blocks on a loop output run inside their Loop block, so the main run skips them.
	const inBody = new Set();
	for (const node of allNodes) {
		if (node.data?.nodeType !== 'loop') continue;
		try {
			for (const id of loopBody(node.id, allEdges)) inBody.add(id);
		} catch (error) {
			return { status: 'error', error: error.message, results: {}, order: [] };
		}
	}
	nodes = allNodes.filter((node) => !inBody.has(node.id));
	edges = allEdges.filter((edge) => !inBody.has(edge.source) && !inBody.has(edge.target));

	let reuse = new Set();
	let planned = false;
	// The start block and the blocks the plan must run before it get one empty item when they have no input.
	const forced = new Set();
	if (ctx.startNodeId !== undefined && ctx.depth === 0 && !ctx.isBody) {
		if (inBody.has(ctx.startNodeId)) {
			throw fail('A run cannot start inside a loop. Start at the Loop block instead.');
		}
		const plan = planStart(nodes, edges, ctx.startNodeId, ctx.stored);
		if (ctx.dryRun) {
			const names = new Map(nodes.map((node) => [node.id, node.data?.label || node.data?.nodeType]));
			return {
				status: 'plan',
				willRun: plan.willRun.map((id) => ({ nodeId: id, name: names.get(id), upstream: plan.before.has(id) })),
				reused: [...plan.reuse],
			};
		}
		nodes = nodes.filter((node) => plan.include.has(node.id));
		edges = edges.filter((edge) => plan.include.has(edge.source) && plan.include.has(edge.target));
		reuse = plan.reuse;
		planned = true;
		forced.add(ctx.startNodeId);
		for (const id of plan.before) if (!plan.reuse.has(id)) forced.add(id);
	}

	const byId = new Map(nodes.map((node) => [node.id, node]));
	if (!planned && !nodes.some((node) => START_TYPES.has(node.data?.nodeType))) {
		return {
			status: 'error',
			error: 'Add a Manual Trigger or Webhook block and connect it to your blocks, then run again.',
			results: {},
			order: [],
		};
	}
	const validEdges = edges.filter((edge) => byId.has(edge.source) && byId.has(edge.target));
	const pending = new Map(nodes.map((node) => [node.id, 0]));
	for (const edge of validEdges) pending.set(edge.target, pending.get(edge.target) + 1);

	const inputs = new Map();
	// Items for each input handle of a block, for blocks with more than one input.
	const portInputs = new Map();
	const inputIndex = (edge) => (edge.targetHandle === 'input2' ? 1 : 0);
	const results = {};
	const order = [];
	const queue = nodes.filter((node) => pending.get(node.id) === 0).map((node) => node.id);
	let status = 'success';
	let processed = 0;
	let failure;

	while (queue.length > 0 && status !== 'error') {
		const node = byId.get(queue.shift());
		processed += 1;
		const type = node.data?.nodeType;
		const name = node.data?.label || type;
		const stored = inputs.get(node.id) || [];
		const incoming = stored.length === 0 && forced.has(node.id) ? [{ json: {} }] : stored;
		const base = {
			nodeId: node.id,
			name,
			input: incoming,
			...(type === 'merge' && { inputs: portInputs.get(node.id) || [[], []] }),
		};
		let outputs = {};

		const pin = ctx.depth === 0 && !ctx.isBody ? ctx.pins?.[node.id] : undefined;
		if (pin?.outputs) {
			outputs = pin.outputs;
			order.push(node.id);
			results[node.id] = {
				...base,
				status: 'success',
				items: Object.values(outputs).flat(),
				outputs,
				pinned: true,
				durationMs: 0,
			};
		} else if (reuse.has(node.id)) {
			const old = ctx.stored[node.id];
			outputs = old.outputs;
			order.push(node.id);
			results[node.id] = { ...old, ...base, input: old.input ?? [], reused: true };
		} else if (ctx.triggerData && ctx.depth === 0 && !ctx.isBody && START_TYPES.has(type) && node.id !== ctx.triggerData.nodeId) {
			// Another trigger started this run, so this trigger does not send data.
			results[node.id] = { ...base, status: 'skipped', items: [] };
		} else if (ctx.triggerData && ctx.depth === 0 && !ctx.isBody && node.id === ctx.triggerData.nodeId) {
			outputs = { main: ctx.triggerData.items };
			order.push(node.id);
			results[node.id] = {
				...base,
				status: 'success',
				items: outputs.main,
				outputs,
				sig: signature(node),
				durationMs: 0,
			};
		} else if (!START_TYPES.has(type) && incoming.length === 0) {
			results[node.id] = { ...base, status: 'skipped', items: [] };
		} else {
			const definition = definitions.get(type);
			const startedAt = Date.now();
			order.push(node.id);
			let children;
			const settings = node.data?.settings || {};
			const retries = Math.min(Math.max(Math.floor(Number(settings.retries)) || 0, 0), MAX_RETRIES);
			const retryWaitMs = Math.min(Math.max(Number(settings.retryWait) || 0, 0), MAX_RETRY_WAIT_S) * 1000;
			let tries = 0;
			let ports = definition?.outputs;
			let labels;
			try {
				ctx.counter.count += 1;
				if (ctx.counter.count > MAX_TOTAL_NODES) {
					throw new Error(`A run can execute at most ${MAX_TOTAL_NODES} blocks`);
				}
				if (!definition) throw new Error(`Unknown node type "${type}"`);
				const params = { ...definition.params, ...node.data?.params };
				ports = portsOf(definition, params);
				labels = portLabels(definition, params);
				const attempt = async () => {
					if (type === 'subworkflow' && definition.builtin) {
						({ outputs, children } = await runSubWorkflow(node, params, incoming, ctx));
					} else if (type === 'loop' && definition.builtin) {
						({ outputs, children } = await runLoop(node, params, incoming));
					} else if (START_TYPES.has(type) && ctx.seedItems) {
						outputs = { main: ctx.seedItems.length ? ctx.seedItems : [{ json: {} }] };
					} else {
						const handler = definition.builtin
							? handlers[type]
							: definition.kind === 'function'
								? (p, i) => runFunctionBlock(definition, p, i)
								: (p, i) => runCustomBlock(definition, p, i);
						if (!handler) throw new Error(`Unknown node type "${type}"`);
						outputs = await handler(params, incoming, { userId: ctx.userId, inputs: portInputs.get(node.id), store: ctx.vars, nodeId: node.id, blockName: name });
					}
					outputs = validateOutputs(outputs, ports, name);
				};
				const scope = {
					input: incoming,
					vars: ctx.vars.values,
					block: (blockName) => {
						const done = Object.values(results).find((item) => item.name === blockName && item.status === 'success');
						return done?.items;
					},
				};
				for (;;) {
					tries += 1;
					try {
						await withScope(scope, attempt);
						break;
					} catch (error) {
						if (tries > retries) throw error;
						if (retryWaitMs > 0) await new Promise((resolve) => setTimeout(resolve, retryWaitMs));
					}
				}
				results[node.id] = {
					...base,
					status: 'success',
					items: Object.values(outputs).flat(),
					outputs,
					sig: signature(node),
					durationMs: Date.now() - startedAt,
					...(labels && { labels }),
					...(tries > 1 && { tries }),
					...(children && { children }),
				};
			} catch (error) {
				failure = errorText(error);
				if (settings.onError === 'continue' && definition) {
					// The failed block passes its input on, and the run goes on.
					const port = ports?.[0] || 'main';
					outputs = { [port]: incoming };
					results[node.id] = {
						...base,
						status: 'success',
						items: incoming,
						outputs,
						sig: signature(node),
						durationMs: Date.now() - startedAt,
						warning: failure,
						...(tries > 1 && { tries }),
					};
					failure = undefined;
				} else {
					status = 'error';
					results[node.id] = {
						...base,
						status: 'error',
						items: [],
						error: failure,
						durationMs: Date.now() - startedAt,
						...(tries > 1 && { tries }),
						...(error.children && { children: error.children }),
					};
				}
			}
		}

		for (const edge of validEdges.filter((e) => e.source === node.id)) {
			const items = outputs[edge.sourceHandle || 'main'] || [];
			inputs.set(edge.target, (inputs.get(edge.target) || []).concat(items));
			const split = portInputs.get(edge.target) || [[], []];
			split[inputIndex(edge)] = split[inputIndex(edge)].concat(items);
			portInputs.set(edge.target, split);
			pending.set(edge.target, pending.get(edge.target) - 1);
			if (pending.get(edge.target) === 0) queue.push(edge.target);
		}
	}

	if (status !== 'error' && processed < nodes.length) {
		return { status: 'error', error: 'The workflow contains a loop', results, order };
	}
	// Only the main run reports the variables. Sub-workflows and loop rounds share the same store.
	const variables = ctx.depth === 0 && !ctx.isBody ? summary(ctx.vars) : null;
	return { status, ...(failure && (ctx.depth > 0 || ctx.isBody) && { error: failure }), results, order, ...(variables && { variables }) };
}

module.exports = { executeWorkflow };
