const { pool } = require('../db');
const { types, tests } = require('../engine/credentialTypes');
const { encrypt, decrypt } = require('../engine/secrets');

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

const secretNames = (type) => types[type].fields.filter((field) => field.secret).map((field) => field.name);

function typeOf(name) {
	if (!Object.hasOwn(types, name)) throw fail('Unknown credential type');
	return name;
}

function cleanName(name) {
	const text = String(name ?? '').trim();
	if (!text || text.length > 60) throw fail('Name is required (max 60 chars)');
	return text;
}

// Secret values are removed. The client only learns which secrets are set.
function publicView(row) {
	const data = decrypt(row.data);
	const secrets = Object.fromEntries(secretNames(row.type).map((name) => [name, !!data[name]]));
	const visible = Object.fromEntries(Object.entries(data).filter(([key]) => !(key in secrets)));
	return { id: row.id, name: row.name, type: row.type, data: visible, secrets };
}

async function findOwned(id, userId) {
	const { rows } = await pool.query('SELECT * FROM credentials WHERE id = $1 AND owner_id = $2', [Number(id) || 0, userId]);
	if (!rows[0]) throw fail('Credential not found', 404);
	return rows[0];
}

// An empty secret on update means "keep the stored value".
function mergeSecrets(type, incoming, stored) {
	const data = { ...incoming };
	for (const name of secretNames(type)) {
		if (data[name] === undefined || data[name] === '') data[name] = stored?.[name] ?? '';
	}
	return data;
}

async function listTypes(req, res) {
	res.json(Object.entries(types).map(([type, def]) => ({ type, label: def.label, fields: def.fields })));
}

async function list(req, res) {
	const { rows } = await pool.query(
		'SELECT id, name, type FROM credentials WHERE owner_id = $1 ORDER BY name',
		[req.user.id],
	);
	res.json(rows);
}

async function get(req, res) {
	res.json(publicView(await findOwned(req.params.id, req.user.id)));
}

async function create(req, res) {
	const type = typeOf(req.body?.type);
	const data = types[type].validate(req.body?.data ?? {});
	try {
		const { rows } = await pool.query(
			'INSERT INTO credentials (owner_id, name, type, data) VALUES ($1,$2,$3,$4) RETURNING id',
			[req.user.id, cleanName(req.body?.name), type, encrypt(data)],
		);
		res.status(201).json({ id: rows[0].id });
	} catch (error) {
		if (error.code === '23505') throw fail('You already have a credential with this name');
		throw error;
	}
}

async function update(req, res) {
	const row = await findOwned(req.params.id, req.user.id);
	const data = types[row.type].validate(mergeSecrets(row.type, req.body?.data ?? {}, decrypt(row.data)));
	try {
		await pool.query('UPDATE credentials SET name=$2, data=$3, updated_at=now() WHERE id=$1', [
			row.id,
			cleanName(req.body?.name),
			encrypt(data),
		]);
	} catch (error) {
		if (error.code === '23505') throw fail('You already have a credential with this name');
		throw error;
	}
	res.json({ id: row.id });
}

async function remove(req, res) {
	const row = await findOwned(req.params.id, req.user.id);
	await pool.query('DELETE FROM credentials WHERE id = $1', [row.id]);
	res.json({ id: row.id });
}

// Tests the values in the form. For a saved credential, an empty secret uses the stored one.
async function test(req, res) {
	const type = typeOf(req.body?.type);
	let stored;
	if (req.body?.id) stored = decrypt((await findOwned(req.body.id, req.user.id)).data);
	const data = types[type].validate(mergeSecrets(type, req.body?.data ?? {}, stored));
	try {
		await tests[type](data);
		res.json({ ok: true });
	} catch (error) {
		res.json({ ok: false, error: String(error.message || error).slice(0, 300) });
	}
}

module.exports = { listTypes, list, get, create, update, remove, test };
