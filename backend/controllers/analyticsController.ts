import { Request, Response, NextFunction } from 'express';
import {
  getAnalyticsPayload,
  generateFinancialInsights,
  dismissUserAnomaly,
  streamAnalyticsPdf,
  type AiReportData,
  type AnalyticsRange,
} from '../services/analyticsServices';

interface AuthenticatedRequest extends Request {
  user?: { id: string };
}

const VALID_RANGES = new Set<AnalyticsRange>(['7d', '30d', '1m', '3m']);

function parseAnalyticsQuery(query: Record<string, unknown>) {
  const rawRange = typeof query.range === 'string' ? query.range : undefined;
  const range: AnalyticsRange = rawRange && VALID_RANGES.has(rawRange as AnalyticsRange)
    ? (rawRange as AnalyticsRange)
    : query.months === '1'
    ? '1m'
    : query.months === '3'
    ? '3m'
    : '30d';

  const accountId =
    typeof query.accountId === 'string' && query.accountId.trim() && query.accountId !== 'all'
      ? query.accountId.trim()
      : undefined;

  const rawMonths = Number(query.months ?? 3);
  const months = Number.isFinite(rawMonths) && rawMonths > 0 ? Math.min(Math.round(rawMonths), 36) : 3;

  return { range, accountId, months };
}

export const getFullAnalytics = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const analytics = await getAnalyticsPayload(userId, parseAnalyticsQuery(req.query));

    res.json(analytics);
  } catch (err) {
    next(err);
  }
};

export const getAiInsights = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'AI insights are unavailable because GEMINI_API_KEY is not configured on the server.',
      });
      return;
    }

    const userId = req.user!.id;
    const refresh = req.query.refresh === 'true';
    const analytics = await getAnalyticsPayload(userId, parseAnalyticsQuery(req.query));

    const aiReport = await generateFinancialInsights(userId, analytics, refresh);
    res.json(aiReport);
  } catch (err) {
    next(err);
  }
};

export const dismissAnomaly = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const rawId = req.params.transactionId;
    const transactionId = Array.isArray(rawId) ? rawId[0] : rawId;
    if (!transactionId) {
      res.status(400).json({ error: 'Transaction ID is required.' });
      return;
    }

    await dismissUserAnomaly(userId, transactionId);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

export const exportAnalyticsPdf = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const analytics = await getAnalyticsPayload(userId, parseAnalyticsQuery(req.query));

    let aiReport: AiReportData | null = null;
    try {
      aiReport = await generateFinancialInsights(userId, analytics, false);
    } catch (aiErr) {
      console.warn('Skipping AI summary in PDF export:', aiErr instanceof Error ? aiErr.message : aiErr);
    }

    streamAnalyticsPdf(res, analytics, aiReport);
  } catch (err) {
    next(err);
  }
};