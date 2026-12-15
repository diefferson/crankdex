function L(pt,en) return pt end
-- Exercise the real composer with a fake clock, buttons, microphone and slow Wi-Fi.
local function noop() end
local now,held,recording,ready,remaining,title,events,discarded
playdate={
    graphics=setmetatable({},{__index=function() return noop end}),
    keyboard={isVisible=function() return false end},
    getCurrentTimeMilliseconds=function() return now end,
    buttonIsPressed=function() return held end
}
dofile("playdate/Source/composer.lua")
local view={
    title=function(t) title=t end,clamp=function(v,a,b) return math.min(b,math.max(a,v)) end,
    wrap=noop,footer=noop,badge=noop,notify=noop,text=noop,showLines=noop
}
cdRequestMic=noop
cdMicAccess=function() return 1 end
cdRecord=function() recording=true;return true end
cdLevel=function() assert(recording);return 3200,false end
cdStop=function(clear) recording=false;discarded=clear end
cdSamples=function()
    assert(not recording and not discarded and ready)
    remaining=remaining-1
    return "pcm",(4-remaining)*25,remaining==0
end
net={online=true,input=true,voice=true,replies={},audioReady=function() return ready end}
net.send=function(m)
    assert(not recording)
    events[#events+1]=m.type
    return true
end
net.audio=function(id,pcm)
    assert(id=="00000001" and pcm=="pcm")
    return net.send({type="chunk"})
end
local function start(hold)
    now,held,recording,ready,remaining,events,discarded=0,hold,false,false,4,{},false
    local c=newComposer(view)
    local target={id="chat",project="test"}
    c.chat(target,true)
    if hold then now=420;c.chat(target,false)
    else c.draw(0,0,true,false) end
    c.draw(0,0,false,false)
    assert(recording)
    return c
end
for _,hold in ipairs({true,false}) do
    for _,duration in ipairs({12000,60000}) do
        local c=start(hold)
        local t=now
        for _,ms in ipairs({4000,5000,11000,duration-1}) do
            now=t+ms
            c.draw(0,0,false,false)
            assert(recording and #events==0 and title=="REC  /  test")
        end
        now=t+duration
        if duration<60000 then held=false end
        c.draw(0,0,not hold and duration<60000,false)
        assert(not recording and not discarded and events[1]=="voice.start")
        now=now+6000
        c.draw(0,0,false,false)
        assert(remaining==4 and title=="ENVIANDO")
        ready=true
        c.draw(0,0,false,false)
        assert(remaining==2)
        c.draw(0,0,false,false)
        assert(discarded and table.concat(events,",")=="voice.start,chunk,chunk,chunk,chunk,voice.finish")
        c.event({type="voice.result",id="00000001",text="Olá"})
        c.draw(0,0,false,false)
        assert(title=="REVISAR" and #events==6)
    end
    local c=start(hold)
    c.draw(0,0,false,true)
    assert(discarded and #events==0)
    c=start(hold)
    now=61000
    c.draw(0,0,false,false)
    c.draw(0,0,false,true)
    assert(discarded and events[2]=="voice.cancel")
end
print("OK: segurar A e menu, 12 e 60 s, rede lenta, revisão e cancelamento")
