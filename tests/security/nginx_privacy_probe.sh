# Executed only in the disposable container; all diagnostics are fixed labels.
set -eu
stage='temporary files'
trap 'code=$?; if [ "$code" -ne 0 ]; then printf "FAIL: %s (exit %s)\n" "$stage" "$code"; fi' EXIT
audit_dir=$(mktemp -d /tmp/placelens-nginx-privacy.XXXXXX)
chmod 755 "$audit_dir"
cleanup() {
 code=$?
 trap - EXIT
 if [ -f "$audit_dir/nginx.pid" ]; then
  nginx -p "$audit_dir/" -c "$audit_dir/main.conf" -s quit >/dev/null 2>&1 || :
 fi
 if [ "$code" -ne 0 ]; then printf 'FAIL: %s (exit %s)\n' "$stage" "$code"; fi
 exit "$code"
}
trap cleanup EXIT
mkdir "$audit_dir/www" "$audit_dir/body" "$audit_dir/fastcgi"
printf 'synthetic page' > "$audit_dir/www/index.html"
sed \
 -e 's/listen 80;/listen 127.0.0.1:28080;/' \
 -e "s@root /var/www/html/public;@root $audit_dir/www;@" \
 -e "s@/var/log/nginx/access.log@$audit_dir/access.log@" \
 -e 's@include fastcgi_params;@include /etc/nginx/fastcgi_params;@g' \
 -e 's/fastcgi_pass php:9000;/fastcgi_pass 127.0.0.1:9;/g' /privacy/nginx.conf > "$audit_dir/server.conf"
cat > "$audit_dir/main.conf" <<EOF
pid $audit_dir/nginx.pid;
error_log $audit_dir/global.log notice;
worker_processes 1;
events { worker_connections 32; }
http {
 client_body_temp_path $audit_dir/body;
 fastcgi_temp_path $audit_dir/fastcgi;
 proxy_temp_path $audit_dir/proxy;
 uwsgi_temp_path $audit_dir/uwsgi;
 scgi_temp_path $audit_dir/scgi;
 include /etc/nginx/mime.types;
 include $audit_dir/server.conf;
}
EOF
stage='configuration validation'
nginx -p "$audit_dir/" -c "$audit_dir/main.conf" -t > "$audit_dir/config-check.txt" 2>&1
printf 'STAGE: config validated\n'
stage='Nginx startup'
nginx -p "$audit_dir/" -c "$audit_dir/main.conf" > "$audit_dir/startup.txt" 2>&1
printf 'STAGE: isolated process started\n'
stage='GET privacy header'
# A synthetic old query and a full synthetic Referer must both be discarded.
wget -S -O /dev/null --header='Referer: http://synthetic.invalid/?private=SYNTHETIC_PRIVATE_CANARY' \
 'http://127.0.0.1:28080/index.html?private=SYNTHETIC_PRIVATE_CANARY' > "$audit_dir/client.txt" 2>&1
grep -qi 'Referrer-Policy: no-referrer' "$audit_dir/client.txt"
printf 'STAGE: synthetic GET and header checked\n'
stage='versioned assets only'
mkdir -p "$audit_dir/www/build/assets"
for asset in app-Abcd_12-.js theme-12345678.css app.js; do
 head -c 8192 /dev/zero | tr '\0' x > "$audit_dir/www/build/assets/$asset"
done
for asset in app-Abcd_12-.js theme-12345678.css; do
 wget -S --header='Accept-Encoding: gzip' -O /dev/null "http://127.0.0.1:28080/build/assets/$asset" > "$audit_dir/gzip.txt" 2>&1
 grep -qi 'Content-Encoding: gzip' "$audit_dir/gzip.txt"
 grep -qi 'Vary: Accept-Encoding' "$audit_dir/gzip.txt"
 grep -qi 'Cache-Control: public, max-age=31536000, immutable' "$audit_dir/gzip.txt"
 grep -qi 'Referrer-Policy: no-referrer' "$audit_dir/gzip.txt"
done
for path in index.html build/assets/app.js build/assets/missing-12345678.js; do
 wget -S -O /dev/null "http://127.0.0.1:28080/$path" > "$audit_dir/plain.txt" 2>&1 || grep -q '404' "$audit_dir/plain.txt"
 if grep -qi 'immutable' "$audit_dir/plain.txt"; then exit 1; fi
done
stage='point upstream status and privacy headers'
# Point labels use the same privacy boundary with a smaller in-memory body.
point_body='{"lon":0,"lat":0,"label":"SYNTHETIC_PRIVATE_CANARY"}'
{ printf 'POST /api/v1/addresses/resolve-point?point=SYNTHETIC_PRIVATE_CANARY HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nReferer: http://synthetic.invalid/?point=SYNTHETIC_PRIVATE_CANARY\r\nContent-Length: %s\r\nConnection: close\r\n\r\n%s' "${#point_body}" "$point_body"; sleep .2; } | nc -w 2 127.0.0.1 28080 > "$audit_dir/point-client.txt"
grep -Eq 'HTTP/[0-9.]+ 502( |\r|$)' "$audit_dir/point-client.txt"
grep -qi 'Cache-Control: no-store' "$audit_dir/point-client.txt"
grep -qi 'Referrer-Policy: no-referrer' "$audit_dir/point-client.txt"
stage='point body limit and no-store'
payload=$(head -c 1100 /dev/zero | tr '\0' x)
{ printf 'POST /api/v1/addresses/resolve-point HTTP/1.1\r\nHost: localhost\r\nContent-Length: 1100\r\nConnection: close\r\n\r\n%s' "$payload"; sleep .2; } | nc -w 2 127.0.0.1 28080 > "$audit_dir/point-large.txt"
grep -Eq 'HTTP/[0-9.]+ 413( |\r|$)' "$audit_dir/point-large.txt"
grep -qi 'Cache-Control: no-store' "$audit_dir/point-large.txt"
printf 'STAGE: point label privacy, no-store and size limit checked\n'
stage='place analysis body limits and headers'
# Exact 8 KiB is accepted in memory; the next byte is rejected, including chunked input.
for selection in '' /selection /wind-station /comparison /buildings /address-search /address-resolve; do
for length in 8192 8193; do
 payload=$(head -c "$length" /dev/zero | tr '\0' x)
 for framing in length chunked; do
  {
   printf 'POST /api/v1/place-analysis%s?private=SYNTHETIC_PRIVATE_CANARY HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nReferer: http://synthetic.invalid/SYNTHETIC_PRIVATE_CANARY\r\nConnection: close\r\n' "$selection"
   if [ "$framing" = length ]; then
    printf 'Content-Length: %s\r\n\r\n%s' "$length" "$payload"
   else
    printf 'Transfer-Encoding: chunked\r\n\r\n%x\r\n%s\r\n0\r\n\r\n' "$length" "$payload"
   fi
   sleep .2
  } | nc -w 2 127.0.0.1 28080 > "$audit_dir/place-client.txt"
  expected=502
  code=SERVICE_UNAVAILABLE
  if [ "$length" -gt 8192 ]; then expected=413; code=REQUEST_TOO_LARGE; fi
  grep -Eq "HTTP/[0-9.]+ $expected( |\r|$)" "$audit_dir/place-client.txt"
  test "$(grep -ci '^Cache-Control: no-store' "$audit_dir/place-client.txt")" -eq 1
  test "$(grep -ci '^Referrer-Policy: no-referrer' "$audit_dir/place-client.txt")" -eq 1
  grep -q "\"code\":\"$code\"" "$audit_dir/place-client.txt"
  if grep -q 'SYNTHETIC_PRIVATE_CANARY' "$audit_dir/place-client.txt"; then exit 43; fi
 done
done
done
stage='geocoding body limits and safe errors'
for operation in search reverse confirm reconfirm; do
 for length in 8192 8193; do
  payload=$(head -c "$length" /dev/zero | tr '\0' x)
  for framing in length chunked; do
   {
    printf 'POST /api/v1/geocoding/%s?private=SYNTHETIC_PRIVATE_CANARY HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nReferer: http://synthetic.invalid/SYNTHETIC_PRIVATE_CANARY\r\nConnection: close\r\n' "$operation"
    if [ "$framing" = length ]; then
     printf 'Content-Length: %s\r\n\r\n%s' "$length" "$payload"
    else
     printf 'Transfer-Encoding: chunked\r\n\r\n%x\r\n%s\r\n0\r\n\r\n' "$length" "$payload"
    fi
    sleep .1
   } | nc -w 2 127.0.0.1 28080 > "$audit_dir/geocoding-client.txt"
   expected=502; code=GEOCODING_UNAVAILABLE
   if [ "$length" -gt 8192 ]; then expected=413; code=REQUEST_TOO_LARGE; fi
   grep -Eq "HTTP/[0-9.]+ $expected( |\r|$)" "$audit_dir/geocoding-client.txt"
   test "$(grep -ci '^Cache-Control: no-store' "$audit_dir/geocoding-client.txt")" -eq 1
   test "$(grep -ci '^Referrer-Policy: no-referrer' "$audit_dir/geocoding-client.txt")" -eq 1
   grep -q "\"code\":\"$code\"" "$audit_dir/geocoding-client.txt"
   grep -q '"request_id":null,"retry_after_s":null' "$audit_dir/geocoding-client.txt"
   if grep -q 'SYNTHETIC_PRIVATE_CANARY' "$audit_dir/geocoding-client.txt"; then exit 43; fi
  done
 done
done
stage='place analysis upstream timeout'
# A local TCP listener accepts FastCGI and deliberately never returns headers.
# Only the disposable config shortens the wait; production keeps its 15s budget.
sed -i -e 's/fastcgi_read_timeout 15s;/fastcgi_read_timeout 1s;/' \
 -e 's/fastcgi_pass 127.0.0.1:9;/fastcgi_pass 127.0.0.1:28081;/g' "$audit_dir/server.conf"
nginx -p "$audit_dir/" -c "$audit_dir/main.conf" -s reload >/dev/null 2>&1
(sleep 4 | nc -l -p 28081 > "$audit_dir/synthetic-fastcgi.txt") &
listener=$!
sleep .3
{ printf 'POST /api/v1/place-analysis HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}'; sleep 2; } | nc -w 3 127.0.0.1 28080 > "$audit_dir/place-timeout.txt"
stage='place analysis timeout status'
grep -Eq 'HTTP/[0-9.]+ 504( |\r|$)' "$audit_dir/place-timeout.txt"
stage='place analysis timeout safe body'
grep -q '"code":"SERVICE_UNAVAILABLE"' "$audit_dir/place-timeout.txt"
grep -qi '^Cache-Control: no-store' "$audit_dir/place-timeout.txt"
grep -qi '^Referrer-Policy: no-referrer' "$audit_dir/place-timeout.txt"
wait "$listener"
stage='Nginx graceful shutdown'
nginx -p "$audit_dir/" -c "$audit_dir/main.conf" -s quit > /dev/null 2>&1
for audit_attempt in 1 2 3 4 5; do [ ! -f "$audit_dir/nginx.pid" ] && break; sleep .1; done
test ! -f "$audit_dir/nginx.pid"
stage='fixed access route classes'
grep -q 'GET other HTTP' "$audit_dir/access.log"
grep -q 'POST place_analysis HTTP' "$audit_dir/access.log"
grep -q 'POST geocoding HTTP' "$audit_dir/access.log"
grep -q 'POST point_address HTTP' "$audit_dir/access.log"
stage='server log privacy'
if grep -Eq 'SYNTHETIC_PRIVATE_CANARY|synthetic.invalid|[?&]|"lon"|"places"' "$audit_dir/access.log" "$audit_dir/global.log" "$audit_dir/startup.txt" "$audit_dir/config-check.txt"; then exit 41; else test "$?" -eq 1; fi
stage='fixed access route classes'
# Every access record must use a fixed route class, not just the checked rows.
if grep -Ev '^[0-9.]+ \[[^]]+\] "(GET|POST) (other|point_address|place_analysis|geocoding|health) HTTP/[0-9.]+" [0-9]{3} [0-9]+$' "$audit_dir/access.log" > /dev/null; then exit 42; else test "$?" -eq 1; fi
stage='request body spool'
test -z "$(ls -A "$audit_dir/body")"
printf 'PASS: safe access format, no-referrer, 502, 413, no request spool; isolated PID exited\n'
