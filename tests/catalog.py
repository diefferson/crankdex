"""Install only into a disposable Codex home and verify client discovery without starting a turn."""
import json, os, shutil, subprocess, tempfile, threading, zipfile
from pathlib import Path
cli = os.getenv('CODEX_BIN', '')
if not Path(cli).is_file():
    cli = shutil.which("codex")
if not cli:
    raise SystemExit('Set CODEX_BIN to a Codex build with plugin support')
with tempfile.TemporaryDirectory(prefix="Crankdex test ") as tmp:
    root = Path(tmp).resolve()
    home = root / 'home'
    home.mkdir()
    env = dict(os.environ, CODEX_HOME=str(home))
    env['CRANKDEX_HOME']=str(root/'private')
    with zipfile.ZipFile('dist/portable/Crankdex-Plugin.zip') as z: z.extractall(root)
    def plugin(*args):
        return json.loads(subprocess.check_output([cli,'plugin',*args,'--json'], env=env,cwd=tmp))
    marketplace = plugin('marketplace','add',root / 'Crankdex')
    assert marketplace['marketplaceName']=='crankdex-local'
    info = plugin('add','crankdex@crankdex-local')
    path = Path(info['installedPath'])
    assert path.is_relative_to(home)
    app = path / 'bin/crankdex.cjs'
    assert app.is_file()
    assert plugin('list','--marketplace','crankdex-local')['installed'][0]['enabled']
    server = subprocess.Popen([cli,'app-server'],stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, env=env, cwd=tmp)
    def rpc(method,params,idx=None):
        req=dict(jsonrpc="2.0",method=method,params=params)
        if idx: req['id']=idx
        print(json.dumps(req),file=server.stdin,flush=True)
        if idx:
            for line in server.stdout:
                msg=json.loads(line)
                if msg.get('id')==idx:
                    if 'error' in msg: raise RuntimeError(msg['error'])
                    return msg['result']
            raise RuntimeError('app-server ended')
    try:
        timer=threading.Timer(25,server.kill)
        timer.start()
        rpc('initialize',dict(clientInfo=dict(name='crankdex_test',version='1'),capabilities=dict(experimentalApi=True)),1)
        rpc('initialized',{})
        status = rpc('mcpServerStatus/list',{},2)
        assert any(d['name']=='crankdex' and len(d['tools'])==10 for d in status['data'])
        skills=rpc('skills/list',dict(cwds=[tmp]),3)
        assert len([s for d in skills['data'] for s in d['skills'] if s['name'].startswith('crankdex:')])==3
        hooks=rpc('hooks/list',dict(cwds=[tmp]),4)
        assert any(h['eventName']=='permissionRequest' and h['matcher']=='Bash'
                   and 'crankdex.cjs' in h['command'] for d in hooks['data'] for h in d['hooks'])
        print('Codex loaded 10 tools, 3 skills and the Bash permission hook')
    finally:
        timer.cancel()
        server.terminate()
        server.wait(timeout=5)
    plugin('remove','crankdex@crankdex-local')
