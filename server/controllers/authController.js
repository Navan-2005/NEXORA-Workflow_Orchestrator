const bcrypt = require('bcryptjs');
const db = require('../db');
const { signToken } = require('../auth/jwt');

exports.register = async (req, res, next) => {
	try {
		const { email, password } = req.body;
		if (!email || !password) {
			return res.status(400).json({ error: 'Email and password are required' });
		}
		const hash = await bcrypt.hash(password, 10);
		const { rows } = await db.query(
			'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email',
			[email, hash],
		);
		res.status(201).json({ user: rows[0], token: signToken(rows[0]) });
	} catch (error) {
		if (error.code === '23505') return res.status(409).json({ error: 'Email already in use' });
		next(error);
	}
};

exports.login = async (req, res, next) => {
	try {
		const { email, password } = req.body;
		const { rows } = await db.query('SELECT * FROM users WHERE email = $1', [email]);
		const user = rows[0];
		if (!user || !(await bcrypt.compare(password || '', user.password_hash))) {
			return res.status(401).json({ error: 'Invalid credentials' });
		}
		res.json({ user: { id: user.id, email: user.email }, token: signToken(user) });
	} catch (error) {
		next(error);
	}
};

exports.me = (req, res) => res.json({ user: req.user });
