local pd = playdate
local now = pd.getCurrentTimeMilliseconds
local store = pd.datastore
local retries = {1,2,5,10,30}
local socket, buffer, secret, prefix, tx, rx, last
local retry, attempt = 0, 1
local pending, suffix
net = {status="Offline"}

function net.close(reason)
    local old,wasOnline=socket,net.online
    socket=nil
    if old then old:close() end
    net.online=false
    net.status=reason or "Offline"
    retry=now()+retries[attempt]*1000
    attempt=math.min(#retries,attempt+1)
    if onOffline then onOffline(wasOnline and reason) end
end

function net.connect(ip)
    net.close()
    config.ip=ip
    persist()
    net.paused=false
    attempt,retry=1,0
end

local function write(s)
    if not socket or not s or not socket:write(s.."\n") then
        net.close(L("Falha no envio","Send failed"))
        return false
    end
    return true
end

local function sendRaw(data)
    if not socket or not prefix or tx>=0x7fffffff then return false end
    local nonce=prefix..string.format("%08x",tx | 0x80000000)
    tx=tx+1
    return write(cdSeal(secret,nonce,data))
end

function net.send(msg) return sendRaw(json.encode(msg)) end
function net.audio(id,bytes) return sendRaw("V"..id..bytes) end
function net.audioReady()
    if not socket or not net.online then return false end
    local pending=socket:getSentBytesPending()
    return pending and pending<4096
end

local function handle(line)
    if not prefix then
        local challenge=line:match("^CD2 (%x+)$")
        if not challenge or #challenge~=32 then return net.close(L("Protocolo inválido","Invalid protocol")) end
        prefix=challenge..suffix
        return
    end
    local raw=cdOpen(secret,prefix..string.format("%08x",rx),line)
    rx=rx+1
    if not raw then return net.close(L("Chave inválida","Invalid key")) end
    local ok,msg=pcall(json.decode,raw)
    if not ok or not msg then return net.close(L("Dados inválidos","Invalid data")) end
    if msg.type=="hello" then
        local meta=pd.metadata or {}
        net.send({type="auth",interactive=true,pinned_tabs=true,
            app_version=meta.version,app_build=tonumber(meta.buildNumber)})
    elseif msg.type=="online" then
        net.online=true
        if (msg.language=="en" or msg.language=="pt") and config.language~=msg.language then
            config.language=msg.language
            persist()
        end
        net.demo=msg.demo
        net.input=msg.input
        net.voice=msg.voice
        net.replies=msg.replies or {}
        net.seed=msg.seed
        net.status=msg.demo and "Demo" or "Online"
        attempt=1
    elseif msg.type=="ping" then
        net.send({type="pong"})
    elseif net.online then
        onEvent(msg)
    end
end

local function connect()
    net.status=L("Conectando","Connecting")
    local conn=pd.network.tcp.new(config.ip,7341,false,L("Conectar ao Crankdex no seu PC","Connect to Crankdex on your PC"))
    if not conn then net.paused=true; return net.close(L("Sem permissão","Access denied")) end
    socket=conn
    pending=true
    last=now()
    tx,rx,buffer,prefix,secret=0,0,"",nil,config.key
    conn:setConnectTimeout(15)
    conn:setConnectionClosedCallback(function()
        if socket==conn then net.close(L("Sem conexão","Disconnected")) end
    end)
    conn:open(function(ok)
        if conn~=socket then return end
        if not ok then return net.close(L("PC indisponível","PC unavailable")) end
        pending=false
        -- Persist before writing. A replayed server challenge must not reuse a nonce.
        if (config.counter or 0)>=0x7fffffff then net.paused=true;return net.close(L("Parear via USB","Pair over USB")) end
        config.counter=(config.counter or 0)+1
        persist()
        if (store.read("config") or {}).counter~=config.counter then return net.close(L("Erro ao salvar","Save failed")) end
        suffix=string.format("%08x",config.counter)
        write(suffix)
        last=now()
    end)
end

function net.update()
    if net.paused then return end
    if not socket then
        if config.key and now()>=retry then connect() end
        return
    end
    if now()-last>42000 then return net.close(L("Sem resposta","No response")) end
    if pending then return end
    local n=socket:getBytesAvailable()
    if n and n>0 then
        local part=socket:read(math.min(n,4096))
        if not part then return net.close(L("Falha na leitura","Read failed")) end
        buffer=buffer..part
    end
    for i=1,4 do
        local pos=buffer:find("\n",1,true)
        if not pos then break end
        local line=buffer:sub(1,pos-1)
        buffer=buffer:sub(pos+1)
        handle(line)
        if not socket then return end
        last=now()
    end
    if #buffer>32800 then net.close(L("Pacote inválido","Invalid packet")) end
end
