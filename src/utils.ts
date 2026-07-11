import { PythonRandom, type ReducedTrialRow } from "psyflow-web";

export const CONDITIONS = ["valid", "invalid", "neutral", "no_cue", "catch"] as const;
export type PosnerCondition = (typeof CONDITIONS)[number];
export type Side = "left" | "right";
export type TargetShape = "circle" | "diamond";

export interface TrialPlan {
  condition: PosnerCondition;
  condition_id: string;
  cue_side: Side | null;
  target_side: Side | null;
  target_shape: TargetShape | null;
  cue_target_interval: number;
  target_present: boolean;
  is_practice: boolean;
  trial_index_in_block: number;
}

function stableSeed(base: number, ...parts: Array<string | number>): number {
  let hash = base >>> 0;
  for (const char of parts.join("|")) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash;
}

function countFor(counts: Record<string, unknown>, condition: PosnerCondition): number {
  const value = Math.floor(Number(counts[condition] ?? 0));
  if (!Number.isFinite(value) || value < 0) throw new Error(`Invalid count for ${condition}`);
  return value;
}

export function generateTrialPlans(options: {
  block_idx: number;
  condition_counts: Record<string, unknown>;
  seed: number;
  cue_target_intervals: number[];
  is_practice?: boolean;
}): TrialPlan[] {
  const intervals = options.cue_target_intervals.map(Number);
  if (intervals.length !== 2 || intervals.some((value) => !Number.isFinite(value) || value <= 0)) {
    throw new Error("Posner plans require two positive cue-target intervals");
  }

  const sides: Side[] = ["left", "right"];
  const shapes: TargetShape[] = ["circle", "diamond"];
  const records: Omit<TrialPlan, "condition_id" | "is_practice" | "trial_index_in_block">[] = [];

  CONDITIONS.forEach((condition, conditionOffset) => {
    for (let index = 0; index < countFor(options.condition_counts, condition); index += 1) {
      let cueSide: Side | null = null;
      let targetSide: Side | null = sides[index % 2];
      let targetShape: TargetShape | null = shapes[(Math.floor(index / 2) + conditionOffset) % 2];
      let interval = intervals[(Math.floor(index / 4) + conditionOffset) % intervals.length];
      let targetPresent = true;

      if (condition === "catch") {
        cueSide = sides[index % 2];
        targetSide = null;
        targetShape = null;
        interval = intervals[Math.floor(index / 2) % intervals.length];
        targetPresent = false;
      } else if (condition === "valid") {
        cueSide = targetSide;
      } else if (condition === "invalid") {
        cueSide = targetSide === "left" ? "right" : "left";
      }

      records.push({
        condition,
        cue_side: cueSide,
        target_side: targetSide,
        target_shape: targetShape,
        cue_target_interval: interval,
        target_present: targetPresent
      });
    }
  });

  const kind = options.is_practice ? "practice" : "scored";
  const shuffled = new PythonRandom(stableSeed(options.seed, "posner", options.block_idx, kind)).shuffle(records);
  return shuffled.map((record, index) => ({
    ...record,
    condition_id: `${record.condition}_${record.cue_side ?? "none"}_${record.target_side ?? "none"}_${Math.round(record.cue_target_interval * 1000)}ms`,
    is_practice: Boolean(options.is_practice),
    trial_index_in_block: index
  }));
}

function numericRt(row: ReducedTrialRow): number | null {
  const value = Number(row.response_rt);
  return Number.isFinite(value) ? value : null;
}

export function summarizeTrials(rows: ReducedTrialRow[], blockId?: string) {
  const scored = rows.filter((row) =>
    row.is_practice === false &&
    CONDITIONS.includes(row.condition as PosnerCondition) &&
    (blockId == null || row.block_id === blockId)
  );
  const medianFor = (condition: PosnerCondition): number | null => {
    const values = scored
      .filter((row) => row.condition === condition && row.correct === true)
      .map(numericRt)
      .filter((value): value is number => value != null)
      .sort((a, b) => a - b);
    if (!values.length) return null;
    const middle = Math.floor(values.length / 2);
    return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  };
  const valid = medianFor("valid");
  const invalid = medianFor("invalid");
  const neutral = medianFor("neutral");
  const noCue = medianFor("no_cue");
  const catches = scored.filter((row) => row.target_present === false);
  return {
    trials: scored.length,
    accuracy: scored.length ? scored.filter((row) => row.correct === true).length / scored.length : 0,
    false_alarm_rate: catches.length ? catches.filter((row) => row.false_alarm === true).length / catches.length : 0,
    validity_effect: valid != null && invalid != null ? invalid - valid : null,
    alerting_effect: neutral != null && noCue != null ? noCue - neutral : null
  };
}

export function milliseconds(value: number | null): string {
  return value == null ? "--" : `${Math.round(value * 1000)} ms`;
}
