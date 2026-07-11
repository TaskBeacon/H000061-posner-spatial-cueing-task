# Alignment Matrix

| Contract Area | T000061 Canonical | H000061 Web | Status |
|---|---|---|---|
| Identity | `posner-spatial-cueing-task`, T000061 | same slug, H000061 | aligned |
| Conditions | valid, invalid, neutral, no cue, catch | same | aligned |
| Counts | 12 practice; 6 x 60 scored | same exact counts | aligned |
| Spatial mapping | valid same-side; invalid opposite-side | same | aligned |
| Neutral/no cue | both halves bright / both halves dim | same | aligned |
| Catch | predictive half cue, no target | same | aligned |
| Stimuli | two boxes, central diamond/fixation, circle or diamond target | same geometry; explicit web `size` and half-position fields compensate for per-shape SVG recentering | aligned |
| SOA | 400 or 700 ms | same | aligned |
| Timing | 100 ms cue, 100 ms target, 1000 ms response window, 2000 ms cue-onset interval | same | aligned |
| Response | Space target detection; withhold on catch | same | aligned |
| Outcomes | hit, omission, false alarm, correct rejection | same | aligned |
| Scoring | accuracy, false-alarm rate, validity and alerting effects | same | aligned |
| Reduced rows | one logical trial per row | same analysis fields | aligned |
| Trigger hardware | serial/mock runtime | browser event metadata | intentional platform difference |
| Plan RNG | BLAKE2b-derived Python seed | stable FNV-derived browser seed | implementation differs; exact counts and balancing constraints align |

Custom plan generation is retained because label-level scheduling cannot encode coupled cue side, target side, target shape, SOA, and catch constraints. The local `T000061-posner-spatial-cueing-task` folder remains canonical.
