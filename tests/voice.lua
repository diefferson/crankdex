-- Demo only. The C test has already converted this synthetic recording to PCM.
local appUpdate,normal=playdate.update,onEvent
local step,stream,ready,started,size,sent
local function screen(name)
    playdate.simulator.writeToFile(playdate.graphics.getWorkingImage(),previewPath.."/"..name..".png")
end
cdRequestMic=function() end
cdMicAccess=function() return 1 end
cdRecord=function()
    stream=assert(playdate.file.open("voice.raw",playdate.file.kFileRead))
    started,size,sent=playdate.getCurrentTimeMilliseconds(),playdate.file.getSize("voice.raw"),0
    return true
end
cdStop=function(clear)
    started=nil
    if clear and stream then stream:close();stream=nil end
end
cdLevel=function()
    return math.random(200,4900),(playdate.getCurrentTimeMilliseconds()-started)*32>=size
end
cdSamples=function()
    assert(not started)
    local bytes=stream:read(2000) or ""
    sent=sent+#bytes
    return bytes,sent*100//size,sent==size
end
function onEvent(m)
    normal(m)
    if m.type=="question.requested" then step=0 end
    if m.type=="voice.result" then ready=true end
    if m.type=="voice.error" then print(m.reason) end
end
local pressed=playdate.buttonJustPressed
playdate.buttonJustPressed=function(button)
    if button==playdate.kButtonA and (step==5 or step==10 or ready==2) then return true end
    return pressed(button)
end
function playdate.update()
    -- The demo also requests a command approval. Wait for its dismissal.
    if step and not queue[1] then step=step+1 end
    appUpdate()
    if step==3 then screen("question")
    elseif step==7 then screen("menu")
    elseif step==28 then screen("voice")
    elseif sent and sent>=size//2 and sent<size//2+4000 then screen("upload") end
    if ready==true then screen("review");ready=2
    elseif ready==2 then ready=false end
end
