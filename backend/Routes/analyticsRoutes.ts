
import { Router } from 'express';
import { authenticate } from '../middleware/authenticate';
import {
  getFullAnalytics,
  getAiInsights,
  dismissAnomaly,
  exportAnalyticsPdf,
} from '../controllers/analyticsController';
import { aiLimiter } from '../middleware/rateLimit';

const router = Router();
router.use(authenticate); 

router.get('/', getFullAnalytics);
router.get('/ai-insights', aiLimiter, getAiInsights);
router.post('/anomalies/:transactionId/dismiss', dismissAnomaly);
router.get('/export/pdf', exportAnalyticsPdf);

export default router;
