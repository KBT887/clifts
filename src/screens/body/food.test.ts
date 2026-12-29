import { expect, test } from 'vitest'
import { estimate, foods, plate } from './food'

test('adult maintenance equations use cm and kg, with a 20/50/30 split', () => {
  expect(estimate('female', 0, 30, 165, 65)).toEqual({ kcal: 2080, protein: 104, carbs: 260, fat: 69 })
  expect(estimate('male', 2, 35, 180, 80)?.kcal).toBe(3072)
  expect(estimate('male', 3, 18, 180, 80)).toBeNull()
  expect(estimate('female', 2, 24, 160, NaN)).toBeNull()
  expect(estimate('', -1, 31, 170, 68)).toBeNull()
})

test('meal totals use the selected foods, rounding after portion changes', () => {
  const meal = [foods[0][2], foods[1][0], foods[2][0]]
  expect(plate(meal, [1, 2, 1])).toEqual({ kcal: 448, protein: 29, carbs: 57, fat: 13 })
  expect(plate(meal, [1.5, 1, .5])).toEqual({ kcal: 413, protein: 36, carbs: 32, fat: 18 })
})
