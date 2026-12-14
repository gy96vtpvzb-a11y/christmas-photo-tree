// Christmas photo tree share site. Photos + configs in R2 (binding: BUCKET).
// New shares expire after 30 days (config expiry check + R2 lifecycle on shares/).
const MAX_PHOTOS = 12;
const MAX_EACH = 1.5 * 1024 * 1024;
const MAX_TOTAL = 8 * 1024 * 1024;
const TTL_MS = 30 * 24 * 3600 * 1000;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
function newId() {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const ID_RE = /^[A-Za-z0-9_-]{8,32}$/;

async function loadConfig(env, id) {
  for (const prefix of ["shares/", "initial/"]) {
    const obj = await env.BUCKET.get(prefix + id + "/config.json");
    if (obj) return { prefix, config: JSON.parse(await obj.text()) };
  }
  return null;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname;
    try {
      if (path === "/" || path === "/index.html") {
        const obj = await env.BUCKET.get("site/index.html.gz");
        if (!obj) return new Response("site not uploaded", { status: 500 });
        let html = await new Response(obj.body.pipeThrough(new DecompressionStream("gzip"))).text();
        const sid = url.searchParams.get("s");
        if (sid && ID_RE.test(sid)) {
          const found = await loadConfig(env, sid);
          if (found && !(found.config.expires && found.config.expires < Date.now())) {
            const boot = {
              id: sid,
              photos: found.config.photos.map((p, i) => ({
                src: "/api/photo/" + sid + "/" + i,
                caption: p.caption || "",
                ref: sid + "/" + i,
              })),
            };
            html = html.replace("/*__BOOT__*/null",
              JSON.stringify(boot).replace(/</g, "\\u003c"));
          }
        }
        return new Response(html, {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
        });
      }
      const defMatch = /^\/default\/(\d{1,2})\.jpg$/.exec(path);
      if (defMatch && req.method === "GET") {
        const parts = [];
        for (let i = 0; i < 4; i++) {
          const part = await env.BUCKET.get("site/default/" + defMatch[1] + ".jpg.part" + i);
          if (!part) break;
          parts.push(await part.arrayBuffer());
        }
        if (!parts.length) return new Response("not found", { status: 404 });
        let len = 0; for (const c of parts) len += c.byteLength;
        const out = new Uint8Array(len); let off = 0;
        for (const c of parts) { out.set(new Uint8Array(c), off); off += c.byteLength; }
        return new Response(out, {
          headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=86400" },
        });
      }
      if (path === "/tree.html") {
        const obj = await env.BUCKET.get("site/tree.html.gz");
        if (!obj) return new Response("tree not uploaded", { status: 500 });
        // Decompress here and return plain HTML. Sending the gzip bytes with a
        // manual content-encoding header does not survive the Cloudflare edge
        // (the header is stripped), so browsers rendered raw gzip as text.
        const body = obj.body.pipeThrough(new DecompressionStream("gzip"));
        return new Response(body, {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
        });
      }
      if (path === "/api/share" && req.method === "POST") {
        const body = await req.json().catch(() => null);
        if (!body || !Array.isArray(body.photos) || !body.photos.length)
          return json({ error: "至少要有一张照片" }, 400);
        if (body.photos.length > MAX_PHOTOS)
          return json({ error: "最多 12 张照片" }, 400);
        const id = newId();
        const now = Date.now();
        const out = [];
        let total = 0;
        for (let i = 0; i < body.photos.length; i++) {
          const p = body.photos[i] || {};
          const caption = String(p.caption || "").slice(0, 60);
          const key = "shares/" + id + "/" + i + ".jpg";
          if (p.dataUrl) {
            const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(p.dataUrl);
            if (!m) return json({ error: "照片格式不支持，请换 JPG/PNG/WebP" }, 400);
            const bin = atob(m[2]);
            if (bin.length > MAX_EACH)
              return json({ error: "有一张照片压缩后仍超过约 1.5 MB，请换小一点的" }, 400);
            total += bin.length;
            if (total > MAX_TOTAL)
              return json({ error: "照片总大小超过约 8 MB，请删掉或换小一点的" }, 400);
            const bytes = new Uint8Array(bin.length);
            for (let j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
            await env.BUCKET.put(key, bytes, { httpMetadata: { contentType: "image/jpeg" } });
          } else if (p.ref) {
            const [srcId, srcIdx] = String(p.ref).split("/");
            if (!/^\d{1,2}$/.test(srcIdx || "") || (srcId !== "default" && !ID_RE.test(srcId || "")))
              return json({ error: "照片引用无效" }, 400);
            let srcObj;
            if (srcId === "default") {
              {
              const parts = [];
              for (let i = 0; i < 4; i++) {
                const part = await env.BUCKET.get("site/default/" + srcIdx + ".jpg.part" + i);
                if (!part) break;
                parts.push(await part.arrayBuffer());
              }
              if (parts.length) {
                let len = 0; for (const c of parts) len += c.byteLength;
                const out = new Uint8Array(len); let off = 0;
                for (const c of parts) { out.set(new Uint8Array(c), off); off += c.byteLength; }
                srcObj = { arrayBuffer: async () => out.buffer };
              }
            }
            } else {
              const src = await loadConfig(env, srcId);
              if (!src || (src.config.expires && src.config.expires < now))
                return json({ error: "原分享已过期，请重新上传照片" }, 400);
              srcObj = await env.BUCKET.get(src.prefix + srcId + "/" + srcIdx + ".jpg");
            }
            if (!srcObj) return json({ error: "原照片不存在，请重新上传" }, 400);
            const buf = await srcObj.arrayBuffer();
            total += buf.byteLength;
            if (total > MAX_TOTAL)
              return json({ error: "照片总大小超过约 8 MB" }, 400);
            await env.BUCKET.put(key, buf, { httpMetadata: { contentType: "image/jpeg" } });
          } else {
            return json({ error: "有一张照片没有内容" }, 400);
          }
          out.push({ caption });
        }
        const config = { created: now, expires: now + TTL_MS, photos: out };
        await env.BUCKET.put("shares/" + id + "/config.json", JSON.stringify(config), {
          httpMetadata: { contentType: "application/json" },
        });
        return json({ id, expires: config.expires });
      }
      const shareMatch = /^\/api\/share\/([A-Za-z0-9_-]{8,32})$/.exec(path);
      if (shareMatch && req.method === "GET") {
        const id = shareMatch[1];
        const found = await loadConfig(env, id);
        if (!found) return json({ error: "not found" }, 404);
        if (found.config.expires && found.config.expires < Date.now())
          return json({ error: "expired" }, 410);
        return json({
          created: found.config.created,
          expires: found.config.expires || null,
          photos: found.config.photos.map((p, i) => ({
            caption: p.caption || "",
            url: "/api/photo/" + id + "/" + i,
          })),
        });
      }
      const photoMatch = /^\/api\/photo\/([A-Za-z0-9_-]{8,32})\/(\d{1,2})$/.exec(path);
      if (photoMatch && req.method === "GET") {
        const [, id, idx] = photoMatch;
        const found = await loadConfig(env, id);
        if (!found) return new Response("not found", { status: 404 });
        if (found.config.expires && found.config.expires < Date.now())
          return new Response("expired", { status: 410 });
        if (Number(idx) >= found.config.photos.length)
          return new Response("not found", { status: 404 });
        const obj = await env.BUCKET.get(found.prefix + id + "/" + idx + ".jpg");
        if (!obj) return new Response("not found", { status: 404 });
        return new Response(obj.body, {
          headers: {
            "content-type": "image/jpeg",
            "cache-control": "public, max-age=86400",
          },
        });
      }
      return new Response("not found", { status: 404 });
    } catch (e) {
      return json({ error: "服务器出错，请稍后再试" }, 500);
    }
  },
};
