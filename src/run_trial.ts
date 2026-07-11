import {
  set_trial_context,
  type StimBank,
  type StimUnit,
  type TaskSettings,
  type TrialBuilder,
  type TrialSnapshot
} from "psyflow-web";

import type { TrialPlan } from "./utils";

type SettingsView = TaskSettings & Record<string, unknown>;
const BASELINE_IDS = ["center_left", "center_right", "box_left", "box_right", "fixation"];

function numberSetting(settings: SettingsView, key: string, fallback: number): number {
  const value = Number(settings[key]);
  return Number.isFinite(value) ? value : fallback;
}

function triggerMap(settings: SettingsView): Record<string, number> {
  const configured = settings.triggers as Record<string, unknown> | undefined;
  const map = configured?.map;
  return (map && typeof map === "object" ? map : configured ?? {}) as Record<string, number>;
}

function response(snapshot: TrialSnapshot, label: string): string | null {
  const value = snapshot.units[label]?.response;
  return typeof value === "string" && value.length > 0 ? value : null;
}

function rt(snapshot: TrialSnapshot, label: string): number | null {
  const raw = snapshot.units[label]?.rt;
  if (raw == null || raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function baseline(stimBank: StimBank) {
  return BASELINE_IDS.map((id) => stimBank.get(id));
}

function applyContext(
  unit: StimUnit,
  trial: TrialBuilder,
  plan: TrialPlan,
  phase: string,
  deadline: number,
  validKeys: string[],
  stimId: string
): void {
  set_trial_context(unit, {
    trial_id: trial.trial_id,
    phase,
    deadline_s: deadline,
    valid_keys: validKeys,
    block_id: trial.block_id,
    condition_id: plan.condition_id,
    task_factors: {
      condition: plan.condition,
      cue_side: plan.cue_side,
      target_side: plan.target_side,
      target_shape: plan.target_shape,
      cue_target_interval: plan.cue_target_interval,
      target_present: plan.target_present,
      is_practice: plan.is_practice,
      stage: phase
    },
    stim_id: stimId
  });
}

export function runTrial(
  trial: TrialBuilder,
  plan: TrialPlan,
  options: { settings: SettingsView; stimBank: StimBank }
): TrialBuilder {
  const { settings, stimBank } = options;
  const triggers = triggerMap(settings);
  const responseKey = String(settings.response_key ?? "space");
  const cueDuration = numberSetting(settings, "cue_duration", 0.1);
  const targetDuration = numberSetting(settings, "target_duration", 0.1);
  const responseWindow = numberSetting(settings, "response_window", 1.0);
  const remainingWindow = responseWindow - targetDuration;
  const delayDuration = plan.cue_target_interval - cueDuration;
  const itiDuration = numberSetting(settings, "trial_onset_interval", 2.0) - cueDuration - delayDuration - responseWindow;

  Object.entries({
    condition: plan.condition,
    condition_id: plan.condition_id,
    cue_side: plan.cue_side,
    target_side: plan.target_side,
    target_shape: plan.target_shape,
    cue_target_interval: plan.cue_target_interval,
    target_present: plan.target_present,
    is_practice: plan.is_practice,
    trial_index_in_block: plan.trial_index_in_block
  }).forEach(([key, value]) => trial.setTrialState(key, value));

  const cueStimuli = baseline(stimBank);
  if (plan.condition === "valid" || plan.condition === "invalid" || plan.condition === "catch") {
    cueStimuli.push(stimBank.get(`cue_${plan.cue_side}`));
  } else if (plan.condition === "neutral") {
    cueStimuli.push(stimBank.get("cue_left"), stimBank.get("cue_right"));
  }
  const cue = trial.unit("cue").addStim(...cueStimuli);
  applyContext(cue, trial, plan, "cue", cueDuration, [], `cue_${plan.condition}`);
  cue.show({ duration: cueDuration, onset_trigger: triggers[`cue_${plan.condition}`] });

  const interval = trial.unit("cue_target_interval").addStim(...baseline(stimBank));
  applyContext(interval, trial, plan, "cue_target_interval", delayDuration, [], "baseline");
  interval.show({ duration: delayDuration, onset_trigger: triggers.cue_target_interval });

  if (plan.target_present) {
    const targetStimId = `target_${plan.target_shape}_${plan.target_side}`;
    const target = trial.unit("target").addStim(...baseline(stimBank), stimBank.get(targetStimId));
    applyContext(target, trial, plan, "target", targetDuration, [responseKey], targetStimId);
    target.captureResponse({
      keys: [responseKey],
      correct_keys: [responseKey],
      duration: targetDuration,
      onset_trigger: triggers[`target_${plan.target_side}`],
      response_trigger: { [responseKey]: triggers.target_response },
      terminate_on_response: false
    });

    const late = trial
      .unit("post_target_response")
      .addStim(...baseline(stimBank))
      .when((snapshot) => response(snapshot, "target") == null);
    applyContext(late, trial, plan, "post_target_response", remainingWindow, [responseKey], "baseline");
    late.captureResponse({
      keys: [responseKey],
      correct_keys: [responseKey],
      duration: remainingWindow,
      response_trigger: { [responseKey]: triggers.target_response },
      timeout_trigger: triggers.response_timeout,
      terminate_on_response: false
    });

    const hold = trial
      .unit("post_target_hold")
      .addStim(...baseline(stimBank))
      .when((snapshot) => response(snapshot, "target") != null);
    applyContext(hold, trial, plan, "post_target_response", remainingWindow, [], "baseline");
    hold.show({ duration: remainingWindow });
  } else {
    const catchWindow = trial.unit("catch_response_window").addStim(...baseline(stimBank));
    applyContext(catchWindow, trial, plan, "catch_response_window", responseWindow, [responseKey], "baseline");
    catchWindow.captureResponse({
      keys: [responseKey],
      correct_keys: [],
      duration: responseWindow,
      onset_trigger: triggers.catch_window,
      response_trigger: { [responseKey]: triggers.false_alarm },
      terminate_on_response: false
    });
  }

  if (plan.is_practice) {
    const feedback = trial.unit("practice_feedback").addStim((snapshot) => {
      const madeResponse = response(snapshot, "target") ?? response(snapshot, "post_target_response") ?? response(snapshot, "catch_response_window");
      const correct = plan.target_present ? madeResponse != null : madeResponse == null;
      return stimBank.get(correct ? "feedback_correct" : "feedback_incorrect");
    });
    applyContext(feedback, trial, plan, "practice_feedback", numberSetting(settings, "feedback_duration", 0.5), [], "practice_feedback");
    feedback.show({ duration: numberSetting(settings, "feedback_duration", 0.5), onset_trigger: triggers.practice_feedback });
  }

  const iti = trial.unit("iti").addStim(...baseline(stimBank));
  applyContext(iti, trial, plan, "iti", itiDuration, [], "baseline");
  iti.show({ duration: itiDuration, onset_trigger: triggers.iti });

  trial.finalize((snapshot, _runtime, helpers) => {
    const targetResponse = response(snapshot, "target");
    const lateResponse = response(snapshot, "post_target_response");
    const catchResponse = response(snapshot, "catch_response_window");
    const responseKeyValue = targetResponse ?? lateResponse ?? catchResponse;
    const targetRt = rt(snapshot, "target");
    const lateRt = rt(snapshot, "post_target_response");
    const catchRt = rt(snapshot, "catch_response_window");
    const responseRt = targetResponse != null
      ? targetRt
      : lateResponse != null && lateRt != null
        ? targetDuration + lateRt
        : catchResponse != null
          ? catchRt
          : null;
    const falseAlarm = !plan.target_present && responseKeyValue != null;
    const omission = plan.target_present && responseKeyValue == null;
    const correct = plan.target_present ? responseKeyValue != null : responseKeyValue == null;
    const outcome = correct
      ? plan.target_present ? "hit" : "correct_rejection"
      : falseAlarm ? "false_alarm" : "omission";

    helpers.setTrialState("response_key", responseKeyValue ?? "");
    helpers.setTrialState("response_rt", responseRt);
    helpers.setTrialState("false_alarm", falseAlarm);
    helpers.setTrialState("omission", omission);
    helpers.setTrialState("correct", correct);
    helpers.setTrialState("response_correct", correct);
    helpers.setTrialState("outcome", outcome);
  });
  return trial;
}

export { runTrial as run_trial };
export default runTrial;
