-- One synth, advanced from the display loop. No sleeps or pending audio timers.
function newAlerts()
    local pd=playdate
    local g,now=pd.graphics,pd.getCurrentTimeMilliseconds
    local tone=pd.sound.synth.new(pd.sound.kWaveSine)
    tone:setADSR(0.006,0.04,0.78,0.028)
    local tunes={
        question={gap=200,length=0.14,740,1109},
        approval={gap=150,length=0.085,1175,1175,1175},
        done={gap=150,length=0.11,523,659,784,1047},
        error={gap=250,length=0.18,698,392}
    }
    local self={}
    local tune,index,nextNote,owner

    function self.stop()
        if tune then tone:stop() end
        tune,owner=nil,nil
    end
    function self.play(kind,item)
        if not config.sound then return end
        self.stop()
        tune,index,nextNote,owner=tunes[kind],1,now(),item
    end
    -- Store reminder time on the actual request. Temporarily displaying an
    -- approval over a question must not restart that question's alert.
    function self.update(item,kind,muted)
        local t=now()
        if item and (item.sent or t>=item.deadline) then item=nil end
        if not config.sound or muted then self.stop();return end
        if owner and item~=owner then self.stop() end
        if item and (not item.remindAt or (config.reminders~=false and t>=item.remindAt)) then
            item.remindAt=t+30000
            self.play(kind,item)
        end
        if tune and t>=nextNote then
            if index>#tune then
                if not tone:isPlaying() then tune,owner=nil,nil end
                return
            end
            tone:playNote(tune[index],0.55,tune.length)
            index,nextNote=index+1,t+tune.gap
        end
    end

    -- Stay in the margins so the question, scrollbar and controls remain legible.
    function self.border()
        local width=3
        if not pd.getReduceFlashing() then
            width=1+math.abs(4-(now()//200)%8)
        end
        for i=0,width-1 do g.drawRect(i,31+i,400-2*i,209-2*i) end
    end
    function self.headerPulse()
        return not pd.getReduceFlashing() and now()%1800<600
    end
    function self.banner(kind,s,text)
        g.fillRoundRect(5,211,390,25,6)
        g.setColor(g.kColorWhite)
        g.fillCircleAtPoint(20,223,9)
        g.setColor(g.kColorBlack)
        if kind=="done" then
            g.setLineWidth(2)
            g.drawLine(15,223,19,227)
            g.drawLine(19,227,25,219)
            g.setLineWidth(1)
        else
            g.fillRect(19,217,3,8)
            g.fillRect(19,226,3,3)
        end
        g.setImageDrawMode(g.kDrawModeInverted)
        text(s,35,213,352)
        g.setImageDrawMode(g.kDrawModeCopy)
    end
    return self
end
