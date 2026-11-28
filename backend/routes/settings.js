const router = require('express').Router();
const ctrl = require('../controllers/settingsController');

router.get('/', ctrl.getAll);
router.put('/', ctrl.updateSettings);
router.put('/numbering', ctrl.updateNumbering);

module.exports = router;
