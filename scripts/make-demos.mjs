import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildFormGuideData } from './form-guide-copy.mjs'

export const DEFAULT_SOURCE_DIR = 'D:\\Claude\\clifts-demos\\seedance\\out_skin'
export const DEFAULT_FORM_GUIDES_DIR = 'D:\\Claude\\clifts-bench-3d\\renders\\round3'
export const DEFAULT_FACTORY_DIR = 'D:\\Claude\\clifts-3d-factory'
const DEFAULT_BENCH_RETIMED_DIR = join(DEFAULT_FACTORY_DIR, 'lifts', 'bench_press_retimed', 'renders')
export const DENY_LIFTS = new Set()
export const RETRY_CLIP_BYTES = 145 * 1024
export const MAX_CLIP_BYTES = 150 * 1024

const FILE_RE = /^([a-z0-9_]+)\.(theo|tess)\.seedance\.mp4$/
const STAMP_FILE = '.stamp.json'
const FORM_GUIDE_STAMP_FILE = '.form-guides-stamp.json'

const FORM_GUIDE_SPECS = [
  {
    liftId: 'barbell_bench_press',
    sourceDir: DEFAULT_FORM_GUIDES_DIR,
    assets: [
      { slot: 'stage', kind: 'video', fileName: '20-rep-loop.mp4', sourceDir: DEFAULT_BENCH_RETIMED_DIR, vf: 'crop=1080:810:0:262,pad=1248:810:0:0:color=black,scale=800:520:flags=lanczos', crfs: [24, 25, 26, 27, 28, 29, 30, 31, 32], maxBytes: MAX_CLIP_BYTES, posterQuality: 84 },
      { slot: 'rep', kind: 'video', fileName: '20-rep-loop.mp4', sourceDir: DEFAULT_BENCH_RETIMED_DIR, vf: 'crop=800:800:224:268,scale=768:768:flags=lanczos', crfs: [24, 26], maxBytes: null, posterQuality: 84 },
      { slot: 'orbit', kind: 'video', fileName: '21-orbit.mp4', sourceDir: DEFAULT_BENCH_RETIMED_DIR, vf: 'crop=1080:810:0:312,scale=800:600:flags=lanczos', crfs: [25, 27], maxBytes: null, posterQuality: 84 },
      { slot: 'chest', kind: 'image', fileName: '03-top.png', vf: 'crop=1080:1080:0:120,scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'wrists_ok', kind: 'image', fileName: '10-wrists-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'wrists_err', kind: 'image', fileName: '11-wrists-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'elbows_ok', kind: 'image', fileName: '12-elbows-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'elbows_err', kind: 'image', fileName: '13-elbows-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'hips_ok', kind: 'image', fileName: '14-hips-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'hips_err', kind: 'image', fileName: '15-hips-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'heels_ok', kind: 'image', fileName: '16-heels-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'heels_err', kind: 'image', fileName: '17-heels-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
    ],
  },
  {
    liftId: 'barbell_close_grip_bench_press',
    sourceDir: join(DEFAULT_FACTORY_DIR, 'lifts', 'close_grip_bench', 'renders'),
    assets: [
      { slot: 'stage', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=1080:810:0:266,pad=1248:810:0:0:color=black,scale=800:520:flags=lanczos', crfs: [24, 25, 26, 27, 28, 29, 30, 31, 32], maxBytes: MAX_CLIP_BYTES, posterQuality: 84 },
      { slot: 'rep', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=816:816:222:262,scale=768:768:flags=lanczos', crfs: [24, 26], maxBytes: null, posterQuality: 84 },
      { slot: 'orbit', kind: 'video', fileName: '21-orbit.mp4', vf: 'crop=1080:810:0:310,scale=800:600:flags=lanczos', crfs: [25, 27], maxBytes: null, posterQuality: 84 },
      { slot: 'triceps', kind: 'image', fileName: '03-triceps.png', vf: 'crop=1080:1080:0:120,scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'wrists_ok', kind: 'image', fileName: '10-wrists-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'wrists_err', kind: 'image', fileName: '11-wrists-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'elbows_ok', kind: 'image', fileName: '12-elbows-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'elbows_err', kind: 'image', fileName: '13-elbows-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'hips_ok', kind: 'image', fileName: '14-hips-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'hips_err', kind: 'image', fileName: '15-hips-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'heels_ok', kind: 'image', fileName: '16-heels-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'heels_err', kind: 'image', fileName: '17-heels-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
    ],
  },
  {
    liftId: 'barbell_incline_bench_press',
    sourceDir: join(DEFAULT_FACTORY_DIR, 'lifts', 'incline_bench', 'renders'),
    assets: [
      { slot: 'stage', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=1080:840:0:274,pad=1292:840:0:0:color=black,scale=800:520:flags=lanczos', crfs: [24, 25, 26, 27, 28, 29, 30, 31, 32], maxBytes: MAX_CLIP_BYTES, posterQuality: 84 },
      { slot: 'rep', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=840:840:214:274,scale=768:768:flags=lanczos', crfs: [24, 26], maxBytes: null, posterQuality: 84 },
      { slot: 'orbit', kind: 'video', fileName: '21-orbit.mp4', vf: 'crop=1080:810:0:364,scale=800:600:flags=lanczos', crfs: [25, 27], maxBytes: null, posterQuality: 84 },
      { slot: 'upper_chest', kind: 'image', fileName: '03-upper-chest.png', vf: 'crop=1080:1080:0:112,scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'angle_ok', kind: 'image', fileName: '10-angle-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'angle_err', kind: 'image', fileName: '11-angle-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'wrists_ok', kind: 'image', fileName: '12-wrists-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'wrists_err', kind: 'image', fileName: '13-wrists-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'elbows_ok', kind: 'image', fileName: '14-elbows-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'elbows_err', kind: 'image', fileName: '15-elbows-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'heels_ok', kind: 'image', fileName: '16-heels-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'heels_err', kind: 'image', fileName: '17-heels-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
    ],
  },
  {
    liftId: 'barbell_bent_over_row',
    sourceDir: join(DEFAULT_FACTORY_DIR, 'lifts', 'bent_over_row', 'renders'),
    assets: [
      { slot: 'stage', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=1040:676:20:382,scale=800:520:flags=lanczos', crfs: [24, 25, 26, 27, 28, 29, 30, 31, 32], maxBytes: MAX_CLIP_BYTES, posterQuality: 84 },
      { slot: 'rep', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=704:704:206:380,scale=768:768:flags=lanczos', crfs: [24, 26], maxBytes: null, posterQuality: 84 },
      { slot: 'orbit', kind: 'video', fileName: '21-orbit.mp4', vf: 'crop=1080:810:0:340,scale=800:600:flags=lanczos', crfs: [25, 27], maxBytes: null, posterQuality: 84 },
      { slot: 'upper_back', kind: 'image', fileName: '03-upper-back.png', vf: 'crop=1080:1080:0:220,scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'torso_ok', kind: 'image', fileName: '10-torso-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'torso_err', kind: 'image', fileName: '11-torso-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'spine_ok', kind: 'image', fileName: '12-spine-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'spine_err', kind: 'image', fileName: '13-spine-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'elbows_ok', kind: 'image', fileName: '14-elbows-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'elbows_err', kind: 'image', fileName: '15-elbows-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'wrists_ok', kind: 'image', fileName: '16-wrists-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'wrists_err', kind: 'image', fileName: '17-wrists-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
    ],
  },
  {
    liftId: 'barbell_back_squat',
    sourceDir: join(DEFAULT_FACTORY_DIR, 'lifts', 'back_squat', 'renders'),
    assets: [
      { slot: 'stage', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=1080:860:0:216,pad=1324:860:122:0:color=black,scale=800:520:flags=lanczos', crfs: [24, 25, 26, 27, 28, 29, 30, 31, 32], maxBytes: MAX_CLIP_BYTES, posterQuality: 84 },
      { slot: 'rep', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=880:880:100:206,scale=768:768:flags=lanczos', crfs: [24, 26], maxBytes: null, posterQuality: 84 },
      { slot: 'orbit', kind: 'video', fileName: '21-orbit.mp4', vf: 'crop=1080:1064:0:140,pad=1418:1064:169:0:color=black,scale=800:600:flags=lanczos', crfs: [25, 27], maxBytes: null, posterQuality: 84 },
      { slot: 'quads', kind: 'image', fileName: '03-quads.png', vf: 'crop=1080:1080:0:0,scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'depth_ok', kind: 'image', fileName: '10-depth-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'depth_err', kind: 'image', fileName: '11-depth-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'knees_ok', kind: 'image', fileName: '12-knees-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'knees_err', kind: 'image', fileName: '13-knees-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'spine_ok', kind: 'image', fileName: '14-spine-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'spine_err', kind: 'image', fileName: '15-spine-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'heels_ok', kind: 'image', fileName: '16-heels-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'heels_err', kind: 'image', fileName: '17-heels-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
    ],
  },
  {
    liftId: 'barbell_deadlift',
    sourceDir: join(DEFAULT_FACTORY_DIR, 'lifts', 'deadlift', 'renders'),
    assets: [
      { slot: 'stage', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=1080:768:0:310,pad=1182:768:51:0:color=black,scale=800:520:flags=lanczos', crfs: [24, 25, 26, 27, 28, 29, 30, 31, 32], maxBytes: MAX_CLIP_BYTES, posterQuality: 84 },
      { slot: 'rep', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=768:768:166:310,scale=768:768:flags=lanczos', crfs: [24, 26], maxBytes: null, posterQuality: 84 },
      { slot: 'orbit', kind: 'video', fileName: '21-orbit.mp4', vf: 'crop=1080:810:0:328,scale=800:600:flags=lanczos', crfs: [25, 27], maxBytes: null, posterQuality: 84 },
      { slot: 'posterior', kind: 'image', fileName: '03-posterior.png', vf: 'crop=1080:1080:0:120,scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'spine_ok', kind: 'image', fileName: '10-spine-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'spine_err', kind: 'image', fileName: '11-spine-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'bar_ok', kind: 'image', fileName: '12-bar-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'bar_err', kind: 'image', fileName: '13-bar-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'hips_ok', kind: 'image', fileName: '14-hips-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'hips_err', kind: 'image', fileName: '15-hips-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'lockout_ok', kind: 'image', fileName: '16-lockout-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'lockout_err', kind: 'image', fileName: '17-lockout-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
    ],
  },
  {
    liftId: 'barbell_romanian_deadlift',
    sourceDir: join(DEFAULT_FACTORY_DIR, 'lifts', 'romanian_deadlift', 'renders'),
    assets: [
      { slot: 'stage', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=1046:680:17:308,scale=800:520:flags=lanczos', crfs: [24, 25, 26, 27, 28, 29, 30, 31, 32], maxBytes: MAX_CLIP_BYTES, posterQuality: 84 },
      { slot: 'rep', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=720:720:188:288,scale=768:768:flags=lanczos', crfs: [24, 26], maxBytes: null, posterQuality: 84 },
      { slot: 'orbit', kind: 'video', fileName: '21-orbit.mp4', vf: 'crop=1080:810:0:354,scale=800:600:flags=lanczos', crfs: [25, 27], maxBytes: null, posterQuality: 84 },
      { slot: 'hamstrings', kind: 'image', fileName: '03-hamstrings.png', vf: 'crop=1080:1080:0:160,scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'knees_ok', kind: 'image', fileName: '10-knees-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'knees_err', kind: 'image', fileName: '11-knees-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'spine_ok', kind: 'image', fileName: '12-spine-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'spine_err', kind: 'image', fileName: '13-spine-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'bar_ok', kind: 'image', fileName: '14-bar-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'bar_err', kind: 'image', fileName: '15-bar-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'hips_ok', kind: 'image', fileName: '16-hips-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'hips_err', kind: 'image', fileName: '17-hips-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
    ],
  },
  {
    liftId: 'barbell_overhead_press',
    sourceDir: join(DEFAULT_FACTORY_DIR, 'lifts', 'overhead_press', 'renders'),
    assets: [
      { slot: 'stage', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=1008:656:50:360,scale=800:520:flags=lanczos', crfs: [24, 25, 26, 27, 28, 29, 30, 31, 32], maxBytes: MAX_CLIP_BYTES, posterQuality: 84 },
      { slot: 'rep', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=680:680:216:348,scale=768:768:flags=lanczos', crfs: [24, 26], maxBytes: null, posterQuality: 84 },
      { slot: 'orbit', kind: 'video', fileName: '21-orbit.mp4', vf: 'crop=1080:832:0:302,pad=1110:832:15:0:color=black,scale=800:600:flags=lanczos', crfs: [25, 27], maxBytes: null, posterQuality: 84 },
      { slot: 'shoulders', kind: 'image', fileName: '03-shoulders.png', vf: 'crop=1080:1080:0:170,scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'spine_ok', kind: 'image', fileName: '10-spine-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'spine_err', kind: 'image', fileName: '11-spine-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'elbows_ok', kind: 'image', fileName: '12-elbows-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'elbows_err', kind: 'image', fileName: '13-elbows-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'bar_ok', kind: 'image', fileName: '14-bar-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'bar_err', kind: 'image', fileName: '15-bar-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'wrists_ok', kind: 'image', fileName: '16-wrists-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'wrists_err', kind: 'image', fileName: '17-wrists-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
    ],
  },
  {
    liftId: 'barbell_front_squat',
    sourceDir: join(DEFAULT_FACTORY_DIR, 'lifts', 'front_squat', 'renders'),
    assets: [
      { slot: 'stage', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=1080:840:0:220,pad=1292:840:106:0:color=black,scale=800:520:flags=lanczos', crfs: [24, 25, 26, 27, 28, 29, 30, 31, 32], maxBytes: MAX_CLIP_BYTES, posterQuality: 84 },
      { slot: 'rep', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=880:880:72:200,scale=768:768:flags=lanczos', crfs: [24, 26], maxBytes: null, posterQuality: 84 },
      { slot: 'orbit', kind: 'video', fileName: '21-orbit.mp4', vf: 'crop=1080:1064:0:140,pad=1418:1064:169:0:color=black,scale=800:600:flags=lanczos', crfs: [25, 27], maxBytes: null, posterQuality: 84 },
      { slot: 'quads', kind: 'image', fileName: '03-quads.png', vf: 'crop=1080:1080:0:0,scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'elbows_ok', kind: 'image', fileName: '10-elbows-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'elbows_err', kind: 'image', fileName: '11-elbows-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'depth_ok', kind: 'image', fileName: '12-depth-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'depth_err', kind: 'image', fileName: '13-depth-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'knees_ok', kind: 'image', fileName: '14-knees-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'knees_err', kind: 'image', fileName: '15-knees-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'heels_ok', kind: 'image', fileName: '16-heels-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'heels_err', kind: 'image', fileName: '17-heels-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
    ],
  },
  {
    liftId: 'barbell_hip_thrust',
    sourceDir: join(DEFAULT_FACTORY_DIR, 'lifts', 'hip_thrust', 'renders'),
    assets: [
      { slot: 'stage', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=1080:702:0:302,scale=800:520:flags=lanczos', crfs: [24, 25, 26, 27, 28, 29, 30, 31, 32], maxBytes: MAX_CLIP_BYTES, posterQuality: 84 },
      { slot: 'rep', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=1080:1080:0:112,scale=768:768:flags=lanczos', crfs: [24, 26], maxBytes: null, posterQuality: 84 },
      { slot: 'orbit', kind: 'video', fileName: '21-orbit.mp4', vf: 'crop=1080:810:0:340,scale=800:600:flags=lanczos', crfs: [25, 27], maxBytes: null, posterQuality: 84 },
      { slot: 'glutes', kind: 'image', fileName: '03-glutes.png', vf: 'crop=1080:1080:0:210,scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'spine_ok', kind: 'image', fileName: '10-spine-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'spine_err', kind: 'image', fileName: '11-spine-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'feet_ok', kind: 'image', fileName: '12-feet-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'feet_err', kind: 'image', fileName: '13-feet-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'knees_ok', kind: 'image', fileName: '14-knees-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'knees_err', kind: 'image', fileName: '15-knees-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'heels_ok', kind: 'image', fileName: '16-heels-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'heels_err', kind: 'image', fileName: '17-heels-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
    ],
  },
  {
    liftId: 'barbell_curl',
    sourceDir: join(DEFAULT_FACTORY_DIR, 'lifts', 'barbell_curl', 'renders'),
    assets: [
      { slot: 'stage', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=1080:702:0:376,scale=800:520:flags=lanczos', crfs: [24, 25, 26, 27, 28, 29, 30, 31, 32], maxBytes: MAX_CLIP_BYTES, posterQuality: 84 },
      { slot: 'rep', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=740:740:160:324,scale=768:768:flags=lanczos', crfs: [24, 26], maxBytes: null, posterQuality: 84 },
      { slot: 'orbit', kind: 'video', fileName: '21-orbit.mp4', vf: 'crop=1080:810:0:296,scale=800:600:flags=lanczos', crfs: [25, 27], maxBytes: null, posterQuality: 84 },
      { slot: 'biceps', kind: 'image', fileName: '03-biceps.png', vf: 'crop=1080:1080:0:180,scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'spine_ok', kind: 'image', fileName: '10-spine-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'spine_err', kind: 'image', fileName: '11-spine-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'elbows_ok', kind: 'image', fileName: '12-elbows-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'elbows_err', kind: 'image', fileName: '13-elbows-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'range_ok', kind: 'image', fileName: '14-range-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'range_err', kind: 'image', fileName: '15-range-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'wrists_ok', kind: 'image', fileName: '16-wrists-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'wrists_err', kind: 'image', fileName: '17-wrists-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
    ],
  },
  {
    liftId: 'barbell_underhand_row',
    sourceDir: join(DEFAULT_FACTORY_DIR, 'lifts', 'underhand_row', 'renders'),
    assets: [
      { slot: 'stage', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=1010:656:16:380,scale=800:520:flags=lanczos', crfs: [24, 25, 26, 27, 28, 29, 30, 31, 32], maxBytes: MAX_CLIP_BYTES, posterQuality: 84 },
      { slot: 'rep', kind: 'video', fileName: '20-rep-loop.mp4', vf: 'crop=680:680:192:356,scale=768:768:flags=lanczos', crfs: [24, 26], maxBytes: null, posterQuality: 84 },
      { slot: 'orbit', kind: 'video', fileName: '21-orbit.mp4', vf: 'crop=1080:810:0:282,scale=800:600:flags=lanczos', crfs: [25, 27], maxBytes: null, posterQuality: 84 },
      { slot: 'lats', kind: 'image', fileName: '03-lats.png', vf: 'crop=1080:1080:0:160,scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'torso_ok', kind: 'image', fileName: '10-torso-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'torso_err', kind: 'image', fileName: '11-torso-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'spine_ok', kind: 'image', fileName: '12-spine-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'spine_err', kind: 'image', fileName: '13-spine-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'elbows_ok', kind: 'image', fileName: '14-elbows-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'elbows_err', kind: 'image', fileName: '15-elbows-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'wrists_ok', kind: 'image', fileName: '16-wrists-correct.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
      { slot: 'wrists_err', kind: 'image', fileName: '17-wrists-mistake.png', vf: 'scale=768:768:flags=lanczos', quality: 86 },
    ],
  },
]

// Wave 2 + Wave 3 factory lifts: crops were measured from each render's subject bounds (scripts/form-guide-specs-wave23.json).
const WAVE23_SPECS = JSON.parse(readFileSync(fileURLToPath(new URL('./form-guide-specs-wave23.json', import.meta.url)), 'utf8'))

/** `10-hips-correct` -> `hips_ok`, `11-hips-mistake` -> `hips_err`, `03-chest-triceps` -> `chest_triceps`. */
export function factoryStillSlot(name) {
  const base = name.replace(/^\d+-/, '').replace(/-/g, '_')
  if (base.endsWith('_correct')) return `${base.slice(0, -'_correct'.length)}_ok`
  if (base.endsWith('_mistake')) return `${base.slice(0, -'_mistake'.length)}_err`
  return base
}

function wave23Spec(liftId, e) {
  return {
    liftId,
    sourceDir: join(DEFAULT_FACTORY_DIR, 'lifts', e.slug, 'renders'),
    assets: [
      { slot: 'stage', kind: 'video', fileName: '20-rep-loop.mp4', vf: e.stage, crfs: [24, 25, 26, 27, 28, 29, 30, 31, 32], maxBytes: MAX_CLIP_BYTES, posterQuality: 84 },
      { slot: 'rep', kind: 'video', fileName: '20-rep-loop.mp4', vf: e.rep, crfs: [24, 26], maxBytes: null, posterQuality: 84 },
      { slot: 'orbit', kind: 'video', fileName: '21-orbit.mp4', vf: e.orbit, crfs: [25, 27], maxBytes: null, posterQuality: 84 },
      { slot: factoryStillSlot(e.muscle), kind: 'image', fileName: `${e.muscle}.png`, vf: e.muscleVf, quality: 86 },
      ...e.pairs.map((n) => ({ slot: factoryStillSlot(n), kind: 'image', fileName: `${n}.png`, vf: 'scale=768:768:flags=lanczos', quality: 86 })),
    ],
  }
}

for (const [liftId, e] of Object.entries(WAVE23_SPECS)) FORM_GUIDE_SPECS.push(wave23Spec(liftId, e))

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

/** Parses `<liftId>.<coach>.seedance.mp4`; returns null for helper files such as `_lineup.mp4`. */
export function parseDemoFilename(name) {
  const m = FILE_RE.exec(name)
  if (!m) return null
  return { liftId: m[1], coach: m[2] }
}

/** Verifies `<liftId>.<coach>.check.json` exists in sourceDir or sibling `../out/` and has `pass === true`. */
export function hasPassingCheck(sourceDir, liftId, coach) {
  const name = `${liftId}.${coach}.check.json`
  const direct = join(sourceDir, name)
  if (existsSync(direct)) return readJson(direct)?.pass === true
  const sibling = resolve(sourceDir, '..', 'out', name)
  if (existsSync(sibling)) return readJson(sibling)?.pass === true
  return false
}

/** Pure planner over a source directory: valid filename, not denied, and passing check.json. */
export function planSeedanceDemos(sourceDir, { denyLifts = DENY_LIFTS } = {}) {
  if (!sourceDir || !existsSync(sourceDir)) return []
  const byLift = new Map()
  for (const fileName of readdirSync(sourceDir).sort()) {
    const parsed = parseDemoFilename(fileName)
    if (!parsed) continue
    if (denyLifts.has(parsed.liftId)) continue
    if (!hasPassingCheck(sourceDir, parsed.liftId, parsed.coach)) continue
    if (!byLift.has(parsed.liftId)) {
      byLift.set(parsed.liftId, {
        liftId: parsed.liftId,
        coach: parsed.coach,
        fileName,
        inputPath: join(sourceDir, fileName),
      })
    }
  }
  return [...byLift.values()].sort((a, b) => (a.liftId < b.liftId ? -1 : 1))
}

export function hasFfmpeg(ffmpegBin = 'ffmpeg') {
  const res = spawnSync(ffmpegBin, ['-version'], { stdio: 'ignore' })
  return res.status === 0
}

function runFfmpeg(ffmpegBin, args) {
  const res = spawnSync(ffmpegBin, args, { encoding: 'utf8' })
  if (res.status !== 0) {
    throw new Error(`ffmpeg failed (${res.status}): ${res.stderr?.trim() || 'unknown error'}`)
  }
}

/** Encodes a single clip to 960x540 H.264 MP4 (native fps, < 150 KB) + frame-0 WebP poster with 8-char sha256 hash. */
export function encodeClipToDir(inputPath, outDir, liftId, { ffmpegBin = 'ffmpeg' } = {}) {
  const tmpMp4 = join(outDir, `.tmp-${liftId}.mp4`)
  const tmpWebp = join(outDir, `.tmp-${liftId}.webp`)
  try {
    const encodeMp4 = (crf) =>
      runFfmpeg(ffmpegBin, [
        '-y',
        '-v',
        'error',
        '-i',
        inputPath,
        '-vf',
        'scale=960:540',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        String(crf),
        '-preset',
        'slow',
        '-movflags',
        '+faststart',
        '-an',
        tmpMp4,
      ])

    encodeMp4(26)
    let mp4Bytes = statSync(tmpMp4).size
    if (mp4Bytes > RETRY_CLIP_BYTES) {
      encodeMp4(27)
      mp4Bytes = statSync(tmpMp4).size
    }
    if (mp4Bytes >= MAX_CLIP_BYTES) {
      encodeMp4(28)
      mp4Bytes = statSync(tmpMp4).size
    }
    if (mp4Bytes >= MAX_CLIP_BYTES) {
      throw new Error(`Encoded clip ${liftId} is ${mp4Bytes} bytes (cap ${MAX_CLIP_BYTES})`)
    }

    runFfmpeg(ffmpegBin, ['-y', '-v', 'error', '-i', tmpMp4, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '82', tmpWebp])

    const hash = createHash('sha256').update(readFileSync(tmpMp4)).digest('hex').slice(0, 8)
    const finalMp4 = join(outDir, `${liftId}.${hash}.mp4`)
    const finalWebp = join(outDir, `${liftId}.${hash}.webp`)
    renameSync(tmpMp4, finalMp4)
    renameSync(tmpWebp, finalWebp)
    return { hash, mp4Bytes }
  } finally {
    rmSync(tmpMp4, { force: true })
    rmSync(tmpWebp, { force: true })
  }
}

/**
 * Encodes approved Seedance form clips into git-ignored `public/demos/<liftId>.<hash>.{mp4,webp}`
 * and returns the build-time manifest `{ [liftId]: { coach, hash } }`.
 * Missing source folder or missing ffmpeg returns `{}` cleanly so builds still succeed.
 */
/** Rebuilds the build-time manifest from `.stamp.json` for clips already present in outDir. */
function manifestFromStamp(outDir) {
  const stamp = readJson(join(outDir, STAMP_FILE)) ?? {}
  const manifest = {}
  for (const entry of Object.values(stamp)) {
    if (!entry?.liftId || typeof entry.hash !== 'string') continue
    if (!existsSync(join(outDir, `${entry.liftId}.${entry.hash}.mp4`))) continue
    if (!existsSync(join(outDir, `${entry.liftId}.${entry.hash}.webp`))) continue
    manifest[entry.liftId] = { coach: entry.coach, hash: entry.hash }
  }
  return manifest
}

export function syncDemos(root, options = {}) {
  const sourceDir = options.sourceDir ?? process.env.CLIFTS_DEMOS_DIR ?? DEFAULT_SOURCE_DIR
  const ffmpegBin = options.ffmpegBin ?? 'ffmpeg'
  const encode = options.encode ?? encodeClipToDir
  const outDir = join(root, 'public', 'demos')
  const stampPath = join(outDir, STAMP_FILE)

  // No source folder on this machine (e.g. any machine other than the Windows box that holds the Seedance
  // clips): keep whatever is already in public/demos and rebuild the manifest from its stamp. Never wipe.
  if (!sourceDir || !existsSync(sourceDir)) return manifestFromStamp(outDir)

  const plan = planSeedanceDemos(sourceDir)
  if (plan.length === 0) {
    if (existsSync(outDir)) {
      for (const name of readdirSync(outDir)) {
        if (name === FORM_GUIDE_STAMP_FILE || name.startsWith('fg_')) continue
        rmSync(join(outDir, name), { recursive: true, force: true })
      }
    }
    return {}
  }

  const prevStamp = readJson(stampPath) ?? {}
  const items = plan.map((item) => {
    const st = statSync(item.inputPath)
    const cached = prevStamp[item.fileName]
    const cacheValid =
      cached &&
      cached.liftId === item.liftId &&
      cached.coach === item.coach &&
      typeof cached.hash === 'string' &&
      cached.size === st.size &&
      cached.mtimeMs === st.mtimeMs &&
      existsSync(join(outDir, `${item.liftId}.${cached.hash}.mp4`)) &&
      existsSync(join(outDir, `${item.liftId}.${cached.hash}.webp`)) &&
      statSync(join(outDir, `${item.liftId}.${cached.hash}.mp4`)).size < MAX_CLIP_BYTES
    return { ...item, size: st.size, mtimeMs: st.mtimeMs, cachedHash: cacheValid ? cached.hash : null }
  })

  const needsEncode = items.some((i) => !i.cachedHash)
  if (needsEncode && !options.encode && !hasFfmpeg(ffmpegBin)) {
    // ffmpeg missing: skip encoding but keep existing encoded demos rather than deleting them.
    return manifestFromStamp(outDir)
  }

  mkdirSync(outDir, { recursive: true })
  const manifest = {}
  const nextStamp = {}
  const wanted = new Set([STAMP_FILE])

  for (const item of items) {
    const hash = item.cachedHash ?? encode(item.inputPath, outDir, item.liftId, { ffmpegBin }).hash
    manifest[item.liftId] = { coach: item.coach, hash }
    nextStamp[item.fileName] = {
      liftId: item.liftId,
      coach: item.coach,
      hash,
      size: item.size,
      mtimeMs: item.mtimeMs,
    }
    wanted.add(`${item.liftId}.${hash}.mp4`)
    wanted.add(`${item.liftId}.${hash}.webp`)
  }

  for (const name of readdirSync(outDir)) {
    if (name === FORM_GUIDE_STAMP_FILE || name.startsWith('fg_')) continue
    if (!wanted.has(name)) rmSync(join(outDir, name), { recursive: true, force: true })
  }
  writeFileSync(stampPath, JSON.stringify(nextStamp, null, 2))
  return manifest
}

function formGuideManifestFromStamp(outDir) {
  const stamp = readJson(join(outDir, FORM_GUIDE_STAMP_FILE)) ?? {}
  const manifest = {}
  for (const entry of Object.values(stamp)) {
    if (!entry?.liftId || !entry?.slot || typeof entry.hash !== 'string') continue
    const base = `fg_${entry.liftId}_${entry.slot}.${entry.hash}`
    if (entry.kind === 'video') {
      if (!existsSync(join(outDir, `${base}.mp4`))) continue
      if (!existsSync(join(outDir, `${base}.webp`))) continue
    } else if (!existsSync(join(outDir, `${base}.webp`))) {
      continue
    }
    manifest[entry.liftId] ??= {}
    manifest[entry.liftId][entry.slot] = entry.hash
  }
  return manifest
}

function encodeFormGuideAsset(inputPath, outDir, liftId, asset, { ffmpegBin = 'ffmpeg' } = {}) {
  const prefix = `fg_${liftId}_${asset.slot}`
  if (asset.kind === 'image') {
    const tmpWebp = join(outDir, `.tmp-${prefix}.webp`)
    try {
      runFfmpeg(ffmpegBin, ['-y', '-v', 'error', '-i', inputPath, '-vf', asset.vf, '-c:v', 'libwebp', '-quality', String(asset.quality ?? 86), tmpWebp])
      const hash = createHash('sha256').update(readFileSync(tmpWebp)).digest('hex').slice(0, 8)
      renameSync(tmpWebp, join(outDir, `${prefix}.${hash}.webp`))
      return { hash, bytes: statSync(join(outDir, `${prefix}.${hash}.webp`)).size }
    } finally {
      rmSync(tmpWebp, { force: true })
    }
  }
  const tmpMp4 = join(outDir, `.tmp-${prefix}.mp4`)
  const tmpWebp = join(outDir, `.tmp-${prefix}.webp`)
  try {
    let mp4Bytes = 0
    for (const crf of asset.crfs) {
      runFfmpeg(ffmpegBin, [
        '-y',
        '-v',
        'error',
        '-i',
        inputPath,
        '-vf',
        asset.vf,
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        String(crf),
        '-preset',
        'slow',
        '-movflags',
        '+faststart',
        '-an',
        tmpMp4,
      ])
      mp4Bytes = statSync(tmpMp4).size
      if (!asset.maxBytes || mp4Bytes < asset.maxBytes) break
    }
    if (asset.maxBytes && mp4Bytes >= asset.maxBytes) {
      throw new Error(`Encoded form guide clip ${prefix} is ${mp4Bytes} bytes (cap ${asset.maxBytes})`)
    }
    runFfmpeg(ffmpegBin, ['-y', '-v', 'error', '-i', tmpMp4, '-frames:v', '1', '-c:v', 'libwebp', '-quality', String(asset.posterQuality ?? 84), tmpWebp])
    const hash = createHash('sha256').update(readFileSync(tmpMp4)).digest('hex').slice(0, 8)
    renameSync(tmpMp4, join(outDir, `${prefix}.${hash}.mp4`))
    renameSync(tmpWebp, join(outDir, `${prefix}.${hash}.webp`))
    return { hash, bytes: mp4Bytes }
  } finally {
    rmSync(tmpMp4, { force: true })
    rmSync(tmpWebp, { force: true })
  }
}

/**
 * Encodes approved 3D Form Guide assets into flat hashed files `public/demos/fg_<liftId>_<slot>.<hash>.{mp4,webp}`
 * matching functions/demos/[file].ts DEMO_FILE_RE. Keeps existing files if sourceDir or ffmpeg is missing.
 */
export function syncFormGuides(root, options = {}) {
  const defaultSourceDir = options.sourceDir ?? process.env.CLIFTS_FORM_GUIDES_DIR ?? DEFAULT_FORM_GUIDES_DIR
  const ffmpegBin = options.ffmpegBin ?? 'ffmpeg'
  const encodeAsset = options.encodeAsset ?? encodeFormGuideAsset
  const specs = options.specs ?? FORM_GUIDE_SPECS
  const outDir = join(root, 'public', 'demos')
  const stampPath = join(outDir, FORM_GUIDE_STAMP_FILE)

  const prevStamp = readJson(stampPath) ?? {}
  const readyItems = []
  const preservedLiftIds = new Set()

  for (const spec of specs) {
    const specBaseDir = spec.sourceDir ?? defaultSourceDir
    const specDir = spec.subDir && specBaseDir ? join(specBaseDir, spec.subDir) : specBaseDir
    const assetDir = (a) => a.sourceDir ?? specDir
    if (spec.assets.some((a) => !assetDir(a) || !existsSync(join(assetDir(a), a.fileName)))) {
      preservedLiftIds.add(spec.liftId)
      continue
    }
    for (const asset of spec.assets) {
      const inputPath = join(assetDir(asset), asset.fileName)
      const st = statSync(inputPath)
      const key = `${spec.liftId}:${asset.slot}`
      const cached = prevStamp[key]
      const base = cached && typeof cached.hash === 'string' ? `fg_${spec.liftId}_${asset.slot}.${cached.hash}` : null
      const filesOk =
        base &&
        (asset.kind === 'video'
          ? existsSync(join(outDir, `${base}.mp4`)) &&
            existsSync(join(outDir, `${base}.webp`)) &&
            (!asset.maxBytes || statSync(join(outDir, `${base}.mp4`)).size < asset.maxBytes)
          : existsSync(join(outDir, `${base}.webp`)))
      const cacheValid = cached && cached.liftId === spec.liftId && cached.slot === asset.slot && cached.kind === asset.kind && cached.vf === asset.vf && cached.size === st.size && cached.mtimeMs === st.mtimeMs && filesOk
      readyItems.push({ liftId: spec.liftId, asset, key, inputPath, size: st.size, mtimeMs: st.mtimeMs, cachedHash: cacheValid ? cached.hash : null })
    }
  }

  if (readyItems.length === 0) return formGuideManifestFromStamp(outDir)

  const needsEncode = readyItems.some((i) => !i.cachedHash)
  if (needsEncode && !options.encodeAsset && !hasFfmpeg(ffmpegBin)) {
    return formGuideManifestFromStamp(outDir)
  }

  mkdirSync(outDir, { recursive: true })
  const manifest = {}
  const nextStamp = {}
  const wantedFg = new Set()

  // Keep valid cached entries for lifts whose source folder is missing or incomplete on this machine.
  for (const [key, entry] of Object.entries(prevStamp)) {
    if (!entry?.liftId || !preservedLiftIds.has(entry.liftId)) continue
    if (!entry.slot || typeof entry.hash !== 'string') continue
    const base = `fg_${entry.liftId}_${entry.slot}.${entry.hash}`
    const ok =
      entry.kind === 'video'
        ? existsSync(join(outDir, `${base}.mp4`)) && existsSync(join(outDir, `${base}.webp`))
        : existsSync(join(outDir, `${base}.webp`))
    if (!ok) continue
    manifest[entry.liftId] ??= {}
    manifest[entry.liftId][entry.slot] = entry.hash
    nextStamp[key] = entry
    if (entry.kind === 'video') {
      wantedFg.add(`${base}.mp4`)
      wantedFg.add(`${base}.webp`)
    } else {
      wantedFg.add(`${base}.webp`)
    }
  }

  for (const item of readyItems) {
    const hash = item.cachedHash ?? encodeAsset(item.inputPath, outDir, item.liftId, item.asset, { ffmpegBin }).hash
    manifest[item.liftId] ??= {}
    manifest[item.liftId][item.asset.slot] = hash
    nextStamp[item.key] = {
      liftId: item.liftId,
      slot: item.asset.slot,
      kind: item.asset.kind,
      vf: item.asset.vf,
      fileName: item.asset.fileName,
      hash,
      size: item.size,
      mtimeMs: item.mtimeMs,
    }
    const base = `fg_${item.liftId}_${item.asset.slot}.${hash}`
    if (item.asset.kind === 'video') {
      wantedFg.add(`${base}.mp4`)
      wantedFg.add(`${base}.webp`)
    } else {
      wantedFg.add(`${base}.webp`)
    }
  }

  for (const name of readdirSync(outDir)) {
    if (name.startsWith('fg_') && !wantedFg.has(name)) rmSync(join(outDir, name), { force: true })
  }
  writeFileSync(stampPath, JSON.stringify(nextStamp, null, 2))
  return manifest
}

/**
 * Emits per-lift runtime-cached Form Guide JSONs into git-ignored `public/form-guides/` plus one
 * hashed URL manifest for Cache Storage pruning. Returns compact `<stageHash>.<jsonHash>` map.
 */
export function syncFormGuideMeta(root, slotsByLift) {
  const outDir = join(root, 'public', 'form-guides')
  const entries = Object.entries(slotsByLift ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  if (entries.length === 0) {
    if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true })
    return { compact: {}, urlsFile: '' }
  }
  mkdirSync(outDir, { recursive: true })
  const compact = {}
  const allUrls = []
  const wanted = new Set()

  for (const [liftId, slots] of entries) {
    if (!slots || typeof slots !== 'object') continue
    const data = buildFormGuideData(liftId, slots)
    if (!data || !slots.stage) continue
    const jsonText = JSON.stringify(data)
    const jsonHash = createHash('sha256').update(jsonText).digest('hex').slice(0, 8)
    const fileName = `${liftId}.${jsonHash}.json`
    writeFileSync(join(outDir, fileName), jsonText, 'utf8')
    wanted.add(fileName)
    compact[liftId] = `${slots.stage}.${jsonHash}`
    for (const [slot, hash] of Object.entries(slots)) {
      const base = `/demos/fg_${liftId}_${slot}.${hash}`
      if (slot === 'stage' || slot === 'rep' || slot === 'orbit') allUrls.push(`${base}.mp4`)
      allUrls.push(`${base}.webp`)
    }
  }

  let urlsFile = ''
  if (allUrls.length > 0) {
    allUrls.sort()
    const urlsText = JSON.stringify(allUrls)
    const urlsHash = createHash('sha256').update(urlsText).digest('hex').slice(0, 8)
    const urlsName = `urls.${urlsHash}.json`
    writeFileSync(join(outDir, urlsName), urlsText, 'utf8')
    wanted.add(urlsName)
    urlsFile = `/form-guides/${urlsName}`
  }

  for (const name of readdirSync(outDir)) {
    if (!wanted.has(name)) rmSync(join(outDir, name), { force: true })
  }
  return { compact, urlsFile }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sourceFlag = process.argv.indexOf('--source')
  const sourceArg = sourceFlag !== -1 ? process.argv[sourceFlag + 1] : undefined
  const requested = sourceArg ?? process.env.CLIFTS_DEMOS_DIR ?? DEFAULT_SOURCE_DIR
  const manifest = syncDemos(process.cwd(), sourceArg ? { sourceDir: resolve(sourceArg) } : {})
  const ids = Object.keys(manifest)
  if (!requested || !existsSync(requested)) {
    console.log(`Lift demos: source dir not found (${requested || 'unset'}) — skipped, kept ${ids.length} existing clip(s)`)
  } else {
    console.log(`Lift demos: ${ids.length} clips (${ids.length ? ids.join(', ') : 'none'})`)
  }
}
