#!/usr/bin/env python3
import hashlib
import struct
import sys

count = (1 << 63) - 1
frontier = [hashlib.sha256(f"WRELA-F0-05-FRONTIER-{level}".encode()).digest()
            for level in range(63)]
root = bytes.fromhex("adbb778a1026ca556873d9d9277c0deed01427c6482960face7f6289ad4407b2")
payload = b"\x01" + struct.pack(">Q", count) + root + bytes([len(frontier)])
payload += b"".join(bytes([level]) + digest for level, digest in enumerate(frontier))
state = b"WRCS\x00\x01\x01" + struct.pack(">I", len(payload)) + payload
with open(sys.argv[1], "wb") as stream:
    stream.write(state)
