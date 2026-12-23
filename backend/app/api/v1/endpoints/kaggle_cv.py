"""Private batch analysis. No writes to live occupancy, no shared public camera identity."""
import json
import logging
import os
import secrets
import time
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from fastapi.responses import Response
from sqlalchemy import Table, Column, String, Integer, MetaData, JSON, select, update, text
from app.api.deps import get_current_user
from app.api.errors import api_error
from app.api.v1.endpoints.webcam import ROOMS, Start
from app.db.session import get_session_factory

router = APIRouter()
log = logging.getLogger(__name__)
OWNER = "levantri11"
WEIGHTS = OWNER + "/seatsense-cv-weights-v1"
LIMIT = 32 * 1024 * 1024
jobs = Table("cv_kaggle_jobs", MetaData(),
    Column("id", String(32), primary_key=True), Column("actor", Integer, nullable=False),
    Column("room", String(30)), Column("created", Integer), Column("state", String(50)),
    Column("options", JSON))
terminal = {"error","failed","complete","cancel_acknowledged","expired"}
files = ("counts.csv","events.jsonl","summary.json")


def operator(user=Depends(get_current_user)):
    email = os.getenv("CV_KAGGLE_OPERATOR","").strip().lower()
    if not email or user.email.lower()!=email or not os.getenv("KAGGLE_API_TOKEN"):
        raise api_error(403,"cv_gpu_denied","Tài khoản chưa được cấp quyền chạy Kaggle.")
    return user.user_id


def api():
    from kaggle import api as client
    return client


def ref(identity,kind):
    return f"{OWNER}/seatsense-{kind}-{identity}"


def describe(row):
    return dict(id=row["id"], room=row["room"], state=row["state"],
        notebook="https://www.kaggle.com/code/"+ref(row["id"],"cv"),
        dataset="https://www.kaggle.com/datasets/"+ref(row["id"],"input"))


def latest(actor):
    with get_session_factory()() as db:
        jobs.create(db.get_bind(),checkfirst=True)
        return db.execute(select(jobs).where(jobs.c.actor==actor)
            .order_by(jobs.c.created.desc()).limit(1)).mappings().first()


def state(identity,value):
    with get_session_factory().begin() as db:
        db.execute(update(jobs).where(jobs.c.id==identity).values(state=value))


def notebook(options):
    root=Path(__file__).resolve().parents[3]/"services"
    shared=(root/"kaggle_shared.txt").read_text(encoding="utf8")
    worker=(root/"kaggle_worker.txt").read_text(encoding="utf-8-sig")
    return "PARAMS="+repr(options)+"\n"+worker.replace("# INSERT_SHARED_CODE",shared)


def submit(identity,opts,ext,content):
    phase="upload"
    try:
        k=api()
        dataset=ref(identity,"input")
        with TemporaryDirectory() as tmp:
            path=Path(tmp)
            (path/("source."+ext)).write_bytes(content)
            (path/"dataset-metadata.json").write_text(json.dumps(dict(
                id=dataset,title="SeatSense Input "+identity,licenses=[{"name":"other"}])))
            res=k.dataset_create_new(tmp,public=False,quiet=True,convert_to_csv=False)
            if res.status.lower()!="ok":
                raise ValueError("upload")
        phase="preparing"
        state(identity,phase)
        for attempt in range(60):
            time.sleep(4)
            status=k.dataset_status(dataset)
            if status=="ready": break
            if status in ("failed","deleted"): raise ValueError("input")
        else:
            raise TimeoutError()
        phase="launch"
        state(identity,phase)
        with TemporaryDirectory() as tmp:
            path=Path(tmp)
            (path/"task.py").write_text(notebook(opts),encoding="utf8")
            (path/"kernel-metadata.json").write_text(json.dumps(dict(
                id=ref(identity,"cv"), title="SeatSense CV "+identity,code_file="task.py",
                language="python",kernel_type="script",is_private=True,enable_gpu=True,
                enable_internet=False,dataset_sources=[WEIGHTS,dataset])))
            result=k.kernels_push(tmp,timeout="1800",acc="NvidiaTeslaT4")
            if result.error or result.invalid_dataset_sources: raise ValueError("launch")
        state(identity,"queued")
    except (Exception,SystemExit) as exc:
        log.warning("Kaggle job %s stage %s: %s",identity,phase,type(exc).__name__)
        state(identity,"failed_"+phase)


@router.get("/latest")
def current(actor=Depends(operator)):
    row=latest(actor)
    if not row: return {"state":"idle"}
    data=describe(row)
    if row["state"] in ("queued","running","new_script","cancel_requested"):
        try:
            value=api().kernels_status(ref(row["id"],"cv")).status.name.lower()
            if value!=row["state"]:
                state(row["id"],value)
                data["state"]=value
        except (Exception,SystemExit):
            data["retry"]=True
    return data


@router.post("/{room}",status_code=202)
async def start(room:str,request:Request,tasks:BackgroundTasks,actor=Depends(operator)):
    ext=request.query_params.get("ext","").lower()
    if room not in ROOMS or ext not in {"mp4","webm","avi","mkv","mov"}:
        raise api_error(422,"cv_input","Phòng hoặc loại video không hợp lệ.")
    try:
        opts=Start.model_validate_json(request.headers.get("X-CV-Options",""))
        if opts.source!="video" or opts.in_direction not in {"positive-to-negative","negative-to-positive"}:
            raise ValueError()
    except ValueError:
        raise api_error(422,"cv_input","Kiểm tra vạch đếm và chiều IN.")
    raw=bytearray()
    async for chunk in request.stream():
        if len(raw)+len(chunk)>LIMIT:
            raise api_error(413,"cv_size","Video tối đa 32 MiB.")
        raw.extend(chunk)
    # Camera exports can use an IMKH header before a MPEG-PS pack, even with .mp4 suffix.
    pack = b"\x00\x00\x01\xba"
    ps = raw.startswith(pack) or (raw.startswith(b"IMKH") and pack in raw[4:4096])
    if len(raw)<16 or not (ps or raw[4:8]==b"ftyp" or raw[:4] in (b"RIFF",b"\x1aE\xdf\xa3")):
        raise api_error(422,"cv_input","Không nhận diện được định dạng video.")
    identity=secrets.token_hex(8)
    now=int(time.time())
    row=dict(id=identity,actor=actor,created=now,room=room,state="upload",
        options=dict(opts.model_dump(),room=room))
    with get_session_factory().begin() as db:
        if db.get_bind().dialect.name=="postgresql":
            db.execute(text("SELECT pg_advisory_xact_lock(8743862)"))
        jobs.create(db.connection(),checkfirst=True)
        last=db.execute(select(jobs).order_by(jobs.c.created.desc()).limit(1)).mappings().first()
        if last and (now-last["created"]<30 or (last["state"] not in terminal
                and not last["state"].startswith("failed_") and now-last["created"]<7200)):
            raise api_error(409,"cv_busy","Đã có tác vụ hoặc vừa gửi. Kiểm tra phiên gần nhất.")
        db.execute(jobs.insert().values(**row))
    tasks.add_task(submit,identity,row["options"],ext,raw)
    return describe(row)


@router.get("/{identity}/result/{name}")
def result(identity:str,name:str,actor=Depends(operator)):
    row=latest(actor)
    if not row or row["id"]!=identity or row["state"]!="complete" or name not in files:
        raise api_error(404,"cv_result","Chưa có kết quả.")
    with TemporaryDirectory() as tmp:
        try:
            api().kernels_output(ref(identity,"cv"),tmp,file_pattern="^"+name.replace(".","[.]")+"$",quiet=True)
            return Response((Path(tmp)/name).read_bytes(),media_type="application/octet-stream",
                headers={"Content-Disposition":f'attachment; filename="{name}"'})
        except (Exception,SystemExit):
            raise api_error(502,"cv_output","Không tải được kết quả. Mở Output trên Kaggle.")

# One private, bounded GPU lease per single-process Render instance.
import asyncio
import base64
from fastapi import Header
from starlette.concurrency import run_in_threadpool
from app.api.v1.endpoints import webcam
from app.db.session import get_db


def live_code(lease):
    root = Path(__file__).resolve().parents[3]/"services"
    worker = notebook({}).split("cap=cv2.VideoCapture",1)[0]
    loop = (root/"kaggle_exchange.txt").read_text(encoding="utf-8-sig")
    stream = (root/"kaggle_stream.txt").read_text(encoding="utf-8-sig")
    return "LEASE="+repr(lease)+"\n"+worker+loop.replace("# INSERT_STREAM",stream)


class Live:
    def __init__(self,actor):
        self.actor = actor
        self.id = secrets.token_hex(8)
        self.key = secrets.token_urlsafe(32)
        self.phase = "launch"
        self.created = time.monotonic()
        self.last = self.seen = self.checked = 0
        self.queue = asyncio.Queue(maxsize=1)
        self.pending = {}
        self.lock = asyncio.Lock()

    def launch(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)
            (path/"task.py").write_text(live_code(self.key),encoding="utf8")
            (path/"kernel-metadata.json").write_text(json.dumps(dict(
                id=ref(self.id,"live"),title="SeatSense Live "+self.id,code_file="task.py",
                language="python",kernel_type="script",is_private=True,enable_gpu=True,
                enable_internet=True,dataset_sources=[WEIGHTS])))
            result = api().kernels_push(tmp,timeout="7200",acc="NvidiaTeslaT4")
            if result.error or result.invalid_dataset_sources:
                raise ValueError("launch")

    def expire(self):
        now = time.monotonic()
        if self.phase=="ready" and (now-self.last>=300 or now-self.seen>65):
            self.end()

    def end(self):
        self.phase = "off"
        for future in self.pending.values():
            future.cancel()
        if not self.queue.empty():
            self.queue.get_nowait()
        self.queue.put_nowait({"op":"exit"})

    def status(self):
        self.expire()
        return dict(state=self.phase,notebook="https://www.kaggle.com/code/"+ref(self.id,"live"),
                    id=self.id,idle=max(0,int(300-time.monotonic()+self.last)))

    async def infer(self,method,path,**kwargs):
        async with self.lock:
            self.expire()
            if self.phase!="ready":
                raise api_error(409,"gpu_off","GPU chưa sẵn sàng hoặc đã tắt.")
            key = secrets.token_hex(12)
            if "json" in kwargs:
                msg=dict(op="open",session=kwargs["json"]["session_id"],options=kwargs["json"])
            elif method=="DELETE":
                msg=dict(op="close",session=path.split("/")[-1])
            else:
                msg=dict(op="frame",session=path.split("/")[-2],index=kwargs["params"]["frame_index"],
                         image=base64.b64encode(kwargs["content"]).decode())
            self.last = time.monotonic()
            future = self.pending[key] = asyncio.get_running_loop().create_future()
            try:
                self.queue.put_nowait(dict(msg,id=key))
                reply = await asyncio.wait_for(asyncio.shield(future),45)
                if reply.get("error"):
                    raise api_error(409,"gpu_tracking","Lỗi nhận diện. Dừng và mở lại nguồn.")
                return reply["result"]
            except (asyncio.TimeoutError,asyncio.QueueFull):
                self.end()
                raise api_error(504,"gpu_timeout","GPU không phản hồi, đã đóng phiên.")
            except asyncio.CancelledError:
                if not future.cancelled():
                    raise
                raise api_error(409,"gpu_off","Đã tắt GPU.")
            finally:
                self.pending.pop(key,None)


_live = None


@router.post("/live/exchange")
async def exchange(request:Request):
    gpu = _live
    if not gpu or not secrets.compare_digest(request.headers.get("authorization","").encode(),
                                              ("Bearer "+gpu.key).encode()):
        raise api_error(403,"lease","Invalid lease")
    gpu.expire()
    if gpu.phase=="off":
        return {"op":"exit"}
    reply = await request.json()
    if not gpu.last:
        gpu.last = time.monotonic()
    gpu.phase = "ready"
    gpu.seen = time.monotonic()
    future = gpu.pending.get(reply.get("id"))
    if future and not future.done():
        future.set_result(reply)
    try:
        return await asyncio.wait_for(gpu.queue.get(),min(15,max(.01,300+gpu.last-time.monotonic())))
    except asyncio.TimeoutError:
        gpu.expire()
        return {"op":"exit" if gpu.phase=="off" else "wait"}


@router.post("/live/power")
async def power(actor=Depends(operator)):
    global _live
    if _live and _live.status()["state"]!="off":
        if _live.actor!=actor:
            raise api_error(409,"gpu_busy","GPU đang được sử dụng.")
        return _live.status()
    gpu = _live = Live(actor)
    try:
        await run_in_threadpool(gpu.launch)
        if gpu.phase=="launch":
            gpu.phase="queued"
    except (Exception,SystemExit):
        if gpu.phase=="launch":
            gpu.phase="unknown"
    return gpu.status()


@router.get("/live/status")
async def live_status(actor=Depends(operator)):
    gpu = _live
    if not gpu or gpu.actor!=actor:
        return dict(state="off")
    if gpu.phase in ("queued","running","unknown","new_script") and time.monotonic()-gpu.checked>20:
        gpu.checked=time.monotonic()
        try:
            phase=await run_in_threadpool(lambda:api().kernels_status(ref(gpu.id,"live")).status.name.lower())
            if gpu.phase not in ("ready","off"):
                gpu.phase="off" if phase in terminal else phase
        except (Exception,SystemExit):
            pass
    return gpu.status()


@router.post("/live/shutdown/{identity}")
async def shutdown(identity:str,actor=Depends(operator)):
    if not _live or _live.actor!=actor or _live.id!=identity:
        raise api_error(409,"gpu_changed","Kiểm tra lại phiên GPU.")
    _live.end()
    return _live.status()


def owned(actor):
    if not _live or _live.actor!=actor:
        raise api_error(409,"gpu_off","Chưa mở GPU.")
    return _live


@router.post("/live/{room}/sessions",status_code=201)
async def live_open(room:str,payload:Start,actor=Depends(operator),user=Depends(get_current_user),db=Depends(get_db)):
    gpu=owned(actor)
    return await webcam.handle_start(room,payload,user,db,gpu.infer,gpu.id)


@router.post("/live/{room}/frames")
async def live_frame(room:str,frame_index:int,request:Request,x_cv_session:str=Header(),
                     actor=Depends(operator),user=Depends(get_current_user)):
    gpu=owned(actor)
    return await webcam.handle_frame(room,request,frame_index,x_cv_session,user,gpu.infer,gpu.id)


@router.post("/live/{room}/stop",status_code=204)
async def live_close(room:str,x_cv_session:str=Header(),actor=Depends(operator),user=Depends(get_current_user)):
    gpu=owned(actor)
    return await webcam.handle_stop(room,x_cv_session,user,gpu.infer,gpu.id)
