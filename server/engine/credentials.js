const { pool } = require('../db');
const { decrypt } = require('./secrets');

// Returns the decrypted data of a credential. A user can only use their own credentials.
async function getCredentialRecord(id, userId) {
	const { rows } = await pool.query(
		'SELECT type, data FROM credentials WHERE id = $1 AND owner_id = $2',
		[Number(id) || 0, userId],
	);
	const row = rows[0];
	if (!row) throw new Error('The selected credential was not found. Choose another credential.');
	return { type: row.type, data: decrypt(row.data) };
}

async function getCredentialData(id, userId, expectedType) {
	const { type, data } = await getCredentialRecord(id, userId);
	if (expectedType && type !== expectedType) throw new Error(`The selected credential is not of type ${expectedType}`);
	return data;
}

module.exports = { getCredentialData, getCredentialRecord };
