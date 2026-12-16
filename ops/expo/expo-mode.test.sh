#!/usr/bin/env bash
# Mock check for expo-mode.sh: no real gcloud/curl. Run: bash ops/expo/expo-mode.test.sh
set -u
script=$(dirname "$(readlink -f "$0")")/expo-mode.sh
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
cat > "$d/gcloud" <<'M'
#!/usr/bin/env bash
echo "$*" >> "$MOCK_LOG"
case "$*" in
  *"services list"*) printf '%b' "$MOCK_LIST" ;;
  *"services describe"*) echo https://x.example ;;
esac
M
printf '#!/usr/bin/env bash\nprintf %%s "${MOCK_CODE:-200}"\n' > "$d/curl"
chmod +x "$d/gcloud" "$d/curl"
all='mines-api\nstackbox-api\nstackbox-web\nstackbox-worker\nchatgend-api\ndayflow-api\n'
fail=0
# check name, expected rc, expected update count, expected stderr substring, args..., (env via globals)
check() {
  local name=$1 rc=$2 upd=$3 err=$4; shift 4
  : > "$d/log"
  out=$(env PATH="$d:$PATH" MOCK_LOG="$d/log" MOCK_LIST="$LIST" MOCK_CODE="${CODE:-200}" bash "$script" "$@" 2>&1 >/dev/null)
  got=$?; n=$(grep -c 'services update' "$d/log")
  if [[ $got -ne $rc || $n -ne $upd || $out != *"$err"* ]]; then
    echo "FAIL $name: rc=$got(want $rc) updates=$n(want $upd) stderr=[$out]"; fail=1
  else echo "ok   $name"; fi
}
LIST=$all
check "extra arg off"      2 0 usage off unexpected
check "extra arg on"       2 0 usage on extra
check "no arg"             2 0 usage
check "bad mode"           2 0 usage nope
check "invalid args no gcloud" 2 0 usage off x; [[ -s $d/log ]] && { echo "FAIL gcloud called on invalid args"; fail=1; }
LIST='mines-api\n'
check "on missing -> no write" 1 0 "missing services" on
check "off partial ok"     0 1 "" off
LIST=$all
booth='mines-api\nchatgend-api\ndayflow-api\n'
check "on 200"             0 3 "" on
diff -u <(printf '%b' "$booth") <(awk '/services update .*--min-instances 1 / {print $4}' "$d/log") || fail=1
diff -u <(printf '%b' "$booth") <(awk '/services describe/ {print $4}' "$d/log") || fail=1
check "off all deployed" 0 6 "" off
diff -u <(printf '%b' "$all" | sort) <(awk '/services update .*--min-instances 0 / {print $4}' "$d/log" | sort) || fail=1
LIST=$booth
check "on without StackBox" 0 3 "" on
CODE=503 check "on 503 warns" 1 3 "instances remain on" on
CODE=503 check "on 503 off cmd" 1 3 "off' to turn" on
exit $fail
