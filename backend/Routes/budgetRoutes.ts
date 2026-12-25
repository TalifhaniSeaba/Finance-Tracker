import { Router } from 'express';
import { authenticate } from '../middleware/authenticate'; 
import { validate } from '../middleware/validate';
import * as c from '../controllers/budgetController';
import { scopeParams, saveBody, autoBody, simBody, moveBody } from '../middleware/budgetValidators';
import { auditUserRequest } from '../services/auditLog';

const router = Router();

router.use(authenticate, auditUserRequest);

router.get('/months', c.dataMonths); 

router.use('/:accountId/:month', validate(scopeParams, 'params'));
router.get('/:accountId/:month', c.getBudget);
router.put('/:accountId/:month', validate(saveBody), c.saveBudget);
router.post('/:accountId/:month/auto-allocate', validate(autoBody), c.autoAllocate);
router.get('/:accountId/:month/forecast', c.getForecast);
router.post('/:accountId/:month/simulate', validate(simBody), c.simulate);
router.get('/:accountId/:month/suggestions', c.getSuggestions);
router.post('/:accountId/:month/adjustments', validate(moveBody), c.moveFunds);

export default router;
