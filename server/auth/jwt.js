const jwt = require('jsonwebtoken');

const secret = () => process.env.JWT_SECRET || 'dev-secret';

exports.signToken = (user) =>
	jwt.sign({ sub: user.id, email: user.email }, secret(), {
		expiresIn: process.env.JWT_EXPIRES_IN || '7d',
	});

exports.verifyToken = (token) => jwt.verify(token, secret());
