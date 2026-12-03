# My Lawn Care

My Lawn Care is a web app that turns a plain description of your yard into a simple week-by-week lawn plan. You enter your ZIP code, your grass type, a few sentences about how your yard looks now, and how you want it to look. An AI model reads what you wrote, shows you the problems it found so you can correct them, and then writes a 4 to 6 week plan for mowing, watering, and fertilizing. Week 1 uses the real 7-day forecast for your ZIP code, and the plan never repeats fertilizer or weed killer you just put down.

**Intended user:** first-time homeowners who mow their own lawn and want it to look good, but don't know what to do or when to do it.

## Open the Prototype

**Live app:** https://my-lawn-care.replit.app

The app is password-protected. The password is included in my Canvas submission.

How to use it:

1. Click **Let's get started**.
2. Enter a 5-digit ZIP code, pick your grass type (or "Not sure"), and describe your yard now and the yard you want. Photos are optional and are not used yet. If you put fertilizer, weed killer, or grass seed down in the last 4 weeks, tick it under **Have you put anything on your lawn in the last 4 weeks?** and pick about when.
3. Click **Continue**. The review screen shows the problems the AI found, with the exact words from your description that each one is based on, and a **Recently applied** list that combines your form answers with any treatments the AI found in your description. Uncheck anything that is wrong, or add something it missed.
4. Click **Looks right. Make my plan.** While you wait, a step list shows what the app is doing (checking the forecast, matching your grass and region, writing the plan, checking it against the rules). Most plans take 6 to 12 seconds; plans with recent treatments took up to about 23 seconds in testing.
5. On the plan screen you can:
   - see the 7-day forecast above week 1,
   - **Print or save as PDF**, **Add to calendar** (downloads `my-lawn-plan.ics`, one all-day event per week), or **Copy plan** as text,
   - use **Not quite right?** to ask for a change (for example "I don't have a sprinkler") or **Try again**, up to 3 times, and move between versions.
6. The latest plan is saved in your browser on this device. Next time, the start screen shows **View your last plan** and **Clear saved plan**.
7. Click **Start Over** to try different inputs.

## Demo Video

**Draft demo (Google Drive):** https://drive.google.com/file/d/1SAYOh2GiqVY1CL48pXkx8nbxbvywwUfd/view?usp=drivesdk

Access has been granted to Emelia Hughes and Samuel Huang.

## Code and Assets

The prototype is built and hosted in Replit. All of its code is stored in this repository.

| Folder | What it holds |
|---|---|
| `artifacts/my-lawn-care` | The web app the user sees: `index.html`, `src/main.js` (screens), `src/analyzeYard.js` and `src/requestPlan.js` (calls to the server), `src/treatmentsUi.js` (recent-treatment questions), `src/waitUi.js` (the step list while waiting), `src/keepPlan.js` (print, calendar file, copy, and saved plan), `src/styles.css` |
| `artifacts/api-server` | The server where the AI runs: `src/lib/yardAnalysis.ts` (reads the yard description), `src/lib/planGeneration.ts` (writes, checks, and rewrites the plan), `src/lib/weather.ts` (live forecast), `src/routes/`, and `src/middlewares/rateLimit.ts` |
| `lib/lawn-guide` | The lawn-care guide the plan must follow (`lawnGuide.js`, which holds every number and rule), the plan checks (`planRules.js`, `treatments.js`, `weatherRules.js`), and the rule-based backup plan (`generatePlan.js`) |
| `evaluation` | Automated test cases (`test-cases.json`) and their latest results (`results.md`) |
| `scripts/src/run-test-cases.ts` | Script that runs the automated test cases |

## How the AI Works

The app uses Claude Haiku to read the user's description of their yard, find the problems they mention and any fertilizer, weed killer, or seed they say they already put down, and then writes a 4 to 6 week plan for mowing, watering, and fertilizing. Before the plan is made, the user can check and uncheck what the AI "found". The plan must use measurements from a lawn-care guide, must not repeat a recent treatment too soon, and must fit the week-1 forecast. If the AI breaks those rules, it gets one retry with the reasons, and then the app shows a simpler rule-based plan that follows the same rules. When the user asks for a change, their request is passed to the AI as information only, so it cannot switch off any of these rules.

| Part | Status |
|---|---|
| AI reads the yard description | Working |
| AI writes the plan | Working |
| Review screen and automatic plan checks | Working |
| Noticing recent fertilizer, weed killer, or seed use | Working |
| Live weather for week 1 (Open-Meteo) | Working |
| Progress steps while waiting | Working |
| Print, calendar file, copy, and saved plan | Working |
| "Not quite right?" rewrites | Working |
| AI reading uploaded photos | Planned |

## Final PRD

See **[prd-final.md](prd-final.md)** for the final product requirements: the user and problem, the main user journey, what each feature does and its status, the AI's role, how the app is built, what the tests showed, and limitations and next steps.

## Implementation and Ethics Write-Up

See **[implementation-ethics.md](implementation-ethics.md)** for why I chose this problem and AI role, how I built the app with AI and where my own judgment mattered, the main risks and safeguards, two course connections, and what I learned for future ventures.

## Revision Documentation

See **[revision.md](revision.md)** for:

- Priority improvements made in this revision
- Response to peer feedback
- Five test cases, a before-and-after comparison, and a repeat test of the live AI
- Final demo changes, the risk test re-run, and 11 automated test cases
- What the evidence tells us
- Risk response
- Remaining limitations and next priorities

## AI-Use Disclosure

See **[ai-use-disclosure.md](ai-use-disclosure.md)** for the tools I used, how AI helped build the app, representative prompts, where I used my own judgment, how I checked the work, and how AI works inside the product.
