import { getOne, savePlan, remove } from '$lib/server/v1/plans'

export const GET = getOne
export const PUT = savePlan
export const PATCH = savePlan
export const DELETE = remove
