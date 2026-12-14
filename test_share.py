import base64,json,struct,subprocess,zlib
BASE="https://christmas-tree.christmas-photo-tree.workers.dev"
UA="Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15"
def png(rgb):
    def chunk(t,d):
        c=struct.pack(">I",len(d))+t+d;return c+struct.pack(">I",zlib.crc32(t+d)&0xffffffff)
    ihdr=struct.pack(">IIBBBBB",8,8,8,2,0,0,0)
    raw=b"".join(b"\x00"+bytes(rgb)*8 for _ in range(8))
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",ihdr)+chunk(b"IDAT",zlib.compress(raw))+chunk(b"IEND",b"")
def req(method,path,body=None):
    cmd=["curl","-sS","-A",UA,"-X",method,"-w","\n%{http_code}"]
    if body is not None: cmd+=["-H","content-type: application/json","--data-binary",json.dumps(body)]
    cmd.append(BASE+path)
    out=subprocess.run(cmd,capture_output=True,text=True,errors="replace",timeout=60).stdout
    data,code=out.rsplit("\n",1);return int(code),data
img1="data:image/png;base64,"+base64.b64encode(png((200,30,40))).decode()
img2="data:image/png;base64,"+base64.b64encode(png((30,120,220))).decode()
s,b=req("POST","/api/share",{"photos":[{"caption":"测试一","dataUrl":img1},{"caption":"测试二","dataUrl":img2}]})
print("POST share1",s,b);id1=json.loads(b)["id"]
s,b=req("GET",f"/api/share/{id1}");print("GET share1",s,b);cfg=json.loads(b)
assert [p["caption"] for p in cfg["photos"]]==["测试一","测试二"]
s,b=req("GET",cfg["photos"][0]["url"]);print("GET photo0",s,len(b))
s,b=req("POST","/api/share",{"photos":[{"caption":"测试一改","ref":f"{id1}/0"},{"caption":"测试三","dataUrl":img2}]})
print("POST share2 edit",s,b);id2=json.loads(b)["id"];assert id2!=id1
s,b=req("GET",f"/api/share/{id1}");print("GET share1 again",s,b)
assert [p["caption"] for p in json.loads(b)["photos"]]==["测试一","测试二"]
s,b=req("GET",f"/api/share/{id2}");print("GET share2",s,b)
s,b=req("POST","/api/share",{"photos":[{"caption":"x","dataUrl":"data:text/plain;base64,AAAA"}]})
print("POST bad type",s,b)
s,b=req("GET","/api/share/doesnotexist123");print("GET missing",s,b)
print("ALL OK share1="+id1+" share2="+id2)
