import type { CoachSex } from '../lib/coach'

export interface CoachKitItem {
  title: string
  colour: string
  url: string
}

export interface CoachKit {
  id: string
  kitNumber: number
  sex: CoachSex
  name: string
  items: readonly CoachKitItem[]
}

/** Apparel partner credit shown next to every external "View kit" link (zero tracking parameters). */
export const APPAREL_PARTNER = {
  brand: 'Gym Buddies Athleisure',
  url: 'https://gymbuddies.online/',
} as const

// Note: product titles avoid uncleared third-party names while keeping clean, tracking-free product URLs.
export const MALE_COACH_KITS: readonly CoachKit[] = [
  {
    id: 'm-kit1',
    kitNumber: 1,
    sex: 'male',
    name: 'Flex Muscle Tank & Red Shorts',
    items: [
      { title: 'Flex Athletic Muscle Tank Top', colour: 'Black', url: 'https://gymbuddies.online/flex-athletic-muscle-tank-top' },
      { title: "Men's Athletic Shorts", colour: 'Red', url: 'https://gymbuddies.online/mens-athletic-shorts' },
    ],
  },
  {
    id: 'm-kit2',
    kitNumber: 2,
    sex: 'male',
    name: 'Black Compression Strength Kit',
    items: [
      { title: 'Athletic Compression T-Shirt', colour: 'Black', url: 'https://gymbuddies.online/' },
      { title: "Men's Athletic Shorts", colour: 'Black', url: 'https://gymbuddies.online/mens-athletic-shorts' },
    ],
  },
  {
    id: 'm-kit3',
    kitNumber: 3,
    sex: 'male',
    name: 'Vector Track Kit',
    items: [
      { title: 'The Vector Athletic Compression Shirt', colour: 'Black / Green', url: 'https://gymbuddies.online/the-vector-athletic-compression-shirt' },
      { title: 'Steeze Athletic Shorts', colour: 'Ash Grey', url: 'https://gymbuddies.online/steeze-athletic-shorts' },
      { title: "Men's Compression Leggings", colour: 'Black', url: 'https://gymbuddies.online/mens-compression-leggings' },
    ],
  },
  {
    id: 'm-kit4',
    kitNumber: 4,
    sex: 'male',
    name: 'Off-Court Warmup Kit',
    items: [
      { title: "Men's Full-Zip Hoodie", colour: 'Grey', url: 'https://gymbuddies.online/mens-full-zip-hoodie' },
      { title: 'Sovereign Tee', colour: 'Blue', url: 'https://gymbuddies.online/sovereign-tee' },
      { title: "Men's Athletic Shorts", colour: 'Black', url: 'https://gymbuddies.online/mens-athletic-shorts' },
    ],
  },
  {
    id: 'm-kit5',
    kitNumber: 5,
    sex: 'male',
    name: 'Camo Heavy Session Kit',
    items: [
      { title: "Men's Camouflage Graphic T-Shirt", colour: 'Black', url: 'https://gymbuddies.online/mens-camouflage-graphic-t-shirt' },
      { title: "Men's Athletic Shorts", colour: 'Black', url: 'https://gymbuddies.online/mens-athletic-shorts' },
    ],
  },
  {
    id: 'm-kit6',
    kitNumber: 6,
    sex: 'male',
    name: 'White Compression Kit',
    items: [
      { title: 'Athletic Compression T-Shirt', colour: 'White', url: 'https://gymbuddies.online/' },
      { title: 'Steeze Athletic Shorts', colour: 'Ash Grey', url: 'https://gymbuddies.online/steeze-athletic-shorts' },
    ],
  },
  {
    id: 'm-kit7',
    kitNumber: 7,
    sex: 'male',
    name: 'Sage Cipher Quarter-Zip Kit',
    items: [
      { title: 'The Cipher Quarter-Zip Athletic Top', colour: 'Green', url: 'https://gymbuddies.online/the-cipher-quarter-zip-athletic-top' },
      { title: "Men's Athletic Shorts", colour: 'Black', url: 'https://gymbuddies.online/mens-athletic-shorts' },
    ],
  },
  {
    id: 'm-kit8',
    kitNumber: 8,
    sex: 'male',
    name: 'Grey Flex Tank & White Shorts',
    items: [
      { title: 'Flex Athletic Muscle Tank Top', colour: 'Grey', url: 'https://gymbuddies.online/flex-athletic-muscle-tank-top' },
      { title: "Men's Athletic Shorts", colour: 'White', url: 'https://gymbuddies.online/mens-athletic-shorts' },
    ],
  },
]

export const FEMALE_COACH_KITS: readonly CoachKit[] = [
  {
    id: 'f-kit1',
    kitNumber: 1,
    sex: 'female',
    name: 'Prive Activewear Set (Black)',
    items: [{ title: 'Prive Activewear Set', colour: 'Black', url: 'https://gymbuddies.online/prive-activewear-set' }],
  },
  {
    id: 'f-kit2',
    kitNumber: 2,
    sex: 'female',
    name: 'Vela Long Sleeve Crop Set (Navy)',
    items: [{ title: 'Vela Long Sleeve Crop Set', colour: 'Navy', url: 'https://gymbuddies.online/vela-long-sleeve-crop-set' }],
  },
  {
    id: 'f-kit3',
    kitNumber: 3,
    sex: 'female',
    name: 'Seamless Zip-Up Fitness Set (Teal)',
    items: [{ title: 'Seamless Zip-Up Fitness Set', colour: 'Green', url: 'https://gymbuddies.online/seamless-zip-up-fitness-set' }],
  },
  {
    id: 'f-kit4',
    kitNumber: 4,
    sex: 'female',
    name: 'Elite Athletic Set (Blush Pink)',
    items: [{ title: 'Elite Athletic Set', colour: 'Pink', url: 'https://gymbuddies.online/seamless-athletic-set' }],
  },
  {
    id: 'f-kit5',
    kitNumber: 5,
    sex: 'female',
    name: 'Run Kit (Sage Crop + Mesh Leggings)',
    items: [
      { title: 'Fitted Crop Tee', colour: 'Green', url: 'https://gymbuddies.online/fitted-crop-tee' },
      { title: 'High-Waisted Mesh Leggings', colour: 'Black', url: 'https://gymbuddies.online/high-waisted-mesh-leggings' },
    ],
  },
  {
    id: 'f-kit6',
    kitNumber: 6,
    sex: 'female',
    name: 'Prive Activewear Set (Crimson)',
    items: [{ title: 'Prive Activewear Set', colour: 'Red', url: 'https://gymbuddies.online/prive-activewear-set' }],
  },
]

export function getCoachKit(sex: CoachSex, kitNumber: number): CoachKit {
  const list = sex === 'male' ? MALE_COACH_KITS : FEMALE_COACH_KITS
  return list[(kitNumber - 1) % list.length] ?? list[0]
}
