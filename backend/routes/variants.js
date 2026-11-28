const router = require('express').Router();
const ctrl = require('../controllers/inventoryController');

router.get('/', ctrl.listVariants);

module.exports = router;
