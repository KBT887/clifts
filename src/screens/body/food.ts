// Health Canada, Dietary Reference Intakes, adults 19+ (links in Nutrition).
export const activity = ['Inactive', 'Low active', 'Active', 'Very active']
const coefficients = {
  female: [[584.90, 5.72, 11.71], [575.77, 6.60, 12.14], [710.25, 6.54, 12.34], [511.83, 9.07, 12.56]],
  male: [[753.07, 6.50, 14.10], [581.47, 8.30, 14.94], [1004.82, 6.52, 15.91], [-517.88, 15.61, 19.11]],
}

export function estimate(sex: string, level: number, age: number, cm: number, kg: number) {
  if ((sex !== 'female' && sex !== 'male') || !coefficients[sex][level] ||
      !Number.isInteger(age) || age < 19 || age > 110 || !(cm >= 100 && cm <= 250 && kg >= 30 && kg <= 300)) return null
  const [base, height, weight] = coefficients[sex][level]
  const kcal = Math.round(base - (sex === 'female' ? 7.01 : 10.83) * age + height * cm + weight * kg)
  return { kcal, protein: Math.round(kcal * .20 / 4), carbs: Math.round(kcal * .50 / 4), fat: Math.round(kcal * .30 / 9) }
}

// Health Canada, Nutrient Value of Some Common Foods, 2008. Trace fat rounds to zero.
type Food = readonly [name: string, grams: number, kcal: number, protein: number, carbs: number, fat: number]
export const foods: Food[][] = [
  [['Roast chicken breast', 75, 119, 25, 0, 2], ['Baked Atlantic salmon', 75, 155, 17, 0, 9],
    ['Firm tofu', 150, 189, 21, 3, 11], ['Boiled lentils', 146, 170, 13, 29, 1]],
  [['Brown rice', 103, 115, 3, 24, 1], ['Quinoa', 73, 70, 2, 13, 1], ['Baked sweet potato', 57, 51, 1, 12, 0]],
  [['Boiled broccoli', 82, 29, 2, 6, 0], ['Avocado', 101, 161, 2, 9, 15]],
]

export function plate(items: Food[], portions: number[]) {
  const sum = (index: 2 | 3 | 4 | 5) => Math.round(items.reduce((n, food, i) => n + food[index] * portions[i], 0))
  return { kcal: sum(2), protein: sum(3), carbs: sum(4), fat: sum(5) }
}
