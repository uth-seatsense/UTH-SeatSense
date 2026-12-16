import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'

const html = readFileSync('public/cv-webcam.html', 'utf8')
const script = html.split('<script>')[1].split('</script>')[0]

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function setup() {
  vi.useFakeTimers()
  document.body.innerHTML = html.split('<body>')[1].split('<script>')[0]
  const ctx = { drawImage: vi.fn(), clearRect: vi.fn(), strokeRect: vi.fn() }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(new Blob()))
  const video = document.querySelector('video')
  Object.defineProperties(video, { videoWidth: { value: 640 }, videoHeight: { value: 480 } })
  const fetch = vi.fn().mockResolvedValueOnce({ok:false, status:503})
  const init = new Function('fetch', 'location', 'window', script.replace('access();', '') +
    ';running=true;session="s";return {loop,stop,capture}')
  return {ctx, fetch, ...init(fetch, {pathname:'/cv/B301A-L1'}, {addEventListener(){}})}
}

it('retries the same JPEG and draws boxes on the matching capture', async () => {
  const {ctx, fetch, loop, stop, capture} = setup()
  fetch.mockResolvedValueOnce({ok:true, json:async () => ({
    frame_index:0, recovered:true, detections:[{bbox_xyxy:[4,5,14,25]}],
    visible_people:1, in_count:2, out_count:1, estimated_occupancy:3
  })})
  const task = loop(0)
  await vi.advanceTimersByTimeAsync(799)
  expect(document.querySelector('#status').textContent).toContain('1/3')
  await vi.advanceTimersByTimeAsync(1)
  expect(fetch.mock.calls[0][1].body).toBe(fetch.mock.calls[1][1].body)
  expect(ctx.drawImage).toHaveBeenCalledWith(capture,0,0,640,480)
  expect(ctx.strokeRect).toHaveBeenCalledWith(4,5,10,20)
  expect(document.querySelector('#occupancy').textContent).toBe('3')
  await stop()
  await vi.advanceTimersByTimeAsync(201)
  await task
})

it('does not retry a stopped camera', async () => {
  const {fetch,loop,stop} = setup()
  const task = loop(0)
  await vi.advanceTimersByTimeAsync(100)
  await stop()
  await vi.advanceTimersByTimeAsync(900)
  await task
  expect(fetch.mock.calls.filter(([url]) => url.includes('/frames'))).toHaveLength(1)
})
