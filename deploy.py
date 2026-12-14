#!/usr/bin/env python3
import base64, json, subprocess, sys, pathlib

CF = "/opt/hatch/bin/cloudflare"
BUCKET = "christmas-photo-tree"
WORKER = "christmas-tree"
HERE = pathlib.Path(__file__).parent

def execute(code):
    arg = json.dumps({"code": code})
    r = subprocess.run([CF, "execute", "--arguments-json", arg],
                       capture_output=True, text=True, timeout=300)
    print(r.stdout[:3000])
    if r.returncode != 0:
        print("STDERR:", r.stderr[:2000]); sys.exit(1)
    return r.stdout

def upload_object(key, path, content_type):
    data = pathlib.Path(path).read_bytes()
    b64 = base64.b64encode(data).decode()
    # chunked append via multipart is complex; single PUT with base64 in code
    code = f"""async () => {{
      const bin = atob({json.dumps(b64)});
      const bytes = new Uint8Array(bin.length);
      for (let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
      const r = await cloudflare.request({{method:"PUT",
        path:`/accounts/${{accountId}}/r2/buckets/{BUCKET}/objects/{key}`,
        body: bytes, contentType:{json.dumps(content_type)}}});
      return {{key:{json.dumps(key)}, size:bytes.length, success:r.success}};
    }}"""
    print(f"upload {key} {len(data)} bytes")
    execute(code)

step = sys.argv[1] if len(sys.argv) > 1 else "all"

if step in ("all", "bucket"):
    execute(f"""async () => {{
      try {{
        const r = await cloudflare.request({{method:"POST",
          path:`/accounts/${{accountId}}/r2/buckets`, body:{{name:{json.dumps(BUCKET)}}}}});
        return {{created:true, result:r.result}};
      }} catch(e) {{ return {{created:false, error:String(e)}}; }}
    }}""")

if step in ("all", "site"):
    import gzip as _gz
    (HERE / "index.html.gz").write_bytes(_gz.compress((HERE / "index.html").read_bytes(), 9))
    upload_object("site/index.html.gz", HERE / "index.html.gz", "application/gzip")
    upload_object("site/tree.html.gz", HERE / "tree.html.gz", "application/gzip")
    # default photos extracted from static version, stored in <=60KB parts
    defaults = HERE / "defaults"
    for i in range(12):
        data = (defaults / f"{i}.jpg").read_bytes()
        for j in range(0, len(data), 60000):
            part = HERE / f".part-{i}-{j//60000}"
            part.write_bytes(data[j:j+60000])
            upload_object(f"site/default/{i}.jpg.part{j//60000}", part, "application/octet-stream")
            part.unlink()

if step in ("all", "worker"):
    code_src = (HERE / "worker.js").read_text()
    b64 = base64.b64encode(code_src.encode()).decode()
    execute(f"""async () => {{
      const src = new TextDecoder().decode(Uint8Array.from(atob({json.dumps(b64)}), c=>c.charCodeAt(0)));
      const metadata = {{ main_module:"worker.js", compatibility_date:"2026-01-01",
        bindings:[{{type:"r2_bucket", name:"BUCKET", bucket_name:{json.dumps(BUCKET)}}}] }};
      const form = new FormData();
      form.append("metadata", new Blob([JSON.stringify(metadata)], {{type:"application/json"}}));
      form.append("worker.js", new Blob([src], {{type:"application/javascript+module"}}), "worker.js");
      const r = await cloudflare.request({{method:"PUT",
        path:`/accounts/${{accountId}}/workers/scripts/{WORKER}`, body:form}});
      return {{success:r.success, id:r.result && r.result.id}};
    }}""")
    # enable workers.dev route
    execute(f"""async () => {{
      try {{
        const r = await cloudflare.request({{method:"POST",
          path:`/accounts/${{accountId}}/workers/scripts/{WORKER}/subdomain`,
          body:{{enabled:true}}}});
        return {{subdomainEnabled:r.success, result:r.result}};
      }} catch(e) {{ return {{error:String(e)}}; }}
    }}""")

if step in ("all", "lifecycle"):
    execute(f"""async () => {{
      try {{
        const r = await cloudflare.request({{method:"PUT",
          path:`/accounts/${{accountId}}/r2/buckets/{BUCKET}/lifecycle`,
          body:{{rules:[{{id:"expire-shares-30d", enabled:true,
            conditions:{{prefix:"shares/"}},
            deleteObjectsTransition:{{condition:{{type:"Age", maxAge:2592000}}}}}}]}}}});
        return {{lifecycle:r.success, result:r.result}};
      }} catch(e) {{ return {{lifecycleError:String(e)}}; }}
    }}""")
print("done", step)
