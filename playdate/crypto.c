// Lua adapter only. Monocypher performs authenticated encryption and tag checks.
#include "pd_api.h"
#include "monocypher.h"
#include <string.h>

static PlaydateAPI *pd;
#define LIMIT 16384
static uint8_t data[LIMIT+16];
static char text[(LIMIT+16)*2+1];

static int digit(char ch) {
    if (ch >= '0' && ch <= '9') return ch-'0';
    if (ch >= 'a' && ch <= 'f') return 10+ch-'a';
    return -1;
}
static int decode(const char *s, size_t n, uint8_t *out) {
    if (!s || strlen(s)!=n*2) return 0;
    for (size_t i=0;i<n;i++) {
        int a=digit(s[i*2]), b=digit(s[i*2+1]);
        if (a<0 || b<0) return 0;
        out[i]=(a<<4)|b;
    }
    return 1;
}
static int cryptFrame(int seal) {
    uint8_t key[32],nonce[24];
    size_t n=0;
    const char *in=pd->lua->getArgBytes(3,&n);
    if (!in || !decode(pd->lua->getArgString(1),32,key) ||
        !decode(pd->lua->getArgString(2),24,nonce)) return 0;

    if (seal) {
        if (n>LIMIT) return 0;
        crypto_aead_lock(data,data+n,key,nonce,NULL,0,(const uint8_t*)in,n);
        const char *hex="0123456789abcdef";
        for (size_t i=0;i<n+16;i++) {
            text[i*2]=hex[data[i]>>4];
            text[i*2+1]=hex[data[i]&15];
        }
        text[(n+16)*2]=0;
    } else {
        if ((n&1)||n<32||n>sizeof(data)*2||!decode(in,n/2,data)) return 0;
        n=n/2-16;
        if (crypto_aead_unlock((uint8_t*)text,data+n,key,nonce,NULL,0,data,n)) return 0;
        text[n]=0;
    }
    crypto_wipe(key,sizeof key);
    pd->lua->pushString(text);
    crypto_wipe(text,sizeof text);
    return 1;
}
static int seal(lua_State *L){return cryptFrame(1);}
static int unseal(lua_State *L){return cryptFrame(0);}

void registerAudio(PlaydateAPI*);
void audioDiscard(void);
int eventHandler(PlaydateAPI *api, PDSystemEvent event, uint32_t arg) {
    if (event==kEventLock || event==kEventPause || event==kEventTerminate) audioDiscard();
    if (event==kEventInitLua) {
        pd=api;
        registerAudio(pd);
        const char *err=NULL;
        if (!pd->lua->addFunction(seal,"cdSeal",&err) ||
            !pd->lua->addFunction(unseal,"cdOpen",&err)) pd->system->error("%s",err);
    }
    return 0;
}
