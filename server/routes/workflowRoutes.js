const router = require('express').Router();
const controller = require('../controllers/workflowController');
const executionController = require('../controllers/executionController');
const { requireAuth } = require('../auth/middleware');

router.use(requireAuth);
router.get('/', controller.list);
router.post('/', controller.create);
router.get('/:id', controller.get);
router.post('/:id/execute', executionController.execute);
router.get('/:id/executions/latest', executionController.latest);
router.patch('/:id', controller.update);
router.put('/:id/pins/:nodeId', controller.setPin);
router.delete('/:id/pins/:nodeId', controller.removePin);
router.delete('/:id', controller.remove);

module.exports = router;
