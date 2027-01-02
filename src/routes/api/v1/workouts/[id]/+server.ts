import { getOne, saveWorkout, remove } from '$lib/server/v1/plans'

export const GET = getOne
export const PUT = saveWorkout
export const PATCH = saveWorkout
export const DELETE = remove
