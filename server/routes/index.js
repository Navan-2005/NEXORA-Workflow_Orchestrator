const router = require('express').Router();

router.use('/auth', require('./authRoutes'));
router.use('/workflows', require('./workflowRoutes'));
router.use('/blocks', require('./blockRoutes'));
router.use('/credentials', require('./credentialRoutes'));
router.use('/node-types', require('./nodeTypeRoutes'));

module.exports = router;
