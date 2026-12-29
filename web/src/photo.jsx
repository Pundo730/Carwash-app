import { useEffect, useState } from "react";
import { db } from "./supabase";

// Shrinks a camera photo and makes it a JPEG, so it uploads fast on mobile data.
// Contract pages use a bigger size, so small print stays readable, and no stamp, which would cover text.
export function shrink(file, { max = 1000, stamp = true } = {}) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0, c.width, c.height);
      // Stamp the date and time on the photo itself, for the audit trail.
      if (stamp) {
        const text = new Date().toLocaleString("en-KE");
        g.font = `${Math.max(14, Math.round(c.width / 36))}px sans-serif`;
        const w = g.measureText(text).width + 16;
        g.fillStyle = "rgba(0,0,0,.55)";
        g.fillRect(8, c.height - 40, w, 32);
        g.fillStyle = "#fff";
        g.fillText(text, 16, c.height - 17);
      }
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error("The photo couldn't be read."))), "image/jpeg", 0.7);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("The photo couldn't be read. Try again.")); };
    img.src = url;
  });
}

export async function uploadPhoto(file, label) {
  const blob = await shrink(file);
  const d = new Date();
  const path = `jobs/${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}/${crypto.randomUUID()}-${label}.jpg`;
  const { error } = await db.storage.from("car-photos").upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw new Error("The photo didn't upload. Check the signal and try again.");
  return path;
}

const cache = new Map();
export function Photo({ path, alt }) {
  const [src, setSrc] = useState(cache.get(path) || "");
  useEffect(() => {
    let live = true;
    if (!path || cache.has(path)) return;
    db.storage.from("car-photos").createSignedUrl(path, 3600).then(({ data }) => {
      if (data?.signedUrl) { cache.set(path, data.signedUrl); if (live) setSrc(data.signedUrl); }
    });
    return () => { live = false; };
  }, [path]);
  if (!path) return null;
  return src ? <a href={src} target="_blank" rel="noreferrer"><img className="thumb" src={src} alt={alt} /></a> : <span className="thumb" />;
}

// A camera button. The file input uses the back camera on phones.
export function CameraInput({ label, onFile, done }) {
  return (
    <label className={"camera" + (done ? " done" : "")}>
      <input type="file" accept="image/*" capture="environment" onChange={(e) => e.target.files[0] && onFile(e.target.files[0])} />
      {done ? "✓ " : "📷 "}{label}
    </label>
  );
}
