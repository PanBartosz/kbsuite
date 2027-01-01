// Both HR views use Cartesian line series. Register only their renderer and tools.
import { use } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { CanvasRenderer } from 'echarts/renderers'
import {
  DataZoomComponent, GridComponent, LegendComponent, MarkAreaComponent, TooltipComponent
} from 'echarts/components'

use([LineChart, CanvasRenderer, DataZoomComponent, GridComponent, LegendComponent, MarkAreaComponent, TooltipComponent])
export { init } from 'echarts/core'
