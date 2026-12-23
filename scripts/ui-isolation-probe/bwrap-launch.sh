#!/usr/bin/env bash
# Candidate isolated backend experiment, not a formal toolkit receipt.
# Usage: bwrap-launch.sh <input-dir> <node-root> <browser-root-or-empty> <host-sentinel> <trusted-probe-script>
set -euo pipefail
[[ $# == 5 ]]
input="$(realpath "$1")"
runtime="$(realpath "$2")"
browser="$3"
sentinel="$(realpath "$4")"
probe="$(realpath "$5")"
[[ -d "$input" && -x "$runtime/bin/node" && -f "$probe" && -f "$sentinel" ]]
[[ "$sentinel" != "$input"/* && "$probe" != "$input"/* ]]
# The outer namespace is created before mounting or running any candidate code.
# Use ioctl to enable only lo; netlink might be restricted on some Linux hosts.
exec /usr/bin/unshare --user --map-root-user --net -- /usr/bin/python3 - "$input" "$runtime" "$browser" "$sentinel" "$probe" <<'PY'
import fcntl, os, socket, struct, sys
input_root, runtime, browser, sentinel, probe = sys.argv[1:]
with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as s:
    flags = struct.unpack("16sh", fcntl.ioctl(s,0x8913,struct.pack("16sh",b"lo",0))[:18])[1]
    fcntl.ioctl(s,0x8914,struct.pack("16sh",b"lo",flags | 1))
interfaces = sorted(line.split(":")[0].strip() for line in open("/proc/net/dev") if ":" in line)
assert interfaces == ["lo"], interfaces
args = ["/usr/bin/bwrap", "--unshare-all", "--unshare-user", "--share-net",
        "--disable-userns", "--die-with-parent", "--new-session",
        "--uid", "65534", "--gid", "65534", "--cap-drop", "ALL",
        "--clearenv", "--setenv", "PATH", "/runtime/bin:/usr/bin:/bin",
        "--setenv", "HOME", "/tmp/home", "--setenv", "TMPDIR", "/tmp",
        "--ro-bind", "/usr/bin", "/usr/bin", "--ro-bind", "/usr/lib", "/usr/lib",
        "--ro-bind-try", "/usr/lib64", "/usr/lib64",
        "--ro-bind", "/usr/share", "/usr/share", "--symlink", "usr/bin", "/bin",
        "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64",
        "--ro-bind-try", "/etc/fonts", "/etc/fonts", "--ro-bind-try", "/etc/ld.so.cache", "/etc/ld.so.cache",
        "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/dev/shm",
        "--tmpfs", "/tmp", "--ro-bind", input_root, "/candidate",
        "--ro-bind", runtime, "/runtime", "--ro-bind", probe, "/probe.mjs"]
if browser:
    browser=os.path.realpath(browser)
    assert os.path.isdir(browser)
    args += ["--ro-bind",browser,"/browsers","--setenv","PLAYWRIGHT_BROWSERS_PATH","/browsers"]
# No credential mounts, checkout or environment inheritance. Only the OS
# runtime and explicit, narrow readonly inputs are mounted outside /tmp.
args += ["--chdir","/tmp","--","/runtime/bin/node","/probe.mjs",sentinel]
os.execve(args[0],args,{"PATH":"/usr/bin:/bin"})
PY
