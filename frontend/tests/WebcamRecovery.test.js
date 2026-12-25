import {readFileSync} from 'node:fs'
import {afterEach, expect, it, vi} from 'vitest'
const html=readFileSync('public/cv-webcam.html','utf8')
const js=readFileSync('public/cv-lab.js','utf8')+'\n;'+readFileSync('public/room-ui.js','utf8')
afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();document.body.replaceChildren()})
function setup(room='B301A-L1'){
  document.body.innerHTML=new DOMParser().parseFromString(html,'text/html').body.innerHTML
  const fetch=vi.fn()
  const init=new Function('fetch','location','window',js+';return {sendFrame,selectSource,options,stop,loop,video,run(){running=true;job="signed"}}')
  return {fetch,...init(fetch,{pathname:'/cv/'+room},{addEventListener(){}})}
}
it.each(['B301A-L1','B301A-L2','CS3-TK1'])('locks both sources to %s',room=>{
  const app=setup(room)
  expect(document.querySelector('.room-intro [aria-current]').textContent).toBe(room)
  expect(document.querySelectorAll('.room-intro nav a')).toHaveLength(3)
  for(const source of ['webcam','video']){
    app.selectSource(source)
    expect(app.options().room_id).toBe(room)
    expect(document.querySelector('#lab-room').disabled).toBe(true)
    document.querySelector('#lab-placement').value='floor'
    expect(app.options().d01_floor).toBe(true)
  }
})
it.each([false,true])('retries identical JPEG unless stopped (%s)',async stopped=>{
  vi.useFakeTimers()
  const app=setup()
  app.run()
  app.fetch.mockResolvedValueOnce({status:503,json:async()=>({})}).mockResolvedValueOnce({ok:true,json:async()=>({frame_index:4})})
  const blob=new Blob()
  const result=app.sendFrame('signed',4,blob)
  await vi.advanceTimersByTimeAsync(100)
  if(stopped){app.video.pause=vi.fn();app.stop()}
  await vi.advanceTimersByTimeAsync(900)
  await result
  expect(app.fetch).toHaveBeenCalledTimes(stopped?1:2)
  for(const [url,options] of app.fetch.mock.calls){
    expect(url).toBe('/api/v1/webcam/B301A-L1/frames?frame_index=4')
    expect(options.body).toBe(blob)
    expect(options.headers['X-CV-Session']).toBe('signed')
  }
})

it.each(['video','webcam'])('streams a %s frame to the dashboard and draws the response',async source=>{
  const app=setup('CS3-TK1')
  const {video,fetch}=app
  app.selectSource(source)
  const ctx = {drawImage:vi.fn(),strokeRect:vi.fn(),measureText:()=>({width:5})}
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(new Proxy(ctx,{get:(o,k)=>o[k]??(()=>{})}))
  vi.spyOn(HTMLCanvasElement.prototype,'toBlob').mockImplementation(cb=>cb(new Blob()))
  let ended=false
  Object.defineProperties(video,{videoWidth:{value:640},videoHeight:{value:480},readyState:{value:3},ended:{get:()=>ended}})
  fetch.mockResolvedValueOnce({ok:true,json:async()=>{
    ended=true
    return {record:{people_count:2,frame_index:0},frame_index:0,frame_width:640,frame_height:480,
      crossings:[],detections:[{track_id:1,confidence:.99,bbox_xyxy:[4,5,14,25]}]}
  }})
  app.options()
  app.run()
  await app.loop()
  expect(fetch.mock.calls[0][0]).toBe('/api/v1/webcam/CS3-TK1/frames?frame_index=0')
  expect(ctx.drawImage.mock.calls[0][0]).toBe(video)
  expect(ctx.drawImage.mock.calls[1][0]).toBeInstanceOf(HTMLCanvasElement)
  expect(document.body.textContent).toContain('Đã gửi về dashboard: 2 người')
})
