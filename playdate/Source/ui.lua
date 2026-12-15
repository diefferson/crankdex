local pd=playdate
local g=pd.graphics
local font=g.font.new("Roobert-11-Medium")
local now=pd.getCurrentTimeMilliseconds
local alerts=newAlerts()
local states={running=L("Em curso","Running"),done=L("Pronta","Done"),idle=L("Pausada","Idle"),stopped=L("Parou","Stopped"),failed=L("Erro","Error")}
local sessions,queue={},{}
local recent,pinned={},{}
local tabs,showPinned=false,false
local cursors={1,1}
local page,selected,offset,older,lines,unread="home",1,0,0,{},false
local loading,hold,choice,requestLines,requestScroll,notice,expires,noticeKind
local digits,cursor,editingAddress
local row=23
local composer

local function clamp(x,lo,hi) return math.max(lo,math.min(hi,x)) end
local function text(s,x,y,w)
    s=tostring(s)
    if w and font:getTextWidth(s)>w then
        local a=""
        for c in s:gmatch("[\1-\127\194-\244][\128-\191]*") do
            if font:getTextWidth(a..c.."...")>w then break end
            a=a..c
        end
        s=a.."..."
    end
    font:drawText(s,x,y)
end
local function inverted(on)
    g.setImageDrawMode(on and g.kDrawModeInverted or g.kDrawModeCopy)
end
local function badge(s,x,y,w)
    g.fillRoundRect(x,y,w,25,6)
    inverted(true)
    text(s,x+7,y+2,w-14)
    inverted(false)
end
local function title(s,right,light)
    if light then g.drawRect(0,0,400,31) else g.fillRect(0,0,400,31) end
    inverted(not light)
    text(s,11,5,240)
    right=right or net.status
    text(right,389-font:getTextWidth(right),5)
    inverted(false)
end
local function footer(left,right)
    g.drawLine(10,208,389,208)
    text(left,11,214,192)
    text(right,389-font:getTextWidth(right),214)
end
local function notify(s,kind)
    notice,expires,noticeKind=s,now()+(kind and 3500 or 2100),kind
    if kind then alerts.play(kind) end
end
local function wrap(dst,s)
    -- Measure the full line, including the font's tracking and kerning.
    -- Keep whitespace in the command, including repeated spaces.
    for part in (s.."\n"):gmatch("(.-)\n") do
        local line=""
        for word in part:gmatch("%s*%S+%s*") do
            if line~="" and font:getTextWidth(line..word)>365 then
                dst[#dst+1],line=line,""
            end
            if font:getTextWidth(word)>365 then
                for c in word:gmatch("[\1-\127\194-\244][\128-\191]*") do
                    if font:getTextWidth(line..c)>365 then
                        dst[#dst+1],line=line,""
                    end
                    line=line..c
                end
            else
                line=line..word
            end
        end
        dst[#dst+1]=line
    end
end
local function showLines(t,scroll,n)
    for i=1,n do
        local s=t[i+scroll]
        if s then
            if type(s)=="table" then badge(s[1],11,33+(i-1)*row,79)
            else text(s,12,35+(i-1)*row) end
        end
    end
    if #t>n then
        local height=n*row
        g.drawLine(392,35,392,35+height)
        local h=math.max(6,math.floor(height*n/#t))
        g.fillRect(390,35+math.floor((height-h)*scroll/(#t-n)),5,h)
    end
end

local function history(before)
    local s=sessions[selected]
    if not s or not net.online then return end
    loading=net.send({type="history.request",id=s.id,before=before or 0})
end
composer=newComposer({text=text,wrap=wrap,title=title,footer=footer,badge=badge,clamp=clamp,
    notify=notify,history=history,showLines=showLines})
local function openSession(i)
    if #sessions==0 then return end
    selected=(i-1)%#sessions+1
    page,lines,offset,older,unread="chat",{},0,0,false
    history()
end
local function locate(list,id)
    if id then
        for i,s in ipairs(list) do if s.id==id then return i end end
    end
end
local function switchList(toPinned)
    showPinned=tabs and toPinned
    sessions=showPinned and pinned or recent
    selected=clamp(cursors[showPinned and 2 or 1],1,math.max(1,#sessions))
end
local function snapshot(m)
    local old={}
    cursors[showPinned and 2 or 1]=selected
    local previous=sessions[selected]
    local lists={m.sessions or {},m.pinned or {}}
    for index,list in ipairs({recent,pinned}) do
        for _,s in ipairs(list) do old[s.id]=s end
        local saved=list[cursors[index]]
        cursors[index]=locate(lists[index],saved and saved.id) or cursors[index]
    end
    recent,pinned=lists[1],lists[2]
    tabs=m.pinned~=nil
    switchList(showPinned)
    for _,list in ipairs(lists) do
        for _,s in ipairs(list) do
            if old[s.id] and old[s.id].state=="running" then
                if s.state=="done" and not s.needsReply then
                    notify(L("Concluído: ","Done: ")..s.project,"done")
                elseif s.state=="failed" then
                    notify(L("Falha: ","Failed: ")..s.project,"error")
                end
            end
        end
    end
    if page=="chat" then
        -- Follow the same chat if it moves between tabs during a refresh.
        local i=previous and locate(recent,previous.id)
        local j=previous and locate(pinned,previous.id)
        if i or j then
            switchList(j~=nil)
            selected=i or j
            if #lines==0 then history()
            elseif previous.version~=sessions[selected].version then
                if offset>=#lines-7 then history() else unread=true end
            end
        else
            page,lines,loading="list",{},false
        end
    end
    if page=="pair" and (not editingAddress or net.demo) then page="home" end
end
local function prepareRequest()
    hold,choice,requestLines,requestScroll=nil,1,{},0
    local a=queue[1]
    if a then
        wrap(requestLines,a.cwd)
        wrap(requestLines,"$ "..a.command)
        if a.reason~="" then wrap(requestLines,a.reason) end
    end
end
local function removeRequest(id)
    for i,a in ipairs(queue) do
        if a.id==id then
            table.remove(queue,i)
            if i==1 then prepareRequest() end
            return
        end
    end
end
function onOffline(reason)
    alerts.stop()
    composer.offline()
    queue,hold,loading={},nil,false
    if page=="chat" then lines={} end
    if reason then notify(reason,"error") end
end
function onEvent(m)
    if m.type=="notification" then notify(m.text,"done");return end
    if m.type=="question.requested" then notice=nil end
    composer.event(m)
    if m.type=="session.snapshot" then
        snapshot(m)
    elseif m.type=="history" and sessions[selected] and sessions[selected].id==m.id then
        loading=false
        local t={}
        for _,msg in ipairs(m.messages or {}) do
            table.insert(t,{msg.role=="user" and L("Você","You") or "Codex"})
            wrap(t,msg.text:gsub("\r",""):gsub("\t","    "))
        end
        if m.older then
            offset=#t
            for i=1,math.min(#lines,400) do t[#t+1]=lines[i] end
            if #lines>400 then unread=true end
        else
            offset,unread=math.max(0,#t-7),false
        end
        lines,older=t,m.before or 0
    elseif m.type=="approval.requested" then
        composer.interrupt()
        m.deadline=now()+m.seconds*1000
        queue[#queue+1]=m
        if #queue==1 then prepareRequest() end
    elseif m.type=="request.resolved" then
        removeRequest(m.id)
        notify(({mac=L("Voltou ao PC","Back on PC"),allow=L("Aprovação enviada","Approval sent"),deny=L("Recusa enviada","Denial sent")})[m.decision])
    end
end
local function editAddress(new)
    editingAddress=true
    if new or not config.key then page="usb";return end
    digits,cursor="",1
    for oct in config.ip:gmatch("%d+") do digits=digits..string.format("%03d",tonumber(oct)) end
    page="pair"
end
local function submit()
    local t={}
    for i=1,12,3 do
        local n=tonumber(digits:sub(i,i+2))
        if n>255 then notify(L("IP inválido","Invalid IP"));return end
        t[#t+1]=tostring(n)
    end
    local ip=table.concat(t,".")
    if not privateIPv4(ip) then notify(L("Use um IP privado","Use a private IP"));return end
    editingAddress=false
    net.connect(ip)
end
local function drawPair()
    title("CRANKDEX  /  Wi-Fi")
    text(L("IPv4 do PC","PC IPv4"),16,42)
    text(net.status,16,125,365)
    for i=1,#digits do
        local x=i<=12 and 14+28*(i-1)+13*((i-1)//3) or 14+30*(i-13)
        local y=72
        if i<=12 and i%3==1 and i>1 then text(".",x-11,y+5) end
        if i==cursor then badge(digits:sub(i,i),x,y,26)
        else text(digits:sub(i,i),x+7,y+2) end
    end
    text(L("Porta 7341","Port 7341"),284,182)
    footer(L("Manivela: dígito","Crank: digit"),L("A  Conectar","A  Connect"))
end

-- The little terminal blinks, types and rests according to the active runs.
local function mascot(x,y,busy)
    local tick=now()//180
    local bob=busy and tick%3 or 0
    y=y-bob
    g.fillRoundRect(x,y,94,67,12)
    g.setColor(g.kColorWhite)
    g.fillRoundRect(x+7,y+7,80,48,7)
    g.fillRect(x+66,y+59,14,3)
    g.setColor(g.kColorBlack)
    local blink=tick%21==0
    for _,dx in ipairs({26,58}) do
        g.fillRect(x+dx,y+22,10,blink and 3 or 14)
    end
    g.fillRect(x+41,y+40,12,3)
    g.fillRect(x+36,y+66,22,9)
    g.fillRoundRect(x+15,y+74,64,5,2)
    for i=0,7 do g.fillRect(x+7+i*10,y+87-(busy and tick%8==i and 4 or 0),8,5) end
    if not net.online then text("?",x+102,y+3)
    elseif not busy then text(tick%4<2 and "z" or "Z",x+102,y+3) end
end
local function drawHome()
    title("CRANKDEX",net.status.."   "..math.floor(pd.getBatteryPercentage()).."%")
    local busy,done=0,0
    for _,list in ipairs({recent,pinned}) do
        for _,s in ipairs(list) do
            if s.state=="running" then busy=busy+1 elseif s.state=="done" then done=done+1 end
        end
    end
    mascot(31,52,busy>0)
    text(busy..L(" em andamento"," running"),174,53)
    text(done..(done==1 and L(" concluída"," complete") or L(" concluídas"," complete")),174,85)
    local count=#recent+#pinned
    text(count..(count==1 and L(" conversa"," chat") or L(" conversas"," chats")),174,117)
    g.drawLine(12,158,388,158)
    local s=recent[1] or pinned[1]
    text(s and s.project.."  /  "..s.title or L("Aguardando conexão...","Waiting for PC..."),12,173,373)
    footer(L("B  Conexão","B  Connection"),L("A  Conversas","A  Chats"))
end
local function drawList()
    if tabs then
        local function tab(x,label,active)
            if active then g.fillRoundRect(x,2,194,28,6);inverted(true) end
            text(label,x+(194-font:getTextWidth(label))//2,5,188)
            inverted(false)
        end
        tab(4,L("Recentes","Recent").."  "..#recent,not showPinned)
        tab(202,L("Fixadas","Pinned").."  "..#pinned,showPinned)
        local hint=L("<  abas  >","<  tabs  >")
        text(hint,200-font:getTextWidth(hint)//2,214)
    else
        title(L("CONVERSAS  /  ","CHATS  /  ")..#sessions)
    end
    if #sessions==0 then
        text(showPinned and L("Nenhuma conversa fixada","No pinned chats") or L("Sem conversas recentes","No recent chats"),18,85)
        if showPinned then text(L("Fixe uma conversa no Codex.","Pin a chat in Codex."),18,113) end
    end
    local start=math.max(1,selected-3)
    for i=start,math.min(start+3,#sessions) do
        local s=sessions[i]
        local y=33+43*(i-start)
        if i==selected then g.fillRoundRect(5,y,390,42,6);inverted(true) end
        text(s.project,13,y,244)
        text(states[s.state] or "-",280,y,109)
        text(s.title,13,y+20,374)
        inverted(false)
    end
    footer(L("B  Início","B  Home"),#sessions>0 and L("A  Abrir","A  Open") or "")
end
local actions={L("No PC","On PC"),L("Recusar","Deny"),L("Aprovar","Allow")}
local function respond(a,decision)
    a.sent=true
    hold=nil
    net.send({type="approval.respond",id=a.id,decision=decision})
end
local function approval(a,delta,lr,A,B)
    requestScroll=clamp(requestScroll+delta,0,#requestLines-5)
    if delta~=0 then hold=nil end
    if lr~=0 then choice=clamp(choice+lr,1,3);hold=nil end
    if not a.sent then
        if B then respond(a,"mac")
        elseif A then
            if choice==1 then respond(a,"mac")
            elseif choice==2 then respond(a,"deny")
            elseif requestScroll<#requestLines-5 then notify(L("Leia até o fim","Read to the end"))
            else hold=now() end
        end
        if not pd.buttonIsPressed(pd.kButtonA) then hold=nil end
        if hold and now()-hold>=1000 then respond(a,"allow") end
    end
    title(net.demo and L("TESTE / APROVAÇÃO","TEST / APPROVAL") or L("APROVAÇÃO  /  ","APPROVAL  /  ")..#queue,math.ceil((a.deadline-now())/1000).." s",
        not a.sent and alerts.headerPulse())
    showLines(requestLines,requestScroll,5)
    for i,label in ipairs(actions) do
        local x=15+(i-1)*130
        if choice==i then badge(label,x,165,110) else text(label,x+7,167) end
    end
    if hold then g.fillRect(275,194,math.floor(110*(now()-hold)/1000),4) end
    footer(L("B  Voltar ao PC","B  Back to PC"),a.sent and L("Enviando...","Sending...") or choice==3 and L("Segure A  1s","Hold A  1s") or L("A  Confirmar","A  Confirm"))
end
local function frame()
    g.clear(g.kColorWhite)
    local pressed=pd.buttonJustPressed
    local A,B=pressed(pd.kButtonA),pressed(pd.kButtonB)
    local lr=pressed(pd.kButtonLeft) and -1 or pressed(pd.kButtonRight) and 1 or 0
    local delta=pd.getCrankTicks(18)+(pressed(pd.kButtonUp) and -1 or pressed(pd.kButtonDown) and 1 or 0)
    if queue[1] and not pd.keyboard.isVisible() then
        if queue[1].deadline<=now() then removeRequest(queue[1].id);return end
        approval(queue[1],delta,lr,A,B)
    elseif composer.draw(delta,lr,A,B) then
        -- Composer consumed the frame.
    elseif page=="usb" then
        title("CRANKDEX  /  USB")
        text("1. PC  /  Crankdex Setup",12,48)
        text("2. Playdate  /  Settings > System",12,84)
        text("    Reboot to Data Disk",12,108)
        text(L("3. No PC, escolha o disco PLAYDATE.","3. Select PLAYDATE on your PC."),12,145,377)
        text(L("Ejete e abra o Crankdex novamente.","Eject and reopen Crankdex."),12,170,377)
        footer(config.key and L("B  Voltar","B  Back") or "",L("A  Verificar","A  Check"))
        if B and config.key then page="home";editingAddress=false end
        if A then
            if importPair() then editingAddress=false;page="home";net.connect(config.ip)
            else notify(L("Abra o assistente no PC","Open setup on your PC")) end
        end
    elseif page=="pair" then
        cursor=clamp(cursor+lr,1,#digits)
        local val=(tonumber(digits:sub(cursor,cursor))-delta)%10
        digits=digits:sub(1,cursor-1)..val..digits:sub(cursor+1)
        drawPair()
        if A then submit() elseif B then page="home" end
    elseif page=="home" then
        drawHome()
        if A then
            if #sessions==0 and #pinned+#recent>0 then switchList(#recent==0) end
            page="list"
        elseif B then editAddress(false) end
    elseif page=="list" then
        if tabs and lr~=0 then
            cursors[showPinned and 2 or 1]=selected
            switchList(not showPinned)
        end
        selected=clamp(selected+delta,1,math.max(1,#sessions))
        drawList()
        if A then openSession(selected) elseif B then page="home" end
    elseif page=="chat" then
        if delta<0 and offset==0 and older>0 and not loading then history(older) end
        offset=clamp(offset+delta,0,#lines-7)
        title(sessions[selected].project,net.online and (selected.." / "..#sessions) or "Offline")
        showLines(lines,offset,7)
        footer(unread and L("Novas mensagens","New messages") or L("B  Conversas","B  Chats"),L("A  Menu / segure: voz","A  Menu / hold: voice"))
        if B then composer.interrupt();page="list" elseif lr~=0 then composer.interrupt();openSession(selected+lr) else composer.chat(sessions[selected],A) end
    end
    local q=composer.pending()
    if q and not queue[1] and not pd.keyboard.isVisible() then alerts.border() end
    if notice and now()<expires then
        if noticeKind then alerts.banner(noticeKind,notice,text)
        else badge(notice,5,211,390) end
    end
end
local menu=pd.getSystemMenu()
menu:addCheckmarkMenuItem(L("Modo mesa","Desk mode"),config.desk,function(v)
    config.desk=v;pd.setAutoLockDisabled(v);persist()
end)
local mute,once,repeatSound=L("Mudo","Mute"),L("Uma vez","Once"),L("Repetir","Repeat")
local soundMode=not config.sound and mute or config.reminders==false and once or repeatSound
menu:addOptionsMenuItem(L("Som","Sound"),{repeatSound,once,mute},soundMode,function(v)
    config.sound,config.reminders=v~=mute,v==repeatSound
    persist()
end)
menu:addMenuItem(L("Parear","Pair"),function() editAddress(true) end)
pd.setAutoLockDisabled(config.desk)
pd.display.setRefreshRate(20)
if not config.key then editAddress(true) end
function pd.gameWillPause() alerts.stop();composer.interrupt() end
function pd.deviceWillLock() net.close();net.paused=true end
function pd.deviceDidUnlock() net.paused=false end
function pd.update()
    net.update()
    frame()
    alerts.update(queue[1] or composer.pending(),queue[1] and "approval" or "question",composer.muted())
end
