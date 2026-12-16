const router = require('express').Router();
const controller = require('../controllers/credentialController');
const { requireAuth } = require('../auth/middleware');

// Express 4 does not catch rejected promises, so forward them to the error handler.
const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);

router.use(requireAuth);
router.get('/types', wrap(controller.listTypes));
router.get('/', wrap(controller.list));
router.post('/test', wrap(controller.test));
router.post('/', wrap(controller.create));
router.get('/:id', wrap(controller.get));
router.put('/:id', wrap(controller.update));
router.delete('/:id', wrap(controller.remove));

module.exports = router;
