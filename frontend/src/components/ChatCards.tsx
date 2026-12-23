import { useEffect, useState, useRef } from "react";
import { Link } from "react-router-dom";
import { createBooking, getBookingAvailability, type BookingRequest } from "../services/bookingApi";

export type Action = {type:string; room_id?:number; label?:string; date?:string;
  available_shifts?:string[]; capacity?:number; participant_count?:number;
  start_time?:string; duration_minutes?:number; purpose?:BookingRequest["purpose"]};
export type RoomCard = {room_id:number;label:string;room_type?:string;campus_code?:string;
  current_count?:number;capacity?:number;available_seats?:number;data_status?:string;recorded_at?:string};

export function DensityCard({room}:{room:RoomCard}){
  const current=room.current_count, capacity=room.capacity;
  const valid=room.data_status==="fresh" && current!=null && capacity!=null && capacity>0 && room.available_seats!=null;
  const percent=valid? Math.round(current*100/capacity):0;
  const status=room.data_status==="offline"?"Mất tín hiệu":room.data_status==="stale"?"Dữ liệu đã cũ":"Chưa đủ dữ liệu";
  return <section className="owl-card" aria-label={room.label}>
    <strong>{room.label}</strong>
    {valid ? <>
      <div className="owl-row"><span>{current}/{capacity} người</span><b>{percent}%</b></div>
      <progress max="100" value={Math.min(100,percent)} style={{accentColor:percent>70?"#cc6200":"#008476"}}/>
      <b>Ước tính còn {room.available_seats} chỗ</b>
    </> : <span role="status">{status}</span>}
    <small>{room.campus_code} {room.recorded_at && " · Ghi nhận "+new Date(room.recorded_at).toLocaleString("vi-VN",{timeZone:"Asia/Ho_Chi_Minh"})}</small>
  </section>;
}

export function QuickBook({action,studentCode,onBooked,onCancel}:{action:Action;studentCode:string;onBooked:(message:string)=>void;onCancel:()=>void}){
  const [shifts,setShifts]=useState<string[]>([]);
  const [start,setStart]=useState(action.start_time||"");
  const [count,setCount]=useState(action.participant_count||6);
  const [code,setCode]=useState(studentCode);
  const [purpose,setPurpose]=useState<BookingRequest["purpose"]>(action.purpose||"group");
  const [busy,setBusy]=useState(false), [error,setError]=useState("");
  const [refresh,reload]=useState(0);
  const sending=useRef(false);
  const max=action.capacity||6;
  useEffect(()=>{
    const abort=new AbortController();
    setShifts([]);setError("");
    getBookingAvailability(action.room_id!,action.date!,abort.signal).then(result=>{
      if(abort.signal.aborted)return;
      const times:string[]=result.slots.map((slot:{starts_at:string})=>new Date(slot.starts_at)
        .toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit",timeZone:"Asia/Ho_Chi_Minh"}))
        .filter((time:string)=>action.available_shifts?.includes(time));
      setShifts(times);
      setStart(prev=>prev ? (times.includes(prev)?prev:"") : (action.start_time?"":times[0]||""));
      if(times.length && action.start_time && !times.includes(action.start_time))
        setError("Ca ban đầu đã hết chỗ. Vui lòng chọn lại ca.");
      if(!times.length)setError("Các ca này đã hết chỗ. Hãy chọn phòng hoặc ngày khác.");
    }).catch(()=>{if(!abort.signal.aborted)setError("Không tải được ca trống. Hãy thử lại.")});
    return ()=>abort.abort();
  },[action,refresh]);
  async function confirm(){
    if(sending.current || !shifts.includes(start) || count<6 || count>max)return;
    if(!/^\d*$/.test(code)){setError("MSSV chỉ gồm chữ số.");return;}
    sending.current=true;setBusy(true);setError("");
    try{
      const from=new Date(action.date+"T"+start+":00+07:00");
      const booking=await createBooking({roomId:action.room_id!, startsAt:from.toISOString(),
        endsAt:new Date(from.getTime()+7200000).toISOString(),participantCount:count,studentCode:code||undefined,purpose});
      onBooked("Đã đặt thành công · "+action.label?.replace(/^Đặt /,"")+" · "+action.date+" · "+start+" · Mã lượt đặt #"+booking.id);
    }catch(e){
      setError((e as Error).message||"Chưa xác nhận được lượt đặt. Hãy kiểm tra Lịch đặt trước khi thử lại.");
      setShifts([]);
    }finally{sending.current=false;setBusy(false)}
  }
  return <section className="owl-card owl-book">
    <strong>Phiếu đặt nhanh trong chat</strong>
    <span>{action.label?.replace(/^Đặt /,"")} · {action.date}</span>
    <small>Chọn ca 2 giờ · Giờ Việt Nam</small>
    <div className="owl-shifts">{shifts.map(time=><button key={time} disabled={busy} aria-pressed={start===time}
      onClick={()=>{setStart(time);setError("")}}>{time}–{String(Number(time.slice(0,2))+2).padStart(2,"0")+time.slice(2)}</button>)}</div>
    {!shifts.length&&!error&&<span>Đang kiểm tra lịch…</span>}
    <label>Mục đích<select disabled={busy} value={purpose} onChange={e=>setPurpose(e.target.value as BookingRequest["purpose"])}>
      <option value="group">Học nhóm</option><option value="research">Nghiên cứu</option><option value="discussion">Thảo luận</option></select></label>
    <div className="owl-row"><span>Số người (6–{max})</span>
      <button disabled={busy||count<=6} onClick={()=>setCount(count-1)}>−</button>{count}
      <button disabled={busy||count>=max} onClick={()=>setCount(count+1)}>+</button></div>
    <label>MSSV đại diện (tùy chọn)<input inputMode="numeric" disabled={busy} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,""))}/></label>
    {error&&<div role="alert">{error} <button disabled={busy} onClick={()=>reload(refresh+1)}>Kiểm tra lại</button> <Link to="/my-bookings">Lịch đặt</Link></div>}
    <div className="owl-row"><button disabled={busy} onClick={onCancel}>Đóng</button>
      <button className="owl-primary" onClick={confirm} disabled={busy||!shifts.includes(start)}>{busy?"Đang đặt…":"Xác nhận đặt phòng"}</button></div>
  </section>;
}
