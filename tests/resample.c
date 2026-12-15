// Feed the console's capture callback without running a single UI/network frame.
#include "../playdate/audio.c"
#include <stdio.h>
#include <assert.h>
static int limitTest,flag,value;
static unsigned bytes;
static void writeBytes(const char *s,size_t n) {
    assert(!active && n<=BLOCK*2);
    bytes+=n;
    if(!limitTest) assert(fwrite(s,1,n,stdout)==n);
}
static void pushInt(int i){value=i;}
static void pushBool(int i){flag=i;}
static int keep(int i){return 0;}
static void *allocate(void *p,size_t n) {
    if(!n) {free(p);return NULL;}
    return realloc(p,n);
}
static int mic(RecordCallback *cb,void *ctx,enum MicSource source){return 1;}
int main(int argc,char **argv) {
    struct playdate_lua lua={.pushBytes=writeBytes,.pushInt=pushInt,.pushBool=pushBool,.getArgBool=keep};
    struct playdate_sys sys={.realloc=allocate};
    struct playdate_sound sound={.setMicCallback=mic};
    PlaydateAPI pd={.lua=&lua,.system=&sys,.sound=&sound};
    api=&pd;
    accessState=1;
    limitTest=argc==2 && !strcmp(argv[1],"--limit");
    int16_t input[2048]={0};
    input[0]=-32768;
    start(NULL);
    assert(active && recording);
    if(limitTest) {
        assert(capture(NULL,input,2048));
        audioDiscard();
        assert(!recording && !active && !produced);
        start(NULL);
        while(capture(NULL,input,2048)) assert(produced<CAPACITY);
        assert(produced==CAPACITY && !capture(NULL,input,2048));
        level(NULL);
        assert(flag && value==32768);
    } else {
        int count;
        while((count=fread(input,2,2048,stdin))>0 && capture(NULL,input,count)) {}
    }
    assert(samples(NULL)==0 && bytes==0);
    stop(NULL);
    int previous=0;
    do {
        assert(samples(NULL)==3 && value>=previous && value<=100);
        previous=value;
    } while(!flag);
    assert(value==100 && bytes==2*((produced*160+440)/441));
    if(limitTest) assert(bytes==1920000);
    audioDiscard();
    assert(!recording && !active && !produced);
}
