#!/usr/bin/env python3
import os
import subprocess
import sys
import time

mode = os.path.basename(sys.argv[0])
if mode.endswith("spy"):
    with open(os.environ["WRELA_SPY_LOG"], "a", encoding="ascii") as stream:
        stream.write(f"{os.getpid()} {' '.join(sys.argv[2:])}\n")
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
