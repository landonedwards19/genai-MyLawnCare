import { Router, type IRouter } from "express";
import { GeneratePlanBody, GeneratePlanResponse } from "@workspace/api-zod";
import { lawnGuide, normalizeTreatments } from "@workspace/lawn-guide";
import { rateLimit } from "../middlewares/rateLimit";
import { generateLawnPlan, type PlanInput } from "../lib/planGeneration";
import { getForecast, forecastFixture } from "../lib/weather";

const router: IRouter = Router();

const MAX_GOALS = 10;
const MAX_TEXT_CHARS = 300;
const cap = (text: string) => text.slice(0, MAX_TEXT_CHARS);

router.post(
  "/generate-plan",
  rateLimit({ max: 30, windowMs: 60 * 60 * 1000 }),
  async (req, res): Promise<void> => {
    const parsed = GeneratePlanBody.safeParse(req.body);
    if (!parsed.success) {
      req.log.warn({ errors: parsed.error.message }, "generate-plan: invalid request body");
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const body = parsed.data;

    if (!lawnGuide.grassTypes[body.grassType]) {
      res.status(400).json({ error: `Unknown grassType "${body.grassType}".` });
      return;
    }
    const region = lawnGuide.regions[body.zip.charAt(0)];
    if (!region || region.name !== body.region) {
      res.status(400).json({ error: `region must be "${region?.name}" for ZIP ${body.zip}.` });
      return;
    }
    if (Number.isNaN(Date.parse(body.today))) {
      res.status(400).json({ error: "today must be a real date (YYYY-MM-DD)." });
      return;
    }

    // "Not quite right?" rewrites: at most lawnGuide.pageLimits.maxRewrites per plan,
    // request text capped at rewriteMaxChars. They go through the same rate limit.
    const { maxRewrites, rewriteMaxChars } = lawnGuide.pageLimits;
    if (body.rewrite && (body.rewrite.number < 1 || body.rewrite.number > maxRewrites)) {
      res.status(400).json({ error: `A plan can be rewritten at most ${maxRewrites} times.` });
      return;
    }
    if (body.rewrite && body.rewrite.request.length > rewriteMaxChars) {
      res.status(400).json({ error: `The change request can be at most ${rewriteMaxChars} characters.` });
      return;
    }

    // One entry per issue key; keep the first.
    const seen = new Set<string>();
    const confirmedIssues = body.confirmedIssues
      .filter((i) => (seen.has(i.key) ? false : (seen.add(i.key), true)))
      .map((i) => ({ key: i.key, evidence: cap(i.evidence) }));

    // With "Accept: application/x-ndjson" the response is streamed: one
    // {"stage": ...} line as each real stage starts, then {"result": plan}.
    const stream = (req.get("accept") ?? "").includes("application/x-ndjson");
    const write = (obj: object) => res.write(`${JSON.stringify(obj)}\n`);
    if (stream) {
      res.status(200).setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();
    }
    const onStage = (stage: string) => {
      if (stream) write({ stage });
    };

    onStage("forecast");
    // Development-only forecast fixture for repeatable tests (x-weather-fixture: JSON or "fail").
    const fixture = forecastFixture(req.get("x-weather-fixture"));
    const forecast = fixture !== undefined ? fixture : await getForecast(body.zip, req.log);

    const input: PlanInput = {
      zip: body.zip,
      grassType: body.grassType,
      confirmedIssues,
      goals: body.goals.slice(0, MAX_GOALS).map(cap),
      today: body.today,
      // One per type (the most recent wins); "unknown" becomes "thisWeek".
      treatments: normalizeTreatments(body.treatments ?? []),
      forecast,
      ...(body.rewrite && {
        rewrite: {
          request: body.rewrite.request.trim(),
          number: body.rewrite.number,
          currentPlan: body.rewrite.currentPlan,
        },
      }),
    };

    // Development-only switch for testing the rule-based fallback (scripts/src/run-test-cases.ts).
    const skipAi = process.env.NODE_ENV !== "production" && req.get("x-plan-skip-ai") === "1";

    try {
      const result = GeneratePlanResponse.parse(await generateLawnPlan(input, req.log, { skipAi, onStage }));
      req.log.info({ request: input, skipAi, response: result }, "generate-plan");
      if (stream) {
        write({ result });
        res.end();
      } else {
        res.json(result);
      }
    } catch (err) {
      req.log.error({ err: err instanceof Error ? err.message : String(err) }, "generate-plan: failed");
      if (stream) {
        write({ error: "The plan could not be written." });
        res.end();
      } else {
        res.status(500).json({ error: "The plan could not be written." });
      }
    }
  },
);

export default router;
