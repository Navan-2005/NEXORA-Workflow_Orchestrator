const router = require('express').Router();
const controller = require('../controllers/blockController');
const { requireAuth } = require('../auth/middleware');

// Express 4 does not catch rejected promises, so forward them to the error handler.
const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);

router.use(requireAuth);
router.get('/', wrap(controller.list));
router.post('/test', wrap(controller.test));
router.post('/', wrap(controller.create));
router.put('/:type', wrap(controller.update));
router.post('/:type/reset', wrap(controller.reset));
router.delete('/:type', wrap(controller.remove));

module.exports = router;
