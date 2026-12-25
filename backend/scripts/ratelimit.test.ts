import "dotenv/config";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import express from "express";
import request from "supertest";

const appFor = (userId: string, uploadLimiter: express.RequestHandler) => {
  const app = express();
  app.use((req, _res, next) => {
    Object.assign(req, { user: { id: userId } }); 
    next();
  });
  app.get("/test", uploadLimiter, (_req, res) => {
    res.sendStatus(200);
  });
  return app;
};

test("uploadLimiter blocks the 11th request without affecting other users", {
    
    skip: !process.env.REDIS_URL,
}, async () => {
    const { uploadLimiter } = await import("../middleware/rateLimit.js");
    const app = appFor(randomUUID(), uploadLimiter); 
    for (let i = 0; i < 10; i++) {
      await request(app).get("/test").expect(200);
    }
    await request(app).get("/test").expect(429);
    await request(appFor(randomUUID(), uploadLimiter)).get("/test").expect(200);
});
