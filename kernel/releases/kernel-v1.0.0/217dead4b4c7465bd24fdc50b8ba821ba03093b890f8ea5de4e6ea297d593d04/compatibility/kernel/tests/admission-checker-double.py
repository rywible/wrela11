#!/usr/bin/env python3
import hashlib
import os
import subprocess
import sys
import time

mode = os.path.basename(sys.argv[0])
if mode == "mutate-candidate":
    live = os.environ["WRELA_LIVE_CANDIDATE"]
    original = open(live, "rb").read()
    with open(live, "wb") as stream:
        stream.write(open(os.environ["WRELA_ALTERNATE_CANDIDATE"], "rb").read())
    result = subprocess.run([os.environ["WRELA_DOUBLE_REAL"], *sys.argv[1:]])
    with open(live, "wb") as stream:
        stream.write(original)
    raise SystemExit(result.returncode)
if mode == "state-sabotage":
    os.chmod(sys.argv[3], 0o600)
    with open(sys.argv[3], "wb"):
        pass
    raise SystemExit(17)
if mode == "sibling-sabotage":
    directory = os.path.dirname(sys.argv[2])
    for name in ("candidate-1", "state-1"):
        path = os.path.join(directory, name)
        with open(path, "wb") as stream:
            stream.write(b"sabotage")
    raise SystemExit(17)
if mode in ("raw80", "raw81"):
    sys.stdout.buffer.write(b"PROPOSE " + bytes([0x80 if mode == "raw80" else 0x81]) + b"\n")
    raise SystemExit(0)
if mode.endswith("spy"):
    if (os.path.samefile(sys.argv[2], os.environ["WRELA_LIVE_CANDIDATE"]) or
            os.path.samefile(sys.argv[3], os.environ["WRELA_LIVE_STATE"])):
        raise SystemExit(18)
    with open(os.environ["WRELA_SPY_LOG"], "a", encoding="ascii") as stream:
        candidate = hashlib.sha256(open(sys.argv[2], "rb").read()).hexdigest()
        state = hashlib.sha256(open(sys.argv[3], "rb").read()).hexdigest()
        stream.write(f"{os.getpid()} {candidate} {state} {sys.argv[4]}\n")
    raise SystemExit(subprocess.run([os.environ["WRELA_DOUBLE_REAL"], *sys.argv[1:]]).returncode)
if mode == "timeout":
    time.sleep(2)
    raise SystemExit(1)
if mode == "crash":
    raise SystemExit(17)
if mode == "reject":
    print("REJECT")
    raise SystemExit(1)
if mode == "malformed":
    print("not a canonical response")
    raise SystemExit(0)

result = subprocess.run([os.environ["WRELA_DOUBLE_REAL"], *sys.argv[1:]], capture_output=True, text=True)
output = result.stdout
if mode == "identity-mismatch":
    prefix = "PROPOSE claim="
    output = prefix + "0" * 64 + output[len(prefix) + 64:]
elif mode == "root-mismatch":
    output = output[:-65] + "0" * 64 + "\n"
sys.stdout.write(output)
raise SystemExit(result.returncode)
