const router = require('express').Router();
const { requireAuth } = require('../auth/middleware');
const { getDefinitions } = require('../engine/blocks');

router.get('/', requireAuth, (req, res, next) => getDefinitions(req.user.id).then((rows) => res.json(rows), next));

module.exports = router;
