import { cloudProject } from './phase3/demo.js'
import { execute, split } from './run.js'
import * as engine from './engine.js'
import * as scorer from './score.js'

// The upload and scope pages always work with the current project.
export function isPreviewStep(step, hasTender, hasRun) {
  return (step === 1 && !hasTender) || (step >= 3 && step <= 6 && !hasRun)
}

// Only synthetic inputs and local rules. Never pass the open project or a save callback.
async function buildPreview() {
  const first = cloudProject(1).audit2
  const second = cloudProject(2).audit2
  const original = await execute(first, { engine, scorer })
  second.runs.push(original)
  const revised = await execute(second, { engine, scorer })
  return { tender: split(first.docs).tender, runs: [original, revised] }
}

let pending
export function loadPreview() {
  pending ??= buildPreview().catch((error) => {
    pending = undefined
    throw error
  })
  return pending
}
