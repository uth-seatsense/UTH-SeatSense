// Bind the original CV Testing Lab template to local CV APIs.
const button = text => [...document.querySelectorAll('button')].find(node=>node.textContent.trim()===text||node.lastElementChild?.textContent.trim()===text);
const byId = id => document.getElementById(id);
const startButton=button('Start Test'), stopButton=button('Stop Test'), resetButton=button('Reset Count');
const sourceButtons=['Live RTSP Stream','USB Webcam','Uploaded File'].map(button);
let source='webcam',stream=null,job=null,running=false,paused=false,record=null,picture=null,line=null,pollTimer=null,backendSyncEnabled=false,lastSyncOk=false;
const screen=document.querySelector('img[data-alt]').parentElement;
const hud=[...screen.children].find(node=>node.querySelector('input'));
for(const node of [...screen.children])if(node!==hud)node.remove();
const canvas=document.createElement('canvas');canvas.width=960;canvas.height=540;
canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#142337';
screen.prepend(canvas);hud.style.zIndex='2';
const video=document.createElement('video');video.muted=true;video.playsInline=true;
const toggles=[...hud.querySelectorAll('input')];
const metrics=[...document.querySelectorAll('span.font-metric-stat')].slice(0,5);
const panel=document.createElement('section');
panel.className='bg-white border border-outline-variant rounded-lg p-4';
panel.innerHTML=`<div style="display:flex;flex-wrap:wrap;gap:12px;align-items:end">
<label>Video<input id="lab-file" type="file" accept=".mp4,.avi,.mov,.mkv,.webm" style="display:block;max-width:230px"></label>
<label>Confidence<input id="lab-confidence" type="number" min="0.1" max="1" step="0.01" value="0.32" style="display:block;width:90px"></label>
<label>Camera ID<input id="lab-camera" value="camera-01" maxlength="100" style="display:block;width:130px"></label>
<label>Thiết bị webcam<select id="lab-device" style="display:block;max-width:240px"><option value="">Camera mặc định</option></select></label>
<label>Cơ sở<select id="lab-campus" style="display:block;width:120px"><option value="CS1">Cơ sở 1</option><option value="CS3">Cơ sở 3</option></select></label>
<label>Mã phòng<select id="lab-room" style="display:block;width:130px"></select></label>
<label><input id="lab-line" type="checkbox" checked> Đếm IN/OUT</label>
<label id="line-choice">Vạch đếm<select id="lab-placement" style="display:block"><option value="door">Dọc từ bàn tới cửa · video-test</option><option value="center">Dọc giữa hình</option></select></label>
<label>Chiều IN<select id="lab-direction" style="display:block"><option value="negative-to-positive">Phải → trái</option><option value="positive-to-negative">Trái → phải</option></select></label>
<label>Số người ban đầu<input id="lab-initial" type="number" min="0" step="1" placeholder="Tự nhận diện ở frame đầu" style="display:block;width:180px"></label>
</div><p id="lab-status" role="status" style="margin-top:10px;color:#25467d">Chọn USB Webcam hoặc Uploaded File rồi bấm Start Test.</p><div id="lab-downloads" style="display:flex;gap:15px;flex-wrap:wrap"></div>`;
document.querySelector('main').prepend(panel);
const roomsByCampus={CS1:['B301A-L1','B301A-L2'],CS3:['CS3-TK1']};
function fillRooms(campus,selected){const room=byId('lab-room');room.replaceChildren(...roomsByCampus[campus].map(code=>new Option(code,code)));room.value=roomsByCampus[campus].includes(selected)?selected:roomsByCampus[campus][0];}
const assignedRoom=location.pathname.match(/^\/cv\/(B301A-L1|B301A-L2|CS3-TK1)$/)?.[1];
byId('lab-campus').value=assignedRoom==='CS3-TK1'?'CS3':'CS1';
fillRooms(byId('lab-campus').value,assignedRoom||'B301A-L1');
if(assignedRoom){byId('lab-campus').disabled=true;byId('lab-room').disabled=true;byId('lab-room').title='Mã phòng được cố định theo URL camera';byId('lab-camera').value=`camera-${assignedRoom}`;}
byId('lab-campus').onchange=()=>{fillRooms(byId('lab-campus').value);byId('lab-camera').value=`camera-${byId('lab-room').value}`;};
byId('lab-room').onchange=()=>{byId('lab-camera').value=`camera-${byId('lab-room').value}`;};const styles=document.createElement('style');styles.textContent='button:disabled{opacity:.45;cursor:not-allowed}#lab-status{overflow-wrap:anywhere}#lab-downloads a{text-decoration:underline;color:#25467d}#lab-file{font-size:12px}';document.head.append(styles);
const info=text=>{byId('lab-status').textContent=lastSyncOk?`${text} · Backend đã nhận frame`:text;};
async function api(url,options){const response=await fetch(url,options);if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(typeof data.detail==='string'?data.detail:`Lỗi ${response.status}`);}return response.json();}
function lock(value){running=value;startButton.disabled=value;stopButton.disabled=!value;for(const input of panel.querySelectorAll('input,select'))input.disabled=value||Boolean(assignedRoom&&['lab-campus','lab-room'].includes(input.id));}
async function refreshCameras(){
    if(!navigator.mediaDevices?.enumerateDevices)return;
    const select=byId('lab-device'),previous=select.value;
    const devices=(await navigator.mediaDevices.enumerateDevices()).filter(device=>device.kind==='videoinput');
    select.replaceChildren(new Option('Camera mặc định',''));
    devices.forEach((device,index)=>select.add(new Option(device.label||`Camera ${index+1}`,device.deviceId)));
    const preferred=devices.find(device=>/integrated|built.in|internal|usb2.0 hd|hd webcam/i.test(device.label)&&!/droid|virtual|obs/i.test(device.label));
    select.value=devices.some(device=>device.deviceId===previous)?previous:(preferred?.deviceId||'');
}
function selectSource(value){
    if(running)return;
    source=value;
    const door=value==='video' && /^video-test[.]mp4$/i.test(byId('lab-file').files[0]?.name??'');
    byId('line-choice').hidden=value!=='video';
    byId('lab-placement').value=door?'door':'center';
    byId('lab-direction').value=value==='video'?'negative-to-positive':'positive-to-negative';
    sourceButtons.forEach((node,i)=>{node.style.background=(i===1&&value==='webcam')||(i===2&&value==='video')?'#d7e2ff':'';});
    byId('lab-initial').placeholder=value==='video'?'Đếm từng khung hình':'Tự nhận diện ở frame đầu';
    info(value==='webcam'?'USB Webcam: bấm Start Test để mở camera.':'Chọn phòng và video rồi bấm Start Test. Nhập số người ban đầu để tính theo IN/OUT, hoặc để trống để đếm từng khung hình.');
}
sourceButtons[0].disabled=true;sourceButtons[0].title='RTSP chưa hỗ trợ';sourceButtons[1].onclick=()=>selectSource('webcam');sourceButtons[2].onclick=()=>{selectSource('video');byId('lab-file').click();};
document.querySelector('[title="Upload File"]').onclick=()=>{selectSource('video');byId('lab-file').click();};
byId('lab-file').onchange=()=>{if(byId('lab-file').files[0])selectSource('video');};
for(const title of ['Settings','Tune Weights'])document.querySelector(`[title="${title}"]`).onclick=()=>{panel.scrollIntoView({behavior:'smooth'});byId('lab-confidence').focus();};
function draw(){if(!picture||!record)return;if(canvas.width!==picture.width||canvas.height!==picture.height){canvas.width=picture.width;canvas.height=picture.height;}const ctx=canvas.getContext('2d');ctx.drawImage(picture,0,0);ctx.lineWidth=2;ctx.font='14px monospace';const sx=canvas.width/record.frame_width,sy=canvas.height/record.frame_height;
if(line&&toggles[3].checked){
    const [x,y,u,v]=line.map((p,i)=>p*(i%2?canvas.height:canvas.width));
    ctx.save();
    ctx.lineWidth=4;
    ctx.strokeStyle=ctx.fillStyle='#00eaff';
    ctx.shadowColor='#001c30';
    ctx.shadowBlur=4;
    ctx.beginPath();
    ctx.moveTo(x,y);
    ctx.lineTo(u,v);
    ctx.stroke();
    ctx.restore();
}
for(const item of record.detections){const [a,b,c,d]=item.bbox_xyxy,x=a*sx,y=b*sy;ctx.strokeStyle='#65f5ae';if(toggles[0].checked)ctx.strokeRect(x,y,(c-a)*sx,(d-b)*sy);const text=[toggles[1].checked?`#${item.track_id??'new'}`:'',toggles[2].checked?`${(item.confidence*100).toFixed(1)}%`:''].filter(Boolean).join(' ');if(text){ctx.fillStyle='#002452';ctx.fillRect(x,Math.max(0,y-21),ctx.measureText(text).width+8,21);ctx.fillStyle='white';ctx.fillText(text,x+4,Math.max(15,y-5));}}
}
toggles.forEach(node=>node.onchange=draw);
function show(data,image){if(paused)return;record=data;picture=image;draw();metrics[0].textContent=data.people_count;metrics[1].textContent=data.in_count??'—';metrics[2].textContent=data.out_count??'—';metrics[3].textContent=data.processing_ms>0?(data.video_fps??1000/data.processing_ms).toFixed(1):'—';metrics[4].textContent=`${data.processing_ms.toFixed(1)} ms`;document.querySelector('input[type="number"][value="76"]').parentElement.parentElement.parentElement.querySelector('.col-span-3 > div').textContent=data.people_count;info(`${source==='webcam'?'Webcam':'Video'} · ${(data.timestamp_ms/1000).toFixed(2)} s · frame ${data.frame_index}${data.occupancy_underflow?' · Cảnh báo: OUT vượt số có sẵn':''}`);}
const eventBody=document.querySelector('tbody');let recentEvents=[];
function events(items){recentEvents=items;eventBody.replaceChildren();for(const item of [...items].reverse()){const row=eventBody.insertRow();for(const text of [(item.timestamp_ms/1000).toFixed(2)+' s',`#${item.track_id}`,item.direction,(item.confidence*100).toFixed(1)+'%','Detected']){const cell=row.insertCell();cell.textContent=text;cell.style.padding='8px';}}}
function downloads(){byId('lab-downloads').replaceChildren();for(const [kind,name] of [['csv','CSV'],['jsonl','JSONL số đếm'],['events','JSONL sự kiện'],['summary','Summary']]){const a=document.createElement('a');a.href=`/api/jobs/${job}/files/${kind}`;a.textContent=name;byId('lab-downloads').append(a);}}
async function imageFrom(url){return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('Không đọc được ảnh kết quả'));img.src=url;});}
async function poll(){if(!running||!job)return;try{const state=await api(`/api/jobs/${job}`);if(state.latest&&state.latest.frame_index!==record?.frame_index&&state.frame_image&&!paused)show(state.latest,await imageFrom(`data:image/jpeg;base64,${state.frame_image}`));if(state.events.at(-1)?.timestamp_ms!==recentEvents.at(-1)?.timestamp_ms)events(state.events);if(['completed','cancelled','failed'].includes(state.status)){lock(false);if(state.status!=='failed')downloads();info(state.error||`Video ${state.status==='cancelled'?'đã dừng (kết quả một phần)':'hoàn tất'}.`);return;}}catch(error){info(error.message);}pollTimer=setTimeout(poll,30);}
async function waitForVideoFrame(timeoutMs=10000){const started=performance.now();while(performance.now()-started<timeoutMs){if(video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0)return;await new Promise(resolve=>requestAnimationFrame(resolve));}throw new Error('Camera opened but no video frame arrived. Check camera permissions or select another device.');}
async function cameraLoop(){try{while(running&&stream){const capture=document.createElement('canvas'),before=performance.now();if(!video.videoWidth||!video.videoHeight){await waitForVideoFrame(5000);continue;}capture.width=video.videoWidth;capture.height=video.videoHeight;capture.getContext('2d').drawImage(video,0,0);const blob=await new Promise(resolve=>capture.toBlob(resolve,'image/jpeg',0.8));if(!blob)throw new Error('Could not capture a frame from the camera.');if(!running)break;const data=await api(`/api/webcam/${job}/frame`,{method:'POST',headers:{'Content-Type':'image/jpeg'},body:blob});lastSyncOk=backendSyncEnabled;if(!paused)show(data,capture);const state=await api(`/api/jobs/${job}`);events(state.events);await new Promise(resolve=>setTimeout(resolve,Math.max(0,200-(performance.now()-before))));}}catch(error){lastSyncOk=false;info(error.message);await stop(false);}}
function options(){const values={confidence:Number(byId('lab-confidence').value),camera_id:byId('lab-camera').value.trim(),room_id:byId('lab-room').value.trim()||null};const door=source==='video'&&byId('lab-placement').value==='door';
// Leave room below the sill for the bottom of partially occluded tracks.
line=byId('lab-line').checked?(door?[0.55,0.54,0.55,0.94]:[0.5,0,0.5,1]):null;
hud.style.top=door?'12px':'';
hud.style.bottom=door?'auto':'';
if(line){
    values.line=line;
    values.in_direction=byId('lab-direction').value;
    values.initial_occupancy=byId('lab-initial').value!== ''?Number(byId('lab-initial').value):null;
}
return values;}
async function start(){if(running)return;const values=options();paused=false;lastSyncOk=false;job=null;record=null;picture=null;events([]);byId('lab-downloads').replaceChildren();metrics.forEach(node=>node.textContent='—');lock(true);info('Starting...');try{if(source==='webcam'){if(!navigator.mediaDevices?.getUserMedia)throw new Error('Webcam requires localhost or HTTPS and browser camera support.');stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:960,max:1280},height:{ideal:540,max:720},...(byId('lab-device').value?{deviceId:{exact:byId('lab-device').value}}:{})},audio:false});video.srcObject=stream;await video.play();await waitForVideoFrame();const state=await api('/api/webcam',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(values)});job=state.id;stopButton.disabled=false;cameraLoop();}else{const file=byId('lab-file').files[0];if(!file)throw new Error('Choose a video first.');if(file.size>200*1024*1024)throw new Error('Video exceeds 200 MB.');const data=new FormData();data.append('file',file);data.append('options',JSON.stringify(values));const state=await api('/api/jobs',{method:'POST',body:data});job=state.id;stopButton.disabled=false;poll();}}catch(error){if(job){await api(`/api/jobs/${job}/stop`,{method:'POST'}).catch(()=>{});job=null;}if(stream)stream.getTracks().forEach(track=>track.stop());stream=null;lock(false);info(error.name==='NotAllowedError'?'Camera permission is blocked. Allow camera access in the browser and retry.':error.message);}}
async function stop(message=true){running=false;clearTimeout(pollTimer);if(stream)stream.getTracks().forEach(track=>track.stop());stream=null;try{if(job){await api(`/api/jobs/${job}/stop`,{method:'POST'});if(source==='webcam')downloads();else{running=true;poll();return;}}}catch(error){info(error.message);}lock(false);if(message)info('Đã dừng webcam. Có thể tải kết quả hoặc bắt đầu phiên mới.');}
startButton.onclick=start;stopButton.onclick=()=>stop();resetButton.onclick=async()=>{if(running){info('Dừng phiên hiện tại trước khi Reset Count.');return;}job=null;record=null;picture=null;canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);metrics.forEach(node=>node.textContent='—');events([]);byId('lab-downloads').replaceChildren();info('Đã reset. Bấm Start Test để tạo phiên mới.');};
button('❚❚ Pause').onclick=event=>{paused=!paused;event.currentTarget.textContent=paused?'▶ Resume':'❚❚ Pause';};
function snapshot(){if(!record){info('Chưa có frame để chụp.');return;}const a=document.createElement('a');a.download=`cv-frame-${record.frame_index}.png`;a.href=canvas.toDataURL('image/png');a.click();}
button('Snapshot').onclick=snapshot;document.querySelector('[title="Snapshot Feed"]').onclick=snapshot;document.querySelector('[title="Full Screen"]').onclick=()=>screen.requestFullscreen().catch(error=>info(error.message));
button('Compare Accuracy').onclick=()=>{if(!record){info('Chưa có frame để so sánh.');return;}const input=document.querySelector('input[type="number"][value="76"]'),manual=Number(input.value);if(input.value===''||!Number.isInteger(manual)||manual<0){info('Số đếm tay phải là số nguyên không âm.');return;}paused=true;const values=[...document.querySelectorAll('span.font-metric-stat')].slice(5),error=Math.abs(record.people_count-manual);values[0].textContent=error;values[1].textContent=manual===0?'N/A':(error/manual*100).toFixed(2)+'%';values[2].textContent='—';info(`Đã giữ frame ${record.frame_index} để so sánh. Sai số tuyệt đối ${error}. Không tính F1 từ số đếm.`);};
button('Export CSV').onclick=()=>{if(!job||running){info('Dừng hoặc chờ hoàn tất phiên trước khi xuất CSV.');return;}location.href=`/api/jobs/${job}/files/csv`;};
// Remove misleading sample telemetry while preserving the template styling.
const replacements={'Current Occupancy':'Visible People','persons seated':'persons visible','IN: 142 − OUT: 68':'IN / OUT per session','+2 last min':'—','+1 last min':'—','416?416 Tensor':'640?640 Tensor','Target: 30 FPS':'Inference FPS','Real-Time Sync':'Measured per frame','Pre: 1.2ms':'Detector + tracker','Inf: 9.8 / Trk: 3.8':'Measured latency','Inference: CUDA @ FP16':'Local inference','Detection Fidelity':'Detection Fidelity (not measured)','F1 Score: 0.96':'F1 not evaluated','97.4%':'—','Low Error':'Per-frame comparison','210 events logged':'Session events','Showing latest 5 of 210 events':'Up to 100 recent events','Engine: TensorRT v8.6.1':'Engine: Ultralytics','CUDA Device 0: NVIDIA A100 SXM4 80GB':'Device: checking…','Telemetry Synchronized':'Local CV testing','Reading Room A - Cam 01 (1080p @ 30 FPS)':'Video / USB Webcam','Model Running: YOLOv8n + ByteTrack':'YOLOv8n + ByteTrack'};
for(const node of document.querySelectorAll('span'))if(node.children.length===0&&replacements[node.textContent.trim()])node.textContent=replacements[node.textContent.trim()];
document.querySelector('input[type="number"][value="76"]').value='0';metrics.forEach(node=>node.textContent='—');events([]);lock(false);selectSource('webcam');
const launchToken = new URLSearchParams(location.hash.slice(1)).get('webcam');
const fromLauncher = /^[a-f0-9]{32}$/.test(launchToken ?? '');
if (fromLauncher) history.replaceState(history.state, '', location.pathname + location.search);
const configRequest = fromLauncher ? {cache: 'no-store', headers: {'X-CV-Launch-Token': launchToken}} : undefined;
api('/api/config', configRequest).then(config => {
    backendSyncEnabled=config.backend_sync_enabled===true;
    const node = [...document.querySelectorAll('span')].find(n => n.textContent === 'Device: checking…');
    if (node) node.textContent = `Device: ${config.device}`;
    if (!config.model_available) info('Thiếu model: tải best.pt theo README vào cv/models/.');
    else if (config.video_sync_enabled && !assignedRoom && !running) selectSource('video');
    else if (fromLauncher && config.autostart_webcam && source === 'webcam') start();
}).catch(error => info(error.message));
refreshCameras().catch(error=>info(error.message));
window.addEventListener('pagehide',()=>{if(stream)stream.getTracks().forEach(track=>track.stop());if(job&&running)fetch(`/api/jobs/${job}/stop`,{method:'POST',keepalive:true}).catch(()=>{});});
