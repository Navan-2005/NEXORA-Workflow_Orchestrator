const { pool } = require('../db');
const { decrypt } = require('./secrets');

// Returns the decrypted data of a credential. A user can only use their own credentials.
async function getCredentialData(id, userId, expectedType) {
	const { rows } = await pool.query(
		'SELECT type, data FROM credentials WHERE id = $1 AND owner_id = $2',
		[Number(id) || 0, userId],
	);
	const row = rows[0];
	if (!row) throw new Error('The selected credential was not found. Choose another credential.');
	if (expectedType && row.type !== expectedType) throw new Error(`The selected credential is not of type ${expectedType}`);
	return decrypt(row.data);
}

module.exports = { getCredentialData };
