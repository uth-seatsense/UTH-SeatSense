import json
from pathlib import Path
from types import SimpleNamespace as NS
from unittest.mock import Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.v1.endpoints import kaggle_cv as cv

@pytest.fixture
def env(monkeypatch):
    factory=sessionmaker(bind=create_engine("sqlite://",poolclass=StaticPool,connect_args={"check_same_thread":False}))
    monkeypatch.setattr(cv,"get_session_factory",lambda:factory)
    monkeypatch.setenv("KAGGLE_API_TOKEN","test-key-only")
    monkeypatch.setenv("CV_KAGGLE_OPERATOR","owner@example.com")
    monkeypatch.setattr(cv,"time",NS(time=lambda:100,sleep=lambda _:None))
    user=NS(email="owner@example.com",user_id=4)
    k=Mock()
    monkeypatch.setattr(cv,"api",lambda:k)
    app=FastAPI()
    app.include_router(cv.router)
    app.dependency_overrides[cv.get_current_user]=lambda:user
    return TestClient(app),k,user

def send(c,source="video",body=b"0000ftypisom123456789"):
    return c.post("/B301A-L1?ext=mp4",headers={"X-CV-Options":json.dumps({"source":source})},content=body)

def test_deny_other_users_even_if_camera_public(env):
    c,k,user=env
    user.email="other@example.com"
    assert send(c).status_code==403
    assert c.get("/latest").status_code==403
    assert not k.mock_calls

def test_invalid_input(env):
    c,k,_=env
    assert send(c,"webcam").status_code==422
    assert send(c,body=b"bad video").status_code==422
    assert send(c,body=b"IMKH"+bytes(64)).status_code==422
    assert not k.mock_calls

@pytest.mark.parametrize("clip",[b"0000ftypisom123456789",b"IMKH"+bytes(36)+b"\x00\x00\x01\xba"+bytes(24)])
def test_offline_batch(env,clip):
    c,k,_=env
    meta={}
    def launch(folder,**kwargs):
        meta.update(json.loads((Path(folder)/"kernel-metadata.json").read_text()))
        code=(Path(folder)/"task.py").read_text(encoding="utf8")
        compile(code,"task","exec")
        assert 'test-key-only' not in code
        assert kwargs["acc"]=="NvidiaTeslaT4"
        return NS(error="",invalid_dataset_sources=[])
    k.dataset_create_new.return_value.status="ok"
    k.dataset_status.return_value="ready"
    k.kernels_push.side_effect=launch
    k.kernels_status.return_value.status.name="RUNNING"
    response=send(c,body=clip)
    assert response.status_code==202
    assert meta["is_private"] and not meta["enable_internet"]
    assert not k.dataset_create_new.call_args.kwargs["public"]
    assert c.get("/latest").json()["state"]=="running"
    assert send(c).status_code==409
    k.kernels_status.return_value.status.name="COMPLETE"
    assert c.get("/latest").json()["state"]=="complete"
    assert c.get("/bad/result/summary.json").status_code==404
    path="/"+response.json()["id"]+"/result/"
    assert c.get(path+"task.py").status_code==404
    k.kernels_output.side_effect=lambda ref,tmp,**kwargs:(Path(tmp)/"summary.json").write_bytes(b"{}")
    assert c.get(path+"summary.json").content==b"{}"

def test_failed_upload_never_launches_gpu(env):
    c,k,_=env
    k.dataset_create_new.side_effect=RuntimeError("private")
    assert send(c).status_code==202
    assert c.get("/latest").json()["state"]=="failed_upload"
    k.kernels_push.assert_not_called()

def test_live_worker_and_lifecycle(env,monkeypatch):
    import time
    client,k,user=env
    monkeypatch.setattr(cv,"time",time)
    monkeypatch.setattr(cv,"_live",None)
    k.kernels_push.return_value=NS(error=None,invalid_dataset_sources=[])
    with client:
        first=client.post("/live/power").json()
        assert first["state"]=="queued"
        assert client.post("/live/power").json()==first
        assert k.kernels_push.call_count==1
        gpu=cv._live
        code=cv.live_code(gpu.key)
        compile(code,"task.py","exec")
        assert "def analyze(" in code and "test-key-only" not in code
        assert gpu.key not in str(first)
        assert client.post("/live/exchange",json={}).status_code==403
        assert client.post("/live/shutdown/other").status_code==409
        assert client.post("/live/shutdown/"+first["id"]).json()["state"]=="off"
        assert client.post("/live/exchange",headers={"Authorization":"Bearer "+gpu.key},json={}).json()=={"op":"exit"}


def test_live_reuse_and_idle(monkeypatch):
    import asyncio,time
    async def run():
        gpu=cv.Live(1)
        monkeypatch.setattr(cv,"_live",gpu)
        gpu.phase="ready"
        gpu.last=gpu.seen=time.monotonic()
        for identity in ["a","b"]:
            task=asyncio.create_task(gpu.infer("POST","/webcam/sessions",json={"session_id":identity}))
            msg=await asyncio.wait_for(gpu.queue.get(),1)
            assert msg["session"]==identity
            gpu.pending[msg["id"]].set_result({"result":{"session_id":identity}})
            assert await task=={"session_id":identity}
        gpu.last-=301
        assert gpu.status()["state"]=="off"
    asyncio.run(run())
