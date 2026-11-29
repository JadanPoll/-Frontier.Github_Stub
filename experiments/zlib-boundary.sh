#!/usr/bin/env bash
# Run with a reviewed checkout of madler/zlib v1.3.1 and system zlib dev headers/library.
# bash experiments/zlib-boundary.sh /path/to/zlib [report-directory]
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
src="$(cd "$1" && pwd)"
out="${2:-./reports}"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
expected=5e256663b4511cdbfa52487f8f54e3c8de013119
actual="$(git hash-object "$src/uncompr.c")"
if [ "$actual" != "$expected" ]; then
  echo "Expected v1.3.1 uncompr.c blob $expected; found $actual" >&2
  exit 1
fi
cat > "$out/driver.c" <<'EOF'
#include <stdio.h>
#include <string.h>
#include <zlib.h>
int main(void) {
  const unsigned char input[]={120,156,115,43,202,207,43,201,76,45,178,82,72,76,46,41,77,204,81,72,73,77,206,207,45,40,74,45,46,206,204,207,227,2,0,188,224,11,195};
  const char expected[]="Frontier: actual decompression\n";
  unsigned char output[128]={0};
  uLong in=sizeof(input), out=sizeof(output);
  int status=uncompress2(output,&out,input,&in);
  int match=out==sizeof(expected)-1 && !memcmp(output,expected,out);
  printf("status=%d consumed=%lu bytes=%lu match=%d\n",status,in,out,match);
  return !(status==Z_OK && match);
}
EOF
cat > "$out/stub.c" <<'EOF'
#include <zlib.h>
int ZEXPORT inflateInit_(z_streamp s,const char *v,int n){s->total_out=0;return Z_OK;}
int ZEXPORT inflate(z_streamp s,int flush){return Z_STREAM_END;}
int ZEXPORT inflateEnd(z_streamp s){return Z_OK;}
EOF
python3 "$repo/probe.py" --cc gcc --source "$src/uncompr.c" --driver "$out/driver.c" > "$out/missing.json" || true
python3 "$repo/probe.py" --cc gcc --source "$src/uncompr.c" --driver "$out/driver.c" --stub "$out/stub.c" > "$out/stub.json" || true
python3 "$repo/probe.py" --cc gcc --source "$src/uncompr.c" --driver "$out/driver.c" --ldflag=-lz > "$out/real.json"
python3 - "$out" <<'PY'
import json, pathlib, sys
p=pathlib.Path(sys.argv[1])
a,b,c=(json.loads((p/(n+'.json')).read_text()) for n in ('missing','stub','real'))
assert a['status']=='blocked' and a['barrier']['stage']=='link'
assert set(a['barrier']['unresolved_symbols'])=={'inflateInit_','inflate','inflateEnd'}
assert b['status']=='driver_failed' and 'status=0 consumed=0 bytes=0 match=0' in b['stages'][-1]['stdout']
assert c['status']=='driver_passed' and 'status=0 consumed=39 bytes=31 match=1' in c['stages'][-1]['stdout']
print('Verified three distinct outcomes. Reports:', p)
PY
