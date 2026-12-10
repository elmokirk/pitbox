export function countClicks(testInfo) {
  const steps = []
  return async (locator, label) => {
    await locator.click()
    steps.push(label)
    testInfo.annotations.push({ type: 'journey-click', description: steps.join(' → ') })
    console.log(`Clicks ${steps.length}: ${steps.join(' → ')}`)
  }
}
