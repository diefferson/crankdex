-- CD2 is provisioned through Data Disk. Neither the download nor the network
-- carries a shared bootstrap secret. Preserve display and sound on upgrades.
local pd=playdate
local store=pd.datastore
config=store.read("config") or {sound=true,desk=false,language="en"}
function persist()
    store.write(config,"config")
end
function L(pt,en)
    return config.language=="en" and en or pt
end
function privateIPv4(ip)
    local a,b,c,d=ip:match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
    if not a or tonumber(c)>255 or tonumber(d)>255 then return false end
    a,b=tonumber(a),tonumber(b)
    return (a==10 and b<=255) or (a==192 and b==168) or (a==172 and b>=16 and b<=31)
end
function importPair()
    if config.protocol~=2 then
        config={protocol=2,sound=config.sound~=false,desk=config.desk or false,
            reminders=config.reminders,language=config.language or "pt",ip="192.168.0.1"}
        persist()
    end
    local path="crankdex.pair"
    local file=pd.file.open(path,pd.file.kFileRead)
    if not file then return end
    local raw=file:read(192)
    file:close()
    if not raw then return end
    local ip,language,key=raw:match("^CD2 ([%d%.]+) (%a+) (%x+)\n?$")
    if not key or #key~=64 or (language~="en" and language~="pt") or not privateIPv4(ip) then
        return false
    end
    if key~=config.key then config.counter=0 end
    config.key,config.ip,config.language=key,ip,language
    persist()
    local saved=store.read("config") or {}
    if saved.key~=key or saved.ip~=ip then config.key=nil;return false end
    pd.file.delete(path)
    return true
end
importPair()
