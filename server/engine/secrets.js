// Encrypts credential data with AES-256-GCM. The format follows n8n:
// version byte | salt (32) | auth tag (16) | ciphertext, as base64.
// The key and IV come from HKDF over the master key and a random salt for each value.
const { createCipheriv, createDecipheriv, hkdfSync, randomBytes } = require('node:crypto');

const VERSION = 1;
const INFO = 'auto-credentials-v1';
const SALT_BYTES = 32;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const IV_BYTES = 12;

const fail = (message) => Object.assign(new Error(message), { status: 503 });

function masterKey() {
	const hex = process.env.CREDENTIALS_KEY || '';
	if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
		throw fail(
			'CREDENTIALS_KEY is missing or invalid. Set it to 64 hex characters in server/.env. ' +
				'Create one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"',
		);
	}
	return Buffer.from(hex, 'hex');
}

function derive(key, salt) {
	const out = Buffer.from(hkdfSync('sha256', key, salt, INFO, KEY_BYTES + IV_BYTES));
	return [out.subarray(0, KEY_BYTES), out.subarray(KEY_BYTES)];
}

function encrypt(value) {
	const salt = randomBytes(SALT_BYTES);
	const [key, iv] = derive(masterKey(), salt);
	const cipher = createCipheriv('aes-256-gcm', key, iv);
	const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
	return Buffer.concat([Buffer.from([VERSION]), salt, cipher.getAuthTag(), data]).toString('base64');
}

function decrypt(text) {
	const buffer = Buffer.from(text, 'base64');
	if (buffer.length < 1 + SALT_BYTES + TAG_BYTES || buffer[0] !== VERSION) throw new Error('Credential data is damaged');
	const salt = buffer.subarray(1, 1 + SALT_BYTES);
	const tag = buffer.subarray(1 + SALT_BYTES, 1 + SALT_BYTES + TAG_BYTES);
	const data = buffer.subarray(1 + SALT_BYTES + TAG_BYTES);
	const [key, iv] = derive(masterKey(), salt);
	const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
	decipher.setAuthTag(tag);
	try {
		return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8'));
	} catch {
		throw new Error('Credential cannot be read. CREDENTIALS_KEY may have changed.');
	}
}

module.exports = { encrypt, decrypt };
