const router = require('express').Router();
const controller = require('../controllers/workflowController');
const executionController = require('../controllers/executionController');
const { requireAuth } = require('../auth/middleware');

router.use(requireAuth);
router.get('/', controller.list);
router.post('/', controller.create);
router.post('/import', controller.importWorkflow);
router.get('/:id', controller.get);
router.post('/:id/execute', executionController.execute);
router.get('/:id/executions/latest', executionController.latest);
router.get('/:id/executions', controller.runs);
router.get('/:id/history', controller.history);
router.delete('/:id/history', controller.clearHistory);
router.get('/:id/executions/:runId', controller.runById);
router.delete('/:id/executions/:runId', controller.deleteRun);
router.get('/:id/triggers', controller.triggers);
router.post('/:id/webhook-test/:nodeId', controller.listenTest);
router.get('/:id/webhook-test/:nodeId', controller.testStatus);
router.delete('/:id/webhook-test/:nodeId', controller.stopTest);
router.post('/:id/activate', controller.setActive(true));
router.post('/:id/deactivate', controller.setActive(false));
router.patch('/:id', controller.update);
router.put('/:id/pins/:nodeId', controller.setPin);
router.delete('/:id/pins/:nodeId', controller.removePin);
router.delete('/:id', controller.remove);

module.exports = router;
