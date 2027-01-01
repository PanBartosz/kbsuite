export type PlanEdit = {
  values: { title: string; description: string; preStartSeconds: number; preStartLabel: string }
}

export type RoundEdit = {
  roundIndex: number
  values: {
    label: string
    repetitions: number
    restAfterSeconds: number
    transitionAfterSeconds: number | string | null
  }
}

export type SetEdit = {
  roundIndex: number
  setIndex: number
  values: {
    label: string
    workSeconds: number
    restSeconds: number
    transitionSeconds: number
    repetitions: number
    targetRpm: number | null
  }
}
