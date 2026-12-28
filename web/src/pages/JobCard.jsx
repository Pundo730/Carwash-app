import { useApp, Badge } from "../ui";
import { Photo } from "../photo";
import { ksh, time } from "../util";

const STATUS = { received: ["Being washed", ""], ready: ["Ready", "warn"], paid: ["Paid", "ok"], cancelled: ["Cancelled", "bad"] };

export default function JobCard({ job, children }) {
  const { services, types } = useApp();
  const svc = services.find((s) => s.id === job.service_id)?.name || "Service";
  const type = types.find((t) => t.id === job.vehicle_type_id)?.name || "";
  const [label, tone] = STATUS[job.status];
  return (
    <div className="card">
      <div className="row between"><b className="plate">{job.plate}</b><Badge tone={tone}>{label}</Badge></div>
      <div>{svc} · {type} · <b>{ksh(job.price)}</b>
        {job.discount_status === "pending" && <> <Badge tone="warn">Discount waiting</Badge></>}
        {job.discount_status === "approved" && <> <Badge>{ksh(job.list_price - job.price)} off</Badge></>}
      </div>
      <div className="muted small">{job.customer_name} · {job.customer_phone} · Keys: {job.key_location || "-"} · In at {time(job.created_at)}</div>
      <div className="muted small">Washers: {job.washers || "-"}{job.payment_method && ` · Paid by ${job.payment_method === "mpesa" ? "M-Pesa " + job.mpesa_code : "cash"}`}</div>
      {job.status === "cancelled" && <div className="muted small">Reason: {job.cancel_reason}</div>}
      <div className="thumbs"><Photo path={job.photo_in} alt="Arrival" /><Photo path={job.photo_out} alt="Finished" /></div>
      {children}
    </div>
  );
}
