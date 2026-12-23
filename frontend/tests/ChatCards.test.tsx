import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { QuickBook } from "../src/components/ChatCards";
import { createBooking } from "../src/services/bookingApi";
vi.mock("../src/services/bookingApi",()=>({
 getBookingAvailability:async()=>({slots:[{starts_at:"2027-01-01T01:00:00Z"}]}),
 createBooking:vi.fn(async()=>({id:57}))
}));
it("rechecks shifts and waits for confirmation",async()=>{
 const done=vi.fn();
 render(<MemoryRouter><QuickBook action={{type:"book_room",room_id:1,date:"2027-01-01",available_shifts:["08:00","10:00"],capacity:9}} studentCode="123" onBooked={done} onCancel={vi.fn()}/></MemoryRouter>);
 await screen.findByText("08:00–10:00");
 expect(screen.queryByText("10:00–12:00")).toBeNull();
 expect(createBooking).not.toHaveBeenCalled();
 fireEvent.click(screen.getByText("Xác nhận đặt phòng"));
 await waitFor(()=>expect(done).toHaveBeenCalledWith(expect.stringContaining("#57")));
 expect(createBooking).toHaveBeenCalledWith(expect.objectContaining({studentCode:"123",startsAt:"2027-01-01T01:00:00.000Z"}));
});
