# Muscle guide
Read [the asset notes](../../THIRD_PARTY_NOTICES.md), public/gym-guide and src/data/muscles.ts.
Connect src/screens/Body.tsx to src/screens/body/MuscleGuide.tsx, guidePose.ts and model.ts.
Use src/screens/body/guide.ts and src/screens/LiftLibrary.tsx for discovery and tracking.
Use src/lib/guidePlan.ts, src/screens/Onboarding.tsx and src/db/routines.ts for optional substitutions and saves.
Use src/screens/Planner.tsx and src/screens/planner/weeklyPlan.ts for scheduled exports.
Check training and meal assumptions in src/screens/body/TrainingPrep.tsx, training.ts, Nutrition.tsx and food.ts.
Use src/components/LiftForm.tsx for optional saves and vite.config.ts for offline caching.
Check the model labels against the exercise groups before [verification](../02_guide_checks/CONTEXT.md).
