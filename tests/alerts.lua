function L(pt,en) return pt end
-- Run the production UI with a deterministic clock and a spy for the synth.
local t,pressed,reduced,mode,notes,borders,icons=0,nil,false,nil,{},0,0
local function noop() end
local function off() return false end
local tone={setADSR=noop,stop=noop,isPlaying=off}
function tone:playNote(hz) notes[#notes+1]=hz end
local menu={addMenuItem=noop,addCheckmarkMenuItem=noop}
function menu:addOptionsMenuItem(name,items,initial,callback)
    assert(name=="Som" and initial=="Repetir")
    mode=callback
end
local gfx=setmetatable({
    font={new=function() return {getTextWidth=function(_,s) return #s*9 end,drawText=noop} end},
    drawRect=function(_,y) if y>=31 then borders=borders+1 end end,
    fillCircleAtPoint=function(x,y) if x==20 and y==223 then icons=icons+1 end end
},{__index=function() return noop end})
playdate={graphics=gfx,getCurrentTimeMilliseconds=function() return t end,
    sound={synth={new=function() return tone end}},keyboard={isVisible=off},
    getReduceFlashing=function() return reduced end,
    getBatteryPercentage=function() return 50 end,getCrankTicks=function() return 0 end,
    getSystemMenu=function() return menu end,display={setRefreshRate=noop},setAutoLockDisabled=noop,
    kButtonA="A",kButtonB="B",buttonJustPressed=function(k) return k~=nil and k==pressed end,buttonIsPressed=off}
config={sound=true,key="test"}
persist=noop
net={update=noop,status="Online",online=true,replies={},send=noop}
dofile("playdate/Source/alerts.lua")
dofile("playdate/Source/composer.lua")
dofile("playdate/Source/ui.lua")
local function frame(ms,key)
    t,pressed,borders,icons=t+ms,key,0,0
    playdate.update()
end
local function expect(s)
    assert(table.concat(notes,",")==s,"expected "..s.." got "..table.concat(notes,","))
    notes={}
end
local function question(id,seconds)
    onEvent({type="question.requested",id=id,project="playdate",question="Seguir?",seconds=seconds,options={"Sim"}})
    frame(0)
end
local function task(state,pending)
    onEvent({type="session.snapshot",sessions={{id="1",project="playdate",title="Teste",state=state,needsReply=pending}}})
    frame(0)
end
task("done")
task("running")
task("done",true)
expect("")
question("q",120)
assert(borders>0)
frame(200)
expect("740,1109")
frame(29799)
expect("")
frame(1)
frame(200)
expect("740,1109")
onEvent({type="approval.requested",id="a",cwd="test",command="go test",reason="",seconds=30})
frame(0)
frame(150)
frame(150)
expect("1175,1175,1175")
frame(29700)
expect("740") -- the underlying question is due again, the approval expired
onEvent({type="request.resolved",id="a",decision="mac"})
frame(0,"B")
frame(30000)
expect("")
mode("Uma vez")
question("q2",90)
frame(200)
frame(30000)
expect("740,1109")
onEvent({type="question.resolved",id="q2",status="answered"})
mode("Mudo")
reduced=true
question("q3",90)
assert(borders==3 and not newAlerts().headerPulse())
frame(30000)
assert(borders==3)
expect("")
frame(0,"B")
mode("Repetir")
question("q4",30)
frame(200)
frame(29800)
expect("740,1109")
task("running")
task("stopped")
expect("")
task("running")
task("done")
assert(icons==1)
frame(150)
frame(150)
frame(150)
expect("523,659,784,1047")
task("running")
task("failed")
assert(icons==1)
frame(250)
expect("698,392")
question("error-1",15)
frame(250)
expect("698,392")
frame(0,"B")
local a=newAlerts()
local q={deadline=t+65000}
a.update(q,"question",true)
expect("")
a.update(q,"question",false)
t=t+200
a.update(q,"question",true)
expect("740")
onOffline()
frame(31000)
expect("")
print("OK: sons, 30 s, prazos, fila, dispensa, modos, ícones, redução de flashes e microfone")

-- Move an open chat between tabs, then verify empty tabs and legacy snapshots.
playdate.kButtonLeft,playdate.kButtonRight="left","right"
local r={id="r",project="app",title="Recent",state="done",version=1}
local p={id="p",project="app",title="Pinned",state="done",version=1}
local requests={}
net.send=function(m) if m.type=="history.request" then requests[#requests+1]=m.id end return true end
onEvent({type="session.snapshot",sessions={r},pinned={p}})
frame(1,"A")
frame(1,"right")
frame(1,"A")
assert(requests[1]=="p")
onEvent({type="session.snapshot",sessions={r,p},pinned={}})
assert(requests[2]=="p")
frame(1,"B")
frame(1,"left")
frame(1,"A")
assert(#requests==2)
frame(1,"right")
frame(1,"A")
assert(requests[3]=="p")
onEvent({type="session.snapshot",sessions={r}})
frame(1,"A")
assert(requests[4]=="r")
print("OK: abas, seleção ao desafixar, lista vazia e compatibilidade")
