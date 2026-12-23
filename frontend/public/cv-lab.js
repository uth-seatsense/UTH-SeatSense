// CV Lab for the three signed room streams. Video decoding stays in the browser.
let fileUrl, pending, stopping=false, frames=[], historyEvents=[], urls=[];
const button = text => [...document.querySelectorAll('button')].find(node=>node.textContent.trim()===text||node.lastElementChild?.textContent.trim()===text);
const byId = id => document.getElementById(id);
const startButton=button('Start Test'), stopButton=button('Stop Test'), resetButton=button('Reset Count');
const sourceButtons=['Live RTSP Stream','USB Webcam','Uploaded File'].map(button);
let source='video',stream=null,job=null,running=false,paused=false,record=null,picture=null,line=null,lastSyncOk=false;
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
<label>Hiển thị<select id="lab-view" style="display:block">
<option value="smooth">Mượt · AI thu nhỏ</option><option value="ai">Khung AI toàn màn hình</option>
<option value="raw">Chỉ hình gốc</option></select></label>
<label>Tốc độ video<select id="lab-speed" style="display:block">
<option value="0.25">0.25×</option><option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1" selected>1×</option></select></label>
<button type="button" id="lab-preview" style="border:1px solid #9eb5cb;padding:5px 10px;border-radius:8px">Xem thử</button>
<label>Confidence<input id="lab-confidence" type="number" min="0.1" max="1" step="0.01" value="0.32" style="display:block;width:90px"></label>
<label>Camera ID<input id="lab-camera" value="camera-01" maxlength="100" style="display:block;width:130px"></label>
<label>Thiết bị webcam<select id="lab-device" style="display:block;max-width:240px"><option value="">Camera mặc định</option></select></label>
<label>Cơ sở<select id="lab-campus" style="display:block;width:120px"><option value="CS1">Cơ sở 1</option><option value="CS3">Cơ sở 3</option></select></label>
<label>Mã phòng<select id="lab-room" style="display:block;width:130px"></select></label>
<label><input id="lab-line" type="checkbox" checked> Đếm IN/OUT</label>
<label id="fusion-choice"><input id="lab-fusion" type="checkbox" checked disabled> FullBody + Head (Modal)</label>
<label id="line-choice">Vạch đếm<select id="lab-placement" style="display:block"><option value="d01">D01 · Cầu thang bên phải</option><option value="door">Dọc từ bàn tới cửa · video-test</option><option value="d05">D05 · Bậc thang cuối · 1280 px</option><option value="center">Dọc giữa hình</option></select></label>
<label>Chiều IN<select id="lab-direction" style="display:block"><option value="negative-to-positive">Phải → trái</option><option value="positive-to-negative">Trái → phải</option></select></label>
<label>Số người ban đầu<input id="lab-initial" type="number" min="0" step="1" placeholder="Tự nhận diện ở frame đầu" style="display:block;width:180px"></label>
</div><p id="lab-status" role="status" style="margin-top:10px;color:#25467d">Chọn USB Webcam hoặc Uploaded File rồi bấm Start Test.</p><div id="lab-downloads" style="display:flex;gap:15px;flex-wrap:wrap"></div>`;
document.querySelector('main').prepend(panel);
const view=byId('lab-view'),speed=byId('lab-speed'),preview=byId('lab-preview');
const baseStyle=canvas.style.cssText;
video.style.cssText=baseStyle;
screen.prepend(video);
const badge=document.createElement('span');
badge.style.cssText='position:absolute;right:12px;top:12px;z-index:1;color:white;background:#164572;padding:3px 8px;border-radius:6px;font:12px sans-serif;pointer-events:none';
badge.textContent='AI · Khung đã xử lý';
screen.append(badge);
let demoUrl=null;
function layout(){
    const live=(running||stopping)&&!demoUrl;
    const showSource=!!demoUrl||(live&&view.value!=='ai'&&!(paused&&source==='webcam'));
    const inset=showSource&&live&&view.value==='smooth'&&!!record;
    video.style.display=showSource?'block':'none';
    canvas.style.cssText=baseStyle+(inset?'inset:40px 12px auto auto;width:32%;height:32%;border:2px solid white;border-radius:8px;':'');
    canvas.style.display=!showSource||inset?'block':'none';
    badge.style.display=inset?'block':'none';
    speed.disabled=source!=='video';
    preview.disabled=source!=='video'||running||stopping;
    view.disabled=!!demoUrl;
}
function changeRate(){video.defaultPlaybackRate=video.playbackRate=source==='video'?Number(speed.value):1;}
speed.onchange=changeRate;
view.onchange=layout;
function closeDemo(){
    if(!demoUrl)return;
    video.pause();video.removeAttribute('src');video.load();
    URL.revokeObjectURL(demoUrl);demoUrl=null;preview.textContent='Xem thử';layout();
}
function explain(error){
    return error.name==='NotSupportedError'||video.error?.code===4?
        'Trình duyệt không đọc được video. Nếu tệp dùng HEVC/H.265, hãy chuyển sang WebM VP9 hoặc MP4 H.264. Đổi đuôi tệp không chuyển được codec.':error.message;
}
const playableCache=new WeakMap();
async function playable(file){
    if(playableCache.has(file))return playableCache.get(file);
    const header=new Uint8Array(await file.slice(0,4).arrayBuffer());
    if(!['73,77,75,72','0,0,1,186'].includes(header.join(',')))return file;
    if(file.size>32*1024*1024)throw Error('Tệp camera quá lớn để chuyển trong trình duyệt.');
    info('Đang chuyển MPEG-PS sang MP4 trên máy…');
    const task=new Promise((resolve,reject)=>{
        const worker=new Worker('/cv-convert.js');
        const timer=setTimeout(()=>finish(null,'Quá thời gian chuyển video.'),180000);
        function finish(data,error){
            clearTimeout(timer);worker.terminate();
            if(error)reject(Error(error));else resolve(new Blob([data],{type:'video/mp4'}));
        }
        worker.onerror=()=>finish(null,'Không nạp được bộ giải mã camera.');
        worker.onmessage=({data})=>{
            if(data.progress!=null)info('Chuyển MPEG-PS trên máy · '+data.progress+'%');
            else finish(data.data,data.error);
        };
        worker.postMessage(file);
    });
    playableCache.set(file,task);
    try{return await task;}catch(e){playableCache.delete(file);throw e;}
}
preview.onclick=async()=>{
    if(demoUrl){closeDemo();info('Đã dừng xem thử.');return;}
    const file=byId('lab-file').files[0];
    if(!file){info('Hãy chọn tệp video trước.');return;}
    lastSyncOk=false;
    let media;
    try{preview.disabled=startButton.disabled=true;media=await playable(file);}
    catch(e){info(e.message);return;}
    finally{preview.disabled=startButton.disabled=false;}
    if(source!=='video'||byId('lab-file').files[0]!==file||running)return;
    const url=demoUrl=URL.createObjectURL(media);
    preview.textContent='Dừng xem thử';layout();changeRate();video.src=url;
    try{await video.play();if(url===demoUrl)info('Xem thử trên máy · Không gửi dữ liệu đến dashboard.');}
    catch(error){if(url===demoUrl){info(explain(error));closeDemo();}}
};
video.addEventListener('ended',()=>{if(demoUrl){closeDemo();info('Đã xem hết video.');}});
const roomsByCampus={CS1:['B301A-L1','B301A-L2'],CS3:['CS3-TK1']};
function fillRooms(campus,selected){const room=byId('lab-room');room.replaceChildren(...roomsByCampus[campus].map(code=>new Option(code,code)));room.value=roomsByCampus[campus].includes(selected)?selected:roomsByCampus[campus][0];}
const assignedRoom=location.pathname.replace(/\/$/,'').match(/^\/cv\/(B301A-L1|B301A-L2|CS3-TK1)$/)?.[1];
byId('lab-campus').value=assignedRoom==='CS3-TK1'?'CS3':'CS1';
fillRooms(byId('lab-campus').value,assignedRoom||'B301A-L1');
if(assignedRoom){byId('lab-campus').disabled=true;byId('lab-room').disabled=true;byId('lab-room').title='Mã phòng được cố định theo URL camera';byId('lab-camera').value=`camera-${assignedRoom}`;}
byId('lab-campus').onchange=()=>{fillRooms(byId('lab-campus').value);byId('lab-camera').value=`camera-${byId('lab-room').value}`;};
byId('lab-room').onchange=()=>{byId('lab-camera').value=`camera-${byId('lab-room').value}`;};const styles=document.createElement('style');styles.textContent='button:disabled{opacity:.45;cursor:not-allowed}#lab-status{overflow-wrap:anywhere}#lab-downloads a{text-decoration:underline;color:#25467d}#lab-file{font-size:12px}';document.head.append(styles);
const info=text=>{byId('lab-status').textContent=lastSyncOk?`${text} · Backend đã nhận frame`:text;};
function lock(value){running=value;startButton.disabled=value;stopButton.disabled=!value;layout();for(const input of panel.querySelectorAll('input,select'))if(input!==view&&input!==speed)input.disabled=value||input.id==='lab-fusion'||Boolean(assignedRoom&&['lab-campus','lab-room','lab-camera'].includes(input.id));}
async function refreshCameras(){
    if(!navigator.mediaDevices?.enumerateDevices)return;
    const select=byId('lab-device'),previous=select.value;
    const devices=(await navigator.mediaDevices.enumerateDevices()).filter(device=>device.kind==='videoinput');
    select.replaceChildren(new Option('Camera mặc định',''));
    devices.forEach((device,index)=>select.add(new Option(device.label||`Camera ${index+1}`,device.deviceId)));
    const preferred=devices.find(device=>/integrated|built.in|internal|usb2.0 hd|hd webcam/i.test(device.label)&&!/droid|virtual|obs/i.test(device.label));
    select.value=devices.some(device=>device.deviceId===previous)?previous:(preferred?.deviceId||'');
}
const floorPath=[[0.04635416666666667, 0.7296296296296296], [0.05520833333333333, 0.7407407407407407], [0.0609375, 0.7407407407407407], [0.06458333333333334, 0.7481481481481481], [0.0703125, 0.75], [0.084375, 0.7620370370370371], [0.10416666666666667, 0.7703703703703704], [0.12083333333333333, 0.7833333333333333], [0.18177083333333333, 0.799074074074074], [0.19479166666666667, 0.8111111111111111], [0.196875, 0.8166666666666667], [0.203125, 0.8222222222222222], [0.20885416666666667, 0.8333333333333334], [0.21875, 0.8444444444444444], [0.23645833333333333, 0.8537037037037037], [0.24166666666666667, 0.8537037037037037], [0.275, 0.8759259259259259], [0.3046875, 0.8851851851851852], [0.3182291666666667, 0.8870370370370371], [0.3229166666666667, 0.8925925925925926], [0.34270833333333334, 0.8944444444444445], [0.35, 0.8981481481481481], [0.3958333333333333, 0.9], [0.4239583333333333, 0.9064814814814814], [0.45989583333333334, 0.9074074074074074], [0.4635416666666667, 0.912962962962963], [0.475, 0.9203703703703704], [0.4796875, 0.9277777777777778], [0.48854166666666665, 0.9351851851851852], [0.5020833333333333, 0.9388888888888889], [0.5088541666666667, 0.9444444444444444], [0.6135416666666667, 0.9462962962962963], [0.6239583333333333, 0.9518518518518518], [0.6697916666666667, 0.9574074074074074], [0.7036458333333333, 0.9740740740740741], [0.7135416666666666, 0.9851851851851852], [0.7182291666666667, 0.987037037037037], [0.7317708333333334, 0.9990740740740741]];
byId('lab-placement').add(new Option('D01 · Vạch sàn tự vẽ · điểm vàng 85%','floor'));
function applyPlacement(){
    const floor=byId('lab-placement').value==='floor';
    const direction=byId('lab-direction');
    direction.options[0].textContent=floor?'Trên → dưới':'Phải → trái';
    direction.options[1].textContent=floor?'Dưới → trên':'Trái → phải';
    const stairs=byId('lab-placement').value==='d05';
    byId('fusion-choice').hidden=false;
    byId('lab-confidence').value=stairs?'0.25':'0.32';
    byId('lab-direction').value=floor||stairs||source==='webcam'?'positive-to-negative':'negative-to-positive';
}
byId('lab-placement').onchange=applyPlacement;
function selectSource(value){
    if(running||stopping)return;
    closeDemo();source=value;layout();
    const door=value==='video' && /^video-test[.]mp4$/i.test(byId('lab-file').files[0]?.name??'');
    byId('line-choice').hidden=false;
    const stairs=value==='video' && /^D05[_. -]/i.test(byId('lab-file').files[0]?.name??'');
    const d01=value==='video' && /^D01[_. -]/i.test(byId('lab-file').files[0]?.name??'');
    byId('lab-placement').value=d01?(floorPath?'floor':'d01'):stairs?'d05':door?'door':'center';
    applyPlacement();
    sourceButtons.forEach((node,i)=>{node.style.background=(i===1&&value==='webcam')||(i===2&&value==='video')?'#d7e2ff':'';});
    byId('lab-initial').placeholder=value==='video'?'Đếm từng khung hình':'Tự nhận diện ở frame đầu';
    info(value==='webcam'?'USB Webcam: bấm Start Test để mở camera.':'Chọn phòng và video rồi bấm Start Test. Nhập số người ban đầu để tính theo IN/OUT, hoặc để trống để đếm từng khung hình.');
}
sourceButtons[0].disabled=true;sourceButtons[0].title='RTSP chưa hỗ trợ';sourceButtons[1].onclick=()=>{if(!running&&!stopping&&!batchBusy){if(compute.value==='kaggle')compute.value='modal';computeChanged();selectSource('webcam')}};sourceButtons[2].onclick=()=>{if(!running&&!stopping){selectSource('video');byId('lab-file').click();}};
document.querySelector('[title="Upload File"]').onclick=()=>{if(!running&&!stopping){selectSource('video');byId('lab-file').click();}};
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
    for(let i=2;i<line.length;i+=2)ctx.lineTo(line[i]*canvas.width,line[i+1]*canvas.height);
    ctx.stroke();
    ctx.restore();
}
for(const item of record.detections){const [a,b,c,d]=item.bbox_xyxy,x=a*sx,y=b*sy;ctx.strokeStyle=item.source==='edge'?'#ffbd47':item.source==='head'?'#ff60dc':'#65f5ae';if(toggles[0].checked)ctx.strokeRect(x,y,(c-a)*sx,(d-b)*sy);const text=[toggles[1].checked&&!item.source?`#${item.track_id??'new'}`:'',toggles[2].checked?`${(item.confidence*100).toFixed(1)}%`:''].filter(Boolean).join(' ');if(text){ctx.fillStyle='#002452';ctx.fillRect(x,Math.max(0,y-21),ctx.measureText(text).width+8,21);ctx.fillStyle='white';ctx.fillText(text,x+4,Math.max(15,y-5));}}
if(line&&toggles[3].checked){
    ctx.save();
    for(const {floor_anchor:pt} of record.detections){
        if(!pt)continue;
        ctx.beginPath();ctx.arc(pt[0]*sx,pt[1]*sy,4.5,0,Math.PI*2);
        ctx.strokeStyle='#172335';ctx.lineWidth=2;ctx.stroke();
        ctx.fillStyle='#ffe334';ctx.fill();
    }
    ctx.restore();
}
if(record.fusion&&toggles[0].checked){
    for(const head of record.fusion.heads){
        ctx.fillStyle=head.body<0?'#ff60dc':'#00eaff';
        ctx.beginPath();
        ctx.arc(head.x*sx,head.y*sy,4,0,2*Math.PI);
        ctx.fill();
    }
}
}
toggles.forEach(node=>node.onchange=draw);
const fusionInfo=document.createElement('div');
fusionInfo.style.cssText='font-size:13px;color:#244569;margin-top:6px';
panel.append(fusionInfo);

function show(data,image){if(paused)return;const first=!record;record=data;picture=image;if(first)layout();

draw();
const fusion=data.fusion;
fusionInfo.textContent=fusion?
    `FullBody ${fusion.body_count} · Đầu bổ sung (hồng) ${fusion.heads.filter(h=>h.body<0).length} · Sát mép (cam) ${data.detections.filter(d=>d.source==='edge').length} · Tổng khung này ${data.people_count} · Visible People hiển thị trung vị 5 khung · Head lấy mẫu ở khung ${fusion.sample_frame}`:'';
metrics[0].textContent=fusion?.stable_count??data.people_count;metrics[1].textContent=data.in_count??'—';metrics[2].textContent=data.out_count??'—';metrics[3].textContent=data.processing_ms>0?(data.video_fps??1000/data.processing_ms).toFixed(1):'—';metrics[4].textContent=`${data.processing_ms.toFixed(1)} ms`;document.querySelector('input[type="number"][value="76"]').parentElement.parentElement.parentElement.querySelector('.col-span-3 > div').textContent=data.people_count;info(`${source==='webcam'?'Webcam':'Video'} · ${(data.timestamp_ms/1000).toFixed(2)} s · frame ${data.frame_index}${data.occupancy_underflow?' · Cảnh báo: OUT vượt số có sẵn':''}`);}
const eventBody=document.querySelector('tbody');let recentEvents=[];
function events(items){recentEvents=items;eventBody.replaceChildren();for(const item of [...items].reverse()){const row=eventBody.insertRow();for(const text of [(item.timestamp_ms/1000).toFixed(2)+' s',`#${item.track_id}`,item.direction,(item.confidence*100).toFixed(1)+'%','Detected']){const cell=row.insertCell();cell.textContent=text;cell.style.padding='8px';}}}
async function waitForVideoFrame(timeoutMs=10000){const started=performance.now();while(performance.now()-started<timeoutMs){if(video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0)return;await new Promise(resolve=>requestAnimationFrame(resolve));}throw new Error('Camera opened but no video frame arrived. Check camera permissions or select another device.');}
function options(){const values={confidence:Number(byId('lab-confidence').value),camera_id:byId('lab-camera').value.trim(),room_id:byId('lab-room').value.trim()||null};const door=byId('lab-placement').value==='door';
// Leave room below the sill for the bottom of partially occluded tracks.
const stairs=byId('lab-placement').value==='d05';
if(stairs)values.d05=true;
if(source==='video')values.fusion=true;
byId('lab-size').textContent=stairs?'D05 · imgsz 1280':source==='video'?'imgsz 1280':'Webcam';
// D01 stair rail endpoints, scaled from the 1920 x 1080 camera view.
const d01=byId('lab-placement').value==='d01';
const floor=byId('lab-placement').value==='floor';
line=byId('lab-line').checked?(floor?floorPath.flat():d01?[1664/1920,309/1080,1759/1920,410/1080]:stairs?[456/1920,140/1080,444/1920,169/1080]:door?[0.55,0.54,0.55,0.94]:[0.5,0,0.5,1]):null;
hud.style.top=door?'12px':'';
hud.style.bottom=door?'auto':'';
if(line){
    values.line=[...line.slice(0,2),...line.slice(-2)];
    if(floor)values.d01_floor=true;
    values.in_direction=byId('lab-direction').value;
    values.initial_occupancy=byId('lab-initial').value!== ''?Number(byId('lab-initial').value):null;
}
return values;}
startButton.onclick=start;stopButton.onclick=()=>stop();resetButton.onclick=async()=>{if(running||stopping){info('Dừng phiên hiện tại trước khi Reset Count.');return;}clearExports();job=null;record=null;picture=null;fusionInfo.textContent='';canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);metrics.forEach(node=>node.textContent='—');events([]);byId('lab-downloads').replaceChildren();info('Đã reset. Bấm Start Test để tạo phiên mới.');};
const pauseButton=button('❚❚ Pause');
pauseButton.onclick=event=>{if(!running||!job)return;paused=!paused;layout();if(running&&source==='video'){if(paused)video.pause();else video.play();}event.currentTarget.textContent=paused?'▶ Resume':'❚❚ Pause';};
function snapshot(){if(!record){info('Chưa có frame để chụp.');return;}const a=document.createElement('a');a.download=`cv-frame-${record.frame_index}.png`;a.href=canvas.toDataURL('image/png');a.click();}
button('Snapshot').onclick=snapshot;document.querySelector('[title="Snapshot Feed"]').onclick=snapshot;document.querySelector('[title="Full Screen"]').onclick=()=>screen.requestFullscreen().catch(error=>info(error.message));
button('Compare Accuracy').onclick=()=>{if(!record){info('Chưa có frame để so sánh.');return;}const input=document.querySelector('input[type="number"][value="76"]'),manual=Number(input.value);if(input.value===''||!Number.isInteger(manual)||manual<0){info('Số đếm tay phải là số nguyên không âm.');return;}paused=true;const values=[...document.querySelectorAll('span.font-metric-stat')].slice(5),error=Math.abs(record.people_count-manual);values[0].textContent=error;values[1].textContent=manual===0?'N/A':(error/manual*100).toFixed(2)+'%';values[2].textContent='—';info(`Đã giữ frame ${record.frame_index} để so sánh. Sai số tuyệt đối ${error}. Không tính F1 từ số đếm.`);};
button('Export CSV').onclick=()=>byId('lab-downloads').querySelector('a')?.click();
// Remove misleading sample telemetry while preserving the template styling.
const replacements={'Current Occupancy':'Visible People','persons seated':'persons visible','IN: 142 − OUT: 68':'IN / OUT per session','+2 last min':'—','+1 last min':'—','416?416 Tensor':'640?640 Tensor','Target: 30 FPS':'AI · gồm độ trễ mạng','Real-Time Sync':'Measured per frame','Pre: 1.2ms':'Detector + tracker','Inf: 9.8 / Trk: 3.8':'Measured latency','Inference: CUDA @ FP16':'Modal inference','Detection Fidelity':'Detection Fidelity (not measured)','F1 Score: 0.96':'F1 not evaluated','97.4%':'—','Low Error':'Per-frame comparison','210 events logged':'Session events','Showing latest 5 of 210 events':'Up to 100 recent events','Engine: TensorRT v8.6.1':'Engine: Ultralytics','CUDA Device 0: NVIDIA A100 SXM4 80GB':'Device: Modal','Telemetry Synchronized':'SeatSense · ' + assignedRoom + '','Reading Room A - Cam 01 (1080p @ 30 FPS)':'Video / USB Webcam','Model Running: YOLO26n-P2 FullBody + ByteTrack':'YOLO26n-P2 FullBody + ByteTrack'};
for(const node of document.querySelectorAll('span'))if(node.children.length===0&&replacements[node.textContent.trim()])node.textContent=replacements[node.textContent.trim()];
document.querySelector('input[type="number"][value="76"]').value='0';metrics.forEach(node=>node.textContent='—');events([]);lock(false);selectSource('webcam');
const endpoint = '/api/v1/webcam/' + assignedRoom;

const sleep = ms => new Promise(resolve=>setTimeout(resolve, ms));
const notice = document.createElement('p');
notice.textContent = assignedRoom + ' · Webcam và video đều cập nhật số người trên dashboard khi bấm Start Test.';
panel.prepend(notice);
byId('lab-fusion').checked=true;
refreshCameras().catch(error=>info(error.message));

function clearExports(){
    urls.forEach(url=>URL.revokeObjectURL(url));
    urls=[]; frames=[]; historyEvents=[];
    byId('lab-downloads').replaceChildren();
}
function downloads(){
    if(!frames.length)return;
    const keys=Object.keys(frames[0]);
    const link=(name,label,parts)=>{
        const a=document.createElement('a');
        a.href=URL.createObjectURL(new Blob(parts));
        urls.push(a.href); a.download=assignedRoom+'-'+name; a.textContent=label;
        byId('lab-downloads').append(a);
    };
    link('counts.csv','CSV',[keys.join(',')+'\n', ...frames.map(r=>keys.map(k=>r[k]).join(',')+'\n')]);
    link('counts.jsonl','JSONL số đếm',frames.map(r=>JSON.stringify(r)+'\n'));
    link('events.jsonl','JSONL sự kiện',historyEvents.map(e=>JSON.stringify(e)+'\n'));
    link('summary.json','Summary',[JSON.stringify({frames_processed:frames.length,...frames.at(-1)})]);
}
async function request(path, body, session, keepalive=false){
    const headers={};
    const token=localStorage.getItem('seatsense_access_token')||sessionStorage.getItem('seatsense_access_token');
    if(token) headers.Authorization='Bearer '+token;
    if(session)headers['X-CV-Session']=session;
    if(body)headers['Content-Type']=typeof body==='string'?'application/json':'image/jpeg';
    const response=await fetch((compute.value==="live"?"/api/v1/cv-batch/live/"+assignedRoom:endpoint)+path,{method:'POST',headers,body,keepalive,signal:AbortSignal.timeout(60000)});
    if(response.status===204)return;
    const data=await response.json().catch(()=>null);
    if(!response.ok||!data)throw Object.assign(new Error(data?.error?.message||'Lỗi kết nối '+response.status),{status:response.status});
    return data;
}
async function sendFrame(session,index,blob){
    for(let attempt=0;;attempt++){
        try{return await request('/frames?frame_index='+index,blob,session);}
        catch(error){
            lastSyncOk=false;
            if(!running||attempt>=3||!(error instanceof TypeError||error.name==='TimeoutError'||[502,503,504].includes(error.status)))throw error;
            info('Đang kết nối lại · frame '+index);
            await sleep(800*2**attempt);
            if(!running)return;
        }
    }
}
let bench='';
async function loop(){
    const base=performance.now();
    let first=0;
    let index=0, lastTime=-1;
    while(running&&!video.ended){
        if(video.error)throw new Error('Không đọc được video. Hãy thử MP4 hoặc WebM.');
        if(paused||video.readyState<2||video.currentTime===lastTime){await sleep(30);continue;}
        const started=performance.now();
        lastTime=video.currentTime;
        const capture=document.createElement('canvas');
        const scale=Math.min(1,1920/Math.max(video.videoWidth,video.videoHeight));
        capture.width=Math.round(video.videoWidth*scale); capture.height=Math.round(video.videoHeight*scale);
        capture.getContext('2d').drawImage(video,0,0,capture.width,capture.height);
        const blob=await new Promise(resolve=>capture.toBlob(resolve,'image/jpeg',.86));
        if(!running)return;
        if(!blob)throw new Error('Không đọc được khung hình.');
        const data=await sendFrame(job,index,blob);
        if(!data)return;
        index++;
        if(data.already_saved)continue;
        lastSyncOk=true;
        const row={...data.record,source_type:source,timestamp_ms:lastTime*1000};
        notice.textContent=assignedRoom+' · '+(source==='video'?'Video':'Webcam')+' · Đã gửi về dashboard: '+(row.estimated_occupancy??row.people_count)+' người';
        const now=performance.now();
        if(!first)first=now;
        row.roundtrip_ms=Math.round(now-started);
        row.wall_ms=Math.round(now-base);
        row.avg_fps=1000*index/(now-base);
        row.warm_fps=index>1?1000*(index-1)/(now-first):null;
        bench=index+' khung · '+(row.wall_ms/1000).toFixed(2)+' s · TB '+row.avg_fps.toFixed(2)+' FPS · khung đầu '+Math.round(first-base)+' ms'+(index>1?' · sau khung đầu '+row.warm_fps.toFixed(2)+' FPS':'');
        byId('bench-live').textContent=bench;
        frames.push(row);
        for(const item of data.crossings)historyEvents.push({...item,timestamp_ms:row.timestamp_ms});
        if(data.crossings.length)events(historyEvents.slice(-100));
        show({...row,...data, timestamp_ms:row.timestamp_ms,processing_ms:performance.now()-started},capture);
        await sleep(Math.max(0,40-(performance.now()-started)));
    }
}
async function start(){
    if(running||stopping||!assignedRoom)return;
    closeDemo();changeRate();
    const values=options();
    const file=byId('lab-file').files[0];
    if(source==='video'&&!file){info('Chọn video trước khi bắt đầu.');return;}
    if(!panel.querySelector('#lab-confidence').value||!byId('lab-confidence').checkValidity()||!byId('lab-initial').checkValidity()){info('Kiểm tra thông số đếm.');return;}
    const params={source,confidence:values.confidence,line:values.line??null,
            d01_floor:!!values.d01_floor,d05:!!values.d05,in_direction:values.in_direction,initial_count:values.initial_occupancy??null};
    if(compute.value==='kaggle')return startBatch(file,params);
    if(compute.value==='live'){
        if(!byId('gpu-consent').checked)return info('Xác nhận quyền gửi hình ảnh đến Kaggle trước.');
        if(gpuState!=='ready')return info('Bật GPU và chờ trạng thái Sẵn sàng trước khi chạy.');
    }
    pauseButton.textContent='❚❚ Pause';
    bench='';byId('bench-live').textContent='';
    clearExports();events([]);paused=false;lastSyncOk=false;record=null;picture=null;
    metrics.forEach(node=>node.textContent='—');fusionInfo.textContent='';
    compute.disabled=true;lock(true);stopButton.disabled=true; info('Đang mở nguồn và kết nối '+(compute.value==='live'?'Kaggle':'Modal')+'…');
    let failure;
    try{
        if(source==='webcam'){
            const id=byId('lab-device').value;
            stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:960,max:1280},height:{ideal:540,max:720},...(id?{deviceId:{exact:id}}:{})},audio:false});
            video.srcObject=stream;
        }else video.src=fileUrl=URL.createObjectURL(await playable(file));
        await video.play();await waitForVideoFrame();
        if(fileUrl){video.pause();video.currentTime=0;}
        const result=await request('/sessions',JSON.stringify(params));
        job=result.session;
        if(fileUrl){changeRate();await video.play();}
        stopButton.disabled=false;
        pending=loop();await pending;
    }catch(error){failure=explain(error);}
    finally{
        stopping=true;running=false;stopButton.disabled=true;
        stream?.getTracks().forEach(track=>track.stop());stream=null;
        video.pause();video.srcObject=null;video.removeAttribute('src');
        if(fileUrl)URL.revokeObjectURL(fileUrl);fileUrl=null;video.load();
        if(job)try{await request('/stop',null,job);}catch(error){failure??=error.message;}
        pauseButton.textContent='❚❚ Pause';job=null;pending=null;lastSyncOk=false;stopping=false;lock(false);compute.disabled=false;downloads();
        info(failure||('Đã dừng · '+frames.length+' khung hình đã đồng bộ.'));
    }
}
function stop(){
    if(!running||!job)return;
    running=false;stopping=true;stopButton.disabled=true;
    video.pause();info('Đang lưu khung hình cuối…');
}
window.addEventListener('pagehide',()=>{
    stream?.getTracks().forEach(track=>track.stop());
    if(job&&running)request('/stop',null,job,true).catch(()=>{});
});

// Private offline jobs never publish historical counts as live room observations.
const batchPanel=document.createElement('section');
batchPanel.style.cssText='background:#f1f6ff;border:1px solid #c5d6ed;border-radius:12px;padding:12px 16px;margin:12px 0;color:#173656;font-size:14px';
batchPanel.innerHTML=`<div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
<label style="font-weight:600">Xử lý <select id="compute" style="background:white;border:1px solid #9bb4d7;border-radius:8px;padding:6px">
<option value="modal">Modal · Trực tiếp</option><option value="live">Kaggle · Giữ phiên</option><option value="kaggle">Kaggle · Video theo lô</option></select></label>
<button id="batch-check" style="text-decoration:underline">Kiểm tra tác vụ Kaggle</button>
<a href="/login" target="_blank" rel="noopener" id="batch-login" hidden>Đăng nhập SeatSense</a></div>
<div id="gpu-panel" hidden style="padding-top:10px">
<div style="display:flex;align-items:center;flex-wrap:wrap;gap:12px">
<button id="gpu-on" style="background:#164ea3;color:white;padding:6px 14px;border-radius:8px">Bật GPU</button>
<button id="gpu-off" style="color:#a12121;font-weight:600">Tắt GPU</button>
<span id="gpu-status" role="status"></span><a id="gpu-link" target="_blank" rel="noopener" hidden>Notebook ↗</a></div>
<p>Stop Test dừng nguồn. Chọn webcam hoặc video khác rồi Start Test để dùng lại GPU. Tự tắt sau 5 phút không xử lý, tối đa 2 giờ mỗi lượt. Khi đang xếp hàng, hủy trực tiếp trên Kaggle.</p>
<label><input type="checkbox" id="gpu-consent"> Tôi có quyền gửi các khung hình này qua Render tới Kaggle và cập nhật dashboard. Video cần phát được trên trình duyệt.</label>
</div><div id="batch-detail" hidden style="padding-top:10px">
<p>T4 ×2 theo khả năng cấp phát · Tối đa 32 MiB, 36.000 khung, 30 phút chạy. Không ghi vào số chỗ trực tiếp.</p>
<label><input id="batch-confirm" type="checkbox"> Tôi có quyền gửi video này đến Kaggle. Video được lưu trong dataset riêng tư đến khi tôi xóa. Tác vụ dùng hạn mức GPU.</label>
</div><div id="bench-live" style="font-weight:600;padding-top:6px"></div><div id="batch-output" role="status" style="display:flex;align-items:center;flex-wrap:wrap;gap:12px;margin-top:6px"></div>`;
panel.prepend(batchPanel);
const compute=byId('compute'),batchOut=byId('batch-output'),consent=byId('batch-confirm');
let pollBatch,batchBusy=false;
const modalNotice=notice.textContent;
function computeChanged(){
    const batch=compute.value==='kaggle';
    byId('gpu-panel').hidden=compute.value!=='live';
    if(compute.value==='live')gpuControl();
    else clearTimeout(gpuTimer);
    byId('batch-detail').hidden=!batch;
    consent.checked=false;
    notice.textContent=batch?'Kaggle · Chọn video, kiểm tra vạch đếm rồi bấm Start Test. Dừng tác vụ đã gửi trong Kaggle.':modalNotice;
    if(batch&&source!=='video')selectSource('video');
    if(batch)info('Có thể gửi H.265 dù trình duyệt không xem trước được.');
}
compute.onchange=computeChanged;
byId('lab-file').addEventListener('change',()=>{consent.checked=false;byId('gpu-consent').checked=false;});
const authToken=()=>localStorage.getItem('seatsense_access_token')||sessionStorage.getItem('seatsense_access_token');
async function batchFetch(path,params={},binary=false){
    const token=authToken();
    if(!token){byId('batch-login').hidden=false;throw Error('Hãy đăng nhập tài khoản vận hành trước.');}
    const response=await fetch('/api/v1/cv-batch/'+path,{...params,headers:{...params.headers,Authorization:'Bearer '+token},signal:AbortSignal.timeout(75000)});
    if(!response.ok){
        if(response.status===401){
            byId('batch-login').hidden=false;
            throw Error('Phiên đã hết hạn. Đăng nhập lại để cập nhật trạng thái Kaggle.');
        }
        const error=await response.json().catch(()=>null);
        throw Error(error?.error?.message||'Kaggle · lỗi '+response.status);
    }
    byId('batch-login').hidden=true;
    return binary?response.blob():response.json();
}
const steps={idle:'Chưa có tác vụ',upload:'Đang tải video lên Kaggle',preparing:'Đang chuẩn bị dữ liệu',launch:'Đang yêu cầu GPU',queued:'Đang xếp hàng',new_script:'Đã gửi',running:'Đang chạy',complete:'Hoàn tất',failed_upload:'Tải video thất bại',failed_preparing:'Chưa chuẩn bị được dữ liệu',failed_launch:'Không khởi chạy được notebook',error:'Lỗi notebook · xem Logs trên Kaggle',cancel_requested:'Đang dừng',cancel_acknowledged:'Đã dừng'};
function batchLink(title,url){
    const a=document.createElement('a');a.textContent=title;a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.style.textDecoration='underline';batchOut.append(a);
}
async function showBatch(row){
    clearTimeout(pollBatch);
    batchOut.textContent=(row.room?row.room+' · ':'')+(steps[row.state]||row.state);
    if(!row.id)return;
    if(row.retry)batchOut.textContent+=' · Trạng thái gần nhất, chưa kết nối lại được với Kaggle';
    batchLink('Dữ liệu riêng tư',row.dataset);
    if(!['upload','preparing','failed_upload'].includes(row.state))batchLink('Notebook và logs',row.notebook);
    if(['upload','preparing','launch','queued','running','new_script','cancel_requested'].includes(row.state)){
        pollBatch=setTimeout(checkBatch,12000);
    }
    if(row.state!=='complete')return;
    const output=name=>batchFetch(row.id+'/result/'+name,{},true);
    for(const name of ['counts.csv','events.jsonl','summary.json']){
        const b=document.createElement('button');b.textContent='↓ '+name;b.style.textDecoration='underline';
        b.onclick=async()=>{try{const a=document.createElement('a');a.href=URL.createObjectURL(await output(name));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);}catch(e){info(e.message)}};
        batchOut.append(b);
    }
    const report=JSON.parse(await (await output('summary.json')).text());
    const seconds=report.elapsed_seconds??report.frames/report.fps;
    const stats=[
        report.frames+' khung',
        report.fps+' FPS xử lý',
        seconds.toFixed(2)+' giây',
        report.source_fps+' FPS nguồn',
        report.devices.join(' + '),
        'IN '+(report.entered??'—')+' / OUT '+(report.exited??'—'),
        'Cuối video '+report.occupancy+' người'
    ];
    if(report.warm_fps!=null)stats.splice(2,0,report.warm_fps+' FPS sau '+report.warmup_frames+' khung đầu');
    batchOut.append(document.createTextNode(stats.join(' · ')));
}
let checkingBatch=false;
async function checkBatch(){
    if(batchBusy||checkingBatch)return;
    clearTimeout(pollBatch);
    checkingBatch=true;
    try{
        const row=await batchFetch('latest');
        await showBatch(row);
    }catch(e){
        if(!byId('batch-login').hidden){
            batchOut.textContent=e.message;
        }else if(batchOut.querySelector('button')){
            batchOut.append(document.createTextNode(' '+e.message));
        }else{
            batchOut.textContent='Chưa cập nhật được trạng thái. Tự thử lại sau 20 giây. '+e.message;
            pollBatch=setTimeout(checkBatch,20000);
        }
    }finally{checkingBatch=false;}
}
window.addEventListener('storage',event=>{
    if(event.key!=='seatsense_access_token')return;
    if(event.newValue && !byId('batch-login').hidden)checkBatch();
    if(!event.newValue){clearTimeout(pollBatch);batchOut.replaceChildren();}
});
byId('batch-check').onclick=checkBatch;
async function startBatch(file,settings){
    if(batchBusy)return;
    if(checkingBatch)return info('Đang kiểm tra tác vụ, vui lòng chờ.');
    if(!file||source!=='video')return info('Chọn một video để chạy Kaggle.');
    if(file.size>32*1024*1024)return info('Video tối đa 32 MiB.');
    if(!consent.checked)return info('Xác nhận quyền gửi video trong mục Kaggle trước.');
    closeDemo();clearTimeout(pollBatch);batchBusy=true;startButton.disabled=true;compute.disabled=true;
    batchOut.textContent='Đang gửi tác vụ…';
    try{
        const ext=file.name.split('.').pop().toLowerCase();
        const row=await batchFetch(assignedRoom+'?ext='+encodeURIComponent(ext),{method:'POST',body:file,headers:{'Content-Type':'application/octet-stream','X-CV-Options':JSON.stringify(settings)}});
        consent.checked=false;await showBatch(row);info('Có thể đóng trang. Dùng Kiểm tra tác vụ Kaggle để xem lại.');
    }catch(e){batchOut.textContent=e.message+' · Kiểm tra tác vụ trước khi gửi lại.'}
    finally{batchBusy=false;startButton.disabled=false;compute.disabled=false;}
}

let gpuTimer,gpuId,gpuState,gpuBusy=false;
async function gpuControl(action='status'){
    if(gpuBusy)return;
    clearTimeout(gpuTimer);
    const on=byId('gpu-on'),off=byId('gpu-off'),label=byId('gpu-status'),link=byId('gpu-link');
    if(action.startsWith('shutdown')&&(running||stopping))return info('Bấm Stop Test trước khi tắt GPU.');
    gpuBusy=on.disabled=off.disabled=true;
    if(action==='power')label.textContent='Đang yêu cầu GPU…';
    try{
        const row=await batchFetch('live/'+action,action==='status'?{}:{method:'POST'});
        gpuId=row.id;gpuState=row.state;
        link.hidden=!row.notebook;
        if(row.notebook)link.href=row.notebook;
        label.textContent=({off:'Đã đóng kết nối',ready:'Sẵn sàng · tự tắt sau '+row.idle+' giây nếu không gửi hình',queued:'Đang xếp hàng',running:'Đang nạp model',launch:'Đang tạo phiên',unknown:'Chưa xác nhận · kiểm tra notebook',new_script:'Đã gửi'})[row.state]||row.state;
        if(action.startsWith('shutdown'))label.textContent='Đã yêu cầu thoát · kiểm tra trạng thái trên Kaggle';
        on.disabled=gpuState!=='off';off.disabled=!gpuId||gpuState==='off';
    }catch(e){label.textContent=e.message;gpuState='unknown';off.disabled=!gpuId;}
    finally{
        gpuBusy=false;
        if(compute.value==='live')gpuTimer=setTimeout(()=>gpuControl(),10000);
    }
}
byId('gpu-on').onclick=()=>gpuControl('power');
byId('gpu-off').onclick=()=>gpuControl('shutdown/'+gpuId);
