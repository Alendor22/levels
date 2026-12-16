import { preset } from "../audio/engine.js";
export interface SessionPreferences {
  goal?: string;
  stress?: number;
  fatigue?: number;
  timeAvailableMin?: number;
}
export function recommendSession({
  goal = "calm",
  stress = 0.5,
  fatigue = 0.5,
  timeAvailableMin = 20,
}: SessionPreferences = {}) {
  const t = Math.max(10, Math.min(30, +timeAvailableMin || 20));
  let level = 10,
    durationMin = t;
  if (goal === "focus") {
    level = 3 + Math.round((1 - fatigue) * 4);
    durationMin = Math.min(15, t);
  } else if (["sleep", "recovery", "deep_relaxation"].includes(goal)) {
    level = 10 + Math.round(fatigue * 5);
    durationMin = Math.max(20, t);
  } else if (goal === "insight") {
    level = 12 + Math.round((1 - stress) * 7);
    durationMin = Math.max(20, t);
  }
  if (stress > 0.75) level = Math.min(level, 12);
  if (t < 15) {
    level = Math.min(level, 10);
    durationMin = t;
  }
  return {
    ...preset(level),
    durationMin: Math.max(10, Math.min(30, durationMin)),
    reason: "Experimental rule-based recommendation",
  };
}
