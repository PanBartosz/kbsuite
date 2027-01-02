export type Operation = {
  method: string
  path: string
  id: string
  summary: string
  effect: 'read' | 'write' | 'send' | 'delete'
  replay?: boolean
}
export const operations: Operation[] = []
function add(
  method: string,
  path: string,
  id: string,
  summary: string,
  effect: Operation['effect'] = method === 'GET' ? 'read' : method === 'DELETE' ? 'delete' : 'write',
  replay = false
) {
  operations.push({ method, path: '/api/v1/' + path, id, summary, effect, replay })
}
add('GET', 'me', 'getIdentity', 'Identify this token and discover its operations')
for (const [path, name] of [
  ['workouts', 'Workout'],
  ['planned-workouts', 'PlannedWorkout'],
  ['completed-workouts', 'CompletedWorkout'],
  ['program-runs', 'ProgramRun']
]) {
  add('GET', path, 'list' + name + 's', 'List ' + path)
  add('POST', path, 'create' + name, 'Create a record in ' + path, 'write', true)
  add('GET', path + '/{id}', 'get' + name, 'Read one record from ' + path)
  if (path !== 'program-runs') {
    add('PUT', path + '/{id}', 'update' + name, 'Update a record in ' + path)
    add('PATCH', path + '/{id}', 'patch' + name, 'Edit selected fields in ' + path)
  }
  add('DELETE', path + '/{id}', 'delete' + name, 'Delete one record from ' + path)
}
add('GET', 'settings', 'getSettings', 'Read synchronized preferences')
add('PUT', 'settings', 'replaceSettings', 'Replace synchronized preferences')
add('PATCH', 'settings', 'patchSettings', 'Change selected preferences')
add('GET', 'wod-profile', 'getProfile', 'Read training profile')
add('PUT', 'wod-profile', 'putProfile', 'Create or replace training profile')
add('PATCH', 'wod-profile', 'patchProfile', 'Change selected profile fields')
add('GET', 'wod-profile/export', 'exportProfile', 'Export profile as YAML')
add('POST', 'wod-profile/preview', 'previewProfile', 'Validate and compare a profile', 'read')
add('GET', 'wod/catalog', 'getCatalog', 'List effective rules and availability')
add('GET', 'wod/context', 'getTrainingContext', 'Review recent work, progression and nearby plans')
add('POST', 'wod/preview', 'previewWod', 'Generate a WOD without saving', 'read')
add('POST', 'wod/alternatives', 'listAlternatives', 'Find compatible station replacements', 'read')
add('POST', 'wod/transform', 'transformWod', 'Edit a WOD without saving', 'read')
add('POST', 'workouts/preview', 'previewWorkout', 'Inspect timer YAML and phases', 'read')
add('GET', 'completed-workouts/{id}/wod', 'getSnapshot', 'Get the original workout YAML')
add('GET', 'completed-workouts/{id}/similar', 'similarWorkouts', 'Find similar completed workouts')
add('GET', 'completed-workouts/{id}/hr', 'getHr', 'Read heart rate data')
add('GET', 'completed-workouts/{id}/hr/file', 'downloadHr', 'Download the original FIT or TCX attachment')
add('POST', 'completed-workouts/{id}/hr', 'uploadHr', 'Attach FIT or TCX and synchronize session times')
add('DELETE', 'completed-workouts/{id}/hr', 'deleteHr', 'Remove an HR attachment')
add('POST', 'hr/backfill-sparklines', 'backfillHr', 'Rebuild missing HR samples')
add('GET', 'hr-interval-analysis', 'listAnalyses', 'List saved interval analyses')
add('GET', 'completed-workouts/{id}/hr-interval-analysis', 'getAnalysis', 'Read saved interval analysis')
add('POST', 'completed-workouts/{id}/hr-interval-analysis', 'saveAnalysis', 'Save interval analysis')
add('POST', 'program-runs/{id}/generate', 'generateProgram', 'Add program workouts to planner', 'write', true)
add('POST', 'program-runs/preview', 'previewProgram', 'Generate program preview', 'read')
add('GET', 'program-runs/{id}/compare', 'compareProgram', 'Compare runs of the same kind')
add('POST', 'planned-workouts/{id}/share/preview', 'previewInvite', 'Check the outgoing invitation', 'read')
add('POST', 'planned-workouts/{id}/share', 'sendInvite', 'Send the reviewed invitation', 'send', true)
add('GET', 'shared-workouts', 'listInvites', 'List incoming or sent invitations')
add(
  'PATCH',
  'shared-workouts/{id}',
  'respondToInvite',
  'Mark seen, accept or reject an invitation',
  'write',
  true
)
