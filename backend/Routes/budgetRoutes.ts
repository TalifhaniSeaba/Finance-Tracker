import { Router } from 'express';
import { authenticate } from '../middleware/authenticate'; 
import { validate } from '../middleware/validate';
import * as c from '../controllers/budgetController';
import { monthParams, saveBody, autoBody, simBody, moveBody } from '../src/validators/budgetValidators';

const router = Router();

router.use(authenticate);
router.use('/:month', validate(monthParams, 'params'));

router.get('/:month', c.getBudget);
router.put('/:month', validate(saveBody), c.saveBudget);
router.post('/:month/auto-allocate', validate(autoBody), c.autoAllocate);
router.get('/:month/forecast', c.getForecast);
router.post('/:month/simulate', validate(simBody), c.simulate);
router.get('/:month/suggestions', c.getSuggestions);
router.post('/:month/adjustments', validate(moveBody), c.moveFunds);

export default router;