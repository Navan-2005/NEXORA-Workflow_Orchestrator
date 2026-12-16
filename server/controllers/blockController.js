const { pool } = require('../db');
const { getDefinitions } = require('../engine/blocks');
const { parseSignature, runFunctionBlock } = require('../engine/functionBlock');

const TYPE_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const FIELD_TYPES = ['text', 'textarea', 'select', 'keyvalue', 'workflow'];
const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
const MAX_FIELDS = 30;
const MAX_CODE = 20000;

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function cleanFields(fields) {
	if (!Array.isArray(fields) || fields.length > MAX_FIELDS) throw fail('Invalid fields');
	const names = new Set();
	return fields.map((field) => {
		if (!NAME_PATTERN.test(field?.name ?? '')) throw fail(`Invalid field name "${field?.name}"`);
		if (names.has(field.name)) throw fail(`Duplicate field name "${field.name}"`);
		names.add(field.name);
		if (!FIELD_TYPES.includes(field.type)) throw fail(`Invalid field type for "${field.name}"`);
		const clean = { name: field.name, label: String(field.label || field.name).slice(0, 100), type: field.type };
		if (field.description) clean.description = String(field.description).slice(0, 300);
		if (field.placeholder) clean.placeholder = String(field.placeholder).slice(0, 100);
		if (field.type === 'select') {
			if (!Array.isArray(field.options) || field.options.length === 0) {
				throw fail(`Field "${field.name}" needs options`);
			}
			clean.options = field.options.map((option) => String(option).slice(0, 100));
		}
		return clean;
	});
}

function cleanParams(params, fields) {
	const clean = {};
	for (const field of fields) {
		if (params && Object.hasOwn(params, field.name)) clean[field.name] = params[field.name];
	}
	return clean;
}

function cleanOutputs(outputs) {
	if (!Array.isArray(outputs) || outputs.length < 1 || outputs.length > 5) {
		throw fail('A block needs 1 to 5 outputs');
	}
	const names = outputs.map(String);
	if (names.some((name) => !NAME_PATTERN.test(name)) || new Set(names).size !== names.length) {
		throw fail('Invalid output names');
	}
	return names;
}

async function list(req, res) {
	res.json(await getDefinitions(req.user.id));
}

// A custom block either keeps the older "items, params" code or is a function block.
// A function block gets its settings from the parameters of the function.
function prepareCustom(body) {
	const { kind, returns, outputs, params, fields, trigger, code } = body;
	if (typeof code !== 'string' || !code.trim() || code.length > MAX_CODE) throw fail('Code is required');
	if (kind !== 'function') {
		const cleanedFields = cleanFields(fields);
		return {
			kind: 'code',
			returns: 'data',
			trigger: !!trigger,
			outputs: cleanOutputs(outputs),
			fields: cleanedFields,
			params: cleanParams(params, cleanedFields),
		};
	}
	let signature;
	try {
		signature = parseSignature(code);
	} catch (error) {
		throw fail(error.message);
	}
	const cleanedFields = signature.args.map((name) => ({ name, label: name, type: 'text' }));
	const route = returns === 'route';
	return {
		kind: 'function',
		returns: route ? 'route' : 'data',
		trigger: false,
		outputs: route ? cleanOutputs(outputs) : ['main'],
		fields: cleanedFields,
		params: cleanParams(params, cleanedFields),
	};
}

// Blocks of other users are hidden. Blocks from before owners existed (owner_id is null) stay shared.
async function findOwned(type, userId) {
	const { rows } = await pool.query('SELECT * FROM block_definitions WHERE type = $1', [type]);
	const row = rows[0];
	if (!row || (!row.builtin && row.owner_id !== null && row.owner_id !== userId)) throw fail('Block not found', 404);
	return row;
}

async function create(req, res) {
	const { type, label, color, code } = req.body ?? {};
	if (!TYPE_PATTERN.test(type ?? '')) throw fail('Type id must be 2-40 chars: a-z, 0-9, _');
	if (!label || String(label).length > 60) throw fail('Name is required (max 60 chars)');
	if (!COLOR_PATTERN.test(color ?? '')) throw fail('Colour must look like #aabbcc');
	const block = prepareCustom(req.body ?? {});
	const exists = await pool.query('SELECT 1 FROM block_definitions WHERE type = $1', [type]);
	if (exists.rowCount) throw fail('A block with this type id already exists', 409);
	await pool.query(
		`INSERT INTO block_definitions
		 (type, label, color, trigger, inputs, outputs, params, fields, builtin, code, kind, returns, owner_id, original_code, original_fields)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false,$9,$10,$11,$12,$9,$8)`,
		[
			type,
			String(label),
			color,
			block.trigger,
			block.trigger ? 0 : 1,
			JSON.stringify(block.outputs),
			JSON.stringify(block.params),
			JSON.stringify(block.fields),
			code,
			block.kind,
			block.returns,
			req.user.id,
		],
	);
	res.status(201).json({ type });
}

async function update(req, res) {
	const { type } = req.params;
	const row = await findOwned(type, req.user.id);
	if (row.builtin) throw fail('Built-in blocks cannot be edited. Create a new block instead.', 403);
	const { label, color, code } = req.body ?? {};
	if (!label || String(label).length > 60) throw fail('Name is required (max 60 chars)');
	if (!COLOR_PATTERN.test(color ?? '')) throw fail('Colour must look like #aabbcc');

	const block = prepareCustom({ ...req.body, kind: req.body?.kind ?? row.kind });
	await pool.query(
		`UPDATE block_definitions SET label=$2, color=$3, trigger=$4, inputs=$5, outputs=$6,
		 params=$7, fields=$8, code=$9, kind=$10, returns=$11, updated_at=now() WHERE type=$1`,
		[
			type,
			String(label),
			color,
			block.trigger,
			block.trigger ? 0 : 1,
			JSON.stringify(block.outputs),
			JSON.stringify(block.params),
			JSON.stringify(block.fields),
			code,
			block.kind,
			block.returns,
		],
	);
	res.json({ type });
}

// Puts the code and settings back to what the block had when it was created.
async function reset(req, res) {
	const { type } = req.params;
	const row = await findOwned(type, req.user.id);
	if (row.builtin) throw fail('Built-in blocks cannot be reset', 403);
	if (!row.original_code) throw fail('This block has no original version');
	const block = prepareCustom({
		kind: row.kind,
		returns: row.returns,
		outputs: row.outputs,
		trigger: row.trigger,
		code: row.original_code,
		fields: row.original_fields,
		params: row.params,
	});
	await pool.query(
		'UPDATE block_definitions SET code=$2, params=$3, fields=$4, updated_at=now() WHERE type=$1',
		[type, row.original_code, JSON.stringify(block.params), JSON.stringify(block.fields)],
	);
	res.json({ type });
}

async function remove(req, res) {
	const { type } = req.params;
	const row = await findOwned(type, req.user.id);
	if (row.builtin) throw fail('Built-in blocks cannot be deleted', 403);
	const used = await pool.query(
		`SELECT count(*)::int AS n FROM workflows w, jsonb_array_elements(
			CASE WHEN jsonb_typeof(w.data->'nodes') = 'array' THEN w.data->'nodes' ELSE '[]'::jsonb END
		) AS node WHERE node->'data'->>'nodeType' = $1`,
		[type],
	);
	if (used.rows[0].n > 0) throw fail(`${used.rows[0].n} workflow node(s) still use this block`, 409);
	await pool.query('DELETE FROM block_definitions WHERE type = $1', [type]);
	res.status(204).end();
}

// Runs unsaved function code on sample data, so the user can check a block before saving it.
async function test(req, res) {
	const { items } = req.body ?? {};
	if (req.body?.kind !== 'function') throw fail('Only function blocks can be tested');
	if (!Array.isArray(items) || items.length > 20) throw fail('Sample input must be a list of at most 20 items');
	const block = prepareCustom(req.body);
	const sample = items.map((item) => ({ json: item && typeof item === 'object' && !Array.isArray(item) ? item : { value: item } }));
	try {
		const outputs = await runFunctionBlock(
			{ code: req.body.code, kind: 'function', returns: block.returns, outputs: block.outputs },
			{ ...block.params, ...req.body.params },
			sample,
		);
		res.json({ outputs });
	} catch (error) {
		throw fail(error.message);
	}
}

module.exports = { list, create, update, remove, reset, test };
