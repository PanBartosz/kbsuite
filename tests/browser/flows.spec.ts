import { test, expect, type Page } from '@playwright/test'
import YAML from 'yaml'

const hold={label:'Supported lat stretch',movementId:'lat',workSeconds:5,repCounterMode:'disabled',cue:'Ease back.'}
const mobility={label:'Mobility',role:'mobility',formatId:'range',style:'flow',repetitions:1,sets:[hold,hold,hold]}
const lift={label:'One-arm long cycle',movementId:'oalc',workSeconds:60,bells:1,side:'switch',plannedReps:6,
  weight:32,targetRpm:6,repCounterMode:'lockout',cue:'Clean each rep. Breathe in the rack and show a still fixation.'}
const sport={label:'Sport',role:'sport',formatId:'minutes',style:'pace',repetitions:3,restAfterSeconds:75,sets:[lift]}

async function startFromYaml(page:Page,rounds:unknown[],path='big-picture') {
  const source=YAML.stringify({title:'Training',wod:{version:1,effort:5,goal:'mixed',firstSide:'right'},
    preStartSeconds:0,rounds,defaultRepCounterMode:'disabled'})
  await page.addInitScript(source=>sessionStorage.setItem('kb-wod-launch-v1',JSON.stringify({id:'flow',source})),source)
  await page.goto('/'+path+'?wod=flow')
  await expect(page.getByRole('heading',{name:'Training',exact:true})).toBeVisible()
  return page.locator('.timer-panel')
}

test('self-paced mobility stays on one clock through pause, restore, fullscreen and review',async({page})=>{
  const panel=await startFromYaml(page,[mobility])
  const button=(name:string)=>panel.getByRole('button',{name,exact:true})
  const drills=panel.getByRole('list',{name:'Suggested drills'})
  await expect(button('Continuous')).toHaveAttribute('aria-pressed','true')
  await expect(drills).toContainText('3 × 5 s')
  await expect(panel.locator('.timer-display__time')).toHaveText('0:15')
  await button('Workout').click()
  await expect(page.locator('.workout-overview .drill-list')).toContainText('3 × 5 s')
  await page.getByRole('button',{name:'Back to workout'}).click()
  await button('Start').click()
  await expect(panel.locator('.timer-panel__phase')).toHaveText('Phase 1 / 1')
  await expect(drills.locator('li')).toHaveCount(1)
  await drills.locator('summary').click()
  await expect(drills).toContainText('Ease back.')
  await expect(panel.locator('.timer-display__time')).toHaveText(/0:0[89]/,{timeout:8500})
  await expect(panel.locator('.timer-display__label')).toHaveText('Mobility')
  await expect(drills.locator('details')).toHaveAttribute('open','')
  await button('Pause').click()
  await expect(button('Resume')).toBeVisible()
  await page.reload()
  await expect(button('Resume')).toBeVisible()
  await expect(drills).toContainText('3 × 5 s')
  await expect(button('Guided')).toHaveCount(0)
  await button('Enter fullscreen').click()
  await expect(panel).toHaveClass(/timer-panel--fullscreen/)
  await expect(drills).toBeInViewport()
  await expect(button('Resume')).toBeInViewport()
  await button('Exit fullscreen').click()
  await page.setViewportSize({width:360,height:720})
  await expect(drills).toBeInViewport()
  const size=await drills.boundingBox()
  expect(size!.width).toBeGreaterThan(300)
  await button('Summary').click()
  const review=page.getByRole('dialog',{name:'Workout summary'})
  await expect(review.getByText('Mark timed sets done')).toHaveCount(0)
  await review.getByLabel('Seconds for Supported lat stretch').first().fill('4')
  await expect(review.getByLabel('Completed Supported lat stretch').first()).toBeChecked()
  const posted=page.waitForResponse(r=>r.url().endsWith('/api/completed-workouts')&&r.request().method()==='POST')
  await review.getByRole('button',{name:'Save session'}).click()
  const result=await posted
  expect(result.ok()).toBeTruthy()
  const {item}=await result.json()
  expect(item.sets[0]).toMatchObject({duration_s:4,prescription:{performed:true}})
  expect(item.sets[1].duration_s).toBeNull()
  expect(item.sets.reduce((sum:number,s:any)=>sum+(s.duration_s||0),0)).toEqual(item.duration_s)
})

test('guided timer labels repeated holds as sets and restores their original indices',async({page})=>{
  const panel=await startFromYaml(page,[mobility],'timer')
  const button=(name:string)=>panel.getByRole('button',{name,exact:true})
  await button('Guided').click()
  await button('Start').click()
  await expect(panel.locator('.timer-display__label')).toHaveText('Supported lat stretch · Set 1/3')
  await expect(panel.locator('.timer-display__next')).toContainText('Supported lat stretch · Set 2/3')
  await button('Pause').click()
  await expect(button('Resume')).toBeVisible()
  await page.reload()
  await expect(panel.locator('.timer-panel__phase')).toHaveText('Phase 1 / 3')
  await expect(panel.locator('.timer-display__label')).toHaveText('Supported lat stretch · Set 1/3')
})

test('windowed Big Picture uses laptop width and keeps goals, switch and controls in view',async({page})=>{
  const panel=await startFromYaml(page,[sport])
  await panel.getByRole('button',{name:'Start',exact:true}).click()
  await expect(panel.locator('.prescription')).toContainText('6 total · 3/side · 32 kg · 6 rpm')
  await expect(panel.locator('.timer-display__label')).toContainText('Round 1/3')
  await expect(panel.locator('.timer-display__next')).toContainText('Then One-arm long cycle · Round 2/3')
  await expect(panel.locator('.hand-guide')).toContainText('Switch in')
  for(const [width,height] of [[1280,720],[1536,790],[1920,970],[2304,1150]]) {
    await page.setViewportSize({width,height})
    const rect=await panel.boundingBox()
    expect(rect!.width).toBeGreaterThan(.94*width)
    for (const selector of ['.timer-display__label','.prescription','.hand-guide span']) {
      const px=await panel.locator(selector).evaluate(node=>parseFloat(getComputedStyle(node).fontSize))
      expect(px).toBeGreaterThanOrEqual(Math.min(.024*width, .045*height))
    }
    await expect(panel.locator('.control-bar')).toBeInViewport({ratio:1})
  }
})

test('Big Picture settings switch all six layouts and both scales on the same live counter', async ({page})=>{
  await page.setViewportSize({width:1293,height:800})
  const panel=await startFromYaml(page,[sport,mobility])
  const button=(name:string)=>panel.getByRole('button',{name,exact:true})
  const settings=page.getByRole('dialog',{name:'App settings'})
  const edit=async(i:number)=>{
    await button('Big Picture settings').click()
    await settings.getByRole('group',{name:'Big Picture layouts'}).getByRole('button').nth(i).click()
  }
  const save=()=>settings.getByRole('button',{name:'Save settings'}).click()
  await edit(0)
  await settings.getByRole('button',{name:'Cancel',exact:true}).click()
  await expect(panel.locator('.ribbon')).toHaveCount(0)
  await button('Start').click()
  await expect.poll(()=>panel.locator('video').evaluate((v:HTMLVideoElement)=>!!v.srcObject)).toBe(true)
  await page.evaluate(()=>{
    const video=document.querySelector('video')!
    Object.assign(window,{originalVideo:video,originalStream:video.srcObject})
  })
  for(const [i,layout] of ['split','band','dial','focus','halves','score'].entries()){
    await edit(i)
    if(i===2) await settings.getByRole('button',{name:'Time',exact:true}).click()
    await save()
    const grid=panel.locator('.bp-grid')
    await expect(grid).toHaveAttribute('data-layout',layout)
    await expect(grid).toContainText('One-arm long cycle')
    await expect(grid).not.toContainText('Breathe in the rack')
    await expect(grid.locator('.bp-count')).toContainText('of 6')
    await expect(grid.locator('.bp-digits')).toBeInViewport()
    await expect(grid.locator('.bp-stat').first()).toContainText('32 kg')
    await expect(panel.locator('.ribbon .marker')).toBeVisible()
    await expect(panel.locator('.ribbon .active .piece')).toHaveCount(3)
    await expect(panel.locator('.control-bar')).toBeInViewport({ratio:1})
    expect(await page.evaluate(()=>{
      const video=document.querySelector('video')!
      return video===(window as any).originalVideo && video.srcObject===(window as any).originalStream
    })).toBe(true)
  }
  await panel.locator('.bp-tap').click()
  await expect(button('Resume')).toBeVisible()
  await button('Session timeline').click()
  const details=panel.locator('.workout-overview [aria-current=step]')
  await details.locator('summary').click()
  await expect(details).toContainText('Breathe in the rack')
  await button('Back to workout').click()
  await page.reload()
  await expect(button('Resume')).toBeVisible()
  await expect(panel.locator('.bp-grid')).toHaveAttribute('data-layout','score')
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('gs_ai_timer_settings_timer')!).bigPictureProgress)).toBe('time')
  await button('Enter fullscreen').click()
  await expect(panel.locator('.bp-digits')).toBeInViewport()
  await button('Exit fullscreen').click()
  await page.setViewportSize({width:390,height:844})
  await expect(panel.locator('.bp-grid')).toHaveCount(0)
  await expect(panel.locator('.ribbon .marker')).toBeVisible()
  await expect(button('Resume')).toBeInViewport()
  await button('Resume').click()
  await button('Skip').click()
  await expect(panel.locator('.timer-display__phase-type')).toHaveText('Round Rest')
  await page.setViewportSize({width:1280,height:720})
  await expect(panel.locator('.break-preview')).toContainText('One-arm long cycle · Round 2/3')
  await expect(panel.locator('.bp-params')).toContainText('32 kg')
  await expect(panel.locator('.bp-score')).toContainText('Next target')
  await button('Enter fullscreen').click()
  await expect(panel).toHaveClass(/timer-panel--fullscreen/)
  await expect(panel.locator('.control-bar')).toBeInViewport({ratio:1})
  await button('Exit fullscreen').click()
  await button('Skip').click()
  await expect(panel.locator('.bp-sequence')).toHaveText('Round 2 of 3')
})

for (const layout of ['classic', 'split', 'band', 'dial', 'focus', 'halves', 'score']) {
  test(`windowed ${layout} keeps the clock, camera and controls still across phases`, async ({page}) => {
    await page.setViewportSize({width:1293,height:800})
    await page.addInitScript(layout => localStorage.setItem('gs_ai_timer_settings_timer', JSON.stringify({
      bigPictureLayout:layout, bigPictureProgress:'sets', audioEnabled:false
    })),layout)
    const panel=await startFromYaml(page,[
      {...mobility,role:'prep',label:'Preparation',formatId:'warmup',transitionAfterSeconds:30,
        sets:[{...hold,workSeconds:360},{...hold,workSeconds:360}]},
      {...sport,repetitions:2,transitionAfterSeconds:30},
      mobility
    ])
    await panel.getByRole('button',{name:'Start',exact:true}).click()
    await expect(panel.locator('.drill-list')).toBeVisible()
    await page.evaluate(()=>document.fonts.ready)
    const measure=()=>panel.evaluate(panel=>{
      const selectors=['.timer-panel__phase','.ribbon','.bp-digits, .timer-display__time','.video-panel',
        '.bp-next, .timer-display__next','.control-bar']
      return Object.fromEntries(selectors.map(selector=>{
        const node=panel.querySelector(selector)!
        const {x,y,width,height}=node.getBoundingClientRect()
        return [selector,[x,y,width,height,getComputedStyle(node).fontSize]]
      }))
    })
    const first=await measure()
    await expect(panel.locator('.control-bar')).toBeInViewport({ratio:1})
    for (let i=2;i<=7;i++) {
      await panel.getByRole('button',{name:/^Skip( block)?$/}).click()
      await expect(panel.locator('.timer-panel__phase')).toHaveText('Phase '+i+' / 7')
      expect(await measure(), 'phase '+i).toEqual(first)
    }
    await expect(panel.locator('.drill-list')).toBeVisible()
  })
}

test('a clock-only set has no fictitious rep goal and keeps progress in camera overlay',async({page})=>{
  await page.setViewportSize({width:1024,height:640})
  const panel=await startFromYaml(page,[{label:'Holds',sets:[
    {label:'Rack hold',workSeconds:90,bells:2,weight:48,repCounterMode:'disabled'}
  ]}])
  const button=(name:string)=>panel.getByRole('button',{name,exact:true})
  await button('Big Picture settings').click()
  const settings=page.getByRole('dialog',{name:'App settings'})
  await settings.getByRole('button',{name:/Halfway/}).click()
  await settings.getByRole('checkbox',{name:/overlay/}).check()
  await settings.getByRole('button',{name:'Save settings'}).click()
  await button('Start').click()
  await expect(panel.locator('.bp-grid')).toContainText('Elapsed')
  await expect(panel.locator('.bp-stat')).toContainText('2 × 24 kg')
  await expect(panel.locator('.bp-count')).not.toContainText('reps')
  await button('Enter fullscreen').click()
  await expect(panel).toHaveClass(/timer-panel--overlay/)
  await expect(panel.locator('.ribbon')).toBeInViewport({ratio:1})
  await expect(panel.locator('.control-bar')).toBeInViewport({ratio:1})
  const bar=await panel.locator('.control-bar').boundingBox()
  expect(bar!.y+bar!.height).toBeLessThan((await panel.locator('.ribbon').boundingBox())!.y)
  await button('Exit fullscreen').click()
  await expect(panel.locator('.bp-grid')).toHaveAttribute('data-layout','halves')
})

test('a later layout choice reaches the account even while the first save is pending',async({page})=>{
  await page.setViewportSize({width:1280,height:720})
  const initialized=page.waitForResponse(r=>r.url().endsWith('/api/settings') && r.request().method()==='GET')
  const panel=await startFromYaml(page,[sport])
  await initialized
  const saves:string[]=[]
  const gate=Promise.withResolvers<void>()
  await page.route('**/api/settings', async route=>{
    if(route.request().method()!=='PUT') return route.continue()
    const timer=route.request().postDataJSON().settings.timer
    saves.push(timer.bigPictureLayout)
    if(saves.length===1) await gate.promise
    await route.fulfill({json:{ok:true}})
  })
  const settings=page.getByRole('dialog',{name:'App settings'})
  try {
    for (const name of [/Dial/,/Halfway/]) {
      await panel.getByRole('button',{name:'Big Picture settings'}).click()
      await settings.getByRole('button',{name}).click()
      await settings.getByRole('button',{name:'Simple',exact:true}).click()
      await settings.getByRole('button',{name:'Save settings'}).click()
    }
    await expect.poll(()=>saves).toEqual(['dial'])
  } finally {
    gate.resolve()
  }
  await expect.poll(()=>saves).toEqual(['dial','halves'])
  await panel.getByRole('button',{name:'Start',exact:true}).click()
  await expect(panel.locator('.bp-grid')).toHaveAttribute('data-layout','halves')
  await expect(panel.locator('.timer-display__bars .bar')).toHaveCount(2)
  await expect(panel.locator('.ribbon')).toHaveCount(0)
})

test('history labels the target split without assigning logged reps to a hand',async({page})=>{
  const panel=await startFromYaml(page,[sport],'timer')
  await panel.getByRole('button',{name:'Summary',exact:true}).click()
  const modal=page.getByRole('dialog',{name:'Workout summary'})
  await modal.getByRole('button',{name:'Confirm remaining reps'}).click()
  await modal.getByRole('button',{name:'Use planned weights'}).click()
  const posted=page.waitForResponse(r=>r.url().endsWith('/api/completed-workouts')&&r.request().method()==='POST')
  await modal.getByRole('button',{name:'Save session'}).click()
  expect((await posted).ok()).toBeTruthy()
  await page.goto('/history')
  const history=page.locator('.summary-chip').filter({hasText:'One-arm long cycle'}).first()
  await expect(history).toContainText('6 reps @ 32 kg · Target 6 total · 3/side')
  await expect(history.locator('.count')).toHaveText('3 ×')
})

test('Big Picture opens the camera between the warm-up and counted work, then releases it for mobility',async({page})=>{
  const panel=await startFromYaml(page,[
    {...mobility,role:'prep',label:'Preparation',formatId:'warmup',transitionAfterSeconds:8},
    {...sport,repetitions:1,transitionAfterSeconds:5},mobility])
  const calls=()=>page.evaluate(()=>(window as any).__cameraStarts)
  const button=(name:string)=>panel.getByRole('button',{name,exact:true})
  await page.evaluate(()=>{
    const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    ;(window as any).__cameraStarts=0
    navigator.mediaDevices.getUserMedia=constraints=>{
      ;(window as any).__cameraStarts++
      return original(constraints)
    }
  })
  await button('Start').click()
  await expect(panel.locator('.timer-display__label')).toHaveText('Warm-up')
  await button('Pause').click()
  await button('Resume').click()
  await expect(button('Pause')).toBeEnabled()
  expect(await calls()).toBe(0)
  await button('Skip block').click()
  await expect(panel.locator('.timer-display__label')).toContainText('Transition')
  await expect.poll(()=>page.locator('video').evaluate((v:HTMLVideoElement)=>!!v.srcObject)).toBe(true)
  await page.evaluate(()=>{(window as any).__track=(document.querySelector('video')!.srcObject as MediaStream).getVideoTracks()[0]})
  await button('Skip').click()
  await expect(panel.locator('.timer-display__label')).toHaveText('One-arm long cycle')
  await expect(panel.locator('.prescription')).toContainText('6 total')
  expect(await calls()).toBe(1)
  await button('Skip').click()
  await expect(panel.locator('.drill-list')).toBeVisible()
  await expect.poll(()=>page.evaluate(()=>(window as any).__track.readyState)).toBe('ended')
})
