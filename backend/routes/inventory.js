const router = require('express').Router();
const ctrl = require('../controllers/inventoryController');

router.post('/adjust', ctrl.adjust);
router.get('/movements', ctrl.listMovements);
router.put('/movements/:id', ctrl.updateMovement);
router.delete('/movements/:id', ctrl.deleteMovement);

module.exports = router;
