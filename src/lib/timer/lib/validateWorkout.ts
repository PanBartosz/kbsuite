import Ajv from 'ajv'
import schema from '../config/workout-schema.json'

const ajv = new Ajv({ allErrors: true, strict: false })
export const validateWorkout = ajv.compile(schema)
