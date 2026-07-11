import {
  StimBank,
  SubInfo,
  TaskSettings,
  TrialBuilder,
  count_down,
  mountTaskApp,
  next_trial_id,
  parsePsyflowConfig,
  reset_trial_counter,
  set_trial_context,
  type CompiledTrial,
  type ReducedTrialRow
} from "psyflow-web";

import { runTrial } from "./src/run_trial";
import { generateTrialPlans, milliseconds, summarizeTrials, type TrialPlan } from "./src/utils";

const TASK_ID = "H000061-posner-spatial-cueing-task";
const TASK_NAME = "Posner Spatial Cueing Task";
const TASK_DESCRIPTION = "Browser companion for the canonical T000061 Posner Spatial Cueing Task.";
type SettingsView = TaskSettings & Record<string, unknown>;

async function loadConfig() {
  const response = await fetch(new URL("./config/config.yaml", import.meta.url));
  if (!response.ok) throw new Error(`Failed to load config: ${response.status} ${response.statusText}`);
  return parsePsyflowConfig(await response.text(), import.meta.url);
}

function waitTrial(stimBank: StimBank, id: string, stimId: string, trialIndex: number): CompiledTrial {
  const trial = new TrialBuilder({ trial_id: id, block_id: id, trial_index: trialIndex, condition: id });
  const unit = trial.unit(id).addStim(stimBank.get(stimId));
  set_trial_context(unit, {
    trial_id: trial.trial_id,
    phase: id,
    deadline_s: null,
    valid_keys: ["space"],
    block_id: id,
    condition_id: id,
    task_factors: { stage: id },
    stim_id: stimId
  });
  unit.waitAndContinue({ keys: ["space"] });
  return trial.build();
}

function planTrial(settings: SettingsView, stimBank: StimBank, plan: TrialPlan, blockId: string): CompiledTrial {
  const trial = new TrialBuilder({
    trial_id: next_trial_id(),
    block_id: blockId,
    trial_index: plan.trial_index_in_block,
    condition: plan.condition
  });
  runTrial(trial, plan, { settings, stimBank });
  return trial.build();
}

function blockSummaryTrial(
  stimBank: StimBank,
  blockId: string,
  blockIndex: number,
  totalBlocks: number,
  trialIndex: number
): CompiledTrial {
  const id = `block_summary_${blockIndex + 1}`;
  const trial = new TrialBuilder({ trial_id: id, block_id: blockId, trial_index: trialIndex, condition: "block_summary" });
  const unit = trial.unit("block_summary").addStim((_snapshot, runtime) => {
    const summary = summarizeTrials(runtime.getReducedRows(), blockId);
    return stimBank.get_and_format("block_break", {
      block_num: blockIndex + 1,
      total_blocks: totalBlocks,
      accuracy: `${(summary.accuracy * 100).toFixed(1)}%`,
      validity_effect: milliseconds(summary.validity_effect)
    });
  });
  set_trial_context(unit, {
    trial_id: trial.trial_id,
    phase: "block_summary",
    deadline_s: null,
    valid_keys: ["space"],
    block_id: blockId,
    condition_id: "block_summary",
    task_factors: { stage: "block_summary", block_idx: blockIndex },
    stim_id: "block_break"
  });
  unit.waitAndContinue({ keys: ["space"] });
  return trial.build();
}

function goodbyeTrial(stimBank: StimBank): CompiledTrial {
  const trial = new TrialBuilder({ trial_id: "good_bye", block_id: "good_bye", trial_index: 9999, condition: "good_bye" });
  const unit = trial.unit("good_bye").addStim((_snapshot, runtime) => {
    const summary = summarizeTrials(runtime.getReducedRows() as ReducedTrialRow[]);
    return stimBank.get_and_format("good_bye", {
      accuracy: `${(summary.accuracy * 100).toFixed(1)}%`,
      false_alarm_rate: `${(summary.false_alarm_rate * 100).toFixed(1)}%`,
      validity_effect: milliseconds(summary.validity_effect),
      alerting_effect: milliseconds(summary.alerting_effect)
    });
  });
  set_trial_context(unit, {
    trial_id: trial.trial_id,
    phase: "good_bye",
    deadline_s: null,
    valid_keys: ["space"],
    block_id: "good_bye",
    condition_id: "good_bye",
    task_factors: { stage: "good_bye" },
    stim_id: "good_bye"
  });
  unit.waitAndContinue({ keys: ["space"] });
  return trial.build();
}

function buildTrials(settings: SettingsView, stimBank: StimBank): CompiledTrial[] {
  reset_trial_counter();
  const trials: CompiledTrial[] = [waitTrial(stimBank, "instruction", "instruction", -3)];
  const seed = Number(settings.plan_seed);
  const intervals = (settings.cue_target_intervals as unknown[]).map(Number);
  const practiceCounts = settings.practice_counts as Record<string, unknown>;
  const practiceTotal = Object.values(practiceCounts).map(Number).reduce((sum, value) => sum + value, 0);
  if (practiceTotal > 0) {
    trials.push(waitTrial(stimBank, "practice_intro", "practice_intro", -2));
    const practice = generateTrialPlans({
      block_idx: -1,
      condition_counts: practiceCounts,
      seed,
      cue_target_intervals: intervals,
      is_practice: true
    });
    trials.push(...practice.map((plan) => planTrial(settings, stimBank, plan, "practice")));
  }

  const totalBlocks = Number(settings.total_blocks);
  const scoredCounts = settings.scored_counts_per_block as Record<string, unknown>;
  for (let blockIndex = 0; blockIndex < totalBlocks; blockIndex += 1) {
    const blockId = `block_${blockIndex + 1}`;
    trials.push(...count_down({
      seconds: 3,
      block_id: blockId,
      trial_id_prefix: `countdown_${blockId}`,
      stim: { color: "white", height: 3.5 }
    }));
    const plans = generateTrialPlans({
      block_idx: blockIndex,
      condition_counts: scoredCounts,
      seed,
      cue_target_intervals: intervals,
      is_practice: false
    });
    trials.push(...plans.map((plan) => planTrial(settings, stimBank, plan, blockId)));
    if (blockIndex < totalBlocks - 1) {
      trials.push(blockSummaryTrial(stimBank, blockId, blockIndex, totalBlocks, plans.length + blockIndex));
    }
  }
  trials.push(goodbyeTrial(stimBank));
  return trials;
}

export async function main(root: HTMLElement): Promise<unknown> {
  const parsed = await loadConfig();
  const settings = TaskSettings.from_dict(parsed.task_config) as SettingsView;
  settings.triggers = parsed.trigger_config;
  const subInfo = new SubInfo(parsed.subform_config);
  const stimBank = new StimBank(parsed.stim_config);
  return mountTaskApp({
    root,
    task_id: TASK_ID,
    task_name: TASK_NAME,
    task_description: TASK_DESCRIPTION,
    settings,
    subInfo,
    stimBank,
    buildTrials: () => buildTrials(settings, stimBank)
  });
}

export default main;
