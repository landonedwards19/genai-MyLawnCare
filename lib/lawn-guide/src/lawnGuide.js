/*
 * LAWN GUIDE - all guidance text for My Lawn Care lives here.
 *
 * How to edit:
 * - grassTypes: one entry per grass. Change the text in mow / water / fertilize
 *   (and the "dormant" season versions) freely. "season" must be "cool", "warm", or "unknown".
 * - issues: extra tips added to the plan when any of the "keywords" appear in
 *   the user's descriptions. Add a new issue by copying an existing block.
 *   "weeks" lists which plan weeks (1-based) get the tip.
 * - regions: rough climate lookup by the FIRST digit of a US ZIP code.
 * - seedingMonths: when seeding fits each grass season (used by the AI plan).
 * - noFeedingMonths: when each grass season should get no fertilizer (used by the AI plan).
 * - treatments / treatmentWhen / treatmentRules / treatmentText: recent
 *   treatments and how long each one blocks fertilizer, weed killer, or seeding.
 * - dormantMonths: when each grass season is dormant in each climate; those weeks
 *   use the grass type's "dormant" entry (used by the AI plan).
 * - Plain text only. No code changes are needed elsewhere when you edit this.
 */

export const lawnGuide = {
  grassTypes: {
    "kentucky-bluegrass": {
      label: "Kentucky Bluegrass",
      season: "cool",
      mow: { height: "2.5-3.5 inches", frequency: "every 5-7 days during active growth" },
      water: { amount: "about 1 to 1.25 inches per week", timing: "early morning, 2-3 deep soakings" },
      fertilize: "Light feeding with a slow-release nitrogen fertilizer (about 0.5-1 lb N per 1,000 sq ft). Heaviest feeding belongs in early fall.",
      dormant: {
        mow: "No mowing while dormant",
        water: "Only water if there has been no rain or snow for 3-4 weeks and the ground isn't frozen",
        fertilize: "None",
      },
    },
    "tall-fescue": {
      label: "Tall Fescue",
      season: "cool",
      mow: { height: "3-4 inches", frequency: "about once a week" },
      water: { amount: "about 1 inch per week", timing: "early morning, 1-2 deep soakings (it has deep roots)" },
      fertilize: "Slow-release nitrogen at about 0.5-1 lb N per 1,000 sq ft. Fescue is a light feeder; skip heavy summer feeding.",
      dormant: {
        mow: "No mowing while dormant",
        water: "Only water if there has been no rain or snow for 3-4 weeks and the ground isn't frozen",
        fertilize: "None",
      },
    },
    "perennial-ryegrass": {
      label: "Perennial Ryegrass",
      season: "cool",
      mow: { height: "2-3 inches", frequency: "every 5-7 days" },
      water: { amount: "about 1 to 1.5 inches per week", timing: "early morning, 2-3 soakings; it dislikes drought" },
      fertilize: "Slow-release nitrogen at about 0.75-1 lb N per 1,000 sq ft. Spring and fall are best.",
      dormant: {
        mow: "No mowing while dormant",
        water: "Only water if there has been no rain or snow for 3-4 weeks and the ground isn't frozen",
        fertilize: "None",
      },
    },
    bermuda: {
      label: "Bermuda",
      season: "warm",
      mow: { height: "1-2 inches", frequency: "every 4-6 days in summer" },
      water: { amount: "about 1 inch per week", timing: "early morning, 1-2 deep soakings" },
      fertilize: "Bermuda likes food: about 1 lb N per 1,000 sq ft every 4-6 weeks while it is green and growing.",
      dormant: {
        mow: "No mowing while dormant",
        water: "Only water if there has been no rain or snow for 3-4 weeks and the ground isn't frozen",
        fertilize: "None",
      },
    },
    zoysia: {
      label: "Zoysia",
      season: "warm",
      mow: { height: "1.5-2.5 inches", frequency: "every 7-10 days" },
      water: { amount: "about 1 inch per week", timing: "early morning, 1-2 deep soakings" },
      fertilize: "Moderate feeder: about 0.5-1 lb N per 1,000 sq ft, once in late spring and once mid-summer.",
      dormant: {
        mow: "No mowing while dormant",
        water: "Only water if there has been no rain or snow for 3-4 weeks and the ground isn't frozen",
        fertilize: "None",
      },
    },
    "st-augustine": {
      label: "St. Augustine",
      season: "warm",
      mow: { height: "3.5-4 inches", frequency: "every 5-7 days" },
      water: { amount: "about 1 to 1.25 inches per week", timing: "early morning, 2 soakings; watch for wilting blades" },
      fertilize: "About 0.5-1 lb N per 1,000 sq ft every 6-8 weeks in the growing season. Avoid weed-and-feed products, which can harm it.",
      dormant: {
        mow: "No mowing while dormant",
        water: "Only water if there has been no rain or snow for 3-4 weeks and the ground isn't frozen",
        fertilize: "None",
      },
    },
    "not-sure": {
      label: "Not sure",
      season: "unknown",
      mow: { height: "about 3 inches (a safe middle height)", frequency: "about once a week; never cut more than a third of the blade" },
      water: { amount: "about 1 inch per week", timing: "early morning, 1-2 deep soakings" },
      fertilize: "One light feeding with a balanced slow-release fertilizer is a safe start. A garden center can identify your grass from a small sample.",
      dormant: {
        mow: "No mowing while dormant",
        water: "Only water if there has been no rain or snow for 3-4 weeks and the ground isn't frozen",
        fertilize: "None",
      },
    },
  },

  // Tips shown when keywords are found in either description.
  issues: {
    bare: {
      label: "Bare or patchy spots",
      keywords: ["bare", "patch", "patchy", "dirt", "spots", "holes", "gaps"],
      tip: "Rake bare spots to loosen the soil, spread seed matched to your grass, and keep those spots lightly moist (short daily sprinkles) until seedlings are about 2 inches tall.",
      weeks: [1, 2, 3],
    },
    weeds: {
      label: "Weeds",
      keywords: ["weed", "weeds", "dandelion", "clover", "crabgrass", "thistle"],
      tip: "Pull weeds by hand after a rain when roots slip out easily, or spot-treat with a selective weed killer. Thick, tall grass is the best long-term weed control.",
      weeks: [1, 3],
    },
    dry: {
      label: "Brown or dry areas",
      keywords: ["brown", "dry", "dead", "yellow", "crispy", "burnt", "drought"],
      tip: "Check dry spots with a screwdriver: if it won't push in 6 inches, water deeper and less often. Place a tuna can out to measure how much your sprinkler actually puts down.",
      weeks: [1, 2, 4],
    },
    thin: {
      label: "Thin grass",
      keywords: ["thin", "sparse", "weak", "spotty", "not thick"],
      tip: "Overseed thin areas and consider core aerating first if the soil feels hard. Keep the mower on the high end of your range.",
      weeks: [2, 3],
    },
    shade: {
      label: "Shade",
      keywords: ["shade", "shady", "tree", "trees", "dark"],
      tip: "Shaded grass needs a little less water and less fertilizer. Mow it about half an inch higher, and consider a shade-tolerant seed blend like fine fescue.",
      weeks: [2, 4],
    },
  },

  // Rough climate regions by the first digit of a US ZIP code.
  regions: {
    0: { name: "Northeast", climate: "cool" },
    1: { name: "Northeast / Mid-Atlantic", climate: "cool" },
    2: { name: "Mid-Atlantic / Upper South", climate: "transition" },
    3: { name: "Southeast", climate: "warm" },
    4: { name: "Great Lakes / Ohio Valley", climate: "cool" },
    5: { name: "Upper Midwest / Northern Plains", climate: "cool" },
    6: { name: "Central Plains", climate: "transition" },
    7: { name: "South Central", climate: "warm" },
    8: { name: "Mountain West / Southwest", climate: "dry" },
    9: { name: "Pacific West", climate: "mild" },
  },

  // Short notes added to the summary based on the climate.
  climateNotes: {
    cool: "Your area favors cool-season grasses, which grow best in spring and fall.",
    warm: "Your area favors warm-season grasses, which grow strongest in the heat of summer.",
    transition: "You're in the transition zone, where both cool- and warm-season grasses can work but each has tough months.",
    dry: "Your area runs dry, so deep, infrequent watering and early-morning timing matter a lot.",
    mild: "Your area is fairly mild; adjust watering to your local rainfall, which can vary a lot along the coast.",
  },

  // Months (1 = January) when seeding fits each grass season. The AI plan only
  // schedules seeding in a week that starts in one of these months; otherwise it
  // says which season to seed instead.
  seedingMonths: {
    cool: [3, 4, 8, 9],
    warm: [5, 6, 7],
    unknown: [4, 5, 8, 9],
  },

  // Months (1 = January) when a grass season should get NO fertilizer, for
  // example warm-season grass going dormant in late fall. The AI plan must say
  // "No fertilizer this week" for weeks that start in these months.
  // "unknown" is used for "Not sure" grass outside cool regions.
  noFeedingMonths: {
    cool: [],
    warm: [10, 11, 12, 1, 2],
    unknown: [10, 11, 12, 1, 2],
  },

  // Things the homeowner may have put on the lawn in the last 4 weeks (form
  // checkboxes on Step 1, AI detection, and the "Recently applied" review list).
  treatments: {
    fertilizer: { label: "Fertilizer", past: "fertilized" },
    weedKiller: { label: "Weed killer or weed-and-feed", past: "used weed killer" },
    seed: { label: "Grass seed", past: "seeded" },
  },

  // "About when?" answers. daysAgo is counted back from the plan's start date,
  // using the MOST RECENT end of each range (the safer choice). An unknown
  // "when" is treated as "thisWeek".
  treatmentWhen: {
    thisWeek: { label: "This week", phrase: "this week", daysAgo: 0 },
    "1-2weeks": { label: "1-2 weeks ago", phrase: "1-2 weeks ago", daysAgo: 7 },
    "3-4weeks": { label: "3-4 weeks ago", phrase: "3-4 weeks ago", daysAgo: 21 },
  },

  // Waiting times after a treatment, in weeks after it was applied. A plan
  // week is blocked if it starts before the wait is over. Used by the AI plan
  // checks and the rule-based plan.
  treatmentRules: {
    fertilizer: { noFertilizerWeeks: 6 },
    weedKiller: { noWeedKillerWeeks: 4, noSeedingWeeks: 4 },
    // Seed: no weed killer on the seeded areas for the whole plan, and no
    // mowing the seeded spots until the new grass reaches mowing height.
    seed: { noWeedKillerOnSeededSpots: true, noMowingSeededSpots: true },
  },

  // Plain text used when a treatment changes the plan.
  treatmentText: {
    labelWarning: "check the product label, some need longer",
    seededMow: "Don't mow the newly seeded spots until the new grass reaches mowing height.",
    weedsHandPull: "Pull weeds by hand after a rain when roots slip out easily.",
    noWeedKillerOnSeed: "Don't use weed killer on the newly seeded spots.",
  },

  // Week-1 weather rules, used with the live 7-day forecast (inches of rain, °F).
  // A day is "dry" (good for mowing) under dryDayMaxRain, unless the day before
  // had heavyRain or more. Watering is skipped or reduced when the week's rain
  // reaches reduceWateringRain. No fertilizer on a day within feedRainWindowDays
  // of a day with more than noFeedRain, or when the low is below noFeedBelowF.
  weatherRules: {
    dryDayMaxRain: 0.1,
    heavyRain: 0.5,
    reduceWateringRain: 0.5,
    noFeedRain: 1,
    feedRainWindowDays: 2,
    noFeedBelowF: 32,
  },

  weatherText: {
    reduceWatering: "Skip or cut back watering this week because rain is expected; only water if the rain doesn't come.",
    unavailable: "Live weather unavailable, so week 1 uses typical conditions for your area.",
  },

  // Page timing and limits (not lawn rules, but kept here so they're easy to change).
  // waitSlowNoticeSeconds: when "Still working..." appears during a wait.
  // analysisStepSeconds: when the yard-reading steps advance (that wait has no
  // server stages, so it moves on a timer and never shows "done" early).
  // rewrite: the "Not quite right?" box.
  pageLimits: {
    waitSlowNoticeSeconds: 20,
    waitMaxSeconds: 30,
    analysisStepSeconds: [3, 7],
    rewriteMaxChars: 300,
    maxRewrites: 3,
  },

  // Months (1 = January) when each grass season is dormant, by region climate
  // (see "regions" above). In those weeks the AI plan uses the grass type's
  // "dormant" entry instead of its regular mow / water / fertilize text.
  dormantMonths: {
    cool: { cool: [12, 1, 2], transition: [12, 1, 2], dry: [12, 1, 2], warm: [], mild: [] },
    warm: { cool: [11, 12, 1, 2, 3], transition: [11, 12, 1, 2, 3], dry: [11, 12, 1, 2], warm: [12, 1, 2], mild: [12, 1, 2] },
    unknown: { cool: [12, 1, 2], transition: [12, 1, 2], dry: [12, 1, 2], warm: [12, 1, 2], mild: [] },
  },

};
