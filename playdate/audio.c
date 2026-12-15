// Record straight to RAM. The audio callback never waits for Lua, filtering or Wi-Fi.
#include "pd_api.h"
#include <stdatomic.h>
#include <string.h>
#include <stdint.h>
#include <stdlib.h>

#define CAPACITY (44100u*60)
#define BLOCK 1000u // 4051 bytes on the wire including header, tag, hex and LF
static int16_t *recording;
static atomic_uint produced;
static atomic_bool active;
static int accessState;
static unsigned metered,pos,phase;
static PlaydateAPI *api;

static int capture(void *unused, int16_t *samples, int count) {
    if (!atomic_load(&active) || count<0) return 0;
    unsigned at=atomic_load(&produced), n=(unsigned)count;
    if (n>CAPACITY-at) n=CAPACITY-at;
    memcpy(recording+at,samples,n*sizeof(*samples));
    atomic_store(&produced,at+n);
    return at+n<CAPACITY;
}
static void permission(bool ok,void *unused) {accessState=ok?1:-1;}
static int request(lua_State *L) {
    accessState=0;
    enum accessReply result=api->sound->requestMicAccess("Local dictation on your PC / Ditado local",permission,NULL);
    if(result==kAccessAllow) accessState=1;
    if(result==kAccessDeny) accessState=-1;
    return 0;
}
static int allowed(lua_State *L) {
    api->lua->pushInt(accessState);
    return 1;
}
void audioStop(void) {
    if(atomic_exchange(&active,false)) api->sound->setMicCallback(NULL,NULL,kMicInputInternal);
}
void audioDiscard(void) {
    audioStop();
    if(recording) {
        memset(recording,0,atomic_load(&produced)*sizeof(*recording));
        api->system->realloc(recording,0);
        recording=NULL;
    }
    produced=0;
}
static int start(lua_State *L) {
    if(accessState!=1 || recording) {api->lua->pushBool(false);return 1;}
    // The extra samples are zero padding for the last FIR window.
    recording=api->system->realloc(NULL,(CAPACITY+49)*sizeof(*recording));
    if(!recording) {
        api->lua->pushBool(false);
        api->lua->pushString("Memória insuficiente");
        return 2;
    }
    produced=metered=pos=phase=0;
    active=true;
    if(!api->sound->setMicCallback(capture,NULL,kMicInputInternal)) audioDiscard();
    api->lua->pushBool(active);
    return 1;
}
static int stop(lua_State *L) {
    if(api->lua->getArgBool(1)) audioDiscard();
    else {
        audioStop();
        if(recording) memset(recording+atomic_load(&produced),0,49*sizeof(*recording));
    }
    return 0;
}
// Reading the meter is optional. A missed frame cannot overwrite the recording.
static int level(lua_State *L) {
    unsigned end=atomic_load(&produced);
    int peak=0;
    while(metered<end) {
        int y=abs((int)recording[metered++]);
        if(y>peak) peak=y;
    }
    api->lua->pushInt(peak);
    api->lua->pushBool(end==CAPACITY);
    return 2;
}

// 49-tap Hamming low-pass at 6.5 kHz for 44.1 kHz input, Q15 coefficients.
static const int16_t fir[49]={-8,24,45,32,-24,-91,-102,-6,157,245,122,-193,-465,-392,112,735,905,242,-998,-1878,-1303,1190,4924,8291,9644,8291,4924,1190,-1303,-1878,-998,242,905,735,112,-392,-465,-193,122,245,157,-6,-102,-91,-24,32,45,24,-8};
static int filtered(unsigned i) {
    int32_t sum=0;
    for(unsigned j=0;j<49;j++) sum+=recording[i+j]*fir[j];
    return sum>>15;
}
static int samples(lua_State *L) {
    if(!recording || atomic_load(&active)) return 0;
    unsigned end=atomic_load(&produced), n=0;
    static int16_t out[BLOCK];
    while(pos<end && n<BLOCK) {
        int y=(filtered(pos)*(160-(int)phase)+filtered(pos+1)*(int)phase)/160;
        if(y>32767)y=32767;
        if(y<-32768)y=-32768;
        out[n++]=y;
        phase+=441;
        pos+=phase/160;
        phase%=160;
    }
    api->lua->pushBytes((char*)out,n*2);
    memset(out,0,n*2);
    api->lua->pushInt(pos>=end ? 100 : (int)(pos*100/end));
    api->lua->pushBool(pos>=end);
    return 3;
}
void registerAudio(PlaydateAPI *pd) {
    api=pd;
    const char *err=NULL;
    if(!pd->lua->addFunction(request,"cdRequestMic",&err) ||
       !pd->lua->addFunction(allowed,"cdMicAccess",&err) ||
       !pd->lua->addFunction(start,"cdRecord",&err) ||
       !pd->lua->addFunction(level,"cdLevel",&err) ||
       !pd->lua->addFunction(samples,"cdSamples",&err) ||
       !pd->lua->addFunction(stop,"cdStop",&err)) pd->system->error("%s",err);
}
