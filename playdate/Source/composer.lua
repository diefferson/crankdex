-- Editors bind to an immutable session or question id, never a list index.
function newComposer(view)
    local pd,g,kb=playdate,playdate.graphics,playdate.keyboard
    local now=pd.getCurrentTimeMilliseconds
    local wrap,title,footer,badge=view.wrap,view.title,view.footer,view.badge
    local text,clamp,notify=view.text,view.clamp,view.notify
    local self,questions={},{}
    local c,press,serial=nil,nil,0
    local function nextID()
        serial=serial+1
        return string.format("%08x",serial)
    end
    local function change(mode)
        c.mode,c.scroll,c.index=mode,0,1
    end
    local function cancelAudio()
        if c and c.audio then
            cdStop(true)
            local id,uploading=c.audio,c.uploading
            c.audio,c.uploading=nil,nil
            if uploading and net.online then net.send({type="voice.cancel",id=id}) end
        end
    end
    local function back()
        change(c.body~="" and "review" or "menu")
    end
    function self.interrupt()
        press=nil
        if c and (c.audio or c.mode=="permission") then
            back()
            cancelAudio()
        end
    end
    function self.offline()
        self.interrupt()
        c,questions=nil,{}
        if kb.isVisible() then kb.hide() end
    end
    function self.muted() return c and (c.audio or c.mode=="permission") end
    function self.pending()
        local q=questions[1]
        if not q or q.failure or q.deadline<=now() then return end
        if c and c.q==q and c.mode=="sent" then return end
        return q
    end
    local function begin(target,question)
        c={target=target.id,project=target.project or "Codex",body="",q=question,source="text"}
        if c.project=="" then c.project="Codex" end
        change(question and "question" or "menu")
    end
    local function review(body,source)
        if not body:find("%S") or #body>3000 then
            back()
            notify(L("Texto vazio ou longo demais","Empty or too long"))
            return
        end
        c.body,c.source=body,source
        c.lines={}
        wrap(c.lines,body)
        change("review")
    end
    local function edit()
        local editor=c
        kb.keyboardWillHideCallback=function(ok)
            if ok and editor==c then review(kb.text,"text") end
        end
        kb.show(c.body)
    end
    local function send()
        if not net.online or not c then return end
        change("sent")
        c.wait=now()
        if c.q then
            net.send({type="question.respond",id=c.target,text=c.body,source=c.source})
        else
            c.message=net.seed..nextID()
            net.send({type="message.save",id=c.message,target=c.target,text=c.body})
        end
    end
    local function request(append,held)
        if not net.voice or (c.q and not c.q.voice) then
            notify(L("Voz indisponível","Voice unavailable"))
            return
        end
        c.append,c.held=append,held
        c.levels={}
        change("permission")
        cdRequestMic()
    end
    local function finish()
        cdStop(false)
        c.mode,c.wait,c.progress,c.uploading="upload",now(),0,true
        net.send({type="voice.start",id=c.audio,target=c.target})
    end
    local function upload(B)
        if B then back();cancelAudio();return end
        if now()-c.wait>20000 then
            back();cancelAudio();notify(L("Envio interrompido. Confira o Wi-Fi.","Upload stopped. Check Wi-Fi."),"error")
            return
        end
        -- Limit both the work per frame and the outstanding TCP queue.
        for _=1,2 do
            if not net.audioReady() then break end
            local bytes,progress,done=cdSamples()
            if not bytes then
                back();cancelAudio();notify(L("Gravação interrompida","Recording interrupted"),"error")
                return
            end
            if #bytes>0 and not net.audio(c.audio,bytes) then return end
            c.wait,c.progress=now(),progress
            if done then
                cdStop(true)
                c.mode="processing"
                net.send({type="voice.finish",id=c.audio})
                return
            end
        end
        title(L("ENVIANDO","SENDING"),c.progress.."%")
        text(L("Enviando áudio ao PC","Sending audio to PC"),12,79)
        g.drawRect(12,118,376,12)
        g.fillRect(13,119,c.progress*374//100,10)
        footer(L("B  Cancelar","B  Cancel"),"Wi-Fi")
    end
    local function mic(A,B)
        if B then back();cancelAudio();return end
        if c.mode=="permission" then
            title(L("MICROFONE","MICROPHONE"))
            text(L("Confirme o acesso ao microfone.","Allow microphone access."),12,94)
            local state=cdMicAccess()
            if state==0 then return end
            if state<0 then back();notify(L("Acesso ao microfone negado","Microphone access denied"),"error");return end
            if c.held and not pd.buttonIsPressed(pd.kButtonA) then
                back();notify(L("Segure A para ditar","Hold A to dictate"));return
            end
            local ok,reason=cdRecord()
            if not ok then back();notify(reason and L(reason,"Insufficient memory") or L("Microfone indisponível","Microphone unavailable"),"error");return end
            c.audio=nextID()
            c.started,c.uploading=now(),false
            c.mode="record"
        end
        local elapsed=now()-c.started
        local peak,full=cdLevel()
        if full or elapsed>=60000 or (c.held and not pd.buttonIsPressed(pd.kButtonA)) or (not c.held and A) then
            finish()
            return
        end
        title("REC  /  "..c.project,string.format("00:%02d",math.min(60,elapsed//1000)))
        g.fillCircleAtPoint(26,62,7)
        text(L("Gravando no Playdate","Recording on Playdate"),45,51)
        local levels=c.levels
        levels[#levels+1]=clamp(math.floor(math.sqrt(peak or 0)*0.55),2,39)
        if #levels>45 then table.remove(levels,1) end
        for i,h in ipairs(levels) do g.fillRoundRect(12+8*(i-1),122-h,5,2*h,2) end
        g.drawRect(12,184,376,7)
        g.fillRect(13,185,math.min(374,elapsed*374//60000),5)
        footer(L("B  Descartar","B  Discard"),c.held and L("Solte A para parar","Release A to stop") or L("A  Terminar","A  Finish"))
    end
    function self.event(m)
        if m.type=="question.requested" then
            for _,q in ipairs(questions) do if q.id==m.id then return end end
            m.deadline=now()+m.seconds*1000
            m.failure=m.id:sub(1,6)=="error-"
            questions[#questions+1]=m
            if m.failure then notify(L("Envio não confirmado","Send not confirmed"),"error") end
        elseif m.type=="question.resolved" then
            for i,q in ipairs(questions) do
                if q.id==m.id then table.remove(questions,i);break end
            end
            if c and c.q and c.target==m.id then
                cancelAudio()
                c=nil
                if kb.isVisible() then kb.hide() end
                notify(m.status=="answered" and L("Resposta recebida pelo Bridge","Bridge received reply") or L("Pergunta encerrada","Question closed"))
            end
        elseif c and c.audio and m.id==c.audio then
            if m.type=="voice.error" then
                cdStop(true);c.audio=nil;back();notify(m.reason,"error")
            elseif m.type=="voice.result" and c.mode=="processing" then
                c.audio=nil
                review((c.append and c.body.." " or "")..m.text,"voice")
            end
        elseif c and c.message and m.id==c.message then
            if m.type=="message.saved" then
                c=nil;notify(net.demo and L("Rascunho simulado","Demo draft") or L("Rascunho salvo no PC","Draft saved on PC"))
            elseif m.type=="message.error" then back();notify(L("Não foi possível salvar","Could not save"),"error") end
        end
    end
    function self.chat(s,A)
        if A then press=now() end
        if not press then return end
        local held=pd.buttonIsPressed(pd.kButtonA)
        if held and now()-press<400 then return end
        press=nil
        if not net.online or not net.input then notify(L("Atualize o Bridge","Update Bridge"));return end
        begin(s)
        if held then request(false,true) end
    end
    local function choose(items,delta,A,start,count)
        c.index=clamp(c.index+delta,1,#items)
        local first=clamp(c.index-count+1,1,#items)
        for i=first,math.min(#items,first+count-1) do
            local y=start+(i-first)*28
            if i==c.index then badge(items[i][1],10,y,380)
            else text(items[i][1],17,y+2,360) end
        end
        if A then items[c.index][2]() end
    end
    local function options(items,list)
        for _,item in ipairs(list or {}) do
            items[#items+1]={item,function() review(item,"choice") end}
        end
    end
    local function discard()
        if c.q then
            net.send({type="question.respond",id=c.target,decision="mac"})
            if questions[1] and questions[1].id==c.target then table.remove(questions,1) end
        end
        c=nil
    end
    function self.draw(delta,lr,A,B)
        if kb.isVisible() then
            title(L("EDITAR","EDIT"))
            local t={}
            wrap(t,kb.text)
            for i=math.max(1,#t-6),#t do text(t[i],10,38+23*(i-math.max(1,#t-6)),kb.left()-20) end
            return true
        end
        while questions[1] and now()>=questions[1].deadline do
            if c and c.target==questions[1].id then cancelAudio();c=nil end
            table.remove(questions,1)
        end
        if not c and questions[1] then
            press=nil
            begin(questions[1],questions[1])
            A,B=false,false
        end
        if not c then return false end
        local mode=c.mode
        if mode=="record" or mode=="permission" then
            mic(A,B)
        elseif mode=="upload" then upload(B)
        elseif mode=="processing" or mode=="sent" then
            local voice=mode=="processing"
            title(c.project)
            text(voice and L("Transcrevendo no PC...","Transcribing on PC...") or L("Aguardando confirmação...","Waiting for confirmation..."),27,92)
            if voice then
                text(L("Whisper  /  Português","Whisper  /  English"),27,124)
                footer(L("B  Cancelar","B  Cancel"),"Local")
                if B then back();cancelAudio()
                elseif now()-c.wait>46000 then
                    back();cancelAudio();notify(L("Tempo de transcrição esgotado","Transcription timed out"),"error")
                end
            elseif now()-c.wait>8000 then c=nil;notify(L("Sem confirmação. Confira no PC.","Not confirmed. Check PC."),"error") end
        elseif mode=="question" then
            title(c.q.failure and L("ERRO DE ENVIO","SEND ERROR") or L("PERGUNTA  /  ","QUESTION  /  ")..#questions,math.ceil((c.q.deadline-now())/1000).." s")
            local t={}
            wrap(t,c.project.."  /  "..c.q.question)
            c.scroll=clamp(c.scroll+delta,0,#t-7)
            view.showLines(t,c.scroll,7)
            if c.q.failure then
                footer(L("B  Fechar","B  Close"),"")
                if B then table.remove(questions,1);c=nil end
            else
                footer(L("B  No PC","B  On PC"),L("A  Responder","A  Reply"))
                if B then discard() elseif A then change("menu") end
            end
        elseif mode=="menu" then
            title(c.project,c.q and L("Responder","Reply") or L("Rascunho","Draft"))
            local list={}
            if net.voice and (not c.q or c.q.voice) then
                list[#list+1]={L("Gravar mensagem","Record message"),function() request(false,false) end}
            end
            if c.q then options(list,c.q.options) end
            if #net.replies>0 then list[#list+1]={L("Respostas rápidas","Quick replies"),function() change("quick") end} end
            list[#list+1]={L("Digitar mensagem","Type message"),edit}
            if not c.q then list[#list+1]={L("Ir para a mais recente","Jump to latest"),function() c=nil;view.history() end} end
            footer(L("B  Voltar","B  Back"),L("A  Selecionar","A  Select"))
            if B then
                if c.q then change("question") else c=nil end
            else choose(list,delta,A,37,6) end
        elseif mode=="quick" then
            title(L("RESPOSTAS RÁPIDAS","QUICK REPLIES"))
            local list={}
            options(list,net.replies)
            footer(L("B  Voltar","B  Back"),L("A  Revisar","A  Review"))
            if B then change("menu") else choose(list,delta,A,37,6) end
        elseif mode=="review" then
            title(L("REVISAR","REVIEW"),c.q and L("Resposta","Reply") or L("Só rascunho","Draft only"))
            c.scroll=clamp(c.scroll+delta,0,#c.lines-5)
            view.showLines(c.lines,c.scroll,5)
            local list={{c.q and L("Enviar resposta","Send reply") or L("Salvar no PC","Save on PC"),send},{L("Editar texto","Edit text"),edit}}
            if net.voice and (not c.q or c.q.voice) then
                list[#list+1]={L("Complementar","Add more"),function()request(true,false)end}
                list[#list+1]={L("Gravar de novo","Record again"),function()request(false,false)end}
            end
            c.index=(c.index-1+lr)%#list+1
            badge("<  "..list[c.index][1].."  >",10,166,250)
            text(c.project,268,169,119)
            footer(L("B  Descartar","B  Discard"),L("A  Confirmar","A  Confirm"))
            if B then c.body="";change("menu")
            elseif A then
                if c.index==1 and c.scroll<#c.lines-5 then notify(L("Leia até o fim antes de confirmar","Read to the end before confirming"))
                else list[c.index][2]() end
            end
        end
        return true
    end
    return self
end
