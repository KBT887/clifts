// Build-only 3D Form Guide copy for the Wave 2 + Wave 3 factory lifts (merged into FORM_GUIDE_COPY).
// Each mistake line describes the matching `*-mistake` render in D:\Claude\clifts-3d-factory\lifts\<slug>\renders.

/** Muscle overview checkpoint (no mistake still). */
const m = (id, label, slot, doText, feel, watchFor) => ({ id, label, okSlot: slot, do: doText, feel, watchFor })

/** Correct/mistake pair checkpoint; slot names come from the factory still names (`10-<name>-correct.png`). */
const p = (name, label, doText, feel, mistake, why) => {
  const slot = name.replace(/-/g, '_')
  return { id: slot, label, okSlot: `${slot}_ok`, errSlot: `${slot}_err`, do: doText, feel, mistake, why }
}

const g = (overviewCue, overviewNote, checkpoints) => ({ overviewCue, overviewNote, checkpoints })

export const WAVE23_COPY = {
  assisted_dip: g(
    'Lower under control until your upper arms are about level, then press back to straight arms.',
    'Drag 360° to check shoulder position, elbow path, and a tall chest on the assist pad.',
    [
      m('chest_triceps', 'Chest', 'chest_triceps', 'Press the handles down and away until your arms are straight.', 'Chest and triceps share the push.', 'Let the assist help, not bounce you out of the bottom.'),
      p('shoulders', 'Delts', 'Keep your shoulders down and back, away from your ears.', 'Long neck, steady chest.', 'Shoulders shrugging up', 'Letting the shoulders ride up pinches the front of the shoulder at the bottom of the dip.'),
      p('elbows', 'Elbows', 'Bend your elbows straight back, close to your sides.', 'Triceps load evenly on both arms.', 'Elbows flaring wide', 'Wide elbows shift strain onto the shoulder joint instead of the triceps and chest.'),
      p('range', 'Range', 'Lower until your upper arms are about parallel to the floor.', 'A gentle stretch across the chest.', 'Stopping high', 'Cutting the dip short skips the part of the rep that builds most of the strength.'),
      p('spine', 'Spine', 'Stay tall with braced abs and a steady torso.', 'Body moves as one straight unit.', 'Hunching forward', 'Collapsing the chest forward rounds the shoulders and turns the dip into a sloppy press.'),
    ],
  ),
  assisted_pull_up: g(
    'Pull your chest toward the bar with the assist pad steady, then lower all the way to straight arms.',
    'Drag 360° to check shoulder blades, elbow path, and a quiet body on the pad.',
    [
      m('lats', 'Lats', 'lats', 'Drive your elbows down toward your back pockets.', 'Wide tension down the sides of your back.', 'Lower slowly instead of dropping into the pad.'),
      p('shoulders', 'Delts', 'Set your shoulders down before each pull.', 'Shoulder blades slide down your back.', 'Shoulders shrugged up', 'Pulling with shrugged shoulders loads the neck and takes work away from the lats.'),
      p('elbows', 'Elbows', 'Pull your elbows down and slightly in front of your body.', 'Arms stay in one smooth path.', 'Elbows drifting back and out', 'Letting the elbows wing back strains the front of the shoulder and shortens the pull.'),
      p('range', 'Range', 'Pull until your chin clears the bar, then return to straight arms.', 'Full stretch at the bottom, full squeeze at the top.', 'Half reps', 'Stopping short trains only part of the movement and stalls progress to unassisted pull-ups.'),
      p('spine', 'Spine', 'Keep ribs down and a long, neutral back.', 'Abs lightly braced the whole rep.', 'Lower back overarching', 'Arching hard pushes strain into the lower back and makes the body swing.'),
    ],
  ),
  back_extension: g(
    'Hinge at the hips over the pad, then rise until your body forms one straight line.',
    'Drag 360° to check the pad height, a neutral spine, and the finish position.',
    [
      m('lower_back', 'Back', 'lower_back', 'Lift with your glutes and lower back working together.', 'Even work along the back of the body.', 'Move slowly; no jerking up from the bottom.'),
      p('hyperext', 'Top', 'Stop when your body forms a straight line from head to heels.', 'Strong squeeze through the glutes.', 'Leaning back past straight', 'Overextending at the top crushes the lower back instead of working it.'),
      p('spine', 'Spine', 'Keep a long, flat back as you hinge down and up.', 'Movement comes from the hips.', 'Rounding the upper back', 'Curling the spine shifts the load off the hips and onto the small back muscles.'),
      p('range', 'Range', 'Lower until you feel a stretch in your hamstrings, then rise fully.', 'Smooth reach down, steady rise up.', 'Barely moving', 'Tiny reps leave the hamstrings and glutes almost untrained.'),
      p('pad', 'Pad', 'Set the pad just below your hip bones.', 'Hips fold freely over the pad.', 'Pad set too high', 'A high pad blocks the hip hinge and forces your spine to bend instead.'),
    ],
  ),
  barbell_calf_raise: g(
    'Stand tall under the bar, rise onto the balls of your feet, pause, and lower under control.',
    'Drag 360° to check straight knees, a tall torso, and feet pushing evenly.',
    [
      m('calves', 'Calves', 'calves', 'Push the floor away through the big toe and the balls of your feet.', 'Calves tighten from heel to knee.', 'Pause at the top instead of bouncing.'),
      p('knees', 'Knees', 'Keep your knees straight but not locked.', 'Legs feel long and stable.', 'Bending the knees', 'Bending the knees lets the thighs help and takes load off the calves.'),
      p('range', 'Range', 'Rise all the way onto the balls of your feet, then lower your heels fully.', 'Big stretch at the bottom, hard squeeze at the top.', 'Half reps', 'Short reps miss the stretch and the peak, where calves grow best.'),
      p('ankles', 'Ankles', 'Push straight up through the middle of each foot.', 'Weight stays over the big toe.', 'Ankles rolling out', 'Rolling onto the outer edges strains the ankle and unbalances the bar.'),
      p('spine', 'Spine', 'Stand tall with the bar stacked over your midfoot.', 'Ribs down, glutes lightly on.', 'Leaning forward', 'Tipping forward puts the bar out of line and loads the lower back.'),
    ],
  ),
  barbell_good_morning: g(
    'Push your hips back with soft knees and a flat back, then drive your hips forward to stand.',
    'Drag 360° to check a flat spine, bar position, and hips reaching back.',
    [
      m('lower_back', 'Back', 'lower_back', 'Hinge from the hips while your back stays braced and flat.', 'Hamstrings stretch, back holds steady.', 'Use a light bar; this is a control lift.'),
      p('spine', 'Spine', 'Brace your abs and keep your back flat as you hinge.', 'Straight line from hips to head.', 'Back rounding', 'Rounding under a loaded bar puts heavy stress on the lower back discs.'),
      p('knees', 'Knees', 'Keep a slight, fixed bend in your knees.', 'Hamstrings carry the stretch.', 'Bending into a squat', 'Sinking the knees turns the hinge into a squat and takes the hamstrings out of it.'),
      p('depth', 'Depth', 'Hinge until your torso is close to parallel, or until your back starts to change.', 'Deep stretch behind the thighs.', 'Barely hinging', 'A shallow hinge never loads the hamstrings and glutes.'),
      p('bar', 'Bar', 'Rest the bar on your upper back, below the neck.', 'Bar sits on a shelf of muscle.', 'Bar on the neck', 'A bar on the neck presses on the spine and can slide forward as you hinge.'),
    ],
  ),
  barbell_reverse_curl: g(
    'Hold the bar overhand, keep your elbows by your sides, and curl smoothly to shoulder height.',
    'Drag 360° to check flat wrists, quiet elbows, and a tall torso.',
    [
      m('forearms', 'Forearm', 'forearms', 'Curl with your palms facing down the whole time.', 'Tops of the forearms and biceps both work.', 'Lighter weight than a normal curl is normal.'),
      p('wrists', 'Wrists', 'Keep your wrists straight in line with your forearms.', 'Knuckles lead the bar up.', 'Wrists dropping', 'Bent wrists strain the forearm tendons and leak force.'),
      p('elbows', 'Elbows', 'Keep your elbows close to your sides.', 'Hinge only at the elbow.', 'Elbows flaring out', 'Wide elbows turn the curl into a row and load the shoulders.'),
      p('spine', 'Spine', 'Stand tall with braced abs.', 'Torso stays still while the arms move.', 'Leaning back to lift', 'Swinging back uses momentum and strains the lower back.'),
      p('range', 'Range', 'Lower to nearly straight arms and curl all the way up.', 'Full stretch, full squeeze.', 'Half reps', 'Short reps skip the hardest part of the curl.'),
    ],
  ),
  barbell_rollout: g(
    'From your knees, roll the bar forward with a braced core, then pull it back with your abs.',
    'Drag 360° to check a neutral back, level hips, and straight arms.',
    [
      m('abs', 'Abs', 'abs', 'Brace as if about to be punched, then roll out slowly.', 'Abs stretch long and stay tight.', 'Only roll as far as you can return from.'),
      p('spine', 'Spine', 'Keep your lower back neutral and ribs tucked.', 'Body stays one firm line.', 'Lower back sagging', 'Letting the back sag puts the load on the spine instead of the abs.'),
      p('hips', 'Hips', 'Let your hips move forward with your shoulders.', 'Hips and torso travel together.', 'Hips staying high', 'Piking the hips up shortens the rollout and takes the abs out of it.'),
      p('elbows', 'Elbows', 'Keep your arms nearly straight the whole rep.', 'Shoulders and lats help hold the reach.', 'Bending the elbows', 'Bent arms turn it into a push and reduce the core challenge.'),
      p('range', 'Range', 'Roll out until your body is long, then roll back under control.', 'Strong stretch through the abs.', 'Short rollouts', 'Tiny rollouts barely load the core.'),
    ],
  ),
  barbell_skullcrusher: g(
    'Keep your upper arms still, lower the bar toward your forehead, then straighten your elbows.',
    'Drag 360° to check upper-arm angle, elbow width, and flat hips on the bench.',
    [
      m('triceps', 'Triceps', 'triceps', 'Bend only at the elbows and press back to straight arms.', 'Back of the upper arm does the work.', 'Lower slowly; the bar is close to your face.'),
      p('elbows', 'Elbows', 'Point your elbows toward the ceiling, about shoulder width.', 'Elbows feel stacked and steady.', 'Elbows flaring wide', 'Wide elbows spread the load into the shoulders and elbows.'),
      p('shoulder', 'Arms', 'Keep your upper arms fixed, angled slightly back.', 'Constant tension on the triceps.', 'Upper arms swinging', 'Moving the upper arms turns the lift into a pullover and unloads the triceps.'),
      p('hips', 'Hips', 'Keep hips and glutes on the bench with feet planted.', 'Stable base under you.', 'Hips lifting off the bench', 'Bridging up arches the back and makes the lift less stable.'),
      p('wrists', 'Wrists', 'Keep wrists straight above the elbows.', 'Bar sits in the heel of your hand.', 'Wrists bent back', 'Bent wrists strain the joint and make the bar harder to control.'),
    ],
  ),
  barbell_upright_row: g(
    'Pull the bar up close to your body until your elbows reach shoulder height, then lower slowly.',
    'Drag 360° to check elbow height, a close bar path, and a tall torso.',
    [
      m('shoulders', 'Delts', 'shoulders', 'Lead with your elbows and let the bar follow.', 'Side shoulders and upper traps work together.', 'Use a comfortable grip width; wider is easier on the shoulders.'),
      p('height', 'Height', 'Stop when your elbows reach about shoulder height.', 'Strong squeeze at the top without pinching.', 'Pulling too high', 'Pulling far above the shoulders can pinch the shoulder joint.'),
      p('elbows', 'Elbows', 'Keep your elbows above your wrists as you pull.', 'Elbows drive the movement.', 'Hands leading the pull', 'Leading with the hands turns it into an arm curl and loads the wrists.'),
      p('spine', 'Spine', 'Stand tall with braced abs and glutes.', 'Still torso, moving arms.', 'Leaning back', 'Leaning back uses momentum and stresses the lower back.'),
      p('bar', 'Bar', 'Keep the bar close to your body all the way up.', 'Bar brushes up the front of you.', 'Bar drifting away', 'A bar that drifts forward loads the shoulders at a worse angle.'),
    ],
  ),
  bodyweight_calf_raise: g(
    'Balance on one foot on the step, drop your heel low, then rise as high as you can.',
    'Drag 360° to check heel depth, a straight knee, and a centered ankle.',
    [
      m('calves', 'Calves', 'calves', 'Use the wall for balance only, not to pull yourself up.', 'Calf works from stretch to squeeze.', 'Slow lowering makes each rep count.'),
      p('stretch', 'Bottom', 'Lower your heel below the step for a full stretch.', 'Deep stretch behind the ankle.', 'Heel not dropping', 'Skipping the stretch removes the part of the rep that builds the calf most.'),
      p('peak', 'Top', 'Rise as high as you can onto the ball of your foot.', 'Hard squeeze at the top.', 'Stopping low', 'A low finish misses the full contraction.'),
      p('knee', 'Knee', 'Keep the working knee straight but soft.', 'Calf does all the lifting.', 'Bending the knee', 'Bending the knee lets the thigh push and takes work off the calf.'),
      p('ankle', 'Ankle', 'Push through the big toe so the ankle stays centered.', 'Foot feels balanced.', 'Ankle rolling out', 'Rolling out loads the outer ankle and reduces calf work.'),
    ],
  ),
  bodyweight_split_squat: g(
    'From a long split stance, drop your back knee straight down, then drive up through the front foot.',
    'Drag 360° to check stance length, a tall torso, and a tracking front knee.',
    [
      m('quads', 'Quads', 'quads', 'Push through your whole front foot to stand.', 'Front thigh and glute do most of the work.', 'Keep both hips facing forward.'),
      p('stance', 'Stance', 'Take a long enough step so both knees reach about 90 degrees.', 'Balanced between both feet.', 'Stance too short', 'A short stance jams the front knee forward and lifts the heel.'),
      p('torso', 'Torso', 'Stay tall with your chest up.', 'Hips stack under shoulders.', 'Leaning far forward', 'Folding forward shifts the load to the lower back and reduces leg work.'),
      p('depth', 'Depth', 'Lower until your back knee nearly touches the floor.', 'Strong stretch at the front of the back hip.', 'Shallow reps', 'Stopping high trains only a small part of the range.'),
      p('knees', 'Knees', 'Keep your front knee in line with your toes.', 'Knee tracks over the middle toes.', 'Front knee caving in', 'A collapsing knee strains the joint and weakens the push.'),
    ],
  ),
  cable_chest_fly: g(
    'With a soft bend in your elbows, sweep the handles together in a wide hug, then open slowly.',
    'Drag 360° to check elbow bend, shoulder position, and a steady stance.',
    [
      m('chest', 'Chest', 'chest', 'Squeeze the handles together in front of your chest.', 'Chest muscles pull the arms across.', 'Pause and squeeze where the hands meet.'),
      p('elbows', 'Elbows', 'Lock in a soft elbow bend and keep it the same all rep.', 'Arms move like a wide hug.', 'Elbows bending too much', 'Bending and straightening the arms turns the fly into a press.'),
      p('shoulders', 'Delts', 'Keep your shoulders down and chest proud.', 'Shoulder blades stay set.', 'Shoulders rolling forward', 'Rounded shoulders take tension off the chest and load the front of the shoulder.'),
      p('spine', 'Spine', 'Stand in a staggered stance with braced abs.', 'Torso stays still.', 'Leaning or arching', 'Rocking the torso uses momentum instead of chest strength.'),
      p('range', 'Range', 'Open until your hands are about in line with your chest.', 'Stretch across the chest without strain.', 'Overstretching back', 'Pulling the arms far behind the body strains the front of the shoulder.'),
    ],
  ),
  cable_crunch: g(
    'Kneel under the cable, keep your hips still, and curl your ribs down toward your hips.',
    'Drag 360° to check still hips, fixed arms, and a rounding spine.',
    [
      m('abs', 'Abs', 'abs', 'Curl your chest toward your hips by squeezing your abs.', 'Abs shorten hard at the bottom.', 'Breathe out as you crunch.'),
      p('hips', 'Hips', 'Keep your hips high and still above your knees.', 'Movement comes from the spine.', 'Sitting back on the heels', 'Dropping the hips lets your bodyweight pull the stack instead of your abs.'),
      p('elbows', 'Arms', 'Keep your hands by your head and arms fixed.', 'Arms just hold the rope.', 'Pulling with the arms', 'Pulling the rope down with your arms takes the work off the abs.'),
      p('range', 'Range', 'Curl down until your elbows reach your thighs.', 'Full squeeze through the abs.', 'Shallow crunch', 'Short reps barely contract the abs.'),
      p('lower_back', 'Back', 'Round your spine as you crunch.', 'Back curls like a C.', 'Hinging with a flat back', 'Folding at the hips uses the hip flexors instead of the abs.'),
    ],
  ),
  cable_curl: g(
    'Keep your elbows pinned by your sides, curl the bar up, and lower against the cable.',
    'Drag 360° to check a tall torso, still elbows, and straight wrists.',
    [
      m('biceps', 'Biceps', 'biceps', 'Curl smoothly and squeeze at the top.', 'Constant tension from the cable.', 'Lower slowly; the cable keeps pulling.'),
      p('spine', 'Spine', 'Stand tall with braced abs.', 'Torso stays still.', 'Leaning back to lift', 'Leaning back swings the weight up and strains the lower back.'),
      p('elbows', 'Elbows', 'Keep your elbows close to your ribs.', 'Hinge only at the elbow.', 'Elbows drifting forward', 'Moving elbows forward lets the shoulders take over.'),
      p('range', 'Range', 'Lower to nearly straight arms and curl all the way up.', 'Full stretch, full squeeze.', 'Half reps', 'Short reps skip the hardest part of the curl.'),
      p('wrists', 'Wrists', 'Keep your wrists straight in line with your forearms.', 'Bar sits in your palms.', 'Wrists curling or bending back', 'Bent wrists strain the forearm and leak biceps tension.'),
    ],
  ),
  cable_face_pull: g(
    'Pull the rope toward your face with high elbows and spread your hands apart at the finish.',
    'Drag 360° to check elbow height, a steady torso, and straight wrists.',
    [
      m('rear_delts', 'Delts', 'rear_delts', 'Pull the rope apart as it reaches your face.', 'Back of the shoulders and upper back work.', 'Light weight and slow reps work best.'),
      p('elbows', 'Elbows', 'Keep your elbows high, around shoulder height.', 'Elbows lead the pull out and back.', 'Elbows dropping low', 'Low elbows turn the face pull into a row and miss the rear delts.'),
      p('torso', 'Torso', 'Stand tall and still with a staggered stance.', 'Only the arms move.', 'Leaning back', 'Leaning back uses bodyweight instead of shoulder strength.'),
      p('range', 'Range', 'Pull until your hands are beside your ears.', 'Strong squeeze between the shoulder blades.', 'Stopping short', 'A short pull never reaches the finish where the rear delts work hardest.'),
      p('wrists', 'Wrists', 'Keep your wrists straight as you pull.', 'Knuckles point back at the finish.', 'Wrists bending', 'Bent wrists strain the forearm and reduce control of the rope.'),
    ],
  ),
  cable_glute_kickback: g(
    'Hinge slightly forward, then drive one leg back from the hip and squeeze your glute.',
    'Drag 360° to check a neutral back, a fixed knee, and square hips.',
    [
      m('glutes', 'Glutes', 'glutes', 'Push your heel back and up by squeezing your glute.', 'Glute contracts hard at the top.', 'Pause for a second at the top.'),
      p('spine', 'Spine', 'Keep your lower back neutral and abs braced.', 'Movement comes only from the hip.', 'Arching the lower back', 'Arching to kick higher shifts the work to the lower back.'),
      p('knees', 'Knee', 'Keep a fixed, slight bend in the working knee.', 'Leg moves as one piece.', 'Kicking with the knee', 'Bending and straightening the knee turns it into a hamstring kick.'),
      p('hips', 'Hips', 'Keep both hips facing the machine.', 'Pelvis stays square.', 'Hip rotating open', 'Twisting the hip open lets other muscles take over the kick.'),
      p('range', 'Range', 'Kick back until your hip is fully extended.', 'Full squeeze at the top.', 'Short kicks', 'Short reps never reach the glute squeeze.'),
    ],
  ),
  cable_hip_adduction: g(
    'Stand tall and sweep the working leg across your body, then let it return slowly.',
    'Drag 360° to check a still torso, a straight knee, and level hips.',
    [
      m('adductors', 'Thighs', 'hips', 'Pull your leg in across your body with the inner thigh.', 'Inner thigh works through the whole sweep.', 'Hold the frame lightly for balance.'),
      p('torso', 'Torso', 'Stay tall with your torso still.', 'Upper body quiet.', 'Leaning or twisting', 'Swinging the torso uses momentum instead of the inner thigh.'),
      p('knees', 'Knee', 'Keep the working knee straight but soft.', 'Leg moves as one long lever.', 'Bending the knee', 'A bent knee shortens the lever and lets other muscles help.'),
      p('hips', 'Hips', 'Keep your hips level and facing forward.', 'Pelvis stays square.', 'Hips shifting', 'Shifting the hips moves the work away from the inner thigh.'),
      p('range', 'Range', 'Let the leg out to a comfortable stretch, then sweep across.', 'Full stretch, full squeeze.', 'Partial reps', 'Small reps leave much of the inner thigh untrained.'),
    ],
  ),
  cable_lateral_raise: g(
    'Raise the handle out to your side until it reaches shoulder height, then lower slowly.',
    'Drag 360° to check relaxed traps, soft elbows, and a still body.',
    [
      m('shoulders', 'Delts', 'shoulders', 'Lead with your elbow as the arm lifts out to the side.', 'Burn at the side of the shoulder.', 'Light weight and slow lowering.'),
      p('shrug', 'Traps', 'Keep your shoulder down, away from your ear.', 'Neck stays relaxed.', 'Shrugging up', 'Shrugging lets the traps lift the weight instead of the side shoulder.'),
      p('elbows', 'Elbows', 'Keep a soft, fixed bend in your elbow.', 'Arm moves as one unit.', 'Elbow dropping below the hand', 'Letting the elbow drop shifts work to the front shoulder.'),
      p('height', 'Height', 'Stop when your arm reaches shoulder height.', 'Peak tension at the top.', 'Raising too high', 'Going far above the shoulder hands the work to the traps.'),
      p('swing', 'Body', 'Keep your torso still and upright.', 'Only the arm moves.', 'Swinging the body', 'Leaning and swinging uses momentum instead of shoulder strength.'),
    ],
  ),
  cable_seated_row: g(
    'Sit tall, pull the handle to your lower ribs, squeeze your shoulder blades, and return slowly.',
    'Drag 360° to check an upright torso, a neutral spine, and relaxed shoulders.',
    [
      m('upper_back', 'Back', 'upper_back', 'Pull your elbows back and squeeze your shoulder blades together.', 'Middle of the back tightens.', 'Let the shoulder blades reach forward on the return.'),
      p('torso', 'Torso', 'Keep your torso upright, with only a small lean.', 'Back muscles move the weight.', 'Leaning way back', 'Rocking back uses bodyweight and loads the lower back.'),
      p('spine', 'Spine', 'Keep your back flat and chest proud.', 'Long spine from hips to head.', 'Rounding the back', 'A rounded back puts strain on the spine and weakens the pull.'),
      p('elbows', 'Elbows', 'Pull your elbows back close to your sides.', 'Lats and mid-back share the pull.', 'Elbows flaring out', 'Wide elbows shift work into the upper traps and rear shoulders.'),
      p('shoulders', 'Delts', 'Keep your shoulders down as you pull.', 'Neck stays long and relaxed.', 'Shrugging up', 'Shrugging loads the neck and takes work from the mid-back.'),
    ],
  ),
  cable_triceps_pushdown: g(
    'Pin your elbows by your sides and push the bar down until your arms are straight.',
    'Drag 360° to check an upright torso, fixed elbows, and full lockout.',
    [
      m('triceps', 'Triceps', 'triceps', 'Straighten your arms by pushing down through your palms.', 'Back of the arms squeezes at lockout.', 'Control the bar on the way up.'),
      p('torso', 'Torso', 'Stand tall with a slight forward lean.', 'Upper body stays still.', 'Leaning over the bar', 'Leaning over lets bodyweight push the bar down instead of the triceps.'),
      p('elbows', 'Elbows', 'Keep your elbows tight to your sides.', 'Only the forearms move.', 'Elbows drifting forward', 'Moving elbows turns it into a press and uses the chest and shoulders.'),
      p('range', 'Range', 'Push down until your arms are fully straight.', 'Strong squeeze at the bottom.', 'Not finishing the rep', 'Stopping short misses the part where the triceps work hardest.'),
      p('shoulders', 'Delts', 'Keep your shoulders down and back.', 'Chest stays open.', 'Shoulders rolling forward', 'Rounded shoulders bring the chest and shoulders into the push.'),
    ],
  ),
  chin_up: g(
    'With palms facing you, pull your chest toward the bar, then lower to straight arms.',
    'Drag 360° to check a neutral neck, elbow path, and a still body.',
    [
      m('biceps', 'Pull', 'biceps', 'Pull with your arms and back together.', 'Biceps and lats share the pull.', 'Lower slowly for full control.'),
      p('neck', 'Neck', 'Keep your head neutral and pull your chest up.', 'Chin clears the bar naturally.', 'Craning the chin up', 'Reaching with the chin strains the neck and hides a short rep.'),
      p('range', 'Range', 'Pull until your chin clears the bar, then lower to straight arms.', 'Full hang to full squeeze.', 'Half reps', 'Partial reps skip the hardest part and stall progress.'),
      p('elbows', 'Elbows', 'Pull your elbows down in front of your body.', 'Arms stay close to your sides.', 'Elbows flaring wide', 'Wide elbows put more strain on the shoulders and elbows.'),
      p('swing', 'Body', 'Brace your abs and keep your legs still.', 'Body hangs in one line.', 'Swinging and kipping', 'Swinging uses momentum and takes work away from your muscles.'),
    ],
  ),
  crunch: g(
    'With hands lightly by your head, curl your shoulders off the floor, then lower slowly.',
    'Drag 360° to check a relaxed neck, a short curl, and steady elbows.',
    [
      m('abs', 'Abs', 'abs', 'Curl your ribs toward your hips.', 'Abs squeeze hard at the top.', 'Breathe out as you curl up.'),
      p('neck', 'Neck', 'Keep space between your chin and chest.', 'Hands just support your head.', 'Pulling on the neck', 'Yanking the head forward strains the neck instead of training the abs.'),
      p('curl', 'Curl', 'Lift only your shoulder blades off the floor.', 'Lower back stays on the mat.', 'Sitting all the way up', 'Rising fully lets the hip flexors take over from the abs.'),
      p('range', 'Range', 'Curl up until your shoulder blades clear the mat.', 'Firm squeeze through the abs.', 'Barely lifting', 'Tiny reps barely contract the abs.'),
      p('elbows', 'Elbows', 'Keep your elbows wide and still.', 'Chest stays open.', 'Elbows pulling in', 'Pulling the elbows in often comes with pulling on the neck.'),
    ],
  ),
  dead_hang: g(
    'Hang from the bar with straight arms, active shoulders, and a still body.',
    'Drag 360° to check shoulder position, a still body, and a full grip.',
    [
      m('grip', 'Grip', 'grip', 'Wrap your thumbs and squeeze the bar evenly.', 'Forearms and hands work hard.', 'Breathe slowly through the hold.'),
      p('shrug', 'Delts', 'Pull your shoulders slightly down from your ears.', 'Shoulders feel engaged, not loose.', 'Shoulders shrugged into the ears', 'Hanging fully loose puts the shoulder joint under passive strain.'),
      p('swing', 'Body', 'Brace your abs and keep your legs together.', 'Body hangs quietly.', 'Swinging', 'Swinging makes the hold harder to control and strains the grip.'),
      p('elbows', 'Elbows', 'Keep your arms straight.', 'Body hangs from the hands.', 'Bending the elbows', 'Bent arms turn the hang into a half pull and tire you faster.'),
      p('wrists', 'Wrists', 'Keep your wrists in line with your forearms.', 'Bar sits deep in your palms.', 'Wrists bent', 'Bent wrists weaken the grip and strain the forearm.'),
    ],
  ),
  dip: g(
    'Lower under control with a slight forward lean, then press back to straight arms.',
    'Drag 360° to check depth, shoulder position, elbow path, and body lean.',
    [
      m('chest_triceps', 'Chest', 'chest_triceps', 'Press the bars down and away until your arms are straight.', 'Chest and triceps share the push.', 'Add depth only as your shoulders allow.'),
      p('depth', 'Depth', 'Lower until your upper arms are about parallel to the floor.', 'Good stretch without pain.', 'Dropping too deep', 'Sinking far below parallel can overload the front of the shoulder.'),
      p('shoulders', 'Delts', 'Keep your shoulders down and back.', 'Chest stays open.', 'Shoulders rolling forward', 'Rolled shoulders pinch the front of the shoulder at the bottom.'),
      p('elbows', 'Elbows', 'Bend your elbows back, close to your body.', 'Triceps load evenly.', 'Elbows flaring wide', 'Flared elbows shift strain to the shoulder joint.'),
      p('lean', 'Lean', 'Use a slight forward lean.', 'Balanced over your hands.', 'Leaning too far forward', 'An extreme lean puts extra stress on the shoulders and makes balance harder.'),
    ],
  ),
  dumbbell_bench_press: g(
    'Lower the dumbbells to the sides of your chest, then press them up over your shoulders.',
    'Drag 360° to check elbow angle, straight wrists, depth, and planted hips.',
    [
      m('chest', 'Chest', 'chest', 'Press up and slightly in until the dumbbells meet over your chest.', 'Chest drives the press.', 'Control the lowering on each side.'),
      p('elbows', 'Elbows', 'Keep your elbows about 45 degrees from your body.', 'Chest and triceps share the work.', 'Elbows flared wide', 'Wide elbows put the shoulder in a weaker, pinched position.'),
      p('wrists', 'Wrists', 'Stack each dumbbell over a straight wrist.', 'Handle rests in the heel of the hand.', 'Wrists bent back', 'Bent wrists strain the joint and waste pressing force.'),
      p('depth', 'Depth', 'Lower until the dumbbells reach chest level.', 'Comfortable stretch across the chest.', 'Shallow reps', 'Short reps miss the stretch that builds the chest.'),
      p('hips', 'Hips', 'Keep your hips on the bench and feet planted.', 'Stable, grounded base.', 'Hips lifting', 'Lifting the hips arches the back and changes the press.'),
    ],
  ),
  dumbbell_bulgarian_split_squat: g(
    'With your back foot on the bench, lower straight down, then drive up through your front foot.',
    'Drag 360° to check foot distance, knee tracking, torso angle, and depth.',
    [
      m('quads', 'Legs', 'quads', 'Push through the whole front foot to stand.', 'Front thigh and glute work hard.', 'Find your balance before each rep.'),
      p('stance', 'Stance', 'Place your front foot far enough out that your shin stays fairly upright.', 'Weight sits over the front foot.', 'Front foot too close', 'A short stance pushes the knee far forward and lifts the heel.'),
      p('knees', 'Knee', 'Keep your front knee in line with your toes.', 'Knee tracks over the middle toes.', 'Knee caving in', 'A collapsing knee strains the joint and weakens the drive.'),
      p('torso', 'Torso', 'Keep your chest up with a slight forward lean.', 'Hips and shoulders move together.', 'Folding forward', 'Too much lean turns it into a hinge and loads the lower back.'),
      p('depth', 'Depth', 'Lower until your front thigh is about parallel.', 'Deep stretch through the front hip.', 'Shallow reps', 'Stopping high leaves most of the leg untrained.'),
    ],
  ),
  dumbbell_calf_raise: g(
    'Hold dumbbells at your sides, rise high onto the balls of your feet, and lower your heels slowly.',
    'Drag 360° to check centered ankles, full range, straight knees, and a tall torso.',
    [
      m('calves', 'Calves', 'calves', 'Push the step away through the balls of your feet.', 'Calves tighten from heel to knee.', 'Pause at the top of each rep.'),
      p('ankles', 'Ankles', 'Push through the big toe so ankles stay centered.', 'Feet feel balanced.', 'Ankles rolling out', 'Rolling out loads the outer ankle and reduces calf work.'),
      p('range', 'Range', 'Drop your heels low, then rise all the way up.', 'Stretch at the bottom, squeeze at the top.', 'Half reps', 'Short reps miss the stretch and the peak.'),
      p('knees', 'Knees', 'Keep your knees straight but soft.', 'Calves do the lifting.', 'Bending the knees', 'Bent knees let the thighs help push.'),
      p('torso', 'Torso', 'Stand tall with braced abs.', 'Body rises straight up.', 'Leaning or slouching', 'A leaning torso throws off balance and the line of push.'),
    ],
  ),
  dumbbell_chest_supported_row: g(
    'Lie chest-down on the incline bench, row the dumbbells to your hips, and lower to full stretch.',
    'Drag 360° to check chest on the pad, elbow path, range, and relaxed shoulders.',
    [
      m('upper_back', 'Back', 'upper_back', 'Pull your elbows back and squeeze your shoulder blades.', 'Mid-back and lats do the work.', 'The pad lets you focus only on the pull.'),
      p('chest', 'Chest', 'Keep your chest pressed into the pad.', 'Torso stays still.', 'Chest lifting off the pad', 'Lifting off the pad uses the lower back and momentum.'),
      p('elbows', 'Elbows', 'Pull your elbows back at about 45 degrees.', 'Lats and mid-back share the pull.', 'Elbows flaring wide', 'Wide elbows shift the load onto the rear shoulders and traps.'),
      p('range', 'Range', 'Lower to straight arms, then row until elbows pass your torso.', 'Full stretch and full squeeze.', 'Short reps', 'Partial reps skip the strongest contraction.'),
      p('shrug', 'Delts', 'Keep your shoulders away from your ears.', 'Neck stays long.', 'Shrugging up', 'Shrugging turns the row into a trap exercise.'),
    ],
  ),
  dumbbell_curl: g(
    'Keep your elbows by your sides, curl the dumbbells up, and lower them slowly.',
    'Drag 360° to check full range, a tall torso, still elbows, and straight wrists.',
    [
      m('biceps', 'Biceps', 'biceps', 'Curl up smoothly and squeeze at the top.', 'Front of the upper arms work.', 'Lower slower than you lift.'),
      p('range', 'Range', 'Lower to nearly straight arms and curl all the way up.', 'Full stretch, full squeeze.', 'Half reps', 'Short reps skip the hardest part of the curl.'),
      p('spine', 'Spine', 'Stand tall with braced abs.', 'Torso stays still.', 'Leaning back to lift', 'Leaning back swings the weight and strains the lower back.'),
      p('elbows', 'Elbows', 'Keep your elbows close to your ribs.', 'Hinge only at the elbow.', 'Elbows drifting forward', 'Forward elbows let the shoulders do the lifting.'),
      p('wrists', 'Wrists', 'Keep your wrists straight in line with your forearms.', 'Handle sits in your palm.', 'Wrists bending', 'Bent wrists strain the forearm and leak biceps tension.'),
    ],
  ),
  dumbbell_farmers_carry: g(
    'Stand tall with heavy dumbbells at your sides and walk with short, steady steps.',
    'Drag 360° to check an upright torso, set shoulders, and quiet dumbbells.',
    [
      m('forearms', 'Grip', 'forearms', 'Squeeze the handles hard and brace your abs.', 'Grip, core, and upper back all work.', 'Breathe steadily as you walk.'),
      p('lean', 'Lean', 'Stay upright with the load balanced.', 'Body stacked over your feet.', 'Leaning to one side', 'Leaning loads one side of the spine and wastes the core work.'),
      p('shoulders', 'Delts', 'Keep your chest proud and shoulders back.', 'Tall posture.', 'Shoulders rounding forward', 'Rounding lets the weight pull you into a slouch and strains the upper back.'),
      p('shrug', 'Traps', 'Let your shoulders sit down, not hiked up.', 'Neck stays relaxed.', 'Shrugging up', 'Shrugging the whole walk tires the neck and traps early.'),
      p('swing', 'Weights', 'Keep the dumbbells still at your sides.', 'Steady, controlled steps.', 'Dumbbells swinging', 'Swinging weights throw off balance and pull on the shoulders.'),
    ],
  ),
  dumbbell_goblet_squat: g(
    'Hold the dumbbell at your chest, sit down between your knees, and stand up through your whole foot.',
    'Drag 360° to check an upright chest, knee tracking, depth, and planted heels.',
    [
      m('quads', 'Legs', 'quads', 'Push the floor away to stand.', 'Thighs and glutes drive the lift.', 'Keep the dumbbell close to your chest.'),
      p('fold', 'Chest', 'Keep your chest up and the dumbbell close.', 'Torso stays tall.', 'Chest folding forward', 'Collapsing forward loads the lower back and makes balance harder.'),
      p('knees', 'Knees', 'Push your knees out in line with your toes.', 'Knees track over the middle toes.', 'Knees caving in', 'Caving knees strain the joint and weaken the squat.'),
      p('depth', 'Depth', 'Sit down until your thighs are at least parallel.', 'Deep, controlled bottom.', 'Shallow squats', 'Stopping high trains only part of the legs.'),
      p('heels', 'Heels', 'Keep your heels flat on the floor.', 'Weight across the whole foot.', 'Heels lifting', 'Rising onto the toes pushes stress into the knees and costs balance.'),
    ],
  ),
  dumbbell_hammer_curl: g(
    'With palms facing each other, curl the dumbbells up while your elbows stay by your sides.',
    'Drag 360° to check a tall torso, still elbows, full range, and straight wrists.',
    [
      m('biceps', 'Arms', 'biceps', 'Curl with a neutral, thumbs-up grip.', 'Biceps and outer forearms work.', 'Lower under control.'),
      p('spine', 'Spine', 'Stand tall with braced abs.', 'Torso stays still.', 'Leaning back to lift', 'Leaning back uses momentum and strains the lower back.'),
      p('elbows', 'Elbows', 'Keep your elbows close to your ribs.', 'Hinge only at the elbow.', 'Elbows drifting forward', 'Forward elbows let the shoulders take over.'),
      p('range', 'Range', 'Lower to nearly straight arms and curl all the way up.', 'Full stretch, full squeeze.', 'Half reps', 'Short reps skip much of the work.'),
      p('wrists', 'Wrists', 'Keep your wrists straight with thumbs up.', 'Handle stays vertical.', 'Wrists bending', 'Bent wrists strain the forearm and weaken the grip.'),
    ],
  ),
  dumbbell_hip_thrust: g(
    'With your upper back on the bench, drive through your heels and lift your hips until level.',
    'Drag 360° to check heel pressure, foot position, a neutral back, and knee tracking.',
    [
      m('glutes', 'Glutes', 'glutes', 'Squeeze your glutes hard at the top.', 'Glutes lock out the hips.', 'Pause for a second at the top.'),
      p('heels', 'Heels', 'Push through your heels.', 'Weight sits in the back of the foot.', 'Pushing through the toes', 'Pushing through the toes shifts the work to the thighs.'),
      p('feet', 'Feet', 'Place your feet so your shins are vertical at the top.', 'Knees stack over ankles.', 'Feet too far out', 'Feet too far away put more load on the hamstrings than the glutes.'),
      p('spine', 'Spine', 'Tuck your ribs and finish with your hips, not your back.', 'Body forms a flat table.', 'Overarching at the top', 'Arching the back to lift higher strains the lower back.'),
      p('knees', 'Knees', 'Keep your knees in line with your toes.', 'Knees point forward.', 'Knees caving in', 'Caving knees reduce glute work and strain the knees.'),
    ],
  ),
  dumbbell_incline_bench_press: g(
    'On a low incline, lower the dumbbells to your upper chest and press them back up over your shoulders.',
    'Drag 360° to check bench angle, straight wrists, elbow path, and planted heels.',
    [
      m('upper_chest', 'Chest', 'upper_chest', 'Press up and slightly in over your upper chest.', 'Upper chest and front shoulders work.', 'Control each dumbbell on the way down.'),
      p('angle', 'Bench', 'Set the bench to a low incline, about 30 degrees.', 'Upper chest takes the load.', 'Bench too upright', 'A steep bench turns the lift into a shoulder press.'),
      p('wrists', 'Wrists', 'Stack each dumbbell over a straight wrist.', 'Handle rests in the heel of the hand.', 'Wrists bent back', 'Bent wrists strain the joint and leak force.'),
      p('elbows', 'Elbows', 'Keep your elbows about 45 degrees from your body.', 'Chest and triceps share the press.', 'Elbows flared wide', 'Wide elbows put the shoulder in a pinched position.'),
      p('heels', 'Heels', 'Plant both feet flat on the floor.', 'Stable, grounded base.', 'Heels lifting', 'Lifted heels reduce stability under load.'),
    ],
  ),
  dumbbell_lateral_raise: g(
    'Raise the dumbbells out to your sides until they reach shoulder height, then lower slowly.',
    'Drag 360° to check relaxed traps, soft elbows, height, and a still body.',
    [
      m('shoulders', 'Delts', 'shoulders', 'Lead with your elbows as the arms lift out.', 'Burn at the sides of the shoulders.', 'Light weights and slow lowering work best.'),
      p('shrug', 'Traps', 'Keep your shoulders down, away from your ears.', 'Neck stays relaxed.', 'Shrugging up', 'Shrugging lets the traps lift the weight instead of the side shoulders.'),
      p('elbows', 'Elbows', 'Keep a soft, fixed bend in your elbows.', 'Arms move as one unit.', 'Elbows dropping below the hands', 'Low elbows shift the work to the front shoulders.'),
      p('height', 'Height', 'Stop when your arms reach shoulder height.', 'Peak tension at the top.', 'Raising too high', 'Going far above the shoulders hands the work to the traps.'),
      p('swing', 'Body', 'Keep your torso still and upright.', 'Only the arms move.', 'Swinging the body', 'Swinging uses momentum instead of shoulder strength.'),
    ],
  ),
  dumbbell_one_arm_row: g(
    'With one hand and knee on the bench, row the dumbbell toward your hip and lower to a full stretch.',
    'Drag 360° to check square shoulders, a flat back, elbow path, and range.',
    [
      m('lats', 'Lats', 'lats', 'Pull your elbow back toward your hip.', 'Side of the back does the work.', 'Let the shoulder blade reach at the bottom.'),
      p('twist', 'Torso', 'Keep your shoulders and hips square to the floor.', 'Torso stays still.', 'Twisting to lift', 'Rotating the torso uses momentum and takes work off the lats.'),
      p('spine', 'Spine', 'Keep your back flat from hips to head.', 'Long, braced spine.', 'Rounding the back', 'A rounded back loads the spine and weakens the row.'),
      p('elbows', 'Elbow', 'Keep your elbow close to your side.', 'Lats drive the pull.', 'Elbow flaring out', 'A flared elbow shifts work to the rear shoulder and traps.'),
      p('range', 'Range', 'Lower to a straight arm, then row until your elbow passes your torso.', 'Full stretch and full squeeze.', 'Short reps', 'Partial reps miss the stretch and the squeeze.'),
    ],
  ),
  dumbbell_overhead_triceps_extension: g(
    'Hold one dumbbell overhead, lower it behind your head, then straighten your arms.',
    'Drag 360° to check a braced torso, narrow elbows, depth, and head position.',
    [
      m('triceps', 'Triceps', 'triceps', 'Straighten your arms by pushing the dumbbell up.', 'Long stretch through the back of the arms.', 'Lower slowly behind your head.'),
      p('spine', 'Spine', 'Brace your abs and keep your ribs down.', 'Torso stays stacked.', 'Arching the lower back', 'Arching pushes strain into the lower back.'),
      p('elbows', 'Elbows', 'Keep your elbows pointing forward and close to your head.', 'Upper arms stay still.', 'Elbows flaring wide', 'Wide elbows shift strain to the shoulders and elbows.'),
      p('depth', 'Depth', 'Lower until your forearms pass parallel to the floor.', 'Deep triceps stretch.', 'Shallow reps', 'Short reps miss the stretch that makes this lift effective.'),
      p('head', 'Head', 'Keep your head neutral, looking straight ahead.', 'Neck stays long.', 'Head pushed forward', 'Ducking the head strains the neck and cramps the path.'),
    ],
  ),
  dumbbell_reverse_fly: g(
    'Hinge forward with a flat back and raise the dumbbells out wide, squeezing your shoulder blades.',
    'Drag 360° to check a fixed hinge, flat back, soft elbows, and relaxed traps.',
    [
      m('rear_delts', 'Delts', 'rear_delts', 'Sweep your arms out wide to the sides.', 'Backs of the shoulders and upper back work.', 'Light weight, slow reps.'),
      p('swing', 'Hinge', 'Hold your hinge still for the whole set.', 'Only the arms move.', 'Standing up to swing', 'Rising up uses momentum and takes work off the rear shoulders.'),
      p('spine', 'Spine', 'Keep your back flat and braced.', 'Long spine from hips to head.', 'Rounding the back', 'A rounded back strains the spine and weakens the squeeze.'),
      p('elbows', 'Elbows', 'Keep a soft, fixed bend in your elbows.', 'Arms move like wide wings.', 'Bending into a row', 'Bending the elbows turns the fly into a row.'),
      p('shrug', 'Traps', 'Keep your shoulders away from your ears.', 'Neck stays relaxed.', 'Shrugging up', 'Shrugging hands the work to the traps.'),
    ],
  ),
  dumbbell_romanian_deadlift: g(
    'Push your hips back with soft knees, slide the dumbbells down your legs, then stand tall.',
    'Drag 360° to check dumbbell path, a flat back, knee bend, and hips reaching back.',
    [
      m('hamstrings', 'Hams', 'hamstrings', 'Drive your hips forward to stand.', 'Big stretch behind the thighs.', 'Lower only as far as your back stays flat.'),
      p('drift', 'Weights', 'Keep the dumbbells close to your legs.', 'Weights slide down your thighs.', 'Dumbbells drifting forward', 'Weights away from the body pull on the lower back.'),
      p('spine', 'Spine', 'Keep your back flat and braced.', 'Straight line from hips to head.', 'Back rounding', 'Rounding under load stresses the lower back.'),
      p('knees', 'Knees', 'Keep a soft, fixed bend in your knees.', 'Hamstrings carry the stretch.', 'Bending into a squat', 'Deep knee bend turns the hinge into a squat.'),
      p('hips', 'Hips', 'Push your hips straight back.', 'Weight shifts toward your heels.', 'Hips not reaching back', 'Without the hip push the hamstrings never load.'),
    ],
  ),
  dumbbell_shoulder_press: g(
    'Press the dumbbells from shoulder height straight overhead, then lower under control.',
    'Drag 360° to check a braced torso, elbow position, press path, and straight wrists.',
    [
      m('shoulders', 'Delts', 'shoulders', 'Press up until your arms are straight overhead.', 'Shoulders and triceps drive the press.', 'Breathe out as you press.'),
      p('spine', 'Spine', 'Brace your abs and squeeze your glutes.', 'Ribs stay down.', 'Arching the lower back', 'Leaning back turns it into an incline press and loads the lower back.'),
      p('elbows', 'Elbows', 'Keep your elbows slightly in front of your body.', 'Shoulders feel strong, not pinched.', 'Elbows flared straight out', 'Fully flared elbows put the shoulder in a pinched position.'),
      p('path', 'Path', 'Press straight up so the dumbbells finish over your shoulders.', 'Weights stack over the joints.', 'Pressing forward', 'A forward press puts extra strain on the front shoulders.'),
      p('wrists', 'Wrists', 'Stack the dumbbells over straight wrists.', 'Handle rests in the heel of the hand.', 'Wrists bent back', 'Bent wrists strain the joint and leak force.'),
    ],
  ),
  dumbbell_side_bend: g(
    'Hold one dumbbell at your side and bend straight sideways, then pull back up with your obliques.',
    'Drag 360° to check one-sided loading, a pure side bend, still hips, and full range.',
    [
      m('abs', 'Sides', 'abs', 'Bend to the side and pull back up with your side abs.', 'Side of the waist works.', 'Train both sides equally.'),
      p('both', 'Load', 'Hold a dumbbell in one hand only.', 'Load pulls you to one side.', 'Dumbbell in each hand', 'Two dumbbells cancel each other out, so the obliques barely work.'),
      p('twist', 'Twist', 'Bend straight sideways, not forward.', 'Chest stays facing forward.', 'Twisting or leaning forward', 'Twisting shifts the load away from the obliques.'),
      p('hips', 'Hips', 'Keep your hips still over your feet.', 'Movement comes from the waist.', 'Hips shifting sideways', 'Pushing the hips out fakes the bend without training the obliques.'),
      p('range', 'Range', 'Bend until the dumbbell reaches about knee height.', 'Good stretch along the opposite side.', 'Tiny bends', 'Small bends barely work the obliques.'),
    ],
  ),
  dumbbell_wrist_curl: g(
    'Rest your forearm on your thigh and curl the dumbbell up using only your wrist.',
    'Drag 360° to check a supported forearm, full range, posture, and elbow position.',
    [
      m('forearms', 'Forearm', 'forearms', 'Curl the dumbbell up by bending only at the wrist.', 'Inside of the forearm burns.', 'Small, slow reps are normal here.'),
      p('forearm', 'Support', 'Keep your forearm resting on your thigh.', 'Only the hand moves.', 'Forearm lifting', 'Lifting the forearm lets the biceps help.'),
      p('range', 'Range', 'Lower the dumbbell to a stretch, then curl fully up.', 'Full stretch and squeeze.', 'Half reps', 'Partial reps miss most of the forearm work.'),
      p('spine', 'Posture', 'Sit tall with a neutral back.', 'Relaxed shoulders.', 'Hunching over', 'Slouching strains the back during long forearm sets.'),
      p('elbow', 'Elbow', 'Keep your elbow tucked in line with your knee.', 'Forearm stays straight ahead.', 'Elbow flaring out', 'A flared elbow twists the forearm off the thigh.'),
    ],
  ),
  ez_bar_curl: g(
    'Grip the EZ bar on the angled handles, keep your elbows still, and curl through full range.',
    'Drag 360° to check set shoulders, a tall torso, full range, and straight wrists.',
    [
      m('biceps', 'Biceps', 'biceps', 'Curl smoothly and squeeze at the top.', 'Front of the upper arms work.', 'The angled grip is easier on the wrists.'),
      p('shoulders', 'Delts', 'Keep your shoulders back and elbows by your sides.', 'Only the forearms move.', 'Shoulders rolling forward', 'Rolling forward lets the front shoulders lift the bar.'),
      p('spine', 'Spine', 'Stand tall with braced abs.', 'Torso stays still.', 'Leaning back to lift', 'Leaning back swings the bar up and strains the lower back.'),
      p('range', 'Range', 'Lower to nearly straight arms and curl all the way up.', 'Full stretch, full squeeze.', 'Half reps', 'Short reps skip the hardest part of the curl.'),
      p('wrists', 'Wrists', 'Keep your wrists straight in line with your forearms.', 'Bar sits in your palms.', 'Wrists bending', 'Bent wrists strain the forearm and leak tension.'),
    ],
  ),
  floor_back_extension: g(
    'Lie face down and lift your chest a few inches off the floor with a long neck, then lower slowly.',
    'Drag 360° to check neck position, a gentle arch, grounded legs, and relaxed shoulders.',
    [
      m('lower_back', 'Back', 'lower_back', 'Lift your chest by squeezing your back and glutes.', 'Back muscles work gently.', 'Small, controlled lifts are enough.'),
      p('neck', 'Neck', 'Keep your gaze down so your neck stays long.', 'Head moves with your chest.', 'Craning the head up', 'Looking up strains the neck.'),
      p('arch', 'Arch', 'Lift only a few inches with a gentle arch.', 'Smooth, comfortable effort.', 'Arching too high', 'Forcing a big arch crushes the lower back.'),
      p('legs', 'Legs', 'Keep your legs long and on the floor.', 'Glutes lightly squeezed.', 'Legs bending or lifting', 'Moving the legs shifts the work and makes the lift sloppy.'),
      p('shoulders', 'Delts', 'Keep your shoulders down away from your ears.', 'Upper back feels open.', 'Shrugging up', 'Shrugging tenses the neck instead of the back.'),
    ],
  ),
  forearm_plank: g(
    'Hold a straight line from head to heels on your forearms with abs and glutes braced.',
    'Drag 360° to check level hips, elbow position, and a neutral neck.',
    [
      m('abs', 'Core', 'abs', 'Brace your abs and squeeze your glutes.', 'Whole midsection works.', 'Breathe steadily through the hold.'),
      p('sag', 'Sag', 'Keep your hips level with your shoulders.', 'Body forms one straight line.', 'Hips sagging', 'Sagging hips put the strain on the lower back.'),
      p('pike', 'Pike', 'Lower your hips into line if they rise.', 'Abs stay loaded.', 'Hips piking up', 'Raised hips take the work off the core.'),
      p('elbows', 'Elbows', 'Stack your elbows under your shoulders.', 'Shoulders feel supported.', 'Elbows too far forward', 'Elbows out of position load the shoulders unevenly.'),
      p('neck', 'Neck', 'Look at the floor just ahead of your hands.', 'Neck in line with your spine.', 'Head dropping', 'A hanging head strains the neck.'),
    ],
  ),
  glute_bridge: g(
    'Lie on your back, push through your heels, and lift your hips until your body forms a line.',
    'Drag 360° to check a neutral back, foot position, knee tracking, and heel pressure.',
    [
      m('glutes', 'Glutes', 'glutes', 'Squeeze your glutes to lift your hips.', 'Glutes lock out the top.', 'Pause for a second at the top.'),
      p('spine', 'Spine', 'Lift from your hips, not your lower back.', 'Ribs stay down.', 'Overarching at the top', 'Arching higher loads the lower back, not the glutes.'),
      p('feet', 'Feet', 'Place your feet close enough that shins are vertical at the top.', 'Knees stack over ankles.', 'Feet too far out', 'Far feet shift the work to the hamstrings.'),
      p('knees', 'Knees', 'Keep your knees in line with your toes.', 'Knees point forward.', 'Knees caving in', 'Caving knees reduce glute work.'),
      p('heels', 'Heels', 'Push through your heels.', 'Weight in the back of the foot.', 'Lifting onto the toes', 'Pushing through the toes moves the work to the thighs.'),
    ],
  ),
  hanging_leg_raise: g(
    'Hang with active shoulders, raise your straight legs, curl your pelvis up, and lower slowly.',
    'Drag 360° to check a still body, pelvic curl, shoulder position, and straight knees.',
    [
      m('abs', 'Abs', 'abs', 'Lift your legs and curl your hips toward your ribs.', 'Lower abs work hard at the top.', 'Lower slowly to avoid swinging.'),
      p('swing', 'Swing', 'Start each rep from a still hang.', 'Body stays quiet.', 'Swinging', 'Swinging uses momentum instead of the abs.'),
      p('pelvis', 'Pelvis', 'Curl your pelvis up at the top of the raise.', 'Lower abs squeeze.', 'Legs lifting without a curl', 'Lifting only the legs uses the hip flexors and misses the abs.'),
      p('shoulders', 'Delts', 'Pull your shoulders slightly down from your ears.', 'Shoulders feel engaged.', 'Shoulders shrugged', 'Hanging loose strains the shoulders.'),
      p('knees', 'Knees', 'Keep your legs straight.', 'Long lever from hip to heel.', 'Bending the knees', 'Bent knees make it easier and less effective.'),
    ],
  ),
  lat_pulldown: g(
    'Sit tall, pull the bar to your upper chest, then let it rise until your arms are straight.',
    'Drag 360° to check a steady torso, elbow path, full range, and straight wrists.',
    [
      m('lats', 'Lats', 'lats', 'Drive your elbows down toward your hips.', 'Wide back muscles pull the bar.', 'Control the bar on the way up.'),
      p('torso', 'Torso', 'Lean back only slightly and keep it still.', 'Lats do the pulling.', 'Leaning way back', 'A big lean turns it into a row and uses momentum.'),
      p('elbows', 'Elbows', 'Pull your elbows down toward your sides.', 'Elbows point to the floor.', 'Elbows flaring behind the body', 'Flared elbows strain the shoulders and shorten the pull.'),
      p('range', 'Range', 'Pull to your upper chest and return to straight arms.', 'Full stretch and squeeze.', 'Half reps', 'Partial reps skip the stretch at the top.'),
      p('wrists', 'Wrists', 'Keep your wrists straight in line with your forearms.', 'Hands act like hooks.', 'Wrists bending', 'Bent wrists overwork the forearms and weaken the grip.'),
    ],
  ),
  leg_extension: g(
    'Sit back against the pad and straighten your knees, then lower the pad slowly.',
    'Drag 360° to check full range, hips on the seat, knee alignment, and ankle position.',
    [
      m('quads', 'Quads', 'quads', 'Straighten your legs by squeezing your thighs.', 'Front of the thighs burns.', 'Pause at the top.'),
      p('range', 'Range', 'Lift until your legs are straight and lower under control.', 'Full squeeze at the top.', 'Half reps', 'Partial reps miss the strongest quad squeeze.'),
      p('hips', 'Hips', 'Keep your hips and back against the seat.', 'Hold the handles for support.', 'Hips lifting', 'Lifting off the seat uses momentum and other muscles.'),
      p('knees', 'Knees', 'Line your knees up with the machine pivot.', 'Smooth movement at the knee.', 'Knees out of line', 'Poor alignment puts uneven stress on the knee.'),
      p('ankles', 'Ankles', 'Keep your feet relaxed and flexed toward you.', 'Pad sits on the lower shin.', 'Toes pointed', 'Pointing the toes shifts the pad and makes the lift less stable.'),
    ],
  ),
  leg_press: g(
    'Lower the sled until your knees reach about 90 degrees, then press back up through your whole foot.',
    'Drag 360° to check hips on the pad, knee tracking, depth, and planted heels.',
    [
      m('quads', 'Legs', 'quads', 'Press the platform away through your whole foot.', 'Thighs and glutes drive the sled.', 'Do not fully lock your knees at the top.'),
      p('hips', 'Hips', 'Keep your hips and lower back on the pad.', 'Back stays supported.', 'Hips lifting off the pad', 'Lifting the hips rounds the lower back under load.'),
      p('knees', 'Knees', 'Keep your knees in line with your toes.', 'Knees track over the middle toes.', 'Knees caving in', 'Caving knees strain the joint.'),
      p('depth', 'Depth', 'Lower until your knees reach about 90 degrees.', 'Deep, controlled stretch.', 'Shallow reps', 'Short reps train only a small part of the range.'),
      p('heels', 'Heels', 'Keep your heels flat on the platform.', 'Weight across the whole foot.', 'Heels lifting', 'Lifted heels push stress into the knees.'),
    ],
  ),
  lying_leg_raise: g(
    'Lie flat, press your lower back down, raise your legs, and lower them slowly without touching down.',
    'Drag 360° to check a flat lower back, straight knees, bottom control, and full range.',
    [
      m('abs', 'Abs', 'abs', 'Lift your legs with your abs while your back stays down.', 'Lower abs work hard.', 'Hands by your sides for balance.'),
      p('back', 'Back', 'Keep your lower back pressed into the mat.', 'Abs hold the pelvis down.', 'Lower back arching', 'An arched back strains the spine as the legs lower.'),
      p('knees', 'Knees', 'Keep your legs straight.', 'Long lever from hip to heel.', 'Bending the knees', 'Bent knees make the raise easier and less effective.'),
      p('bottom', 'Bottom', 'Stop just above the floor before the next rep.', 'Constant tension in the abs.', 'Dropping legs to the floor', 'Resting on the floor releases the abs between reps.'),
      p('range', 'Range', 'Raise your legs until they point to the ceiling.', 'Full squeeze at the top.', 'Half reps', 'Short reps miss the hardest part of the lift.'),
    ],
  ),
  machine_chest_press: g(
    'Sit tall against the pad, press the handles forward until your arms are straight, and return slowly.',
    'Drag 360° to check shoulder position, elbow angle, full range, and back on the pad.',
    [
      m('chest', 'Chest', 'chest', 'Press the handles forward and slightly together.', 'Chest drives the press.', 'Set the seat so handles line up with mid-chest.'),
      p('shoulders', 'Delts', 'Keep your shoulders down and back against the pad.', 'Chest stays open.', 'Shoulders shrugging forward', 'Rounded shoulders shift the work to the front shoulders.'),
      p('elbows', 'Elbows', 'Keep your elbows slightly below shoulder height.', 'Chest and triceps share the load.', 'Elbows flared high', 'High elbows pinch the shoulder joint.'),
      p('range', 'Range', 'Let the handles come back to a chest stretch, then press fully.', 'Full stretch and squeeze.', 'Short reps', 'Partial reps skip the stretch that builds the chest.'),
      p('spine', 'Back', 'Keep your back flat against the pad.', 'Body stays still.', 'Arching off the pad', 'Arching off the pad uses the back and reduces chest work.'),
    ],
  ),
  machine_shoulder_press: g(
    'Sit tall against the pad and press the handles overhead, then lower to shoulder height.',
    'Drag 360° to check back on the pad, elbow path, full range, and straight wrists.',
    [
      m('shoulders', 'Delts', 'shoulders', 'Press up until your arms are nearly straight.', 'Shoulders and triceps drive the press.', 'Breathe out as you press.'),
      p('spine', 'Back', 'Keep your back flat against the pad.', 'Ribs stay down.', 'Arching away from the pad', 'Arching loads the lower back and turns it into a chest press.'),
      p('elbows', 'Elbows', 'Keep your elbows slightly in front of your body.', 'Shoulders feel strong.', 'Elbows flared straight out', 'Fully flared elbows pinch the shoulder.'),
      p('range', 'Range', 'Lower the handles to about shoulder height before pressing.', 'Full stretch and press.', 'Half reps', 'Short reps miss the bottom, where the shoulders work hardest.'),
      p('wrists', 'Wrists', 'Keep your wrists straight under the handles.', 'Handles rest in the heel of your hands.', 'Wrists bent back', 'Bent wrists strain the joint and leak force.'),
    ],
  ),
  pec_deck_fly: g(
    'Sit tall with soft elbows and bring the handles together in front of your chest, then open slowly.',
    'Drag 360° to check shoulder position, elbow bend, range, and back on the pad.',
    [
      m('chest', 'Chest', 'chest', 'Squeeze the handles together with your chest.', 'Chest pulls the arms across.', 'Pause where the handles meet.'),
      p('shoulders', 'Delts', 'Keep your shoulders down and back against the pad.', 'Chest stays open.', 'Shoulders rolling forward', 'Rounded shoulders take tension off the chest.'),
      p('elbows', 'Elbows', 'Keep a soft, fixed bend in your elbows.', 'Arms move like a wide hug.', 'Elbows dropping or bending', 'Changing the elbow bend turns the fly into a press.'),
      p('range', 'Range', 'Open until your hands are about in line with your chest.', 'Stretch without strain.', 'Overstretching back', 'Pulling the arms far behind the body strains the front of the shoulder.'),
      p('spine', 'Back', 'Keep your back against the pad.', 'Torso stays still.', 'Leaning off the pad', 'Leaning forward uses bodyweight instead of the chest.'),
    ],
  ),
  pike_push_up: g(
    'With hips high in a pike, lower your head forward of your hands, then press back up.',
    'Drag 360° to check hip height, head path, elbow angle, and depth.',
    [
      m('shoulders', 'Delts', 'shoulders', 'Press the floor away to drive your hips back up.', 'Shoulders and triceps do the work.', 'Raise your feet later to make it harder.'),
      p('pike', 'Hips', 'Keep your hips high over your shoulders.', 'Body forms an upside-down V.', 'Hips dropping', 'Lower hips turn it into a regular push-up and take work off the shoulders.'),
      p('headpath', 'Head', 'Lower your head to a spot a little in front of your hands.', 'Head and hands form a triangle.', 'Head dropping straight down', 'Straight down crowds the shoulders and limits the press.'),
      p('elbows', 'Elbows', 'Keep your elbows angled back, not flared.', 'Triceps help steady the press.', 'Elbows flaring wide', 'Wide elbows put more strain on the shoulders.'),
      p('depth', 'Depth', 'Lower until your head nearly touches the floor.', 'Full stretch through the shoulders.', 'Shallow reps', 'Short reps barely load the shoulders.'),
    ],
  ),
  prone_y_raise: g(
    'Lie face down and lift your arms into a Y with thumbs up, squeezing your upper back.',
    'Drag 360° to check a neutral neck, a true Y angle, relaxed traps, and a small arch.',
    [
      m('upper_back', 'Back', 'upper_back', 'Lift your arms by pulling your shoulder blades down and back.', 'Lower traps and upper back work.', 'Small lifts are enough.'),
      p('neck', 'Neck', 'Keep your forehead near the mat and neck long.', 'Head stays neutral.', 'Craning the head up', 'Lifting the head strains the neck.'),
      p('angle', 'Angle', 'Hold your arms in a Y, about 45 degrees from your head.', 'Thumbs point up.', 'Arms out in a T', 'A T shape shifts the work to different muscles and misses the lower traps.'),
      p('shrug', 'Traps', 'Keep your shoulders away from your ears.', 'Shoulder blades slide down.', 'Shrugging up', 'Shrugging uses the upper traps instead of the target muscles.'),
      p('arch', 'Arch', 'Keep your chest low and your back calm.', 'Only the arms lift.', 'Arching the back', 'Lifting the chest high uses the lower back instead of the upper back.'),
    ],
  ),
  pull_up: g(
    'Hang with palms facing away, pull your chest toward the bar, and lower to straight arms.',
    'Drag 360° to check full range, a still body, set shoulders, and grip width.',
    [
      m('lats', 'Lats', 'lats', 'Drive your elbows down toward your hips.', 'Wide back muscles lift you.', 'Lower slowly for full control.'),
      p('range', 'Range', 'Pull until your chin clears the bar, then lower to straight arms.', 'Full hang to full squeeze.', 'Half reps', 'Partial reps skip the hardest part of the pull-up.'),
      p('kip', 'Body', 'Brace your abs and keep your legs still.', 'Body hangs in one line.', 'Kipping', 'Swinging uses momentum instead of your back.'),
      p('shoulders', 'Delts', 'Set your shoulders down before you pull.', 'Shoulder blades slide down.', 'Shoulders shrugged up', 'Shrugged shoulders load the neck and take work from the lats.'),
      p('grip', 'Grip', 'Grip a little wider than shoulder width.', 'Strong, comfortable pull.', 'Grip too wide', 'A very wide grip shortens the range and strains the shoulders.'),
    ],
  ),
  push_up: g(
    'Hold a straight body, lower your chest to just above the floor, then push back up.',
    'Drag 360° to check level hips, depth, elbow angle, and a neutral neck.',
    [
      m('chest', 'Chest', 'chest', 'Push the floor away until your arms are straight.', 'Chest and triceps share the push.', 'Drop to your knees to make it easier.'),
      p('hips', 'Hips', 'Keep your hips in line with your shoulders and heels.', 'Abs and glutes braced.', 'Hips sagging', 'Sagging hips put strain on the lower back.'),
      p('depth', 'Depth', 'Lower until your chest is just above the floor.', 'Full stretch across the chest.', 'Shallow reps', 'Short reps miss most of the work.'),
      p('elbows', 'Elbows', 'Keep your elbows about 45 degrees from your body.', 'Arms form an arrow shape.', 'Elbows flared wide', 'Wide elbows put the shoulders under more strain.'),
      p('neck', 'Neck', 'Keep your head in line with your body.', 'Look just ahead of your hands.', 'Head dropping', 'A dropping head strains the neck and hides short reps.'),
    ],
  ),
  reverse_pec_deck_fly: g(
    'Sit facing the pad and sweep the handles back with soft elbows, squeezing your upper back.',
    'Drag 360° to check relaxed shoulders, elbow bend, chest on the pad, and straight wrists.',
    [
      m('upper_back', 'Delts', 'upper_back', 'Sweep your arms back and out.', 'Backs of the shoulders and upper back work.', 'Slow, controlled reps.'),
      p('shoulders', 'Traps', 'Keep your shoulders down, away from your ears.', 'Neck stays relaxed.', 'Shrugging up', 'Shrugging uses the traps instead of the rear shoulders.'),
      p('elbows', 'Elbows', 'Keep a soft, fixed bend in your elbows.', 'Arms move like wings.', 'Bending into a row', 'Bending the elbows turns it into a row.'),
      p('spine', 'Chest', 'Keep your chest against the pad.', 'Torso stays still.', 'Leaning back off the pad', 'Leaning back uses bodyweight to move the handles.'),
      p('wrists', 'Wrists', 'Keep your wrists straight.', 'Hands just hold the handles.', 'Wrists bending', 'Bent wrists leak tension and strain the forearm.'),
    ],
  ),
  seated_leg_curl: g(
    'Sit with the thigh pad snug, curl your heels down and back, then let the pad rise slowly.',
    'Drag 360° to check hips on the seat, full range, posture, and ankle position.',
    [
      m('hamstrings', 'Hams', 'hamstrings', 'Pull your heels down and under the seat.', 'Back of the thighs works hard.', 'Pause at the bottom of each curl.'),
      p('hips', 'Hips', 'Keep your hips back in the seat.', 'Thigh pad holds you down.', 'Hips lifting', 'Lifting off the seat uses momentum and other muscles.'),
      p('range', 'Range', 'Curl as far as you can, then return to nearly straight legs.', 'Full stretch and squeeze.', 'Half reps', 'Partial reps miss much of the hamstring work.'),
      p('torso', 'Torso', 'Sit tall against the back pad.', 'Upper body stays still.', 'Hunching forward', 'Hunching forward rocks the body instead of using the hamstrings.'),
      p('ankles', 'Ankles', 'Keep your feet flexed toward you.', 'Pad sits just above the heels.', 'Toes pointed', 'Pointed toes let the calves help and reduce hamstring work.'),
    ],
  ),
  single_leg_glute_bridge: g(
    'With one foot planted and the other leg lifted, drive through your heel and raise your hips level.',
    'Drag 360° to check level hips, a neutral back, the free leg, and heel pressure.',
    [
      m('glutes', 'Glutes', 'glutes', 'Squeeze the working glute to lift your hips.', 'One glute works hard.', 'Train both sides equally.'),
      p('pelvis', 'Pelvis', 'Keep both hips level as you lift.', 'Pelvis stays square.', 'Hip dropping on one side', 'A dropping hip shifts work away from the glute.'),
      p('spine', 'Spine', 'Lift from your hips, not your lower back.', 'Ribs stay down.', 'Overarching at the top', 'Arching loads the lower back instead of the glute.'),
      p('leg', 'Leg', 'Keep the free knee pulled in or leg still.', 'Free leg stays quiet.', 'Free leg swinging', 'Swinging the free leg uses momentum to lift.'),
      p('heels', 'Heel', 'Push through the heel of the working foot.', 'Weight in the back of the foot.', 'Pushing through the toes', 'Toe pressure moves work to the thigh.'),
    ],
  ),
  smith_machine_squat: g(
    'Set your feet slightly forward, sit down under the bar, and drive up through your whole foot.',
    'Drag 360° to check knee tracking, depth, a neutral back, and planted heels.',
    [
      m('quads', 'Legs', 'quads', 'Push the floor away to stand.', 'Thighs and glutes drive the bar.', 'Rotate the hooks only when fully standing.'),
      p('knees', 'Knees', 'Keep your knees in line with your toes.', 'Knees track over the middle toes.', 'Knees caving in', 'Caving knees strain the joint and weaken the squat.'),
      p('depth', 'Depth', 'Lower until your thighs are about parallel.', 'Deep, controlled bottom.', 'Shallow squats', 'Short reps train only a small part of the legs.'),
      p('spine', 'Spine', 'Keep your back flat and chest up.', 'Braced, tall torso.', 'Back rounding', 'Rounding under the bar loads the lower back.'),
      p('heels', 'Heels', 'Keep your heels flat on the floor.', 'Weight across the whole foot.', 'Heels lifting', 'Lifted heels push stress into the knees.'),
    ],
  ),
  standing_calf_raise: g(
    'Stand under the pads, rise high onto the balls of your feet, and lower your heels slowly.',
    'Drag 360° to check full range, straight knees, a tall torso, and centered ankles.',
    [
      m('calves', 'Calves', 'calves', 'Push the platform away through the balls of your feet.', 'Calves tighten from heel to knee.', 'Pause at the top of each rep.'),
      p('range', 'Range', 'Drop your heels low, then rise all the way up.', 'Stretch at the bottom, squeeze at the top.', 'Half reps', 'Short reps miss the stretch and the peak.'),
      p('knees', 'Knees', 'Keep your knees straight but soft.', 'Calves do the lifting.', 'Bending the knees', 'Bent knees let the thighs help push.'),
      p('spine', 'Spine', 'Stand tall under the pads.', 'Body rises straight up.', 'Leaning or arching', 'A leaning torso throws the load out of line.'),
      p('ankles', 'Ankles', 'Push through the big toe so ankles stay centered.', 'Feet feel balanced.', 'Ankles rolling out', 'Rolling out loads the outer ankle and reduces calf work.'),
    ],
  ),
}
