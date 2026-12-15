-- Appended to the compiled demo UI only. Capture real Playdate framebuffers.
local function capture(name,draw)
    g.clear(g.kColorWhite)
    draw()
    pd.simulator.writeToFile(g.getWorkingImage(),previewPath.."/"..name..".png")
end
local normalEvent=onEvent
function onEvent(m)
    normalEvent(m)
    if not net.demo then return end
    if m.type=="session.snapshot" then
        capture("home",drawHome)
        capture("done",function()
            drawHome()
            alerts.banner("done","Done: catalog",text)
        end)
        capture("error",function()
            drawHome()
            alerts.banner("error","Failed: catalog",text)
        end)
        capture("sessions",drawList)
        assert(tabs and #pinned==1)
        switchList(true)
        capture("pinned",drawList)
        switchList(false)
        openSession(1)
    elseif m.type=="history" then
        capture("chat",frame)
    elseif m.type=="approval.requested" then
        capture("approval",frame)
    end
end
