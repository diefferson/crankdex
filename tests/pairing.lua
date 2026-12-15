local saved,raw,broken={key="legacy",sound=false,desk=true,reminders=false},nil,false
local function copy(t)
    local d={}
    for k,v in pairs(t) do d[k]=v end
    return d
end
playdate={datastore={
    read=function() return copy(saved) end,
    write=function(t) if not broken then saved=copy(t) end end
},file={
    open=function(name)
        assert(name=="crankdex.pair")
        if raw then return {read=function(_,n) return raw:sub(1,n) end,close=function() end} end
    end,
    delete=function(name) assert(name=="crankdex.pair"); raw=nil end
}}
dofile("playdate/Source/pairing.lua")
assert(saved.protocol==2 and not saved.key and not saved.sound and saved.desk and saved.reminders==false)
local key=string.rep("ab",32)
local ticket="CD2 192.168.0.12 en "..key.."\n"
for _,bad in ipairs({"CD1 192.168.0.12 en "..key,"CD2 8.8.8.8 pt "..key,
    "CD2 172.32.1.1 pt "..key,"CD2 10.12.2.333 en "..key,ticket:sub(1,-4),ticket.."extra"}) do
    raw=bad
    assert(importPair()==false and not config.key and raw==bad)
end
raw=ticket
broken=true
assert(importPair()==false and not config.key and raw==ticket)
broken=false
assert(importPair() and not raw and saved.key==key and saved.counter==0 and L("S","Y")=="Y")
config.counter=17
persist()
raw=ticket
assert(importPair() and saved.counter==17)
raw="CD2 10.0.0.1 pt "..string.rep("cd",32)
assert(importPair() and saved.counter==0 and not raw and saved.ip=="10.0.0.1" and L("S","Y")=="S")
print("USB migration, invalid tickets, write failure, counter and key rotation OK")
