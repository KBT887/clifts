# Quiet retention: the note, not the nag

C' Lifts keeps people coming back without an account, a server or a single byte of telemetry.
This is the upgraded version of the Duolingo "churn" idea: the same private prediction, with the
opposite bedside manner.

The claim from the Duolingo teardown is simple. Every day it scores how likely you are to return,
then uses that score to time and word a reminder. It works. It also tracks Wi-Fi networks, silent
mode, crashes and how you opened the app to do it.

C' Lifts keeps the score and the timing. It drops every signal that needs a permission.

## What is copied, and what is dropped

| Duolingo (as reported) | C' Lifts |
| --- | --- |
| Daily "will they come back" score | Yes: `src/lib/momentum.ts`, computed on the device |
| Reminder wording that matches what the person cares about | Yes: five topics, chosen by an on-device bandit |
| Timing | Yes: one a day, two a week, never at night, never after a workout |
| Wi-Fi "home" detection | Dropped: needs location permission |
| Silent-mode detection, crash flags | Dropped: needs OS access |
| Friend progress, leaderboards | Replaced by the person's own log: streak, plan, bests |
| Push from a server | Opt-in local notification, no server |

Nothing in this feature reads a device identifier, an IP address or a location. The only new data
is a short local log of notes shown and what came of them.

## 1. The score

`momentum()` turns the workout log into a 0 to 100 estimate of "they will train again in the next
two days". Each signal is a plain weight, so the number can be explained to the person it belongs to:

- **Days since the last workout.** The strongest signal, as it is in real churn models.
- **A session planned today.** The chance to act is right here.
- **Follow-through in the last 28 days against their own plan.** Not against an ideal.
- **Streak length.** A long run is habit strength.
- **Tenure.** New users are more fragile than settled ones.
- **Notes ignored recently.** They lower the odds that another note lands.
- **A workout already open.** The strongest sign of all.

Bands: `strong` (72+), `steady` (46+), `slipping` (26+), `dormant`. The band is only used for copy and
for the "say nothing" rule below.

## 2. The promise

`src/lib/nudges.ts` holds the rules as data, so the Settings copy, the tests and the decision cannot drift.

- **One note a day.**
- **Two a week** in Balanced, **one a week** in Quiet, none in Off.
- **Never** during an open workout, and never on a day that already has a finished workout.
- **Never** between 21:00 and 07:00.
- **Nothing** for someone in a strong rhythm, unless it is a round number.
- **Back off**: two ignored notes in a row halve the weekly cap.
- **Go quiet**: three in a row pause the app for ten days.
- **No invented reasons**: a note only exists if a true one applies today.

The notes themselves:

| Topic | When it is available | What it says |
| --- | --- | --- |
| Plan | A session is planned today and the week is short | The name, the lift count, the minutes |
| Streak | A run exists and this week is short | How many sessions hold it |
| Comeback | Four or more days off | The gap, and that a short session restarts it |
| Progress | A lift's best estimate rose in the last two weeks | The lift and the gain, from the log |
| Milestone | The next workout or week is a round number | That it would be a round number, "if you want it" |

## 3. Learning which kind of note works

After the promise is satisfied, the topic is chosen by an upper confidence bound bandit over the
five topics (`topicScores`). Untried topics are optimistic, so they get tested; a topic that keeps
being ignored loses ground. Deterministic on purpose: the same log always picks the same note, so
the app cannot flicker between ideas.

What counts as a win: the person started the session from the note. If a workout happened after a
note that was never touched, the topic is scored neutral, not punished. That is a kindness and also
better data.

Settings shows the result in plain words: "What has worked for you: your streak gets you moving."
No percentages, no arguments.

## 4. Delivery

The note is a card on Today (`src/components/NudgeCard.tsx`). It appears once, has two one-tap
exits, and never covers the screen. It is a region, not a dialog, so it cannot trap anyone.

The OS notification is opt-in, off by default, and local only. It fires when the app is put away
with a note still untouched, at most once a day, never in quiet hours, and uses one tag so notes
replace rather than stack. There is no push server, so it cannot arrive while the app is closed on
every platform; that limit is stated in Settings rather than hidden.

## 5. What the person can see and control

Settings > Notes shows:

- the preference (Balanced / Quiet / Off)
- how the app reads their rhythm, in one sentence, from the same signals the decision uses
- what kind of note has worked for them
- a quiet-until date if the app is in a pause
- the promise, in one line
- the optional phone notification

## 6. Files

- `src/lib/nudgeContract.ts`: the promise as data, tiny and import-free
- `src/lib/momentum.ts`: signals, score, bands, plain-language note
- `src/lib/nudges.ts`: records, settling, backoff, bandit, copy, decision, progress facts
- `src/lib/notify.ts`: permission and the local notification
- `src/screens/today/useNudge.ts`: the once-per-open decision, recording, and notification trigger
- `src/components/TodayNote.tsx`: what Today mounts, loaded on demand so the home screen stays small
- `src/components/NudgeCard.tsx`: the card
- `src/components/NotesPanel.tsx`: the Settings panel, also loaded on demand
- `src/db/sessions.ts`: `listWorkoutTimes`, the only new read
- Settings keys: `nudgePref`, `nudgeLog` (capped at 60), `nudgeQuietUntil`, `nudgeNotify` (all in the backup file)

## 7. Limits

- The score is a heuristic with readable weights, not a fitted model. It has no population data to
  train on and never will while the app is offline.
- The bandit learns per device. Reinstalling starts the learning over; the backup file carries it.
- Notifications need the app installed on iOS 16.4 or later, and the browser decides the rest.
- Nothing here fixes a bad session. It only makes showing up easier to choose.
