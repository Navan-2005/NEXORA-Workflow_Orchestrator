const { pool } = require('../db');
const seed = require('./nodeDefinitions.json');
const { templates } = require('./blockTemplates');

const COLUMNS = 'type, label, color, trigger, inputs, outputs, params, fields, builtin, code, kind, returns, owner_id';
const SEED_COLUMNS = 'type, label, color, trigger, inputs, outputs, params, fields, builtin, code';

async function seedBuiltins() {
	// The EmailJS block was removed. Saved blocks of this type stop working.
	await pool.query("DELETE FROM block_definitions WHERE type = 'emailjs' AND builtin");
	for (const def of seed) {
		await pool.query(
			`INSERT INTO block_definitions (${SEED_COLUMNS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,'')
			 ON CONFLICT (type) DO UPDATE SET label = EXCLUDED.label, color = EXCLUDED.color,
			   trigger = EXCLUDED.trigger, inputs = EXCLUDED.inputs, outputs = EXCLUDED.outputs,
			   params = EXCLUDED.params, fields = EXCLUDED.fields
			 WHERE block_definitions.builtin`,
			[
				def.type,
				def.label,
				def.color,
				!!def.trigger,
				def.inputs ?? 1,
				JSON.stringify(def.outputs),
				JSON.stringify(def.params || {}),
				JSON.stringify(def.fields || []),
			],
		);
	}
}

// Built-in blocks, shared blocks from before owners existed, and the blocks of this user.
async function getDefinitions(userId = null) {
	const { rows } = await pool.query(
		`SELECT ${COLUMNS} FROM block_definitions
		 WHERE builtin OR owner_id IS NULL OR owner_id = $1 ORDER BY builtin DESC, label`,
		[userId],
	);
	// Fields that the built-in code reads cannot be renamed, retyped or removed.
	return rows.map((row) => ({
		...row,
		coreFields: row.builtin
			? (seed.find((def) => def.type === row.type)?.fields || []).map((field) => field.name)
			: [],
		template: row.builtin ? templates[row.type] ?? null : null,
	}));
}

const getCoreFields = (type) => (seed.find((def) => def.type === type)?.fields || []).map((field) => field.name);

module.exports = { seedBuiltins, getDefinitions, getCoreFields };
