export const ksh = (n) => "KSh " + Math.round(Number(n || 0)).toLocaleString("en-KE");
export const num = (n) => Number(n || 0).toLocaleString("en-KE", { maximumFractionDigits: 2 });
export const time = (t) => new Date(t).toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit" });
export const day = (t) => new Date(t).toLocaleDateString("en-KE", { day: "numeric", month: "short" });
export const first = (name) => String(name || "").trim().split(" ")[0];
export const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); };
