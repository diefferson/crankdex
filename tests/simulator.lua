local update=playdate.update
local started=playdate.getCurrentTimeMilliseconds()
local realEvent=onEvent
local sent,requested=false,false
function onEvent(m)
    print("RX "..m.type)
    if net.demo and m.type=="approval.requested" then m.cwd="~/Developer/catalog" end
    realEvent(m)
    if m.type=="session.snapshot" and not requested and net.demo then
        requested=true
        net.send({type="history.request",id=m.sessions[1].id})
    end
    if m.type=="approval.requested" and net.demo and not sent then
        sent=m.id
    end
end
local previous=""
function playdate.update()
    update()
    if previous~=net.status then print("NET "..net.status);previous=net.status end
    if sent and type(sent)=="string" and playdate.getCurrentTimeMilliseconds()-started>12000 then
        net.send({type="approval.respond",id=sent,decision="deny"})
        sent=true
    end
end
